//! pdfium-backed extraction: glyphs with geometry, embedded images, and rendering of pages
//! that have no text layer. Runs only inside the sandboxed `parse` subprocess.

use crate::imgopt::{ImageLimits, fingerprint, optimize};
use crate::model::{RawChar, RawImage, RawPage};
use pdfium_render::prelude::*;
use std::path::Path;

#[derive(Debug, thiserror::Error)]
pub enum ParseError {
    #[error("not_pdf")]
    NotPdf,
    #[error("encrypted")]
    Encrypted,
    #[error("too_many_pages")]
    TooManyPages(u16),
    #[error("corrupt: {0}")]
    Corrupt(String),
    #[error("engine: {0}")]
    Engine(String),
}

impl ParseError {
    pub fn code(&self) -> &'static str {
        match self {
            ParseError::NotPdf => "not_pdf",
            ParseError::Encrypted => "encrypted",
            ParseError::TooManyPages(_) => "too_many_pages",
            ParseError::Corrupt(_) => "corrupt",
            ParseError::Engine(_) => "engine",
        }
    }
}

pub struct ExtractOptions {
    pub max_pages: u16,
    pub figure: ImageLimits,
    pub scan: ImageLimits,
    /// Pages rendered as pictures at most (scanned documents), to bound time and tokens.
    pub max_scans: usize,
    pub max_figures_per_page: usize,
    /// A scanned page is cut into at most this many bands (1 = whole page in one picture).
    pub max_bands_per_scan: usize,
}

pub fn bind(lib_dir: &Path) -> Result<Pdfium, ParseError> {
    Pdfium::bind_to_library(Pdfium::pdfium_platform_library_name_at_path(lib_dir)).map(Pdfium::new).map_err(|e| ParseError::Engine(e.to_string()))
}

fn bold(w: Option<PdfFontWeight>) -> bool {
    matches!(w, Some(PdfFontWeight::Weight600 | PdfFontWeight::Weight700Bold | PdfFontWeight::Weight800 | PdfFontWeight::Weight900)) || matches!(w, Some(PdfFontWeight::Custom(x)) if x >= 600)
}

