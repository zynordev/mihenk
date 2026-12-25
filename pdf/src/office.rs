//! Everything that is not a PDF: Word, PowerPoint, Excel, OpenDocument, CSV, RTF, HTML and plain text.
//! Each format becomes the same [`Doc`] the PDF path produces, so chunking and selection are shared.
//! Runs in the sandboxed child; zip entries are read with a size cap, so a zip bomb only hits its limits.

use crate::clean::normalize;
use crate::extract::ExtractOptions;
use crate::imgopt;
use crate::model::{Block, BlockKind, Doc, DocImage, ImageKind, Unit};
use crate::sheet;
use std::collections::HashMap;
use std::io::{Cursor, Read};

const MAX_ENTRY: u64 = 80 * 1024 * 1024;
const MAX_IMAGES: usize = 12;
/// Text kept per document (characters); the rest is dropped with a warning.
pub const MAX_CHARS: usize = 3_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Pdf,
    Docx,
    Pptx,
    Workbook,
    Odt,
    Odp,
    Csv,
    Rtf,
    Html,
    Text,
}

fn ext(name: &str) -> String {
    name.rsplit_once('.').map_or(String::new(), |(_, e)| e.to_lowercase())
}

/// Decides by content first, by file name only between text formats. `Err` is a user-facing code.
pub fn detect(bytes: &[u8], name: &str) -> Result<Kind, &'static str> {
    if bytes[..bytes.len().min(1024)].windows(5).any(|w| w == b"%PDF-") {
        return Ok(Kind::Pdf);
    }
    if bytes.starts_with(b"PK\x03\x04") {
        let zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "corrupt")?;
        let has = |n: &str| zip.index_for_name(n).is_some();
        if has("word/document.xml") {
            return Ok(Kind::Docx);
        }
        if has("ppt/presentation.xml") {
            return Ok(Kind::Pptx);
        }
        if has("xl/workbook.xml") || has("xl/workbook.bin") {
            return Ok(Kind::Workbook);
        }
        if has("content.xml") {
            return match ext(name).as_str() {
                "ods" => Ok(Kind::Workbook),
                "odp" => Ok(Kind::Odp),
                _ => Ok(Kind::Odt),
            };
        }
        return Err("unsupported");
    }
    if bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]) {
        // Old binary Office, or a password-protected new one.
        let enc: Vec<u8> = "EncryptedPackage".encode_utf16().flat_map(u16::to_le_bytes).collect();
        if bytes.windows(enc.len()).any(|w| w == enc) {
            return Err("encrypted");
        }
        return if ext(name) == "xls" { Ok(Kind::Workbook) } else { Err("old_office") };
    }
    if bytes.starts_with(b"\x89PNG") || bytes.starts_with(&[0xFF, 0xD8, 0xFF]) || bytes.starts_with(b"GIF8") || (bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP")) {
        return Err("image");
    }
    if bytes.starts_with(b"{\\rtf") {
        return Ok(Kind::Rtf);
    }
    let utf16 = bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]);
    let head = &bytes[..bytes.len().min(8192)];
    let odd = head.iter().filter(|b| **b < 9 || (14..32).contains(*b)).count();
    if !utf16 && odd * 100 > head.len() {
        return Err("unsupported");
    }
    Ok(match ext(name).as_str() {
        "csv" | "tsv" => Kind::Csv,
        "html" | "htm" | "xhtml" => Kind::Html,
        _ => Kind::Text,
    })
}

pub fn parse(kind: Kind, bytes: &[u8], name: &str, opts: &ExtractOptions) -> Result<Doc, &'static str> {
    let mut b = Builder::default();
    match kind {
        Kind::Pdf => return Err("engine"),
        Kind::Docx => docx(bytes, opts, &mut b)?,
        Kind::Pptx => pptx(bytes, opts, &mut b)?,
        Kind::Odt | Kind::Odp => odf(bytes, kind == Kind::Odp, &mut b)?,
        Kind::Workbook => sheet::workbook(bytes, name, &mut b)?,
        Kind::Csv => sheet::csv(&decode(bytes), &mut b),
        Kind::Rtf => plain(&rtf(bytes), "txt", &mut b),
        Kind::Html => html(&decode(bytes), &mut b),
        Kind::Text => plain(&decode(bytes), &ext(name), &mut b),
    }
    Ok(b.finish(match kind {
        Kind::Docx | Kind::Odt | Kind::Rtf => "Word belgesi",
        Kind::Pptx | Kind::Odp => "sunum",
        Kind::Workbook => "Excel tablosu",
        Kind::Csv => "CSV tablosu",
        Kind::Html => "web sayfası",
        _ => "metin dosyası",
    }))
}

