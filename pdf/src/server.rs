//! HTTP service (loopback only; Caddy exposes `POST /api/pdf` -> `/v1/docs`, nothing else).
//!
//! * `POST /v1/docs`             upload a PDF, get a document id (parsed once, kept in memory).
//! * `POST /v1/chat/completions` OpenAI-compatible: with `X-Mihenk-Doc`, the last user message is
//!   rewritten to carry the document parts its question needs, then streamed to the model API.
//! * `GET /healthz`

use crate::config::Config;
use crate::encode::{chunk, estimate_tokens};
use crate::isolate::{ChildOutcome, Limits, parse_in_child};
use crate::model::Doc;
use crate::select::{Ask, Index, image_tokens, select, wrap_question};
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::Semaphore;

pub struct ParsedDoc {
    pub doc: Doc,
    pub index: Index,
    /// `data:` URLs, built once: every question with pictures reuses them.
    pub data_urls: Vec<String>,
    pub weight_kb: u32,
}

pub struct Stored {
    pub name: String,
    pub parsed: Arc<ParsedDoc>,
}

impl Stored {
    fn weight_kb(&self) -> u32 {
        self.parsed.weight_kb
    }
}

pub struct App {
    cfg: Config,
    exe: std::path::PathBuf,
    docs: moka::future::Cache<String, Arc<Stored>>,
    by_hash: moka::future::Cache<[u8; 32], Arc<ParsedDoc>>,
    parse_slots: Semaphore,
    uploads: Mutex<HashMap<String, Vec<u64>>>,
    doc_hits: Mutex<HashMap<String, Vec<u64>>>,
    http: reqwest::Client,
}

pub fn router(cfg: Config) -> anyhow::Result<Router> {
    let docs = moka::future::Cache::builder().max_capacity(cfg.cache_mb * 1024).weigher(|_: &String, v: &Arc<Stored>| v.weight_kb()).time_to_idle(cfg.doc_ttl).build();
    // Same file uploaded again (a retry, a second tab) reuses the parsed result.
    let by_hash = moka::future::Cache::builder().max_capacity(cfg.cache_mb * 1024 / 2).weigher(|_: &[u8; 32], v: &Arc<ParsedDoc>| v.weight_kb).time_to_idle(cfg.doc_ttl).build();
    let http = reqwest::Client::builder()
        .user_agent("mihenk-pdf/0.1")
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(150))
        .pool_idle_timeout(Duration::from_secs(90))
        .build()?;
    let app = Arc::new(App {
        exe: std::env::current_exe()?,
        parse_slots: Semaphore::new(cfg.parse_concurrency.max(1)),
        uploads: Mutex::new(HashMap::new()),
        doc_hits: Mutex::new(HashMap::new()),
        docs,
        by_hash,
        http,
        cfg: cfg.clone(),
    });
    {
        let app = app.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(600)).await;
                let day_ago = now_s().saturating_sub(86_400);
                app.uploads.lock().unwrap_or_else(|e| e.into_inner()).retain(|_, v| {
                    v.retain(|t| *t > day_ago);
                    !v.is_empty()
                });
                app.doc_hits.lock().unwrap_or_else(|e| e.into_inner()).retain(|_, v| {
                    v.retain(|t| *t > day_ago);
                    !v.is_empty()
                });
            }
        });
    }
    Ok(Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/v1/docs", post(upload))
        .route("/v1/chat/completions", post(chat))
        .layer(DefaultBodyLimit::max(cfg.max_bytes + 64 * 1024))
        .with_state(app))
}

fn now_s() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn err(status: StatusCode, code: &str, message: &str) -> Response {
    (status, Json(json!({ "error": code, "message": message }))).into_response()
}

fn client_ip(h: &HeaderMap) -> String {
    let get = |k: &str| h.get(k).and_then(|v| v.to_str().ok()).map(str::trim).filter(|s| !s.is_empty());
    get("cf-connecting-ip").or_else(|| get("x-forwarded-for").and_then(|v| v.split(',').next())).unwrap_or("local").trim().to_string()
}

