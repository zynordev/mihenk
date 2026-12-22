//! Shared data types: raw page geometry (from pdfium) and the structured document (IR).
//!
//! The parse subprocess produces a [`Doc`]; the server keeps it in memory and encodes
//! only the parts a question needs. Coordinates are PDF points with y pointing up.

use serde::{Deserialize, Serialize};

/// One glyph as pdfium reports it. Whitespace is kept only when it has real bounds.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RawChar {
    pub c: char,
    pub x0: f32,
    pub x1: f32,
    pub y0: f32,
    pub y1: f32,
    pub size: f32,
    pub bold: bool,
}

impl RawChar {
    pub fn yc(&self) -> f32 {
        (self.y0 + self.y1) * 0.5
    }
}

/// An image placed on a page, already decoded and optimized.
#[derive(Debug, Clone)]
pub struct RawImage {
    /// Placement on the page (PDF points).
    pub x0: f32,
    pub y0: f32,
    pub x1: f32,
    pub y1: f32,
    pub img: OptimizedImage,
    /// Perceptual fingerprint, used to drop logos repeated on many pages.
    pub fingerprint: u64,
}

#[derive(Debug, Clone)]
pub struct RawPage {
    pub number: u16,
    pub width: f32,
    pub height: f32,
    pub chars: Vec<RawChar>,
    pub images: Vec<RawImage>,
    /// Set when the page has (almost) no text layer and was rendered as a picture instead.
    /// A page without a text layer, rendered (in bands, top to bottom).
    pub scan: Vec<OptimizedImage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OptimizedImage {
    pub mime: String,
    pub width: u32,
    pub height: u32,
    #[serde(skip)]
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImageKind {
    Figure,
    Scan,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocImage {
    pub page: u16,
    pub kind: ImageKind,
    pub caption: Option<String>,
    #[serde(flatten)]
    pub img: OptimizedImage,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "k", rename_all = "lowercase")]
pub enum BlockKind {
    Heading { level: u8 },
    Para,
    Item,
    Table { rows: Vec<Vec<String>> },
    Figure { image: usize },
    Caption,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Block {
    pub page: u16,
    #[serde(flatten)]
    pub kind: BlockKind,
    /// Text for headings, paragraphs, items and captions. Empty for tables and figures.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Doc {
    pub title: Option<String>,
    pub pages: u16,
    pub blocks: Vec<Block>,
    pub images: Vec<DocImage>,
    /// Pages that had no usable text layer (sent to the model as pictures).
    pub scanned: Vec<u16>,
    pub warnings: Vec<String>,
}

impl Doc {
    pub fn image_bytes(&self) -> usize {
        self.images.iter().map(|i| i.img.bytes.len()).sum()
    }
}
