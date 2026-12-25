//! Layout analysis: glyphs -> lines -> (columns, running headers, headings, tables, paragraphs).
//!
//! Pure geometry over [`RawPage`]s, so it is unit-tested without pdfium. The heuristics are
//! conservative: when unsure, text stays a paragraph (no information is dropped), and only
//! content repeated on many pages (running headers, page numbers, logos) is removed.

use crate::clean::{exact_key, is_page_number, join_lines, normalize, repeat_key};
use crate::model::{Block, BlockKind, Doc, DocImage, ImageKind, RawChar, RawPage};
use std::collections::HashMap;

/// A horizontal run of glyphs separated from its neighbours by a wide gap (a table cell or a column).
#[derive(Debug, Clone)]
struct Segment {
    x0: f32,
    x1: f32,
    text: String,
}

#[derive(Debug, Clone)]
struct Line {
    y0: f32,
    y1: f32,
    size: f32,
    bold: f32,
    segs: Vec<Segment>,
}

impl Line {
    fn x0(&self) -> f32 {
        self.segs.first().map_or(0.0, |s| s.x0)
    }
    fn x1(&self) -> f32 {
        self.segs.last().map_or(0.0, |s| s.x1)
    }
    fn text(&self) -> String {
        let mut t = String::new();
        for s in &self.segs {
            if !t.is_empty() {
                t.push(' ');
            }
            t.push_str(&s.text);
        }
        t
    }
}

/// Groups glyphs into lines by baseline, then splits each line at wide gaps.
fn build_lines(chars: &[RawChar]) -> Vec<Line> {
    let mut glyphs: Vec<&RawChar> = chars.iter().filter(|c| c.x1 > c.x0 || c.c == ' ').collect();
    // Top to bottom (PDF y grows upward), then left to right.
    glyphs.sort_by(|a, b| b.yc().total_cmp(&a.yc()).then(a.x0.total_cmp(&b.x0)));

    let mut rows: Vec<Vec<&RawChar>> = Vec::new();
    let mut row_y = f32::NAN;
    let mut row_size = 0.0f32;
    for g in glyphs {
        let tol = 0.45 * g.size.max(row_size).max(1.0);
        if rows.is_empty() || (g.yc() - row_y).abs() > tol {
            rows.push(vec![g]);
            row_y = g.yc();
            row_size = g.size;
        } else {
            rows.last_mut().unwrap().push(g);
            row_size = row_size.max(g.size);
        }
    }

    let mut lines = Vec::with_capacity(rows.len());
    for mut row in rows {
        row.sort_by(|a, b| a.x0.total_cmp(&b.x0));
        let size = median(row.iter().filter(|g| g.c != ' ').map(|g| g.size)).max(1.0);
        let mut segs: Vec<Segment> = Vec::new();
        let mut cur = String::new();
        let (mut sx0, mut last_x1) = (f32::NAN, f32::NAN);
        let (mut bold, mut n) = (0usize, 0usize);
        let (mut y0, mut y1) = (f32::MAX, f32::MIN);
        for g in &row {
            if g.c == ' ' {
                if !cur.is_empty() && !cur.ends_with(' ') {
                    cur.push(' ');
                }
                continue;
            }
            let gap = if last_x1.is_nan() { 0.0 } else { g.x0 - last_x1 };
            if !cur.is_empty() && gap > 1.6 * size {
                segs.push(Segment { x0: sx0, x1: last_x1, text: cur.trim_end().to_string() });
                cur.clear();
            } else if !cur.is_empty() && gap > 0.22 * size && !cur.ends_with(' ') {
                cur.push(' ');
            }
            if cur.is_empty() {
                sx0 = g.x0;
            }
            cur.push(g.c);
            last_x1 = g.x1;
            n += 1;
            bold += g.bold as usize;
            y0 = y0.min(g.y0);
            y1 = y1.max(g.y1);
        }
        if !cur.trim().is_empty() {
            segs.push(Segment { x0: sx0, x1: last_x1, text: cur.trim_end().to_string() });
        }
        segs.iter_mut().for_each(|s| s.text = normalize(&s.text));
        segs.retain(|s| !s.text.is_empty());
        if segs.is_empty() {
            continue;
        }
        lines.push(Line { y0, y1, size, bold: bold as f32 / n.max(1) as f32, segs });
    }
    lines
}