/// "%C3%96rnek%20rapor.pdf" -> "Örnek rapor.pdf", stripped to a safe display name.
fn display_name(h: &HeaderMap) -> String {
    let raw = h.get("x-file-name").and_then(|v| v.to_str().ok()).unwrap_or("belge.pdf");
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let Ok(b) = u8::from_str_radix(std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("zz"), 16)
        {
            out.push(b);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    let s: String = String::from_utf8_lossy(&out).chars().filter(|c| !c.is_control() && !matches!(c, '"' | '<' | '>' | '\\' | '/')).take(80).collect();
    let s = s.trim();
    if s.is_empty() { "belge.pdf".into() } else { s.to_string() }
}

fn check_rate(map: &Mutex<HashMap<String, Vec<u64>>>, ip: &str, per_hour: usize, per_day: usize) -> bool {
    let now = now_s();
    let mut m = map.lock().unwrap_or_else(|e| e.into_inner());
    let v = m.entry(ip.to_string()).or_default();
    v.retain(|t| *t > now.saturating_sub(86_400));
    let hour = v.iter().filter(|t| **t > now.saturating_sub(3600)).count();
    if hour >= per_hour || v.len() >= per_day {
        return false;
    }
    v.push(now);
    true
}

fn rate_ok(app: &App, ip: &str) -> bool {
    check_rate(&app.uploads, ip, app.cfg.uploads_per_hour, app.cfg.uploads_per_day)
}

fn hit_rate_ok(app: &App, ip: &str) -> bool {
    check_rate(&app.doc_hits, ip, app.cfg.uploads_per_hour * 3, app.cfg.uploads_per_day * 3)
}

fn new_id() -> String {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).expect("os rng");
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(b)
}