#[derive(Default)]
pub struct Builder {
    pub blocks: Vec<Block>,
    pub images: Vec<DocImage>,
    pub unit: Unit,
    pub page: u16,
    pub title: Option<String>,
    pub rows: usize,
    chars: usize,
    pub cut: bool,
}

impl Builder {
    pub fn push(&mut self, kind: BlockKind, text: String) {
        let n = text.len() + if let BlockKind::Table { rows } = &kind { rows.iter().flatten().map(String::len).sum() } else { 0 };
        if self.chars + n > MAX_CHARS {
            self.cut = true;
            return;
        }
        self.chars += n;
        self.blocks.push(Block { page: self.page.max(1), kind, text });
    }
    pub fn text(&mut self, kind: BlockKind, raw: &str) {
        let t = normalize(raw);
        if !t.is_empty() {
            self.push(kind, t);
        }
    }
    fn image(&mut self, bytes: &[u8], opts: &ExtractOptions) {
        if self.images.len() >= MAX_IMAGES {
            return;
        }
        // Icons and rules are not worth the model's attention; vector formats are not decodable here.
        let Ok(img) = image::load_from_memory(bytes) else { return };
        if img.width() < 100 || img.height() < 60 {
            return;
        }
        if let Ok(o) = imgopt::optimize(&img, &opts.figure) {
            self.images.push(DocImage { page: self.page.max(1), kind: ImageKind::Figure, caption: None, img: o });
            self.push(BlockKind::Figure { image: self.images.len() - 1 }, String::new());
        }
    }
    fn finish(self, source: &str) -> Doc {
        let title = self.title.or_else(|| self.blocks.iter().take(8).find(|b| matches!(b.kind, BlockKind::Heading { .. })).map(|b| b.text.clone()));
        Doc {
            title,
            pages: self.page.max(1),
            blocks: self.blocks,
            images: self.images,
            scanned: vec![],
            warnings: if self.cut { vec!["Dosya çok uzun; sonu alınmadı.".into()] } else { vec![] },
            unit: self.unit,
            source: source.into(),
            rows: self.rows,
        }
    }
}

// --- text -------------------------------------------------------------------------------------------

/// UTF-8, UTF-16 (with BOM) or, for old Turkish files, Windows-1254.
pub fn decode(bytes: &[u8]) -> String {
    if let Some((enc, skip)) = encoding_rs::Encoding::for_bom(bytes) {
        return enc.decode_without_bom_handling(&bytes[skip..]).0.into_owned();
    }
    match std::str::from_utf8(bytes) {
        Ok(s) => s.to_string(),
        Err(_) => encoding_rs::WINDOWS_1254.decode(bytes).0.into_owned(),
    }
}

/// Prose is split at blank lines; code, logs and data keep their line structure.
fn plain(text: &str, ext: &str, b: &mut Builder) {
    let pretty;
    let text = if ext == "json" && text.lines().count() < 5 {
        pretty = serde_json::from_str::<serde_json::Value>(text).ok().and_then(|v| serde_json::to_string_pretty(&v).ok()).unwrap_or_else(|| text.to_string());
        &pretty
    } else {
        text
    };
    if matches!(ext, "txt" | "md" | "markdown" | "text" | "") {
        let md = ext.starts_with('m');
        let mut para = String::new();
        let flush = |para: &mut String, b: &mut Builder| {
            // Hard-wrapped lines belong together; short ones (addresses, poems, lists) stay apart.
            if !para.trim().is_empty() {
                b.push(BlockKind::Para, para.trim_end().to_string());
            }
            para.clear();
        };
        for line in text.lines() {
            let t = line.trim();
            let level = t.chars().take_while(|c| *c == '#').count();
            if t.is_empty() {
                flush(&mut para, b);
            } else if md && (1..=6).contains(&level) && t[level..].starts_with(' ') {
                flush(&mut para, b);
                b.text(BlockKind::Heading { level: level as u8 }, &t[level..]);
            } else {
                if para.len() + t.len() > 1200 {
                    flush(&mut para, b);
                }
                para.push_str(&normalize(t));
                para.push('\n');
            }
        }
        flush(&mut para, b);
        return;
    }
    let mut part = String::new();
    for line in text.lines() {
        // One endless line (minified code, a data dump) is cut so a chunk stays a chunk.
        for piece in line.trim_end().chars().collect::<Vec<_>>().chunks(800) {
            if part.len() + piece.len() > 900 {
                b.push(BlockKind::Para, std::mem::take(&mut part).trim_end().to_string());
            }
            part.extend(piece.iter().filter(|c| !c.is_control() || **c == '\t'));
        }
        part.push('\n');
    }
    if !part.trim().is_empty() {
        b.push(BlockKind::Para, part.trim_end().to_string());
    }
}

