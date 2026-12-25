//! mihenk-pdf: server-side PDF -> compact model input, plus an OpenAI-compatible layer that
//! injects the right document parts into each question.
//!
//! Subcommands:
//!   serve                                   HTTP service (default)
//!   parse                                   internal: sandboxed child, stdin PDF -> stdout framed doc
//!   pages                                   internal: sandboxed child, stdin PDF -> page pictures
//!   inspect FILE [QUESTION] [--budget N] [--json]
//!                                           run the pipeline in-process, print what the model would get

mod clean;
mod config;
mod encode;
mod extract;
mod imgopt;
mod isolate;
mod layout;
mod model;
mod office;
mod render;
mod select;
mod server;
mod sheet;

use anyhow::{Context, Result};
use config::Config;

fn main() -> Result<()> {
    // Logs always go to stderr: in `parse` mode stdout is the wire to the parent.
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .with_writer(std::io::stderr)
        .with_target(false)
        .compact()
        .init();
    let cfg = Config::from_env();
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("parse") => isolate::run_child(&cfg.pdfium_dir, &cfg.extract_options(), cfg.max_bytes),
        Some("pages") => isolate::run_pages_child(&cfg.pdfium_dir, cfg.max_bytes),
        Some("inspect") => inspect(&cfg, &args[1..]),
        None | Some("serve") => serve(cfg),
        Some(other) => anyhow::bail!("unknown command {other} (serve | parse | inspect)"),
    }
}

fn serve(cfg: Config) -> Result<()> {
    let threads = std::thread::available_parallelism().map_or(2, |n| n.get().clamp(2, 4));
    tokio::runtime::Builder::new_multi_thread().worker_threads(threads).enable_all().build()?.block_on(async move {
        if cfg.api_key.is_empty() {
            tracing::warn!("MAGIBU_API_KEY is empty: upstream calls are unauthenticated");
        }
        let listener = tokio::net::TcpListener::bind(&cfg.listen).await.with_context(|| format!("bind {}", cfg.listen))?;
        tracing::info!(listen = %cfg.listen, max_pages = cfg.max_pages, "mihenk-pdf ready");
        let app = server::router(cfg)?;
        axum::serve(listener, app.into_make_service_with_connect_info::<std::net::SocketAddr>())
            .with_graceful_shutdown(async {
                let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("signal");
                tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = term.recv() => {} }
            })
            .await?;
        Ok(())
    })
}

fn inspect(cfg: &Config, args: &[String]) -> Result<()> {
    let file = args.first().context("inspect FILE [QUESTION] [--budget N] [--json]")?;
    let mut question = String::from("Bu belgeyi özetle.");
    let mut budget = cfg.doc_max_tokens;
    let mut as_json = false;
    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--budget" => {
                budget = args.get(i + 1).and_then(|v| v.parse().ok()).context("--budget N")?;
                i += 1;
            }
            "--json" => as_json = true,
            q => question = q.to_string(),
        }
        i += 1;
    }
    let bytes = std::fs::read(file)?;
    let t0 = std::time::Instant::now();
    let name = std::path::Path::new(file).file_name().and_then(|n| n.to_str()).unwrap_or("belge");
    let kind = office::detect(&bytes, name).map_err(|c| anyhow::anyhow!("{c}"))?;
    let (doc, raw_chars) = if kind == office::Kind::Pdf {
        let pdfium = extract::bind(&cfg.pdfium_dir)?;
        let pages = extract::extract(&pdfium, &bytes, &cfg.extract_options())?;
        let n: usize = pages.iter().map(|p| p.chars.len()).sum();
        (layout::analyze(pages, &layout::LayoutOptions::default()), n)
    } else {
        (office::parse(kind, &bytes, name, &cfg.extract_options()).map_err(|c| anyhow::anyhow!("{c}"))?, 0)
    };
    let t_extract = t0.elapsed();
    let index = select::Index::new(encode::chunk(&doc));
    let t_all = t0.elapsed();
    let sel = select::select(&doc, &index, &select::Ask { question: &question, previous: None, budget, max_images: cfg.max_images });
    let wrapped = select::wrap_question(&doc, name, &sel, &question);
    if as_json {
        let images: Vec<_> = doc
            .images
            .iter()
            .map(|im| serde_json::json!({"page": im.page, "kind": im.kind, "w": im.img.width, "h": im.img.height, "bytes": im.img.bytes.len(), "mime": im.img.mime, "caption": im.caption}))
            .collect();
        println!(
            "{}",
            serde_json::json!({
                "pages": doc.pages, "title": doc.title, "blocks": doc.blocks.len(), "chunks": index.chunks.len(),
                "rawChars": raw_chars, "docTokens": index.total_tokens, "selectedTokens": sel.tokens, "partial": sel.partial,
                "pagesShown": sel.pages, "selectedImages": sel.images, "images": images, "scanned": doc.scanned,
                "warnings": doc.warnings, "extractMs": t_extract.as_millis(), "totalMs": t_all.as_millis(), "prompt": wrapped,
            })
        );
    } else {
        println!("{wrapped}");
        eprintln!(
            "\n--- {} sayfa · {} blok · {} parça · ham {} karakter · belge ≈{} token, seçilen ≈{} · {} görsel (seçilen {}) · taranmış {:?} · çıkarma {} ms, toplam {} ms",
            doc.pages,
            doc.blocks.len(),
            index.chunks.len(),
            raw_chars,
            index.total_tokens,
            sel.tokens,
            doc.images.len(),
            sel.images.len(),
            doc.scanned,
            t_extract.as_millis(),
            t_all.as_millis()
        );
    }
    Ok(())
}
