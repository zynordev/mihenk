//! Compact text representation of a [`Doc`] and its split into retrievable chunks.
//!
//! Format (chosen by measuring Magibu's real token counts):
//! ```text
//! @3                      page marker, only where the page changes
//! ## 2. Öğrenci Sayıları   headings keep their level
//! Paragraph text …
//! - list item
//! tablo: Bölüm|2024|2025   tables as pipe rows, header first
//! Bilgisayar|1.120|1.310
//! [görsel 2: Şekil 1. …]   figure placeholder (+ caption)
//! ```
//! JSON-like IRs cost more (quotes and brackets are tokens); plain lines with `|` were the
//! cheapest form that kept every value in the benchmark.

use crate::model::{BlockKind, Doc};

/// Token count, erring slightly high. Measured on Magibu Melez (2026-12-23): every digit is a token of
/// its own, symbols almost, letters come at 3 or more per token. Counting plain characters, as before,
/// put a spreadsheet at half its real size and overflowed the context.
pub fn estimate_tokens(s: &str) -> usize {
    let (mut letters, mut digits, mut marks) = (0usize, 0usize, 0usize);
    for c in s.chars() {
        if c.is_alphabetic() {
            letters += 1;
        } else if c.is_ascii_digit() {
            digits += 1;
        } else if c != ' ' {
            marks += 1;
        }
    }
    (letters as f32 / chars_per_token() + digits as f32 + marks as f32 * 0.9).ceil() as usize
}

/// Measured on Magibu: 3.5-4.1 chars/token on real Turkish and English PDFs, 2.75 on chatty
/// text. 3.0 stays on the safe side; RESERVE_TOKENS absorbs the rest.
fn chars_per_token() -> f32 {
    static CPT: std::sync::OnceLock<f32> = std::sync::OnceLock::new();
    *CPT.get_or_init(|| std::env::var("CHARS_PER_TOKEN").ok().and_then(|v| v.parse().ok()).filter(|v: &f32| *v > 1.0).unwrap_or(3.0))
}

#[derive(Debug, Clone)]
pub struct Chunk {
    pub page: u16,
    pub text: String,
    pub tokens: usize,
    /// Nearest heading above this chunk, repeated when the chunk is shown without it.
    pub heading: Option<String>,
    pub starts_section: bool,
    pub images: Vec<usize>,
}

const TARGET: usize = 350;

fn heading_line(level: u8, text: &str) -> String {
    format!("{} {}", "#".repeat(level.clamp(1, 3) as usize), text)
}

fn cell(s: &str) -> String {
    s.trim().replace('|', "/")
}

fn table_lines(rows: &[Vec<String>]) -> Vec<String> {
    rows.iter()
        .map(|r| {
            let mut cells: Vec<String> = r.iter().map(|c| cell(c)).collect();
            while cells.last().is_some_and(|c| c.is_empty()) {
                cells.pop();
            }
            cells.join("|")
        })
        .filter(|l| !l.is_empty())
        .collect()
}

/// Sentence pieces (each keeps its end mark and the following space). A dot inside a
/// number or abbreviation like "3.5" or "vb.)" does not end a sentence.
pub fn sentences(text: &str) -> impl Iterator<Item = &str> {
    let mut start = 0;
    let bytes = text.as_bytes();
    let mut i = 0;
    std::iter::from_fn(move || {
        while i < bytes.len() {
            let b = bytes[i];
            i += 1;
            if matches!(b, b'.' | b'!' | b'?') && (i == bytes.len() || bytes[i] == b' ') {
                while i < bytes.len() && bytes[i] == b' ' {
                    i += 1;
                }
                let piece = &text[start..i];
                start = i;
                return Some(piece);
            }
        }
        if start < bytes.len() {
            let piece = &text[start..];
            start = bytes.len();
            return Some(piece);
        }
        None
    })
}

/// Splits long text at sentence ends so a chunk stays near [`TARGET`] tokens.
fn split_sentences(text: &str, max_tokens: usize) -> Vec<String> {
    if estimate_tokens(text) <= max_tokens {
        return vec![text.to_string()];
    }
    let mut out = Vec::new();
    let mut cur = String::new();
    for piece in sentences(text) {
        if !cur.is_empty() && estimate_tokens(&cur) + estimate_tokens(piece) > max_tokens {
            out.push(std::mem::take(&mut cur).trim().to_string());
        }
        cur.push_str(piece);
    }
    if !cur.trim().is_empty() {
        out.push(cur.trim().to_string());
    }
    // A single sentence longer than the target is still split, at a space.
    out.into_iter()
        .flat_map(|s| {
            if estimate_tokens(&s) <= max_tokens * 2 {
                return vec![s];
            }
            let words: Vec<&str> = s.split(' ').collect();
            words.chunks(max_tokens).map(|w| w.join(" ")).collect()
        })
        .collect()
}