/// Text of an RTF file: control words, skipped groups, `\'hh` (Windows-1254) and `\uN`.
fn rtf(bytes: &[u8]) -> String {
    const SKIP: [&str; 12] = ["fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "header", "footer", "generator", "listtable", "listoverridetable", "themedata"];
    let mut out = String::new();
    let mut stack: Vec<(bool, usize)> = Vec::new();
    let (mut skip, mut uc) = (false, 1usize);
    let mut pending = 0usize;
    let mut i = 0;
    let emit = |c: char, skip: bool, out: &mut String| {
        if !skip {
            out.push(c);
        }
    };
    while i < bytes.len() {
        match bytes[i] {
            b'{' => stack.push((skip, uc)),
            b'}' => (skip, uc) = stack.pop().unwrap_or((false, 1)),
            b'\\' => {
                i += 1;
                let Some(&c) = bytes.get(i) else { break };
                if c == b'\'' {
                    let hex = bytes.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok());
                    i += 2;
                    if pending > 0 {
                        pending -= 1;
                    } else if let Some(h) = hex {
                        emit(encoding_rs::WINDOWS_1254.decode(&[h]).0.chars().next().unwrap_or(' '), skip, &mut out);
                    }
                } else if c.is_ascii_alphabetic() {
                    let s = i;
                    while bytes.get(i).is_some_and(u8::is_ascii_alphabetic) {
                        i += 1;
                    }
                    let word = std::str::from_utf8(&bytes[s..i]).unwrap_or("");
                    let n = i;
                    if bytes.get(i) == Some(&b'-') {
                        i += 1;
                    }
                    while bytes.get(i).is_some_and(u8::is_ascii_digit) {
                        i += 1;
                    }
                    let num: Option<i64> = std::str::from_utf8(&bytes[n..i]).ok().and_then(|x| x.parse().ok());
                    match word {
                        "par" | "line" | "sect" | "page" => emit('\n', skip, &mut out),
                        "row" => emit('\n', skip, &mut out),
                        "cell" => emit('|', skip, &mut out),
                        "tab" => emit(' ', skip, &mut out),
                        "uc" => uc = num.unwrap_or(1).max(0) as usize,
                        "u" => {
                            let v = num.unwrap_or(32);
                            emit(char::from_u32(if v < 0 { v + 65536 } else { v } as u32).unwrap_or(' '), skip, &mut out);
                            pending = uc;
                        }
                        w if SKIP.contains(&w) => skip = true,
                        _ => {}
                    }
                    if bytes.get(i) != Some(&b' ') {
                        continue;
                    }
                } else if c == b'*' {
                    skip = true;
                } else if c == b'~' {
                    emit(' ', skip, &mut out);
                } else if matches!(c, b'\\' | b'{' | b'}') {
                    emit(c as char, skip, &mut out);
                }
            }
            b'\r' | b'\n' => {}
            c => {
                if pending > 0 {
                    pending -= 1;
                } else {
                    emit(c as char, skip, &mut out);
                }
            }
        }
        i += 1;
    }
    out.replace('\n', "\n\n")
}

// --- XML --------------------------------------------------------------------------------------------

enum Ev<'a> {
    /// name without prefix, raw attributes, self-closing
    Open(&'a str, &'a str, bool),
    Close(&'a str),
    Text(String),
}

/// Minimal pull scanner: enough for the machine-written XML in Office files and tolerant enough for HTML.
struct Xml<'a> {
    s: &'a str,
    i: usize,
}

fn local(name: &str) -> &str {
    name.rsplit_once(':').map_or(name, |(_, n)| n)
}

impl<'a> Iterator for Xml<'a> {
    type Item = Ev<'a>;
    fn next(&mut self) -> Option<Ev<'a>> {
        loop {
            let rest = self.s.get(self.i..).filter(|r| !r.is_empty())?;
            if !rest.starts_with('<') {
                let n = rest.find('<').unwrap_or(rest.len());
                self.i += n;
                return Some(Ev::Text(unescape(&rest[..n])));
            }
            if let Some(r) = rest.strip_prefix("<![CDATA[") {
                let n = r.find("]]>").unwrap_or(r.len());
                self.i += 9 + n + 3;
                return Some(Ev::Text(r[..n].to_string()));
            }
            let skip = if rest.starts_with("<!--") { Some("-->") } else if rest.starts_with("<?") { Some("?>") } else if rest.starts_with("<!") { Some(">") } else { None };
            if let Some(end) = skip {
                self.i += rest.find(end).map_or(rest.len(), |n| n + end.len());
                continue;
            }
            // The tag ends at the first '>' outside quotes.
            let mut q = None;
            let mut end = rest.len();
            for (k, c) in rest.bytes().enumerate() {
                match (q, c) {
                    (None, b'"' | b'\'') => q = Some(c),
                    (Some(x), c) if x == c => q = None,
                    (None, b'>') => {
                        end = k;
                        break;
                    }
                    _ => {}
                }
            }
            self.i += (end + 1).min(rest.len());
            let tag = &rest[1..end.max(1)];
            if let Some(n) = tag.strip_prefix('/') {
                return Some(Ev::Close(local(n.trim())));
            }
            let own = tag.ends_with('/');
            let tag = tag.trim_end_matches('/');
            let n = tag.find(char::is_whitespace).unwrap_or(tag.len());
            return Some(Ev::Open(local(&tag[..n]), &tag[n..], own));
        }
    }
}

