//! Image optimization before anything reaches the model.
//!
//! * Downscale with a SIMD Lanczos filter so the long side fits the model's useful resolution
//!   (larger pictures only cost upload time and vision tokens).
//! * Flat graphics (diagrams, charts, screenshots of text) -> PNG, which keeps edges sharp and
//!   is small for few colors. Photos -> JPEG at a quality that hides artifacts.
//! * Transparent pixels are composited on white (PDF pages are white).

use crate::model::OptimizedImage;
use anyhow::{Context, Result};
use fast_image_resize::{PixelType, Resizer, images::Image as FirImage};
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{DynamicImage, ImageEncoder, RgbImage};

pub struct ImageLimits {
    pub max_side: u32,
    pub jpeg_quality: u8,
}

pub fn to_rgb_on_white(img: &DynamicImage) -> RgbImage {
    if !img.color().has_alpha() {
        return img.to_rgb8();
    }
    let rgba = img.to_rgba8();
    let mut out = RgbImage::new(rgba.width(), rgba.height());
    for (o, p) in out.pixels_mut().zip(rgba.pixels()) {
        let a = p[3] as u32;
        for k in 0..3 {
            o[k] = ((p[k] as u32 * a + 255 * (255 - a)) / 255) as u8;
        }
    }
    out
}

fn resize(rgb: RgbImage, max_side: u32) -> Result<RgbImage> {
    let (w, h) = rgb.dimensions();
    let long = w.max(h);
    if long <= max_side {
        return Ok(rgb);
    }
    let scale = max_side as f32 / long as f32;
    let (nw, nh) = (((w as f32 * scale).round() as u32).max(1), ((h as f32 * scale).round() as u32).max(1));
    let src = FirImage::from_vec_u8(w, h, rgb.into_raw(), PixelType::U8x3).context("resize source")?;
    let mut dst = FirImage::new(nw, nh, PixelType::U8x3);
    Resizer::new().resize(&src, &mut dst, None).context("resize")?;
    RgbImage::from_raw(nw, nh, dst.into_vec()).context("resize output")
}

/// Few distinct colors on a coarse sample means line art, where PNG beats JPEG.
fn is_flat(rgb: &RgbImage) -> bool {
    let (w, h) = rgb.dimensions();
    let step_x = (w / 64).max(1);
    let step_y = (h / 64).max(1);
    let mut colors = std::collections::HashSet::with_capacity(128);
    let mut y = 0;
    while y < h {
        let mut x = 0;
        while x < w {
            let p = rgb.get_pixel(x, y);
            // Quantize lightly so anti-aliasing noise does not count as new colors.
            colors.insert(((p[0] >> 3) as u32) << 10 | ((p[1] >> 3) as u32) << 5 | (p[2] >> 3) as u32);
            if colors.len() > 96 {
                return false;
            }
            x += step_x;
        }
        y += step_y;
    }
    true
}

pub fn optimize(img: &DynamicImage, limits: &ImageLimits) -> Result<OptimizedImage> {
    let rgb = resize(to_rgb_on_white(img), limits.max_side)?;
    let (width, height) = rgb.dimensions();
    let mut bytes = Vec::with_capacity((width * height / 4) as usize);
    let flat = is_flat(&rgb);
    if flat {
        PngEncoder::new_with_quality(&mut bytes, CompressionType::Fast, FilterType::Adaptive)
            .write_image(rgb.as_raw(), width, height, image::ExtendedColorType::Rgb8)
            .context("png encode")?;
    }
    // A flat image that still compresses badly (gradients, noise) is cheaper as JPEG.
    if !flat || bytes.len() > (width * height) as usize / 2 {
        bytes.clear();
        JpegEncoder::new_with_quality(&mut bytes, limits.jpeg_quality)
            .write_image(rgb.as_raw(), width, height, image::ExtendedColorType::Rgb8)
            .context("jpeg encode")?;
        return Ok(OptimizedImage { mime: "image/jpeg".into(), width, height, bytes });
    }
    Ok(OptimizedImage { mime: "image/png".into(), width, height, bytes })
}

/// 8x8 average-hash: the same logo on every page gives the same value even if re-encoded.
pub fn fingerprint(img: &DynamicImage) -> u64 {
    let small = img.resize_exact(8, 8, image::imageops::FilterType::Triangle).to_luma8();
    let avg = small.pixels().map(|p| p[0] as u32).sum::<u32>() / 64;
    small.pixels().enumerate().fold(0u64, |acc, (i, p)| if p[0] as u32 >= avg { acc | (1 << i) } else { acc })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, Rgba, RgbaImage};

    #[test]
    fn photos_become_small_jpegs_and_diagrams_png() {
        let mut photo = RgbImage::new(3000, 2000);
        for (x, y, p) in photo.enumerate_pixels_mut() {
            *p = Rgb([(x * 7 % 251) as u8, (y * 13 % 241) as u8, ((x + y) * 3 % 239) as u8]);
        }
        let o = optimize(&DynamicImage::ImageRgb8(photo), &ImageLimits { max_side: 1024, jpeg_quality: 80 }).unwrap();
        assert_eq!((o.width, o.height, o.mime.as_str()), (1024, 683, "image/jpeg"));

        let mut diagram = RgbImage::from_pixel(800, 600, Rgb([255, 255, 255]));
        for x in 100..700 {
            diagram.put_pixel(x, 300, Rgb([0, 0, 0]));
        }
        let o = optimize(&DynamicImage::ImageRgb8(diagram), &ImageLimits { max_side: 1024, jpeg_quality: 80 }).unwrap();
        assert_eq!(o.mime, "image/png");
        assert!(o.bytes.len() < 20_000);
    }

    #[test]
    fn alpha_goes_on_white() {
        let img = RgbaImage::from_pixel(2, 2, Rgba([0, 0, 0, 0]));
        assert_eq!(to_rgb_on_white(&DynamicImage::ImageRgba8(img)).get_pixel(0, 0), &Rgb([255, 255, 255]));
    }

    #[test]
    fn same_picture_same_fingerprint() {
        let mut a = RgbImage::new(64, 64);
        for (x, _, p) in a.enumerate_pixels_mut() {
            *p = if x < 32 { Rgb([0, 0, 0]) } else { Rgb([255, 255, 255]) };
        }
        let b = image::imageops::resize(&a, 128, 128, image::imageops::FilterType::Nearest);
        assert_eq!(fingerprint(&DynamicImage::ImageRgb8(a)), fingerprint(&DynamicImage::ImageRgb8(b)));
    }
}
