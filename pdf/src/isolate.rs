//! Untrusted PDFs are parsed in a short-lived child process (`mihenk-pdf parse`).
//!
//! pdfium is C++; a malformed file that crashes it, loops or eats memory only takes the
//! child down. The child gets hard rlimits (address space, CPU seconds, no core, no file
//! writes, few descriptors), a wall-clock timeout and `kill_on_drop`. Data goes over pipes.
//!
//! Wire format on stdout: `MPDF1` | u32 header length | header JSON | per image: u32 len | bytes.

use crate::extract::{ExtractOptions, ParseError, bind, extract};
use crate::layout::{LayoutOptions, analyze};
use crate::model::Doc;
use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::Path;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;

const MAGIC: &[u8; 5] = b"MPDF1";
const MAX_CHILD_STDOUT: u64 = 64 * 1024 * 1024;
const MAX_CHILD_STDERR: u64 = 4096;

#[derive(Serialize, Deserialize)]
#[serde(untagged)]
enum Header {
    Ok { doc: Doc },
    Err { error: String, pages: Option<u16> },
}

/// Child side: stdin PDF -> stdout framed document. Never panics outward; exit 0 even on parse errors.
pub fn run_child(lib_dir: &Path, opts: &ExtractOptions, max_bytes: usize) -> Result<()> {
    let mut input = Vec::new();
    std::io::stdin().take(max_bytes as u64 + 1).read_to_end(&mut input)?;
    let header = if input.len() > max_bytes {
        Header::Err { error: "too_large".into(), pages: None }
    } else {
        match bind(lib_dir).and_then(|p| extract(&p, &input, opts)) {
            Ok(pages) => Header::Ok { doc: analyze(pages, &LayoutOptions::default()) },
            Err(ParseError::TooManyPages(n)) => Header::Err { error: "too_many_pages".into(), pages: Some(n) },
            Err(e) => {
                tracing::debug!("parse failed: {e}");
                Header::Err { error: e.code().into(), pages: None }
            }
        }
    };
    let mut out = std::io::BufWriter::new(std::io::stdout().lock());
    let json = serde_json::to_vec(&header)?;
    out.write_all(MAGIC)?;
    out.write_all(&(json.len() as u32).to_le_bytes())?;
    out.write_all(&json)?;
    if let Header::Ok { doc } = &header {
        for im in &doc.images {
            out.write_all(&(im.img.bytes.len() as u32).to_le_bytes())?;
            out.write_all(&im.img.bytes)?;
        }
    }
    out.flush()?;
    Ok(())
}

#[derive(Debug)]
pub enum ChildOutcome {
    Doc(Doc),
    Rejected { code: String, pages: Option<u16> },
}

pub struct Limits {
    pub address_space: u64,
    pub cpu_seconds: u64,
    pub wall: Duration,
}

/// Parent side: spawn, feed, read, enforce limits.
pub async fn parse_in_child(exe: &Path, pdf: &[u8], limits: &Limits) -> Result<ChildOutcome> {
    let mut cmd = Command::new(exe);
    cmd.arg("parse")
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true)
        .env_clear()
        .env("RUST_LOG", "warn");
    for k in ["PDFIUM_DIR", "MAX_PAGES", "MAX_BYTES", "FIGURE_MAX_SIDE", "SCAN_MAX_SIDE", "JPEG_QUALITY", "MAX_SCANS", "SCAN_BANDS"] {
        if let Ok(v) = std::env::var(k) {
            cmd.env(k, v);
        }
    }
    let (asz, cpu) = (limits.address_space, limits.cpu_seconds);
    // SAFETY: only async-signal-safe libc calls between fork and exec.
    unsafe {
        cmd.pre_exec(move || {
            let set = |res, v: u64| {
                let r = libc::rlimit { rlim_cur: v, rlim_max: v };
                if libc::setrlimit(res, &r) != 0 {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            };
            set(libc::RLIMIT_AS, asz)?;
            set(libc::RLIMIT_CPU, cpu)?;
            set(libc::RLIMIT_CORE, 0)?;
            set(libc::RLIMIT_FSIZE, 0)?;
            set(libc::RLIMIT_NOFILE, 64)?;
            Ok(())
        });
    }
    let mut child = cmd.spawn().context("spawn parser")?;
    let mut stdin = child.stdin.take().context("stdin")?;
    let stdout = child.stdout.take().context("stdout")?;
    let stderr = child.stderr.take().context("stderr")?;

    let work = async {
        let feed = async {
            stdin.write_all(pdf).await?;
            drop(stdin);
            Ok::<_, std::io::Error>(())
        };
        let read_out = async {
            let mut buf = Vec::with_capacity((pdf.len() / 2 + 4096).min(MAX_CHILD_STDOUT as usize));
            stdout.take(MAX_CHILD_STDOUT + 1).read_to_end(&mut buf).await?;
            Ok::<_, std::io::Error>(buf)
        };
        let read_err = async {
            let mut err_buf = Vec::new();
            stderr.take(MAX_CHILD_STDERR).read_to_end(&mut err_buf).await?;
            Ok::<_, std::io::Error>(err_buf)
        };
        let (f, r, e) = tokio::join!(feed, read_out, read_err);
        // A child that dies early closes its stdin: that shows up as a broken pipe, not an error to report.
        if let Err(err) = f
            && err.kind() != std::io::ErrorKind::BrokenPipe
        {
            return Err(anyhow::Error::from(err));
        }
        let buf = r?;
        let err_buf = e.unwrap_or_default();
        if buf.len() as u64 > MAX_CHILD_STDOUT {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Ok::<_, anyhow::Error>((buf, err_buf, None));
        }
        let status = child.wait().await?;
        Ok::<_, anyhow::Error>((buf, err_buf, Some(status)))
    };
    let (buf, err_buf, status) = match tokio::time::timeout(limits.wall, work).await {
        Ok(r) => r?,
        Err(_) => return Ok(ChildOutcome::Rejected { code: "timeout".into(), pages: None }),
    };
    let Some(status) = status else {
        tracing::warn!(limit = MAX_CHILD_STDOUT, "parser child stdout exceeded limit");
        return Ok(ChildOutcome::Rejected { code: "too_large".into(), pages: None });
    };
    if !status.success() || buf.len() < 9 {
        // Crashed, killed by an rlimit, or out of memory: the file is the problem, not us.
        tracing::warn!(?status, stderr = %String::from_utf8_lossy(&err_buf).trim(), "parser child failed");
        return Ok(ChildOutcome::Rejected { code: "corrupt".into(), pages: None });
    }
    decode(&buf)
}

fn decode(buf: &[u8]) -> Result<ChildOutcome> {
    if &buf[..5] != MAGIC {
        bail!("bad magic");
    }
    let mut pos = 5usize;
    let mut take = |n: usize| -> Result<&[u8]> {
        let s = buf.get(pos..pos + n).context("truncated")?;
        pos += n;
        Ok(s)
    };
    let hlen = u32::from_le_bytes(take(4)?.try_into()?) as usize;
    let header: Header = serde_json::from_slice(take(hlen)?)?;
    match header {
        Header::Err { error, pages } => Ok(ChildOutcome::Rejected { code: error, pages }),
        Header::Ok { mut doc } => {
            for im in &mut doc.images {
                let n = u32::from_le_bytes(take(4)?.try_into()?) as usize;
                im.img.bytes = take(n)?.to_vec();
            }
            Ok(ChildOutcome::Doc(doc))
        }
    }
}