/// Attribute value by local name.
fn attr(attrs: &str, name: &str) -> Option<String> {
    let mut rest = attrs;
    while let Some(eq) = rest.find('=') {
        let key = rest[..eq].trim().rsplit(char::is_whitespace).next().unwrap_or("");
        let v = rest[eq + 1..].trim_start();
        let q = v.chars().next().filter(|c| matches!(c, '"' | '\''))?;
        let end = v[1..].find(q)? + 1;
        if local(key) == name {
            return Some(unescape(&v[1..end]));
        }
        rest = &v[end + 1..];
    }
    None
}

fn unescape(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(a) = rest.find('&') {
        out.push_str(&rest[..a]);
        rest = &rest[a..];
        let Some(e) = rest.bytes().take(12).position(|c| c == b';') else {
            out.push('&');
            rest = &rest[1..];
            continue;
        };
        let name = &rest[1..e];
        let c = match name {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            "ndash" => Some('–'),
            "mdash" => Some('—'),
            "hellip" => Some('…'),
            "rsquo" => Some('’'),
            "lsquo" => Some('‘'),
            "ldquo" => Some('“'),
            "rdquo" => Some('”'),
            "bull" => Some('•'),
            "euro" => Some('€'),
            "copy" => Some('©'),
            "ccedil" => Some('ç'),
            "Ccedil" => Some('Ç'),
            "ouml" => Some('ö'),
            "Ouml" => Some('Ö'),
            "uuml" => Some('ü'),
            "Uuml" => Some('Ü'),
            _ => name.strip_prefix('#').and_then(|n| n.strip_prefix(['x', 'X']).map_or_else(|| n.parse().ok(), |h| u32::from_str_radix(h, 16).ok())).and_then(char::from_u32),
        };
        match c {
            Some(c) => out.push(c),
            None => out.push_str(&rest[..=e]),
        }
        rest = &rest[e + 1..];
    }
    out.push_str(rest);
    out
}

struct Pack<'a>(zip::ZipArchive<Cursor<&'a [u8]>>);

impl<'a> Pack<'a> {
    fn open(bytes: &'a [u8]) -> Result<Self, &'static str> {
        zip::ZipArchive::new(Cursor::new(bytes)).map(Pack).map_err(|_| "corrupt")
    }
    fn raw(&mut self, name: &str) -> Option<Vec<u8>> {
        let mut v = Vec::new();
        let f = self.0.by_name(name.trim_start_matches('/')).ok()?;
        f.take(MAX_ENTRY).read_to_end(&mut v).ok()?;
        Some(v)
    }
    fn xml(&mut self, name: &str) -> Option<String> {
        self.raw(name).map(|v| decode(&v))
    }
    /// Relationship id -> full entry name, for the part `dir/file`.
    fn rels(&mut self, dir: &str, file: &str) -> HashMap<String, (String, String)> {
        let Some(x) = self.xml(&format!("{dir}/_rels/{file}.rels")) else { return HashMap::new() };
        Xml { s: &x, i: 0 }
            .filter_map(|e| match e {
                Ev::Open("Relationship", a, _) => {
                    let target = attr(a, "Target")?;
                    let mut path: Vec<&str> = if target.starts_with('/') { vec![] } else { dir.split('/').collect() };
                    for p in target.split('/').filter(|p| !p.is_empty()) {
                        if p == ".." { path.pop(); } else { path.push(p) }
                    }
                    Some((attr(a, "Id")?, (path.join("/"), attr(a, "Type").unwrap_or_default())))
                }
                _ => None,
            })
            .collect()
    }
}

// --- Word -------------------------------------------------------------------------------------------

/// Style id -> heading level, from the outline level or the style's name (also through its base style).
fn heading_styles(xml: &str) -> HashMap<String, u8> {
    let mut own: HashMap<String, u8> = HashMap::new();
    let mut base: HashMap<String, String> = HashMap::new();
    let mut id = String::new();
    for e in (Xml { s: xml, i: 0 }) {
        let Ev::Open(n, a, _) = e else { continue };
        match n {
            "style" => id = attr(a, "styleId").unwrap_or_default(),
            "basedOn" => {
                base.insert(id.clone(), attr(a, "val").unwrap_or_default());
            }
            "outlineLvl" => {
                if let Some(l) = attr(a, "val").and_then(|v| v.parse::<u8>().ok()).filter(|l| *l < 9) {
                    own.insert(id.clone(), l + 1);
                }
            }
            "name" => {
                let v = attr(a, "val").unwrap_or_default().to_lowercase();
                if v == "title" {
                    own.insert(id.clone(), 1);
                } else if let Some(l) = v.strip_prefix("heading ").and_then(|l| l.parse().ok()) {
                    own.entry(id.clone()).or_insert(l);
                }
            }
            _ => {}
        }
    }
    let mut all = own.clone();
    for (s, first) in &base {
        let mut b = first;
        for _ in 0..8 {
            if let Some(l) = own.get(b) {
                all.entry(s.clone()).or_insert(*l);
                break;
            }
            match base.get(b) {
                Some(n) => b = n,
                None => break,
            }
        }
    }
    all
}

fn docx(bytes: &[u8], opts: &ExtractOptions, b: &mut Builder) -> Result<(), &'static str> {
    let mut z = Pack::open(bytes)?;
    let body = z.xml("word/document.xml").ok_or("corrupt")?;
    let styles = z.xml("word/styles.xml").map(|x| heading_styles(&x)).unwrap_or_default();
    let rels = z.rels("word", "document.xml");
    word_body(&body, &styles, &rels, &mut z, opts, b);
    if let Some(notes) = z.xml("word/footnotes.xml") {
        let mut n = Builder::default();
        word_body(&notes, &styles, &HashMap::new(), &mut z, opts, &mut n);
        if !n.blocks.is_empty() {
            b.push(BlockKind::Heading { level: 2 }, "Dipnotlar".into());
            b.blocks.append(&mut n.blocks);
        }
    }
    Ok(())
}

