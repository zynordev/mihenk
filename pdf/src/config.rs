//! Runtime configuration from environment variables (systemd `Environment=` / `EnvironmentFile=`).

use crate::extract::ExtractOptions;
use crate::imgopt::ImageLimits;
use std::path::PathBuf;
use std::time::Duration;

fn var<T: std::str::FromStr>(k: &str, default: T) -> T {
    std::env::var(k).ok().and_then(|v| v.trim().parse().ok()).unwrap_or(default)
}

#[derive(Clone)]
pub struct Config {
    pub listen: String,
    pub pdfium_dir: PathBuf,
    pub upstream: String,
    pub api_key: String,
    pub max_pages: u16,
    pub max_bytes: usize,
    pub context_tokens: usize,
    pub doc_max_tokens: usize,
    pub reserve_tokens: usize,
    pub max_images: usize,
    pub cache_mb: u64,
    pub doc_ttl: Duration,
    pub parse_concurrency: usize,
    pub parse_wall: Duration,
    pub parse_cpu_seconds: u64,
    pub parse_address_space: u64,
    pub uploads_per_hour: usize,
    pub uploads_per_day: usize,
}

impl Config {
    pub fn from_env() -> Self {
        Self {
            listen: var("LISTEN", "127.0.0.1:8096".to_string()),
            pdfium_dir: PathBuf::from(var("PDFIUM_DIR", "/opt/mihenk-pdf/vendor/pdfium/lib".to_string())),
            upstream: var("MAGIBU_URL", "https://api.magibu.ai/v1".to_string()).trim_end_matches('/').to_string(),
            api_key: var("MAGIBU_API_KEY", String::new()),
            max_pages: var("MAX_PAGES", 20),
            max_bytes: var("MAX_BYTES", 20 * 1024 * 1024),
            context_tokens: var("CONTEXT_TOKENS", 16384),
            doc_max_tokens: var("DOC_MAX_TOKENS", 9000),
            reserve_tokens: var("RESERVE_TOKENS", 800),
            max_images: var("MAX_IMAGES", 4),
            cache_mb: var("CACHE_MB", 512),
            doc_ttl: Duration::from_secs(60 * var("DOC_TTL_MIN", 60u64)),
            parse_concurrency: var("PARSE_CONCURRENCY", 2),
            parse_wall: Duration::from_secs(var("PARSE_TIMEOUT_S", 40)),
            parse_cpu_seconds: var("PARSE_CPU_S", 30),
            parse_address_space: var("PARSE_MEM_MB", 1536u64) * 1024 * 1024,
            uploads_per_hour: var("UPLOADS_PER_HOUR", 15),
            uploads_per_day: var("UPLOADS_PER_DAY", 40),
        }
    }

    pub fn extract_options(&self) -> ExtractOptions {
        ExtractOptions {
            max_pages: self.max_pages,
            figure: ImageLimits { max_side: var("FIGURE_MAX_SIDE", 896), jpeg_quality: var("JPEG_QUALITY", 80) },
            scan: ImageLimits { max_side: var("SCAN_MAX_SIDE", 896), jpeg_quality: var("JPEG_QUALITY", 80) },
            max_scans: var("MAX_SCANS", 20),
            max_bands_per_scan: var("SCAN_BANDS", 2),
            max_figures_per_page: 6,
        }
    }
}
