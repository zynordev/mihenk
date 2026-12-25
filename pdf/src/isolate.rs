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
// Taranmış 40 sayfanın PNG önizlemesi 64 MB'ı aşabilir
const MAX_CHILD_STDOUT: u64 = 256 * 1024 * 1024;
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
        let name = std::env::var("FILE_NAME").unwrap_or_default();
        match crate::office::detect(&input, &name) {
            Ok(crate::office::Kind::Pdf) => {}
            Ok(kind) => {
                let h = match crate::office::parse(kind, &input, &name, opts) {
                    Ok(doc) => Header::Ok { doc },
                    Err(code) => Header::Err { error: code.into(), pages: None },
                };
                return write_header(&h);
            }
            Err(code) => return write_header(&Header::Err { error: code.into(), pages: None }),
        }
        match bind(lib_dir).and_then(|p| extract(&p, &input, opts)) {
            Ok(pages) => Header::Ok { doc: analyze(pages, &LayoutOptions::default()) },
            Err(ParseError::TooManyPages(n)) => Header::Err { error: "too_many_pages".into(), pages: Some(n) },
            Err(e) => {
                tracing::debug!("parse failed: {e}");
                Header::Err { error: e.code().into(), pages: None }
            }
        }
    };
    write_header(&header)
}

fn write_header(header: &Header) -> Result<()> {
    let mut out = std::io::BufWriter::new(std::io::stdout().lock());
    let json = serde_json::to_vec(header)?;
    out.write_all(MAGIC)?;
    out.write_all(&(json.len() as u32).to_le_bytes())?;
    out.write_all(&json)?;
    if let Header::Ok { doc } = header {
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

/// Hard limits for the calling (child) process: memory, CPU seconds, no core, no file writes, few descriptors.
/// Async-signal-safe, so it can run between fork and exec.
pub fn limit_self(address_space: u64, cpu_seconds: u64) -> std::io::Result<()> {
    let set = |res, v: u64| {
        let r = libc::rlimit { rlim_cur: v, rlim_max: v };
        // SAFETY: plain syscall on a stack value.
        if unsafe { libc::setrlimit(res, &r) } != 0 { Err(std::io::Error::last_os_error()) } else { Ok(()) }
    };
    set(libc::RLIMIT_AS, address_space)?;
    set(libc::RLIMIT_CPU, cpu_seconds)?;
    set(libc::RLIMIT_CORE, 0)?;
    set(libc::RLIMIT_FSIZE, 0)?;
    set(libc::RLIMIT_NOFILE, 64)
}

/// Parent side: spawn, feed, read, enforce limits.
pub async fn parse_in_child(exe: &Path, pdf: &[u8], name: &str, limits: &Limits) -> Result<ChildOutcome> {
    match run_limited(exe, "parse", pdf, name, limits).await? {
        Ok(buf) => decode(&buf),
        Err(code) => Ok(ChildOutcome::Rejected { code: code.into(), pages: None }),
    }
}

/// Page pictures (PNG) of a PDF, for the on-screen preview.
pub async fn pages_in_child(exe: &Path, pdf: &[u8], limits: &Limits) -> Result<Vec<PageImage>> {
    let buf = run_limited(exe, "pages", pdf, "", limits).await?.map_err(|c| anyhow::anyhow!("preview: {c}"))?;
    let mut rest = buf.strip_prefix(PAGES_MAGIC).context("bad magic")?;
    let mut out = Vec::new();
    while !rest.is_empty() {
        let (head, tail) = rest.split_at_checked(12).context("truncated")?;
        let n = |i: usize| u32::from_le_bytes(head[i..i + 4].try_into().unwrap());
        let (png, tail) = tail.split_at_checked(n(8) as usize).context("truncated")?;
        out.push(PageImage { width: n(0), height: n(4), png: png.to_vec() });
        rest = tail;
    }
    Ok(out)
}

pub struct PageImage {
    pub width: u32,
    pub height: u32,
    pub png: Vec<u8>,
}

const PAGES_MAGIC: &[u8] = b"MPAGE";
const PREVIEW_WIDTH: i32 = 1240;
pub const PREVIEW_PAGES: usize = 40;

/// Child side of [`pages_in_child`]: stdin PDF -> `MPAGE` then, per page, width | height | length | PNG.
pub fn run_pages_child(lib_dir: &Path, max_bytes: usize) -> Result<()> {
    use image::ImageEncoder;
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    use pdfium_render::prelude::PdfRenderConfig;
    let mut input = Vec::new();
    std::io::stdin().take(max_bytes as u64).read_to_end(&mut input)?;
    let pdfium = bind(lib_dir)?;
    let doc = pdfium.load_pdf_from_byte_slice(&input, None)?;
    let mut out = std::io::stdout().lock();
    out.write_all(PAGES_MAGIC)?;
    // Long documents get lighter pages, so the preview stays quick on a phone.
    let width = if doc.pages().len() > 8 { PREVIEW_WIDTH * 3 / 4 } else { PREVIEW_WIDTH };
    for page in doc.pages().iter().take(PREVIEW_PAGES) {
        let cfg = PdfRenderConfig::new().set_target_width(width).set_maximum_height(width * 3);
        let rgb = crate::imgopt::to_rgb_on_white(&page.render_with_config(&cfg)?.as_image()?);
        let (w, h) = rgb.dimensions();
        let mut png = Vec::new();
        PngEncoder::new_with_quality(&mut png, CompressionType::Default, FilterType::NoFilter).write_image(rgb.as_raw(), w, h, image::ExtendedColorType::Rgb8)?;
        for n in [w, h, png.len() as u32] {
            out.write_all(&n.to_le_bytes())?;
        }
        out.write_all(&png)?;
    }
    out.flush()?;
    Ok(())
}

/// Runs this binary's `mode` in a limited child: input on stdin, result on stdout. `Err(code)`: the input was at fault.
async fn run_limited(exe: &Path, mode: &str, pdf: &[u8], name: &str, limits: &Limits) -> Result<std::result::Result<Vec<u8>, &'static str>> {
    let mut cmd = Command::new(exe);
    cmd.arg(mode)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true)
        .env_clear()
        .env("RUST_LOG", "warn")
        .env("FILE_NAME", name);
    for k in ["PDFIUM_DIR", "MAX_PAGES", "MAX_BYTES", "FIGURE_MAX_SIDE", "SCAN_MAX_SIDE", "JPEG_QUALITY", "MAX_SCANS", "SCAN_BANDS"] {
        if let Ok(v) = std::env::var(k) {
            cmd.env(k, v);
        }
    }
    let (asz, cpu) = (limits.address_space, limits.cpu_seconds);
    // SAFETY: only async-signal-safe libc calls between fork and exec.
    unsafe {
        cmd.pre_exec(move || limit_self(asz, cpu));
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
        Err(_) => return Ok(Err("timeout")),
    };
    let Some(status) = status else {
        tracing::warn!(limit = MAX_CHILD_STDOUT, "parser child stdout exceeded limit");
        return Ok(Err("too_large"));
    };
    if !status.success() || buf.len() < 9 {
        // Crashed, killed by an rlimit, or out of memory: the file is the problem, not us.
        tracing::warn!(?status, mode, stderr = %String::from_utf8_lossy(&err_buf).trim(), "child failed");
        return Ok(Err("corrupt"));
    }
    Ok(Ok(buf))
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