fn word_body(xml: &str, styles: &HashMap<String, u8>, rels: &HashMap<String, (String, String)>, z: &mut Pack, opts: &ExtractOptions, b: &mut Builder) {
    let mut text = String::new();
    let (mut level, mut item, mut in_t) = (None::<u8>, false, false);
    // A short paragraph set entirely in bold is a heading people made by hand.
    let (mut run_bold, mut bold, mut light) = (false, 0usize, 0usize);
    let mut skip = 0usize;
    let mut tables: Vec<Vec<Vec<String>>> = Vec::new();
    let mut pics: Vec<String> = Vec::new();
    for e in (Xml { s: xml, i: 0 }) {
        if skip > 0 {
            match e {
                Ev::Open("Fallback" | "del", _, false) => skip += 1,
                Ev::Close("Fallback" | "del") => skip -= 1,
                _ => {}
            }
            continue;
        }
        match e {
            // Alternate (duplicate) text boxes, and text deleted under tracked changes.
            Ev::Open("Fallback" | "del", _, false) => skip = 1,
            Ev::Open("tbl", _, false) => tables.push(vec![]),
            Ev::Open("tr", _, false) => {
                if let Some(t) = tables.last_mut() {
                    t.push(vec![]);
                }
            }
            Ev::Open("tc", _, false) => {
                if let Some(r) = tables.last_mut().and_then(|t| t.last_mut()) {
                    r.push(String::new());
                }
            }
            Ev::Open("p", _, own) => {
                (level, item, bold, light) = (None, false, 0, 0);
                if own {
                    continue;
                }
            }
            Ev::Open("pStyle", a, _) => level = attr(a, "val").and_then(|v| styles.get(&v).copied()),
            Ev::Open("numPr", ..) => item = true,
            Ev::Open("r", ..) => run_bold = false,
            Ev::Open("b", a, _) => run_bold = !matches!(attr(a, "val").as_deref(), Some("0" | "false")),
            Ev::Open("t", _, own) => in_t = !own,
            Ev::Close("t") => in_t = false,
            Ev::Open("tab" | "br" | "cr", ..) => text.push(' '),
            Ev::Open("noBreakHyphen", ..) => text.push('-'),
            Ev::Open("blip", a, _) => pics.extend(attr(a, "embed")),
            Ev::Text(t) if in_t => {
                let n = t.trim().chars().count();
                if run_bold { bold += n } else { light += n }
                text.push_str(&t);
            }
            Ev::Close("p") => {
                let t = normalize(&std::mem::take(&mut text));
                if let Some(cell) = tables.last_mut().and_then(|t| t.last_mut()).and_then(|r| r.last_mut()) {
                    if !t.is_empty() {
                        if !cell.is_empty() {
                            cell.push(' ');
                        }
                        cell.push_str(&t);
                    }
                } else if !t.is_empty() {
                    let n = t.chars().count();
                    if let Some(l) = level.filter(|_| n < 200) {
                        b.push(BlockKind::Heading { level: l }, t);
                    } else if item {
                        b.push(BlockKind::Item, format!("- {t}"));
                    } else if light == 0 && bold > 2 && n < 80 && !t.ends_with(['.', ',', ';', ':']) {
                        b.push(BlockKind::Heading { level: 3 }, t);
                    } else {
                        b.push(BlockKind::Para, t);
                    }
                }
                for id in pics.drain(..) {
                    if let Some(img) = rels.get(&id).and_then(|(p, _)| z.raw(p)) {
                        b.image(&img, opts);
                    }
                }
            }
            Ev::Close("tbl") => {
                if let Some(rows) = tables.pop() {
                    match tables.last_mut().and_then(|t| t.last_mut()).and_then(|r| r.last_mut()) {
                        // A table inside a cell is read as that cell's text.
                        Some(cell) => cell.push_str(&rows.into_iter().map(|r| r.join(" ")).collect::<Vec<_>>().join(" / ")),
                        None => b.push(BlockKind::Table { rows }, String::new()),
                    }
                }
            }
            _ => {}
        }
    }
}