/// Reorders a two-column page: full-width lines act as separators, and between two of them
/// the left column is read before the right one.
fn reorder_columns(lines: Vec<Line>, page_w: f32) -> Vec<Line> {
    let two: Vec<f32> = lines
        .iter()
        .filter(|l| l.segs.len() == 2)
        .map(|l| (l.segs[0].x1 + l.segs[1].x0) * 0.5)
        .filter(|x| *x > page_w * 0.35 && *x < page_w * 0.65)
        .collect();
    if two.len() < 8 || (two.len() as f32) < lines.len() as f32 * 0.4 {
        return lines;
    }
    let split = median(two.into_iter());
    let mut out = Vec::with_capacity(lines.len());
    let (mut left, mut right): (Vec<Line>, Vec<Line>) = (Vec::new(), Vec::new());
    for l in lines {
        let crosses = l.segs.iter().any(|s| s.x0 < split && s.x1 > split);
        if crosses {
            out.append(&mut left);
            out.append(&mut right);
            out.push(l);
            continue;
        }
        let (a, b): (Vec<Segment>, Vec<Segment>) = l.segs.iter().cloned().partition(|s| s.x1 <= split);
        if !a.is_empty() {
            left.push(Line { segs: a, ..l.clone() });
        }
        if !b.is_empty() {
            right.push(Line { segs: b, ..l });
        }
    }
    out.append(&mut left);
    out.append(&mut right);
    out
}

fn median(it: impl Iterator<Item = f32>) -> f32 {
    let mut v: Vec<f32> = it.filter(|x| x.is_finite()).collect();
    if v.is_empty() {
        return 0.0;
    }
    v.sort_by(f32::total_cmp);
    v[v.len() / 2]
}

const CAPTION_WORDS: [&str; 10] = ["şekil", "sekil", "figure", "fig.", "grafik", "resim", "görsel", "tablo", "table", "çizelge"];

fn is_caption(t: &str) -> bool {
    let lower = t.to_lowercase();
    CAPTION_WORDS.iter().any(|w| {
        lower.strip_prefix(w).is_some_and(|rest| {
            let rest = rest.trim_start();
            rest.chars().next().is_some_and(|c| c.is_ascii_digit())
        })
    })
}

fn is_list_item(t: &str) -> bool {
    let mut ch = t.chars();
    match ch.next() {
        Some('•' | '▪' | '●' | '◦' | '‣' | '–' | '-' | '*' | '·' | '■' | '□' | '➢' | '✓') => ch.next() == Some(' '),
        // "1) ...", "2. ...", "a) ...", "ç) ...": a 1-2 character marker, ')' or '.', a space, then text.
        Some(c) if c.is_ascii_digit() || c.is_lowercase() => {
            let marker: Vec<char> = t.chars().take_while(|c| c.is_ascii_digit() || c.is_lowercase()).take(3).collect();
            let digits = marker.iter().all(|c| c.is_ascii_digit());
            let mut rest = t.chars().skip(marker.len());
            (1..=2).contains(&marker.len())
                && (digits || marker.len() == 1 || marker.iter().all(|c| matches!(c, 'i' | 'v' | 'x')))
                && matches!(rest.next(), Some(')' | '.'))
                && rest.next() == Some(' ')
                && rest.count() >= 2
        }
        _ => false,
    }
}

/// Numbered heading like "2.", "3.1", "4.2.1 Başlık" -> nesting depth.
fn numbered_depth(t: &str) -> Option<u8> {
    let head = t.split_whitespace().next()?;
    let core = head.trim_end_matches('.');
    if core.is_empty() || !core.split('.').all(|p| !p.is_empty() && p.len() <= 2 && p.chars().all(|c| c.is_ascii_digit())) {
        return None;
    }
    let rest = t[head.len()..].trim_start();
    if !rest.chars().next().is_some_and(|c| c.is_uppercase()) {
        return None;
    }
    Some(core.split('.').count().min(3) as u8)
}

/// Detects table runs: >= 3 consecutive lines with >= 2 cells whose columns line up.
fn find_tables(lines: &[Line]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        if lines[i].segs.len() < 2 {
            i += 1;
            continue;
        }
        let mut j = i;
        while j < lines.len() && lines[j].segs.len() >= 2 {
            j += 1;
        }
        if j - i >= 3 && columns_align(&lines[i..j]) {
            out.push((i, j));
        }
        i = j.max(i + 1);
    }
    out
}