pub fn chunk(doc: &Doc) -> Vec<Chunk> {
    let mut chunks: Vec<Chunk> = Vec::new();
    let mut heading: Option<String> = None;
    let mut cur: Option<Chunk> = None;

    let push = |chunks: &mut Vec<Chunk>, cur: &mut Option<Chunk>| {
        if let Some(mut c) = cur.take()
            && !c.text.trim().is_empty()
        {
            c.text = c.text.trim_end().to_string();
            c.tokens = estimate_tokens(&c.text);
            chunks.push(c);
        }
    };

    let captions: Vec<(u16, &str)> = doc.images.iter().filter_map(|i| i.caption.as_deref().map(|c| (i.page, c))).collect();

    for b in &doc.blocks {
        let mut parts: Vec<String> = Vec::new();
        let mut images = Vec::new();
        let mut starts_section = false;
        match &b.kind {
            BlockKind::Heading { level } => {
                push(&mut chunks, &mut cur);
                let line = heading_line(*level, &b.text);
                heading = Some(line.clone());
                parts.push(line);
                starts_section = true;
            }
            BlockKind::Para | BlockKind::Item => {
                let t = if b.kind == BlockKind::Item { normalize_bullet(&b.text) } else { b.text.clone() };
                parts.extend(split_sentences(&t, TARGET));
            }
            BlockKind::Caption => {
                if captions.iter().any(|(p, c)| *p == b.page && *c == b.text) {
                    continue; // shown with its figure
                }
                parts.push(b.text.clone());
            }
            BlockKind::Table { rows } => {
                let lines = table_lines(rows);
                if lines.is_empty() {
                    continue;
                }
                let header = lines[0].clone();
                let mut part = format!("tablo: {header}");
                for l in &lines[1..] {
                    if estimate_tokens(&part) + estimate_tokens(l) > TARGET {
                        parts.push(std::mem::take(&mut part));
                        part = format!("tablo (devam): {header}");
                    }
                    part.push('\n');
                    part.push_str(l);
                }
                parts.push(part);
            }
            BlockKind::Figure { image } => {
                let cap = doc.images[*image].caption.as_deref();
                parts.push(match cap {
                    Some(c) => format!("[görsel {}: {}]", image + 1, c),
                    None => format!("[görsel {}]", image + 1),
                });
                images.push(*image);
            }
        }
        for (k, part) in parts.into_iter().enumerate() {
            let t = estimate_tokens(&part);
            let fits = cur.as_ref().is_some_and(|c| c.page == b.page && estimate_tokens(&c.text) + t <= TARGET);
            if !fits && !(starts_section && k == 0 && cur.is_none()) {
                push(&mut chunks, &mut cur);
            }
            let c = cur.get_or_insert_with(|| Chunk {
                page: b.page,
                text: String::new(),
                tokens: 0,
                heading: if starts_section && k == 0 { None } else { heading.clone() },
                starts_section: starts_section && k == 0,
                images: Vec::new(),
            });
            c.text.push_str(&part);
            c.text.push('\n');
            c.images.extend(images.drain(..));
        }
    }
    push(&mut chunks, &mut cur);
    chunks
}

fn normalize_bullet(t: &str) -> String {
    let mut ch = t.chars();
    match ch.next() {
        Some('•' | '▪' | '●' | '◦' | '‣' | '–' | '*' | '·' | '■' | '□' | '➢' | '✓') => format!("-{}", ch.as_str()),
        _ => t.to_string(),
    }
}

/// "1, 3–5, 9"
pub fn page_ranges(pages: &[u16]) -> String {
    let mut v = pages.to_vec();
    v.sort_unstable();
    v.dedup();
    let mut out = Vec::new();
    let mut i = 0;
    while i < v.len() {
        let mut j = i;
        while j + 1 < v.len() && v[j + 1] == v[j] + 1 {
            j += 1;
        }
        out.push(if j > i { format!("{}–{}", v[i], v[j]) } else { v[i].to_string() });
        i = j + 1;
    }
    out.join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Block, Doc};

    fn doc(blocks: Vec<Block>) -> Doc {
        Doc { title: None, pages: 2, blocks, images: vec![], scanned: vec![], warnings: vec![], unit: crate::model::Unit::Page, source: "PDF".into(), rows: 0 }
    }

    #[test]
    fn encodes_tables_and_headings_compactly() {
        let d = doc(vec![
            Block { page: 1, kind: BlockKind::Heading { level: 2 }, text: "2. Öğrenci Sayıları".into() },
            Block { page: 1, kind: BlockKind::Table { rows: vec![vec!["Bölüm".into(), "2025".into(), "".into()], vec!["Bilgisayar".into(), "1.310".into(), "".into()]] }, text: String::new() },
        ]);
        let c = chunk(&d);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].text, "## 2. Öğrenci Sayıları\ntablo: Bölüm|2025\nBilgisayar|1.310");
        assert!(c[0].starts_section);
    }

    #[test]
    fn long_text_is_split_near_target() {
        let sentence = "Bu cümle belgenin uzun bir paragrafını oluşturan sıradan bir cümledir. ";
        let d = doc(vec![Block { page: 1, kind: BlockKind::Para, text: sentence.repeat(80) }]);
        let c = chunk(&d);
        assert!(c.len() > 3);
        assert!(c.iter().all(|c| c.tokens <= TARGET + 40), "{:?}", c.iter().map(|c| c.tokens).collect::<Vec<_>>());
    }

    #[test]
    fn ranges() {
        assert_eq!(page_ranges(&[9, 1, 3, 4, 5, 3]), "1, 3–5, 9");
    }
}