// --- PowerPoint -------------------------------------------------------------------------------------

fn pptx(bytes: &[u8], opts: &ExtractOptions, b: &mut Builder) -> Result<(), &'static str> {
    let mut z = Pack::open(bytes)?;
    b.unit = Unit::Slide;
    let main = z.xml("ppt/presentation.xml").ok_or("corrupt")?;
    let rels = z.rels("ppt", "presentation.xml");
    let slides: Vec<String> = Xml { s: &main, i: 0 }
        .filter_map(|e| match e {
            // `r:id`, not the numeric `id` next to it.
            Ev::Open("sldId", a, _) => a.split_once("r:id=").and_then(|(_, r)| r.get(1..)).and_then(|r| r.split(['"', '\'']).next()).and_then(|id| rels.get(id)).map(|(p, _)| p.clone()),
            _ => None,
        })
        .take(500)
        .collect();
    for (i, path) in slides.iter().enumerate() {
        b.page = i as u16 + 1;
        let Some(xml) = z.xml(path) else { continue };
        let (dir, file) = path.rsplit_once('/').unwrap_or(("ppt/slides", path));
        let rels = z.rels(dir, file);
        slide(&xml, false, b);
        let pics: Vec<String> = Xml { s: &xml, i: 0 }.filter_map(|e| if let Ev::Open("blip", a, _) = e { attr(a, "embed") } else { None }).collect();
        for id in pics {
            if let Some(img) = rels.get(&id).and_then(|(p, _)| z.raw(p)) {
                b.image(&img, opts);
            }
        }
        if let Some(notes) = rels.values().find(|(_, t)| t.ends_with("/notesSlide")).and_then(|(p, _)| z.xml(p)) {
            slide(&notes, true, b);
        }
    }
    Ok(())
}

fn slide(xml: &str, notes: bool, b: &mut Builder) {
    let (mut text, mut in_t, mut title, mut skip) = (String::new(), false, false, false);
    let mut table: Option<Vec<Vec<String>>> = None;
    for e in (Xml { s: xml, i: 0 }) {
        match e {
            Ev::Open("sp", ..) => (title, skip) = (false, false),
            Ev::Open("ph", a, _) => {
                let t = attr(a, "type").unwrap_or_default();
                title = matches!(t.as_str(), "title" | "ctrTitle");
                skip = matches!(t.as_str(), "sldNum" | "dt" | "ftr" | "hdr" | "sldImg");
            }
            Ev::Open("tbl", ..) => table = Some(vec![]),
            Ev::Open("tr", ..) => {
                if let Some(t) = &mut table {
                    t.push(vec![]);
                }
            }
            Ev::Open("t", _, own) => in_t = !own,
            Ev::Close("t") => in_t = false,
            Ev::Open("br", ..) => text.push(' '),
            Ev::Text(t) if in_t => text.push_str(&t),
            Ev::Close("p") => {
                if table.is_some() {
                    text.push(' ');
                    continue;
                }
                let t = std::mem::take(&mut text);
                if skip {
                    continue;
                }
                if notes {
                    if !t.trim().is_empty() {
                        b.text(BlockKind::Para, &format!("Konuşmacı notu: {t}"));
                    }
                } else {
                    b.text(if title { BlockKind::Heading { level: 2 } } else { BlockKind::Para }, &t);
                }
            }
            Ev::Close("tc") => {
                let t = normalize(&std::mem::take(&mut text));
                if let Some(r) = table.as_mut().and_then(|t| t.last_mut()) {
                    r.push(t);
                }
            }
            Ev::Close("tbl") => {
                if let Some(rows) = table.take() {
                    b.push(BlockKind::Table { rows }, String::new());
                }
            }
            _ => {}
        }
    }
}