fn columns_align(rows: &[Line]) -> bool {
    let widest = rows.iter().max_by_key(|l| l.segs.len()).unwrap();
    let anchors: Vec<f32> = widest.segs.iter().map(|s| s.x0).collect();
    let tol = widest.size * 2.5;
    let mut hit = 0usize;
    let mut total = 0usize;
    for l in rows {
        for s in &l.segs {
            total += 1;
            if anchors.iter().any(|a| (s.x0 - a).abs() < tol) || widest.segs.iter().any(|w| (s.x1 - w.x1).abs() < tol) {
                hit += 1;
            }
        }
    }
    hit as f32 >= total as f32 * 0.7
}

fn table_rows(rows: &[Line]) -> Vec<Vec<String>> {
    let widest = rows.iter().max_by_key(|l| l.segs.len()).unwrap();
    let centers: Vec<f32> = widest.segs.iter().map(|s| (s.x0 + s.x1) * 0.5).collect();
    rows.iter()
        .map(|l| {
            let mut cells = vec![String::new(); centers.len()];
            for s in &l.segs {
                let c = (s.x0 + s.x1) * 0.5;
                let k = centers
                    .iter()
                    .enumerate()
                    .min_by(|a, b| (a.1 - c).abs().total_cmp(&(b.1 - c).abs()))
                    .map_or(0, |(k, _)| k);
                if !cells[k].is_empty() {
                    cells[k].push(' ');
                }
                cells[k].push_str(&s.text);
            }
            cells
        })
        .collect()
}

pub struct LayoutOptions {
    pub band: f32,
}

impl Default for LayoutOptions {
    fn default() -> Self {
        Self { band: 0.09 }
    }
}