pub fn extract(pdfium: &Pdfium, bytes: &[u8], opts: &ExtractOptions) -> Result<Vec<RawPage>, ParseError> {
    if !bytes.get(..1024).unwrap_or(bytes).windows(5).any(|w| w == b"%PDF-") {
        return Err(ParseError::NotPdf);
    }
    let doc = pdfium.load_pdf_from_byte_slice(bytes, None).map_err(|e| match e {
        PdfiumError::PdfiumLibraryInternalError(PdfiumInternalError::PasswordError) => ParseError::Encrypted,
        PdfiumError::PdfiumLibraryInternalError(PdfiumInternalError::FormatError) => ParseError::Corrupt("format".into()),
        other => ParseError::Corrupt(other.to_string()),
    })?;
    let count = doc.pages().len().max(0) as u32;
    if count > opts.max_pages as u32 {
        return Err(ParseError::TooManyPages(count.min(u16::MAX as u32) as u16));
    }

    let mut out = Vec::with_capacity(count as usize);
    let mut scans = 0usize;
    for (i, page) in doc.pages().iter().enumerate() {
        let (pw, ph) = (page.width().value, page.height().value);
        let mut chars = Vec::new();
        let mut rotated = Vec::new();
        if let Ok(text) = page.text() {
            chars.reserve(text.len().max(0) as usize);
            for ch in text.chars().iter() {
                let Some(c) = ch.unicode_char() else { continue };
                if c == '\r' || c == '\n' {
                    continue;
                }
                if c.is_whitespace() {
                    // Spaces (pdfium also generates them at word breaks) are placed at the middle
                    // of the previous glyph: they sort after it and before the next word even
                    // when loose glyph boxes overlap.
                    if let Some(prev) = chars.last().filter(|p: &&RawChar| p.c != ' ') {
                        let RawChar { x0, x1, y0, y1, size, .. } = *prev;
                        let mid = (x0 + x1) / 2.0 + 0.01;
                        chars.push(RawChar { c: ' ', x0: mid, x1: mid, y0, y1, size, bold: false });
                    }
                    continue;
                }
                let Ok(b) = ch.loose_bounds() else { continue };
                let (x0, x1, y0, y1) = (b.left().value, b.right().value, b.bottom().value, b.top().value);
                let size = ch.scaled_font_size().value;
                let glyph = RawChar { c, x0, x1, y0, y1, size: if size > 0.0 { size } else { y1 - y0 }, bold: bold(ch.font_weight()) };
                // Rotated text is margin stamps, watermarks and axis labels; it breaks line building.
                let angle = ch.angle_degrees().unwrap_or(0.0).rem_euclid(360.0);
                if angle > 2.0 && angle < 358.0 {
                    rotated.push(glyph);
                } else {
                    chars.push(glyph);
                }
            }
        }
        // A page set entirely sideways is still text: keep it rather than lose it.
        if rotated.len() > chars.iter().filter(|c| c.c != ' ').count() {
            chars.append(&mut rotated);
        }

        let page_area = (pw * ph).max(1.0);
        let mut images = Vec::new();
        let mut covered = 0.0f32;
        for obj in page.objects().iter() {
            let Some(im) = obj.as_image_object() else { continue };
            let Ok(q) = obj.bounds() else { continue };
            let r = q.to_rect();
            let (x0, x1, y0, y1) = (r.left().value, r.right().value, r.bottom().value, r.top().value);
            let area = ((x1 - x0) * (y1 - y0)).max(0.0);
            covered += area;
            // Icons, bullets and rules are noise for the model.
            if area < page_area * 0.02 || (x1 - x0) < 40.0 || (y1 - y0) < 40.0 || images.len() >= opts.max_figures_per_page {
                continue;
            }
            let (Ok(nw), Ok(nh)) = (im.width(), im.height()) else { continue };
            if nw < 64 || nh < 64 {
                continue;
            }
            // Ask pdfium for the target size directly: decoding a 40 MP scan at full size is wasted work.
            let long = nw.max(nh) as f32;
            let scale = (opts.figure.max_side as f32 / long).min(1.0);
            let (tw, th) = (((nw as f32) * scale).round().max(1.0) as i32, ((nh as f32) * scale).round().max(1.0) as i32);
            let Ok(decoded) = im.get_processed_image_with_size(&doc, tw, th) else { continue };
            let fp = fingerprint(&decoded);
            match optimize(&decoded, &opts.figure) {
                Ok(img) => images.push(RawImage { x0, y0, x1, y1, img, fingerprint: fp }),
                Err(e) => tracing::debug!(page = i + 1, "image skipped: {e}"),
            }
        }

        // No text layer but the page is (mostly) a picture: render the whole page for the model to read.
        let visible = chars.iter().filter(|c| c.c != ' ').count();
        let mut scan = Vec::new();
        if visible < 40 && (covered > page_area * 0.4 || page.objects().len() > 0) && scans < opts.max_scans {
            // The model sees every picture at a fixed square resolution (max_side). A whole A4
            // page in one square leaves body text too small to read, so the page is rendered
            // max_side wide and cut into overlapping bands that are each close to square.
            let side = opts.scan.max_side as i32;
            let cfg = PdfRenderConfig::new().set_target_width(side).set_maximum_height(side * 3).render_annotations(true).render_form_data(true);
            if let Ok(bmp) = page.render_with_config(&cfg)
                && let Ok(img) = bmp.as_image()
            {
                for band in bands(&img, opts.max_bands_per_scan) {
                    if let Ok(o) = optimize(&band, &opts.scan) {
                        scan.push(o);
                    }
                }
                if !scan.is_empty() {
                    scans += 1;
                    images.clear(); // the rendered page already contains them
                }
            }
        }
        out.push(RawPage { number: (i + 1) as u16, width: pw, height: ph, chars, images, scan });
    }
    Ok(out)
}

/// Cuts a tall page image into near-square horizontal bands with a small overlap, so a
/// line split at a cut is whole in one of them. Wide or square pages stay in one piece.
fn bands(img: &image::DynamicImage, max_bands: usize) -> Vec<image::DynamicImage> {
    let (w, h) = (img.width(), img.height());
    let n = ((h as f32 / (w as f32 * 0.85)).ceil() as usize).clamp(1, max_bands.max(1)) as u32;
    if n == 1 {
        return vec![img.clone()];
    }
    let overlap = (w / 30).max(8);
    let step = (h - overlap) / n;
    (0..n)
        .map(|k| {
            let y = k * step;
            let bh = if k + 1 == n { h - y } else { step + overlap };
            img.crop_imm(0, y, w, bh)
        })
        .collect()
}
