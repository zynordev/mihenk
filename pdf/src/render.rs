//! Markdown answer -> A4 PDF, typeset by the Typst CLI in a short-lived, resource-limited child.
//!
//! The text is data for the template (`assets/belge.typ`), never Typst source: it travels as JSON,
//! raw Typst and images are switched off, and the child's root holds nothing but the two files.

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::process::Command;

const TEMPLATE: &str = include_str!("../assets/belge.typ");
pub const MAX_MARKDOWN: usize = 120_000;

#[derive(Deserialize)]
pub struct Request {
    pub markdown: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub sources: Vec<Source>,
    /// Answer with JSON: the file plus a picture of every page (for the on-screen preview).
    #[serde(default)]
    pub preview: bool,
}

#[derive(Deserialize)]
pub struct Source {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub url: String,
}

#[derive(Serialize)]
struct Kaynak {
    baslik: String,
    url: String,
}

#[derive(Serialize)]
struct Veri<'a> {
    baslik: &'a str,
    metin: &'a str,
    formul: bool,
    model: String,
    tarih: String,
    kaynaklar: Vec<Kaynak>,
}

pub struct Rendered {
    pub title: String,
    pub pdf: Vec<u8>,
}

fn clip(s: &str, n: usize) -> String {
    let s: String = s.split_whitespace().collect::<Vec<_>>().join(" ").chars().filter(|c| !c.is_control()).collect();
    if s.chars().count() <= n { s } else { format!("{}…", s.chars().take(n - 1).collect::<String>().trim_end()) }
}

/// Plain title text from a Markdown heading.
fn plain(s: &str) -> String {
    clip(&s.replace(['*', '`', '#'], ""), 140)
}

/// A leading `# Heading` is the document title; otherwise the caller's title is used.
fn split_title<'a>(md: &'a str, fallback: &str) -> (String, &'a str) {
    let body = md.trim_start();
    let first = body.lines().next().unwrap_or("");
    let level = first.chars().take_while(|c| *c == '#').count();
    if (1..=2).contains(&level) && first[level..].starts_with(' ') && !plain(first).trim().is_empty() {
        return (plain(first).trim().to_string(), &body[first.len()..]);
    }
    let t = plain(fallback);
    (if t.trim().is_empty() { "Belge".into() } else { t.trim().to_string() }, body)
}

/// `\\( … \\)` and `\\[ … \\]` are what models often write; the renderer knows `$`. Code is left alone.
fn dollar_math(md: &str) -> String {
    let mut out = String::with_capacity(md.len());
    let mut fenced = false;
    for line in md.split_inclusive('\n') {
        if line.trim_start().starts_with("```") {
            fenced = !fenced;
        }
        if fenced {
            out.push_str(line);
        } else {
            out.push_str(&line.replace("\\[", "$$").replace("\\]", "$$").replace("\\( ", "$").replace(" \\)", "$").replace("\\(", "$").replace("\\)", "$"));
        }
    }
    out
}