/// Turns raw pages into the structured document.
pub fn analyze(pages: Vec<RawPage>, opts: &LayoutOptions) -> Doc {
    let n_pages = pages.len().max(1);
    let mut page_lines: Vec<Vec<Line>> = pages.iter().map(|p| reorder_columns(build_lines(&p.chars), p.width)).collect();

    // Running headers/footers: lines in the top/bottom band repeated on many pages.
    let mut seen: HashMap<String, usize> = HashMap::new();
    for (p, lines) in pages.iter().zip(&page_lines) {
        let mut keys: Vec<String> = lines.iter().filter(|l| in_band(l, p.height, opts.band)).map(|l| repeat_key(&l.text())).collect();
        keys.sort();
        keys.dedup();
        for k in keys {
            *seen.entry(k).or_default() += 1;
        }
    }
    let min_repeat = ((n_pages as f32) * 0.4).ceil().max(2.0) as usize;
    let mut removed = 0usize;
    for (p, lines) in pages.iter().zip(page_lines.iter_mut()) {
        let before = lines.len();
        lines.retain(|l| {
            if !in_band(l, p.height, opts.band) {
                return true;
            }
            let t = l.text();
            !(is_page_number(&t) || seen.get(&repeat_key(&t)).is_some_and(|n| *n >= min_repeat))
        });
        removed += before - lines.len();
    }

    let body = median(page_lines.iter().flatten().flat_map(|l| std::iter::repeat_n(l.size, l.text().len().min(200))));

    // Logos and decorations repeat on many pages; real figures do not.
    let mut fp_count: HashMap<u64, usize> = HashMap::new();
    for p in &pages {
        for im in &p.images {
            *fp_count.entry(im.fingerprint).or_default() += 1;
        }
    }

    let mut doc = Doc { title: None, pages: pages.len() as u16, blocks: Vec::new(), images: Vec::new(), scanned: Vec::new(), warnings: Vec::new(), unit: crate::model::Unit::Page, source: "PDF".into(), rows: 0 };
    let mut paragraphs_seen: HashMap<String, u16> = HashMap::new();
    // Title: the largest heading on the first page that has text.
    let mut title: Option<(f32, String)> = None;

    for (p, lines) in pages.into_iter().zip(page_lines) {
        let page_no = p.number;
        if !p.scan.is_empty() {
            doc.scanned.push(page_no);
        }
        for img in p.scan {
            doc.images.push(DocImage { page: page_no, kind: ImageKind::Scan, caption: None, img });
        }
        let mut figures: Vec<(f32, f32, usize)> = Vec::new(); // (bottom y, top y, image index)
        for im in p.images {
            if fp_count.get(&im.fingerprint).copied().unwrap_or(0) >= 3 {
                continue;
            }
            doc.images.push(DocImage { page: page_no, kind: ImageKind::Figure, caption: None, img: im.img });
            figures.push((im.y0, im.y1, doc.images.len() - 1));
        }

        if tracing::enabled!(tracing::Level::TRACE) {
            for l in &lines {
                let segs: Vec<String> = l.segs.iter().map(|s| format!("[{:.0}-{:.0}] {}", s.x0, s.x1, s.text.chars().take(50).collect::<String>())).collect();
                tracing::trace!("p{page_no} y{:.1}-{:.1} s{:.1} b{:.1} {}", l.y0, l.y1, l.size, l.bold, segs.join(" | "));
            }
        }
        let tables = find_tables(&lines);
        let mut blocks: Vec<(f32, Block)> = Vec::new(); // (top y, block) for interleaving figures
        let mut para = String::new();
        let mut para_y = 0.0f32;
        let mut prev: Option<&Line> = None;
        // Typical gap between consecutive lines of the same size: a low percentile, so the
        // paragraph and heading gaps it is compared against do not inflate it.
        let mut gaps: Vec<f32> = lines
            .windows(2)
            .filter(|w| (w[0].size - w[1].size).abs() < 0.5)
            .map(|w| w[0].y0 - w[1].y1)
            .filter(|g| *g > 0.0 && *g < 4.0 * body.max(6.0))
            .collect();
        gaps.sort_by(f32::total_cmp);
        let line_gap = gaps.get(gaps.len().saturating_sub(1) * 3 / 10).copied().unwrap_or(body * 0.3).max(1.0);
        let width = lines.iter().map(|l| l.x1() - l.x0()).fold(0.0, f32::max);

        let flush = |para: &mut String, y: f32, blocks: &mut Vec<(f32, Block)>| {
            if !para.trim().is_empty() {
                let text = std::mem::take(para);
                let kind = if is_list_item(&text) { BlockKind::Item } else { BlockKind::Para };
                blocks.push((y, Block { page: page_no, kind, text }));
            }
            para.clear();
        };

        let mut i = 0;
        while i < lines.len() {
            if let Some(&(a, b)) = tables.iter().find(|(a, _)| *a == i) {
                flush(&mut para, para_y, &mut blocks);
                blocks.push((lines[a].y1, Block { page: page_no, kind: BlockKind::Table { rows: table_rows(&lines[a..b]) }, text: String::new() }));
                prev = None;
                i = b;
                continue;
            }
            let l = &lines[i];
            let t = l.text();
            let len = t.chars().count();
            let ends_sentence = t.ends_with(['.', ',', ';']);
            let size_heading = l.size >= body * 1.18 && len <= 140;
            let bold_heading = l.bold > 0.8 && body > 0.0 && l.size >= body * 0.98 && len <= 90 && !ends_sentence;
            let numbered = numbered_depth(&t);
            let heading = l.segs.len() == 1 && !ends_sentence && (size_heading || bold_heading || (numbered.is_some() && (l.bold > 0.5 || l.size > body * 1.05)));
            if heading {
                flush(&mut para, para_y, &mut blocks);
                let level = numbered.unwrap_or(if l.size >= body * 1.6 { 1 } else if l.size >= body * 1.3 { 2 } else { 3 });
                // Headings broken over two lines come back as one.
                let mut merged = false;
                if let Some((_, Block { kind: BlockKind::Heading { .. }, text, .. })) = blocks.last_mut()
                    && prev.is_some_and(|p| {
                        let aligned = (p.x0() - l.x0()).abs() < 3.0 || ((p.x0() + p.x1()) - (l.x0() + l.x1())).abs() < 10.0;
                        (p.size - l.size).abs() < 0.5 && p.y0 - l.y1 < l.size && aligned && text.chars().count() + len < 160
                    })
                {
                    text.push(' ');
                    text.push_str(&t);
                    merged = true;
                } else {
                    blocks.push((l.y1, Block { page: page_no, kind: BlockKind::Heading { level }, text: t }));
                }
                if doc.blocks.is_empty() {
                    let current = &blocks.last().unwrap().1.text;
                    let better = match &title {
                        None => true,
                        Some((size, _)) => l.size > size + 0.1 || (merged && (l.size - size).abs() <= 0.1),
                    };
                    if better && current.chars().filter(|c| c.is_alphabetic()).count() >= 3 {
                        title = Some((l.size, current.clone()));
                    }
                }
                prev = Some(l);
                i += 1;
                continue;
            }
            if is_caption(&t) && len <= 200 {
                flush(&mut para, para_y, &mut blocks);
                blocks.push((l.y1, Block { page: page_no, kind: BlockKind::Caption, text: t }));
                prev = None;
                i += 1;
                continue;
            }
            let new_para = match prev {
                None => true,
                Some(p) => {
                    let gap = p.y0 - l.y1;
                    let short_prev = (p.x1() - p.x0()) < width * 0.72 && p.text().ends_with(['.', '!', '?', ':']);
                    gap > line_gap * 1.8 || short_prev || is_list_item(&t) || (l.x0() - p.x0()) > l.size * 1.5
                }
            };
            if new_para {
                flush(&mut para, para_y, &mut blocks);
            }
            if para.is_empty() {
                para_y = l.y1;
            }
            join_lines(&mut para, &t);
            prev = Some(l);
            i += 1;
        }
        flush(&mut para, para_y, &mut blocks);

        // Captions belong to the nearest figure; figures are placed where they sit on the page.
        for &(fy0, fy1, idx) in &figures {
            // Distance from a caption line to the figure's box (0 when it sits inside it).
            let dist = |y: f32| if y > fy1 { y - fy1 } else if y < fy0 { fy0 - y } else { 0.0 };
            let cap = blocks
                .iter()
                .filter(|(y, b)| b.kind == BlockKind::Caption && dist(*y) < 60.0)
                .min_by(|a, b| dist(a.0).total_cmp(&dist(b.0)))
                .map(|(_, b)| b.text.clone());
            doc.images[idx].caption = cap;
            // Text keeps its reading order (columns!); a figure goes before the first block below its top.
            let at = blocks.iter().position(|(y, b)| !matches!(b.kind, BlockKind::Figure { .. }) && *y <= fy1).unwrap_or(blocks.len());
            blocks.insert(at, (fy1, Block { page: page_no, kind: BlockKind::Figure { image: idx }, text: String::new() }));
        }

        for (_, b) in blocks {
            // Watermarks and boilerplate repeated verbatim across pages are kept once.
            if matches!(b.kind, BlockKind::Para | BlockKind::Item) && b.text.chars().count() > 20 {
                let k = exact_key(&b.text);
                match paragraphs_seen.get(&k) {
                    Some(&first_page) if first_page != page_no => continue,
                    None => {
                        paragraphs_seen.insert(k, page_no);
                    }
                    _ => {}
                }
            }
            doc.blocks.push(b);
        }
    }

    doc.title = title.map(|(_, t)| t).or_else(|| {
        doc.blocks.iter().take(12).find(|b| matches!(b.kind, BlockKind::Heading { .. }) && b.text.chars().count() >= 4).map(|b| b.text.clone())
    });
    if removed > 0 {
        tracing::debug!(removed, "running headers/footers removed");
    }
    doc
}