// --- OpenDocument -----------------------------------------------------------------------------------

fn odf(bytes: &[u8], slides: bool, b: &mut Builder) -> Result<(), &'static str> {
    let mut z = Pack::open(bytes)?;
    let xml = z.xml("content.xml").ok_or("corrupt")?;
    if slides {
        b.unit = Unit::Slide;
    }
    let (mut text, mut depth, mut list, mut level) = (String::new(), 0usize, 0usize, 1u8);
    let mut table: Option<Vec<Vec<String>>> = None;
    for e in (Xml { s: &xml, i: 0 }) {
        match e {
            Ev::Open("page", _, false) if slides => b.page += 1,
            Ev::Open("p" | "h", a, false) => {
                depth += 1;
                level = attr(a, "outline-level").and_then(|v| v.parse().ok()).unwrap_or(1);
            }
            Ev::Open("list-item", _, false) => list += 1,
            Ev::Close("list-item") => list = list.saturating_sub(1),
            Ev::Open("s" | "tab" | "line-break", ..) => text.push(' '),
            Ev::Text(t) if depth > 0 => text.push_str(&t),
            Ev::Open("table", _, false) => table = Some(vec![]),
            Ev::Open("table-row", ..) => {
                if let Some(t) = &mut table {
                    t.push(vec![]);
                }
            }
            Ev::Close(n @ ("p" | "h")) => {
                depth = depth.saturating_sub(1);
                if table.is_some() {
                    text.push(' ');
                    continue;
                }
                let t = std::mem::take(&mut text);
                if n == "h" {
                    b.text(BlockKind::Heading { level }, &t);
                } else if list > 0 && !t.trim().is_empty() {
                    b.text(BlockKind::Item, &format!("- {}", t.trim()));
                } else {
                    b.text(BlockKind::Para, &t);
                }
            }
            Ev::Close("table-cell") => {
                let t = normalize(&std::mem::take(&mut text));
                if let Some(r) = table.as_mut().and_then(|t| t.last_mut()) {
                    r.push(t);
                }
            }
            Ev::Close("table") => {
                if let Some(rows) = table.take() {
                    b.push(BlockKind::Table { rows }, String::new());
                }
            }
            _ => {}
        }
    }
    Ok(())
}

// --- HTML -------------------------------------------------------------------------------------------