async fn upload(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Response {
    let started = Instant::now();
    if body.len() > app.cfg.max_bytes {
        return err(StatusCode::PAYLOAD_TOO_LARGE, "too_large", &format!("PDF en fazla {} MB olabilir.", app.cfg.max_bytes / 1024 / 1024));
    }
    if body.len() < 64 || !body[..body.len().min(1024)].windows(5).any(|w| w == b"%PDF-") {
        return err(StatusCode::UNSUPPORTED_MEDIA_TYPE, "not_pdf", "Bu dosya bir PDF değil.");
    }
    let ip = client_ip(&headers);
    if !hit_rate_ok(&app, &ip) {
        return err(StatusCode::TOO_MANY_REQUESTS, "rate_limited", "Çok fazla PDF yüklendi. Lütfen biraz sonra tekrar deneyin.");
    }
    let name = display_name(&headers);
    let hash = *blake3::hash(&body).as_bytes();
    let parsed = if let Some(p) = app.by_hash.get(&hash).await {
        p
    } else {
        if !rate_ok(&app, &ip) {
            return err(StatusCode::TOO_MANY_REQUESTS, "rate_limited", "Çok fazla PDF yüklendi. Lütfen biraz sonra tekrar deneyin.");
        }
        let Ok(permit) = tokio::time::timeout(Duration::from_secs(20), app.parse_slots.acquire()).await else {
            return err(StatusCode::SERVICE_UNAVAILABLE, "busy", "Sunucu şu an yoğun. Lütfen birkaç saniye sonra tekrar deneyin.");
        };
        let limits = Limits { address_space: app.cfg.parse_address_space, cpu_seconds: app.cfg.parse_cpu_seconds, wall: app.cfg.parse_wall };
        let outcome = parse_in_child(&app.exe, &body, &limits).await;
        drop(permit);
        let doc = match outcome {
            Ok(ChildOutcome::Doc(d)) => d,
            Ok(ChildOutcome::Rejected { code, pages }) => return reject(&code, pages, app.cfg.max_pages),
            Err(e) => {
                tracing::error!("parser: {e:#}");
                return err(StatusCode::INTERNAL_SERVER_ERROR, "internal", "PDF işlenemedi.");
            }
        };
        if doc.blocks.is_empty() && doc.images.is_empty() {
            return err(StatusCode::UNPROCESSABLE_ENTITY, "empty", "Bu PDF'te okunabilir metin ya da görsel bulunamadı.");
        }
        let parsed = Arc::new(build_parsed(doc));
        app.by_hash.insert(hash, parsed.clone()).await;
        parsed
    };
    let id = new_id();
    // The display name follows this upload while sharing the immutable parsed document.
    let stored = Arc::new(Stored { name, parsed });
    app.docs.insert(id.clone(), stored.clone()).await;
    let ms = started.elapsed().as_millis() as u64;
    let figures = stored.parsed.doc.images.iter().filter(|i| i.kind == crate::model::ImageKind::Figure).count();
    tracing::info!(pages = stored.parsed.doc.pages, tokens = stored.parsed.index.total_tokens, chunks = stored.parsed.index.chunks.len(), figures, scanned = stored.parsed.doc.scanned.len(), ms, "doc ready");
    Json(json!({
        "id": id,
        "name": stored.name,
        "pages": stored.parsed.doc.pages,
        "title": stored.parsed.doc.title,
        "tokens": stored.parsed.index.total_tokens,
        "fitsWhole": stored.parsed.index.total_tokens <= app.cfg.doc_max_tokens,
        "figures": figures,
        "scanned": stored.parsed.doc.scanned,
        "ms": ms,
    }))
    .into_response()
}

fn reject(code: &str, pages: Option<u16>, max_pages: u16) -> Response {
    match code {
        "too_many_pages" => err(StatusCode::UNPROCESSABLE_ENTITY, code, &format!("PDF en fazla {max_pages} sayfa olabilir{}.", pages.map(|p| format!(" (bu dosya {p} sayfa)")).unwrap_or_default())),
        "encrypted" => err(StatusCode::UNPROCESSABLE_ENTITY, code, "Bu PDF şifreli. Şifresiz bir kopyasını ekleyin."),
        "not_pdf" => err(StatusCode::UNSUPPORTED_MEDIA_TYPE, code, "Bu dosya bir PDF değil."),
        "too_large" => err(StatusCode::PAYLOAD_TOO_LARGE, code, "PDF çok büyük."),
        "timeout" => err(StatusCode::UNPROCESSABLE_ENTITY, code, "PDF'i işlemek çok uzun sürdü. Daha sade bir dosya deneyin."),
        "engine" => err(StatusCode::INTERNAL_SERVER_ERROR, code, "PDF motoru şu an kullanılamıyor."),
        _ => err(StatusCode::UNPROCESSABLE_ENTITY, "corrupt", "PDF açılamadı; dosya bozuk olabilir."),
    }
}

fn build_parsed(doc: Doc) -> ParsedDoc {
    let index = Index::new(chunk(&doc));
    let b64 = base64::engine::general_purpose::STANDARD;
    let data_urls: Vec<String> = doc.images.iter().map(|i| format!("data:{};base64,{}", i.img.mime, b64.encode(&i.img.bytes))).collect();
    let text: usize = index.chunks.iter().map(|c| c.text.len() * 3).sum();
    let urls: usize = data_urls.iter().map(String::len).sum();
    let weight_kb = ((text + urls + doc.image_bytes()) / 1024).max(1) as u32;
    ParsedDoc { doc, index, data_urls, weight_kb }
}

fn message_text(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(parts) => parts.iter().filter_map(|p| p.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

fn message_cost(m: &Value) -> usize {
    let c = m.get("content").unwrap_or(&Value::Null);
    let images = c.as_array().map_or(0, |a| a.iter().filter(|p| p.get("type").and_then(Value::as_str) == Some("image_url")).count());
    estimate_tokens(&message_text(c)) + 6 + images * image_tokens()
}

async fn chat(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Response {
    let mut req: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(_) => return err(StatusCode::BAD_REQUEST, "bad_json", "Geçersiz istek."),
    };
    let doc_id = headers.get("x-mihenk-doc").and_then(|v| v.to_str().ok()).unwrap_or("");
    let mut meta: Option<(String, String, String)> = None;
    if !doc_id.is_empty() {
        let Some(stored) = app.docs.get(doc_id).await else {
            return err(StatusCode::GONE, "pdf_expired", "PDF'in süresi doldu. Lütfen dosyayı yeniden ekleyin.");
        };
        match inject(&app.cfg, &stored, &mut req) {
            Ok(m) => meta = Some(m),
            Err(e) => return err(StatusCode::BAD_REQUEST, "bad_request", &e),
        }
    }
    forward(&app, req, meta).await
}

/// Rewrites the last user message; returns (pages shown, partial flag, doc tokens) for headers.
fn inject(cfg: &Config, stored: &Stored, req: &mut Value) -> Result<(String, String, String), String> {
    let max_tokens = (req.get("max_tokens").and_then(Value::as_u64).unwrap_or(512) as usize).min(cfg.context_tokens / 2);
    let msgs = req.get_mut("messages").and_then(Value::as_array_mut).ok_or("messages yok")?;
    let last = msgs.iter().rposition(|m| m.get("role").and_then(Value::as_str) == Some("user")).ok_or("kullanıcı mesajı yok")?;
    let question = message_text(&msgs[last]["content"]);
    let previous = msgs[..last].iter().rev().find(|m| m.get("role").and_then(Value::as_str) == Some("user")).map(|m| message_text(&m["content"]));

    // Fixed costs: answer budget, wrapper text, the question (with any picture), safety margin.
    let fixed = max_tokens + 180 + message_cost(&msgs[last]) + cfg.reserve_tokens;
    let want = stored.parsed.index.total_tokens.min(cfg.doc_max_tokens);
    let role = |m: &Value| m.get("role").and_then(Value::as_str).unwrap_or("").to_string();
    let mut last = last;
    // The document matters more than old turns: drop the oldest user/assistant pair until it fits.
    let history = loop {
        let history: usize = msgs.iter().enumerate().filter(|(i, _)| *i != last).map(|(_, m)| message_cost(m)).sum();
        if cfg.context_tokens.saturating_sub(fixed + history) >= want {
            break history;
        }
        match msgs.iter().position(|m| role(m) != "system") {
            Some(f) if f < last => {
                msgs.remove(f);
                last -= 1;
                if f < last && role(&msgs[f]) == "assistant" {
                    msgs.remove(f);
                    last -= 1;
                }
            }
            _ => break history,
        }
    };
    let budget = cfg.context_tokens.saturating_sub(fixed + history).min(cfg.doc_max_tokens).max(300);

    let sel = select(&stored.parsed.doc, &stored.parsed.index, &Ask { question: &question, previous: previous.as_deref(), budget, max_images: cfg.max_images });
    let text = wrap_question(&stored.parsed.doc, &stored.name, &sel, &question);
    let content = &mut msgs[last]["content"];
    let mut parts: Vec<Value> = match content.take() {
        Value::Array(p) => p.into_iter().filter(|x| x.get("type").and_then(Value::as_str) != Some("text")).collect(),
        _ => Vec::new(),
    };
    if parts.is_empty() && sel.images.is_empty() {
        *content = Value::String(text);
    } else {
        let mut all = vec![json!({ "type": "text", "text": text })];
        all.append(&mut parts);
        all.extend(sel.images.iter().map(|k| json!({ "type": "image_url", "image_url": { "url": stored.parsed.data_urls[*k] } })));
        *content = Value::Array(all);
    }
    let pages: Vec<String> = sel.pages.iter().map(u16::to_string).collect();
    Ok((pages.join(","), sel.partial.to_string(), sel.tokens.to_string()))
}

async fn forward(app: &App, req: Value, meta: Option<(String, String, String)>) -> Response {
    let mut r = app.http.post(format!("{}/chat/completions", app.cfg.upstream)).json(&req);
    if !app.cfg.api_key.is_empty() {
        r = r.bearer_auth(&app.cfg.api_key);
    }
    let up = match r.send().await {
        Ok(u) => u,
        Err(e) => {
            tracing::warn!("upstream: {e}");
            return err(StatusCode::BAD_GATEWAY, "upstream", "Model sunucusuna ulaşılamadı.");
        }
    };
    let status = StatusCode::from_u16(up.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let ctype = up.headers().get(header::CONTENT_TYPE).cloned().unwrap_or(HeaderValue::from_static("application/json"));
    let mut resp = Response::builder().status(status).header(header::CONTENT_TYPE, ctype).header(header::CACHE_CONTROL, "no-cache");
    if let Some((pages, partial, tokens)) = meta {
        resp = resp.header("x-mihenk-pages", pages).header("x-mihenk-partial", partial).header("x-mihenk-doc-tokens", tokens);
    }
    // Streamed through chunk by chunk; when the caller goes away the upstream request is dropped too.
    resp.body(Body::from_stream(up.bytes_stream())).unwrap_or_else(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "internal", "Yanıt oluşturulamadı."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Block, BlockKind};

    fn stored(pages: u16, per_page: usize) -> Stored {
        let blocks = (1..=pages)
            .flat_map(|p| {
                vec![
                    Block { page: p, kind: BlockKind::Heading { level: 2 }, text: format!("Bölüm {p}") },
                    Block { page: p, kind: BlockKind::Para, text: format!("Sayfa {p} içeriği anlatılıyor. ").repeat(per_page) },
                ]
            })
            .collect();
        Stored { name: "rapor.pdf".into(), parsed: Arc::new(build_parsed(Doc { title: None, pages, blocks, images: vec![], scanned: vec![], warnings: vec![] })) }
    }

    fn cfg() -> Config {
        Config::from_env()
    }

    #[test]
    fn injects_into_last_user_message_and_respects_context() {
        let s = stored(20, 120);
        let history: Vec<Value> = (0..6).flat_map(|i| vec![json!({"role":"user","content":"eski soru ".repeat(150) + &i.to_string()}), json!({"role":"assistant","content":"eski cevap ".repeat(150)})]).collect();
        let mut msgs = history;
        msgs.push(json!({"role":"user","content":"Sayfa 7 neyi anlatıyor?"}));
        let mut req = json!({"model":"m","max_tokens":2048,"messages":msgs});
        let (pages, partial, _) = inject(&cfg(), &s, &mut req).unwrap();
        assert_eq!(partial, "true");
        assert!(pages.split(',').any(|p| p == "7"), "{pages}");
        let msgs = req["messages"].as_array().unwrap();
        let total: usize = msgs.iter().map(message_cost).sum::<usize>() + 2048;
        assert!(total <= 16384, "context overrun: {total}");
        let last = msgs.last().unwrap()["content"].as_str().unwrap();
        assert!(last.contains("<belge>") && last.ends_with("Soru: Sayfa 7 neyi anlatıyor?"));
    }

    #[test]
    fn keeps_user_image_parts() {
        let s = stored(2, 5);
        let mut req = json!({"messages":[{"role":"user","content":[{"type":"text","text":"Bu ne?"},{"type":"image_url","image_url":{"url":"data:image/png;base64,AAAA"}}]}]});
        inject(&cfg(), &s, &mut req).unwrap();
        let parts = req["messages"][0]["content"].as_array().unwrap();
        assert_eq!(parts.len(), 2);
        assert!(parts[0]["text"].as_str().unwrap().contains("<belge>"));
        assert_eq!(parts[1]["type"], "image_url");
    }

    #[test]
    fn display_names_are_sanitized() {
        let mut h = HeaderMap::new();
        h.insert("x-file-name", HeaderValue::from_static("%C3%96rnek%20%3Cb%3E../rapor.pdf"));
        assert_eq!(display_name(&h), "Örnek b..rapor.pdf");
    }

    #[test]
    fn engine_error_returns_500() {
        let resp = reject("engine", None, 20);
        assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
        let corrupt = reject("corrupt", None, 20);
        assert_eq!(corrupt.status(), StatusCode::UNPROCESSABLE_ENTITY);
    }

    #[test]
    fn inject_clamps_excessive_max_tokens() {
        let c = cfg();
        let s = stored(5, 20);
        let mut req = json!({
            "model": "m",
            "max_tokens": c.context_tokens * 4,
            "messages": [{ "role": "user", "content": "Belgeyi özetle." }]
        });
        let (_, _, tokens) = inject(&c, &s, &mut req).unwrap();
        let doc_tokens: usize = tokens.parse().unwrap();
        assert!(doc_tokens > 0 && doc_tokens <= c.doc_max_tokens, "{doc_tokens}");
    }
}