fn in_band(l: &Line, page_h: f32, band: f32) -> bool {
    l.y0 > page_h * (1.0 - band) || l.y1 < page_h * band
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Lays out text like a simple PDF writer: monospace-ish advance, one string per line.
    pub fn page(number: u16, lines: &[(f32, f32, f32, &str)]) -> RawPage {
        let mut chars = Vec::new();
        for &(x, y, size, text) in lines {
            let adv = size * 0.5;
            let mut cx = x;
            for c in text.chars() {
                if c == '\t' {
                    cx += size * 6.0;
                    continue;
                }
                chars.push(RawChar { c, x0: cx, x1: cx + adv * 0.9, y0: y, y1: y + size * 0.8, size, bold: false });
                cx += adv;
            }
        }
        RawPage { number, width: 595.0, height: 842.0, chars, images: Vec::new(), scan: Vec::new() }
    }

    #[test]
    fn paragraphs_headings_and_hyphenation() {
        let p = page(
            1,
            &[
                (72.0, 760.0, 18.0, "Faaliyet Raporu"),
                (72.0, 720.0, 10.0, "Bu artışın büyük bölümü kay-"),
                (72.0, 708.0, 10.0, "naklanmaktadır ve sürmektedir."),
                (72.0, 680.0, 10.0, "İkinci paragraf burada."),
            ],
        );
        let doc = analyze(vec![p], &LayoutOptions::default());
        assert_eq!(doc.title.as_deref(), Some("Faaliyet Raporu"));
        let texts: Vec<&str> = doc.blocks.iter().map(|b| b.text.as_str()).collect();
        assert_eq!(texts, ["Faaliyet Raporu", "Bu artışın büyük bölümü kaynaklanmaktadır ve sürmektedir.", "İkinci paragraf burada."]);
    }

    #[test]
    fn running_headers_and_page_numbers_removed() {
        let mk = |n: u16| page(n, &[(72.0, 800.0, 9.0, "ÖRNEK ÜNİVERSİTESİ RAPORU"), (72.0, 600.0, 10.0, "Bu cümle her sayfada aynen tekrar eden bir filigran metnidir."), (290.0, 30.0, 9.0, &format!("Sayfa {n} / 3"))]);
        let doc = analyze(vec![mk(1), mk(2), mk(3)], &LayoutOptions::default());
        assert!(doc.blocks.iter().all(|b| !b.text.contains("ÜNİVERSİTESİ") && !b.text.contains("Sayfa")), "{:?}", doc.blocks);
        // The same body sentence on each page is boilerplate and is kept once.
        assert_eq!(doc.blocks.len(), 1);
    }

    #[test]
    fn detects_tables() {
        let p = page(
            1,
            &[
                (72.0, 700.0, 10.0, "Bölüm\t2024\t2025"),
                (72.0, 686.0, 10.0, "Bilgisayar\t1.120\t1.310"),
                (72.0, 672.0, 10.0, "Yazılım\t640\t790"),
                (72.0, 658.0, 10.0, "Toplam\t3.902\t4.215"),
            ],
        );
        let doc = analyze(vec![p], &LayoutOptions::default());
        match &doc.blocks[0].kind {
            BlockKind::Table { rows } => {
                assert_eq!(rows.len(), 4);
                assert_eq!(rows[1], ["Bilgisayar", "1.120", "1.310"]);
            }
            k => panic!("expected table, got {k:?}"),
        }
    }

    #[test]
    fn two_columns_read_left_then_right() {
        let mut lines = Vec::new();
        let left = ["Sol sütun bir", "Sol sütun iki", "Sol sütun üç", "Sol sütun dört", "Sol sütun beş", "Sol sütun altı", "Sol sütun yedi", "Sol sütun sekiz", "Sol sütun dokuz."];
        let right = ["Sağ sütun bir", "Sağ sütun iki", "Sağ sütun üç", "Sağ sütun dört", "Sağ sütun beş", "Sağ sütun altı", "Sağ sütun yedi", "Sağ sütun sekiz", "Sağ sütun dokuz."];
        for (k, (l, r)) in left.iter().zip(right.iter()).enumerate() {
            let y = 700.0 - k as f32 * 12.0;
            lines.push((60.0, y, 10.0, *l));
            lines.push((320.0, y, 10.0, *r));
        }
        let doc = analyze(vec![page(1, &lines)], &LayoutOptions::default());
        let all: String = doc.blocks.iter().map(|b| b.text.clone()).collect::<Vec<_>>().join(" ");
        let l = all.find("Sol sütun dokuz").unwrap();
        let r = all.find("Sağ sütun bir").unwrap();
        assert!(l < r, "{all}");
    }

    #[test]
    fn paragraphs_differing_only_by_numbers_are_kept() {
        let p1 = page(
            1,
            &[
                (72.0, 740.0, 10.0, "2024 yılı toplam geliri 1.250.000 TL oldu."),
                (72.0, 680.0, 10.0, "Aynı sayfadaki bu uzun tekrar eden cümle korunur."),
                (72.0, 620.0, 10.0, "Aynı sayfadaki bu uzun tekrar eden cümle korunur."),
                (72.0, 540.0, 10.0, "Her sayfada birebir tekrar eden filigran cümlesidir."),
            ],
        );
        let p2 = page(
            2,
            &[
                (72.0, 740.0, 10.0, "2025 yılı toplam geliri 1.840.000 TL oldu."),
                (72.0, 540.0, 10.0, "Her sayfada birebir tekrar eden filigran cümlesidir."),
            ],
        );
        let doc = analyze(vec![p1, p2], &LayoutOptions::default());
        let texts: Vec<&str> = doc.blocks.iter().map(|b| b.text.as_str()).collect();
        assert!(texts.iter().any(|t| t.contains("2024 yılı toplam geliri 1.250.000 TL")), "{texts:?}");
        assert!(texts.iter().any(|t| t.contains("2025 yılı toplam geliri 1.840.000 TL")), "{texts:?}");
        assert_eq!(texts.iter().filter(|t| *t == &"Aynı sayfadaki bu uzun tekrar eden cümle korunur.").count(), 2, "{texts:?}");
        assert_eq!(texts.iter().filter(|t| t.contains("filigran cümlesidir")).count(), 1, "{texts:?}");
    }
}