/// Small slips models make: broken or unprintable characters, and "*madde" without the space.
fn tidy(md: &str) -> String {
    let clean: String = md.chars().filter(|c| matches!(c, '\n' | '\t') || !(c.is_control() || matches!(*c as u32, 0xFFFD | 0xE000..=0xF8FF | 0xF0000..))).collect();
    clean
        .split('\n')
        .map(|l| {
            let t = l.trim_start();
            match t.strip_prefix('*') {
                Some(r) if !r.contains('*') && r.starts_with(char::is_alphanumeric) => format!("{}* {r}", &l[..l.len() - t.len()]),
                _ => tight_bold(l),
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// "** Ad:**" is not bold in Markdown; the spaces belong outside the marks.
fn tight_bold(line: &str) -> String {
    let parts: Vec<&str> = line.split("**").collect();
    if parts.len() < 3 || parts.len() % 2 == 0 {
        return line.to_string();
    }
    let mut out = String::with_capacity(line.len() + 4);
    for (i, p) in parts.iter().enumerate() {
        let core = p.trim();
        if i % 2 == 0 || core.is_empty() || core.len() == p.len() {
            out.push_str(p);
            if i + 1 < parts.len() {
                out.push_str("**");
            }
            continue;
        }
        // Inside a pair with stray spaces: move them out of the marks already written.
        if p.starts_with(char::is_whitespace) && !out.ends_with(" **") && out.len() > 2 {
            out.truncate(out.len() - 2);
            out.push_str(" **");
        }
        out.push_str(core);
        out.push_str("**");
        if p.ends_with(char::is_whitespace) {
            out.push(' ');
        }
    }
    out
}

/// Chat answers use single line breaks as real ones ("Ad: …" / "Adres: …"); plain Markdown would join them.
fn keep_line_breaks(md: &str) -> String {
    let lines: Vec<&str> = md.lines().collect();
    let mut out = String::with_capacity(md.len() + lines.len() * 2);
    let (mut fenced, mut math) = (false, false);
    for (i, line) in lines.iter().enumerate() {
        let t = line.trim_start();
        let fence = t.starts_with("```");
        fenced ^= fence;
        let was_math = math;
        if !fenced && t.matches("$$").count() % 2 == 1 {
            math = !math;
        }
        out.push_str(line);
        let structural = |t: &str| t.is_empty() || t.starts_with(['#', '|', '>']) || t.starts_with("```") || t.starts_with("$$") || t.starts_with("---") || t.starts_with("===");
        let next = lines.get(i + 1).map_or("", |l| l.trim_start());
        if !(fenced || fence || math || was_math || structural(t) || structural(next)) {
            out.push_str("  ");
        }
        out.push('\n');
    }
    out
}

/// Today's date in Istanbul (UTC+3, no daylight saving), e.g. "23 Aralık 2026".
fn today() -> String {
    const AY: [&str; 12] = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs()) as i64 + 3 * 3600;
    let (y, m, d) = civil(secs.div_euclid(86_400));
    format!("{d} {} {y}", AY[m as usize - 1])
}

/// Days since 1970-01-01 -> (year, month, day), proleptic Gregorian.
fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

struct Dir(PathBuf);
impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Magibu may design the document itself: after the title line the body is HTML + CSS.
fn is_design(body: &str) -> bool {
    let head: String = body.trim_start().chars().take(200).collect::<String>().to_lowercase();
    head.starts_with("<!doctype") || head.starts_with("<html") || head.starts_with("<head") || head.starts_with("<style") || head.starts_with("<body")
}

/// Text of a design as simple Markdown, for when the design itself cannot be drawn.
fn design_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len() / 2);
    let mut rest = html;
    let mut skip: Option<&str> = None;
    while let Some(i) = rest.find('<') {
        if skip.is_none() {
            out.push_str(&rest[..i].split_whitespace().collect::<Vec<_>>().join(" "));
        }
        let Some(j) = rest[i..].find('>') else { rest = ""; break };
        let tag = rest[i + 1..i + j].trim().to_lowercase();
        let (close, name) = match tag.strip_prefix('/') {
            Some(t) => (true, t.to_string()),
            None => (false, tag.split(|c: char| !c.is_ascii_alphanumeric()).next().unwrap_or("").to_string()),
        };
        match (name.as_str(), close) {
            ("style" | "script" | "title", false) => skip = Some("x"),
            // A forgotten </style> must not swallow the whole document.
            ("style" | "script" | "title" | "head", true) | ("body", false) => skip = None,
            ("h1", false) => out.push_str("\n\n## "),
            ("h2" | "h3" | "h4", false) => out.push_str("\n\n### "),
            ("li", false) => out.push_str("\n- "),
            ("br", _) => out.push('\n'),
            ("td" | "th", true) => out.push_str("  "),
            ("p" | "div" | "tr" | "ul" | "ol" | "table" | "section" | "header" | "footer" | "h1" | "h2" | "h3" | "h4", _) => out.push_str("\n\n"),
            _ if !out.ends_with([' ', '\n']) => out.push(' '),
            _ => {}
        }
        rest = &rest[i + j + 1..];
    }
    if skip.is_none() {
        out.push_str(rest.trim());
    }
    let out = out.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&");
    let mut md = String::with_capacity(out.len());
    for l in out.lines().map(str::trim_end) {
        if !(l.trim().is_empty() && md.ends_with("\n\n")) {
            md.push_str(l);
            md.push('\n');
        }
    }
    md.trim().to_string()
}

/// The atelier (`/opt/mihenk-atolye`) draws the design in a sandbox without network or files.
async fn draw_design(http: &reqwest::Client, url: &str, html: &str, title: &str, model: &str) -> Result<Vec<u8>> {
    let body = serde_json::json!({ "html": html, "baslik": title, "model": model, "tarih": today() });
    let resp = http.post(url).timeout(Duration::from_secs(45)).json(&body).send().await.context("atelier")?;
    if !resp.status().is_success() {
        anyhow::bail!("atelier {}", resp.status());
    }
    let pdf = resp.bytes().await?.to_vec();
    anyhow::ensure!(pdf.starts_with(b"%PDF-"), "atelier: not a PDF");
    Ok(pdf)
}

pub async fn render(typst: &Path, atelier: Option<(&reqwest::Client, &str)>, id: &str, req: &Request) -> Result<Rendered> {
    let markdown = tidy(&req.markdown);
    let (title, body) = split_title(&markdown, &req.title);
    let plain_text;
    let body = if is_design(body) {
        if let Some((http, url)) = atelier {
            // The raw text, not `tidy`'s: that one repairs Markdown and could touch CSS.
            let (_, raw) = split_title(&req.markdown, &req.title);
            match draw_design(http, url, raw, &title, &clip(&req.model, 40)).await {
                Ok(pdf) => return Ok(Rendered { title, pdf }),
                Err(e) => tracing::warn!("{e:#}; plain layout instead"),
            }
        }
        plain_text = design_text(body);
        plain_text.as_str()
    } else {
        body
    };
    let body = keep_line_breaks(&dollar_math(body));
    let dir = Dir(std::env::temp_dir().join(format!("belge-{id}")));
    std::fs::create_dir(&dir.0).context("temp dir")?;
    std::fs::write(dir.0.join("belge.typ"), TEMPLATE)?;
    let model = clip(&req.model, 40);
    let mut last = String::new();
    // A formula the converter does not know fails the whole page: then formulas are shown as written.
    for formul in [true, false] {
        let veri = Veri {
            baslik: &title,
            metin: &body,
            formul,
            model: if model.is_empty() { "yapay zekâ".into() } else { model.clone() },
            tarih: today(),
            kaynaklar: req
                .sources
                .iter()
                .take(20)
                .map(|s| Kaynak { baslik: clip(if s.title.is_empty() { &s.url } else { &s.title }, 200), url: if s.url.starts_with("http") { clip(&s.url, 500) } else { String::new() } })
                .collect(),
        };
        std::fs::write(dir.0.join("belge.json"), serde_json::to_vec(&veri)?)?;
        match compile(typst, &dir.0).await? {
            Ok(pdf) => return Ok(Rendered { title, pdf }),
            Err(e) => last = e,
        }
    }
    anyhow::bail!("typst: {}", last.lines().take(3).collect::<Vec<_>>().join(" | "))
}

async fn compile(typst: &Path, dir: &Path) -> Result<std::result::Result<Vec<u8>, String>> {
    let mut cmd = Command::new(typst.join("typst"));
    cmd.args(["compile", "--ignore-system-fonts", "--jobs", "2", "--root"])
        .arg(dir)
        .arg("--font-path")
        .arg(typst.join("fonts"))
        .arg("--package-path")
        .arg(typst.join("packages"))
        .args(["--package-cache-path", "/nonexistent"])
        .arg(dir.join("belge.typ"))
        .arg("-")
        .env_clear()
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    // SAFETY: only async-signal-safe libc calls between fork and exec.
    unsafe {
        cmd.pre_exec(|| crate::isolate::limit_self(2 << 30, 15));
    }
    match tokio::time::timeout(Duration::from_secs(20), cmd.output()).await {
        Err(_) => Ok(Err("timeout".into())),
        Ok(out) => {
            let out = out.context("spawn typst")?;
            Ok(if out.status.success() && out.stdout.starts_with(b"%PDF-") { Ok(out.stdout) } else { Err(String::from_utf8_lossy(&out.stderr).into_owned()) })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn title_comes_from_first_heading() {
        assert_eq!(split_title("# **Kira** Sözleşmesi\n\nMetin", "x"), ("Kira Sözleşmesi".into(), "\n\nMetin"));
        assert_eq!(split_title("Metin\n# Sonra", "Soru?"), ("Soru?".into(), "Metin\n# Sonra"));
        assert_eq!(split_title("#etiket", "").0, "Belge");
    }

    #[test]
    fn latex_delimiters() {
        assert_eq!(dollar_math("a \\(x\\) b\n```\n\\(y\\)\n```\n"), "a $x$ b\n```\n\\(y\\)\n```\n");
    }

    #[test]
    fn single_line_breaks_survive() {
        assert_eq!(keep_line_breaks("Ad: x\nAdres: y\n\n|a|\n|-|\n```\na\nb\n```\n$$\nx\ny\n$$\n# B\nson"), "Ad: x  \nAdres: y\n\n|a|\n|-|\n```\na\nb\n```\n$$\nx\ny\n$$\n# B\nson\n");
    }

    #[test]
    fn tidies_model_slips() {
        assert_eq!(tidy("*Kira \u{FFFD}x\n**kalın** y\n*eğik* z\n* tamam\n\u{E000}a"), "* Kira x\n**kalın** y\n*eğik* z\n* tamam\na");
        assert_eq!(tidy("- ** Türü:** Kedi, ** Ad ** x\n**tek"), "- **Türü:** Kedi, **Ad**  x\n**tek");
    }

    #[test]
    fn designs_are_recognised_and_have_a_plain_fallback() {
        assert!(is_design("\n<html><head>"));
        assert!(!is_design("Metin <b>x</b>"));
        let md = design_text("<html><head><style>p{a:b}</head><body><h1>Baş</h1><p>Bir &amp; iki</p><ul><li>x</li><li>y</li></ul></body></html>");
        assert_eq!(md, "## Baş\n\nBir & iki\n\n- x\n- y".replace("- x\n- y", "- x\n- y"));
    }

    #[test]
    fn calendar() {
        assert_eq!(civil(0), (1970, 1, 1));
        assert_eq!(civil(20_810), (2026, 12, 23));
        assert_eq!(civil(19_782), (2024, 2, 29));
    }
}