fn html(s: &str, b: &mut Builder) {
    // Scripts and styles may hold '<'; cut them before scanning.
    let mut clean = String::with_capacity(s.len());
    let mut rest = s;
    'cut: while !rest.is_empty() {
        let low = rest.to_ascii_lowercase();
        let next = ["<script", "<style", "<noscript", "<svg"].iter().filter_map(|t| low.find(t).map(|i| (i, &t[1..]))).min();
        let Some((i, tag)) = next else { break 'cut };
        clean.push_str(&rest[..i]);
        rest = low[i..].find(&format!("</{tag}")).map_or("", |e| &rest[i + e..]);
        rest = rest.find('>').map_or("", |e| &rest[e + 1..]);
    }
    clean.push_str(rest);
    let mut text = String::new();
    let (mut kind, mut head) = (BlockKind::Para, false);
    let mut table: Option<Vec<Vec<String>>> = None;
    // Closing tags of cells are optional in HTML: a cell ends where the next one, a row or the table does.
    let mut cell = false;
    fn end_cell(cell: &mut bool, text: &mut String, table: &mut Option<Vec<Vec<String>>>) {
        let t = normalize(&std::mem::take(text));
        if std::mem::take(cell)
            && let Some(r) = table.as_mut().and_then(|t| t.last_mut())
        {
            r.push(t);
        }
    }
    for e in (Xml { s: &clean, i: 0 }) {
        match e {
            Ev::Open(n, ..) => {
                let n = n.to_ascii_lowercase();
                match n.as_str() {
                    "head" => head = true,
                    "title" => text.clear(),
                    "table" => {
                        b.text(kind.clone(), &std::mem::take(&mut text));
                        kind = BlockKind::Para;
                        table = Some(vec![]);
                    }
                    "tr" => {
                        end_cell(&mut cell, &mut text, &mut table);
                        if let Some(t) = &mut table {
                            t.push(vec![]);
                        }
                    }
                    "td" | "th" => {
                        end_cell(&mut cell, &mut text, &mut table);
                        cell = true;
                    }
                    "br" => text.push(if table.is_some() { ' ' } else { '\n' }),
                    "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "div" | "li" | "section" | "article" | "blockquote" | "pre" if table.is_none() => {
                        b.text(kind.clone(), &std::mem::take(&mut text));
                        kind = match n.as_bytes() {
                            [b'h', d @ b'1'..=b'6'] => BlockKind::Heading { level: d - b'0' },
                            b"li" => {
                                text.push_str("- ");
                                BlockKind::Item
                            }
                            _ => BlockKind::Para,
                        };
                    }
                    _ => {}
                }
            }
            Ev::Text(t) => text.push_str(&t),
            Ev::Close(n) => {
                let n = n.to_ascii_lowercase();
                match n.as_str() {
                    "title" => b.title = Some(normalize(&std::mem::take(&mut text))).filter(|t| !t.is_empty()),
                    "head" => {
                        head = false;
                        text.clear();
                    }
                    "td" | "th" => end_cell(&mut cell, &mut text, &mut table),
                    "table" => {
                        end_cell(&mut cell, &mut text, &mut table);
                        if let Some(rows) = table.take() {
                            b.push(BlockKind::Table { rows }, String::new());
                        }
                        text.clear();
                    }
                    "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "div" | "li" | "section" | "article" | "blockquote" | "pre" if table.is_none() && !head => {
                        b.text(kind.clone(), &std::mem::take(&mut text));
                        kind = BlockKind::Para;
                    }
                    _ => {}
                }
            }
        }
    }
    b.text(kind, &text);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(b: &Builder) -> Vec<String> {
        b.blocks.iter().map(|x| match &x.kind { BlockKind::Heading { level } => format!("#{level} {}", x.text), BlockKind::Table { rows } => format!("T{rows:?}"), _ => x.text.clone() }).collect()
    }

    #[test]
    fn word_paragraphs_headings_tables() {
        let x = r#"<w:body><w:p><w:pPr><w:pStyle w:val="B1"/></w:pPr><w:r><w:t>Giriş &amp; amaç</w:t></w:r></w:p>
        <w:p><w:r><w:t xml:space="preserve">Kira </w:t></w:r><w:del><w:r><w:delText>5</w:delText></w:r></w:del><w:r><w:t>20.000 TL</w:t></w:r></w:p>
        <w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>madde</w:t></w:r></w:p><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Elle başlık</w:t></w:r></w:p>
        <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Ay</w:t></w:r></w:p></w:tc><w:tc><w:p/></w:tc></w:tr></w:tbl></w:body>"#;
        let mut b = Builder::default();
        let bytes: &[u8] = b"PK\x05\x06\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0";
        let mut z = Pack::open(bytes).unwrap();
        let o = crate::config::Config::from_env().extract_options();
        word_body(x, &HashMap::from([("B1".into(), 1)]), &HashMap::new(), &mut z, &o, &mut b);
        assert_eq!(texts(&b), ["#1 Giriş & amaç", "Kira 20.000 TL", "- madde", "#3 Elle başlık", "T[[\"Ay\", \"\"]]"]);
    }

    #[test]
    fn localized_heading_styles() {
        let s = heading_styles(r#"<w:style w:styleId="Balk1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="Ozel"><w:basedOn w:val="Balk1"/></w:style>"#);
        assert_eq!((s.get("Balk1"), s.get("Ozel")), (Some(&1), Some(&1)));
    }

    #[test]
    fn rtf_turkish() {
        assert_eq!(rtf(br"{\rtf1\ansi\ansicpg1254{\fonttbl{\f0 Arial;}}\f0 T\'fcrk\u231?e {\b kal\'fdn}\par son}"), "Türkçe kalın\n\nson");
    }

    #[test]
    fn old_turkish_encoding() {
        assert_eq!(decode(&[0xFE, 0x65, 0x6B, 0x65, 0x72, 0x20, 0xFD, 0xF0]), "şeker ığ");
    }

    #[test]
    fn html_blocks() {
        let mut b = Builder::default();
        html("<html><head><title>Baş</title><style>p{a>b}</style></head><body><h2>Bir</h2><p>Metin &uuml;<script>if(a<b){}</script></p><ul><li>x</ul><table><tr><th>A<td>1</table></body>", &mut b);
        assert_eq!(b.title.as_deref(), Some("Baş"));
        assert_eq!(texts(&b), ["#2 Bir", "Metin ü", "- x", "T[[\"A\", \"1\"]]"]);
    }

    #[test]
    fn detects_by_content() {
        assert_eq!(detect(b"%PDF-1.7", "a.docx"), Ok(Kind::Pdf));
        assert_eq!(detect("a;b\n1;2".as_bytes(), "x.CSV"), Ok(Kind::Csv));
        assert_eq!(detect(b"\x89PNG\r\n", "a.txt"), Err("image"));
        assert_eq!(detect(&[0u8; 100], "a.txt"), Err("unsupported"));
        assert_eq!(detect("fn main() {}".as_bytes(), "a.rs"), Ok(Kind::Text));
    }
}
