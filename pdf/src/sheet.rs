//! Excel, OpenDocument and CSV tables. Beside the rows, every sheet gets a computed summary (row count,
//! sums, averages, extremes, most frequent values): a language model must not add up long columns itself,
//! and with a large table it only sees the rows that match the question.

use crate::model::{BlockKind, Unit};
use crate::office::{Builder, MAX_CHARS};
use calamine::{Data, Reader};
use std::collections::HashMap;
use std::io::Cursor;

const MAX_ROWS: usize = 50_000;
const MAX_COLS: usize = 60;
const MAX_SHEETS: usize = 60;

pub fn workbook(bytes: &[u8], _name: &str, b: &mut Builder) -> Result<(), &'static str> {
    let mut wb = calamine::open_workbook_auto_from_rs(Cursor::new(bytes)).map_err(|_| "corrupt")?;
    b.unit = Unit::Sheet;
    let mut sheets = Vec::new();
    for name in wb.sheet_names().into_iter().take(MAX_SHEETS) {
        let Ok(range) = wb.worksheet_range(&name) else { continue };
        let rows: Vec<Vec<String>> = range.rows().take(MAX_ROWS + 1).map(|r| r.iter().take(MAX_COLS).map(cell).collect()).collect();
        sheets.push((name, rows));
    }
    let many = sheets.iter().filter(|(_, r)| r.iter().flatten().any(|c| !c.is_empty())).count() > 1;
    for (name, rows) in sheets {
        table(Some(&name), rows, many, b);
    }
    Ok(())
}

fn cell(d: &Data) -> String {
    match d {
        Data::Empty => String::new(),
        Data::String(s) => s.split_whitespace().collect::<Vec<_>>().join(" "),
        Data::Float(f) => number(*f),
        Data::Int(i) => i.to_string(),
        Data::Bool(v) => if *v { "evet" } else { "hayır" }.into(),
        Data::DateTime(t) => match t.as_datetime() {
            Some(dt) if !t.is_duration() => {
                let s = dt.format("%d.%m.%Y %H:%M").to_string();
                s.strip_suffix(" 00:00").map(str::to_string).unwrap_or(s)
            }
            _ => number(t.as_f64()),
        },
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Error(_) => "#HATA".into(),
        _ => d.to_string(),
    }
}

/// Shortest plain form: no float noise ("0.30000000000000004"), no exponent for everyday sizes.
fn number(f: f64) -> String {
    if f == f.trunc() && f.abs() < 1e15 {
        return format!("{f:.0}");
    }
    let s = format!("{f:.6}");
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

pub fn csv(text: &str, b: &mut Builder) {
    b.unit = Unit::Sheet;
    let d = delimiter(text);
    table(None, records(text, d), false, b);
}

/// The separator that gives the most columns consistently in the first lines.
fn delimiter(text: &str) -> char {
    let head: String = text.lines().take(30).collect::<Vec<_>>().join("\n");
    let score = |d: char| {
        let r = records(&head, d);
        let n = r.first().map_or(0, Vec::len);
        let same = r.iter().filter(|x| x.len() == n).count();
        if n < 2 { 0 } else { same * 1000 / r.len().max(1) * 10 + n.min(50) }
    };
    [';', '\t', ',', '|'].into_iter().max_by_key(|d| (score(*d), *d == ';')).unwrap_or(',')
}

fn records(text: &str, d: char) -> Vec<Vec<String>> {
    let (mut rows, mut row, mut cur, mut quoted) = (Vec::new(), Vec::new(), String::new(), false);
    let mut it = text.chars().peekable();
    while let Some(c) = it.next() {
        match c {
            '"' if quoted && it.peek() == Some(&'"') => {
                cur.push('"');
                it.next();
            }
            '"' if quoted => quoted = false,
            '"' if cur.trim().is_empty() => {
                cur.clear();
                quoted = true;
            }
            '\n' | '\r' if !quoted => {
                if c == '\r' && it.peek() == Some(&'\n') {
                    it.next();
                }
                row.push(std::mem::take(&mut cur).trim().to_string());
                rows.push(std::mem::take(&mut row));
                if rows.len() > MAX_ROWS + 1 {
                    return rows;
                }
            }
            '\n' | '\r' => cur.push(' '),
            c if c == d && !quoted => row.push(std::mem::take(&mut cur).trim().to_string()),
            c => cur.push(c),
        }
    }
    if !cur.is_empty() || !row.is_empty() {
        row.push(cur.trim().to_string());
        rows.push(row);
    }
    rows
}

fn table(name: Option<&str>, mut rows: Vec<Vec<String>>, titled: bool, b: &mut Builder) {
    rows.retain(|r| r.iter().any(|c| !c.is_empty()));
    if rows.is_empty() {
        return;
    }
    if rows.len() > MAX_ROWS {
        rows.truncate(MAX_ROWS);
        b.cut = true;
    }
    // Columns that are empty everywhere only cost tokens.
    let w = rows.iter().map(Vec::len).max().unwrap_or(0);
    let used: Vec<usize> = (0..w).filter(|c| rows.iter().any(|r| r.get(*c).is_some_and(|v| !v.is_empty()))).collect();
    let rows: Vec<Vec<String>> = rows.into_iter().map(|r| used.iter().map(|c| r.get(*c).map_or(String::new(), |v| v.replace('|', "/"))).collect()).collect();
    b.page += 1;
    // Title lines above the real header ("2026 Satış Raporu") have far fewer cells than the table.
    let full = rows.iter().map(|r| r.iter().filter(|c| !c.is_empty()).count()).max().unwrap_or(1);
    let h = rows.iter().take(10).position(|r| r.iter().filter(|c| !c.is_empty()).count() * 2 > full).unwrap_or(0);
    if let Some(n) = name.filter(|_| titled) {
        b.push(BlockKind::Heading { level: 2 }, format!("Sayfa: {n}"));
    }
    for r in &rows[..h] {
        b.push(BlockKind::Para, r.iter().filter(|c| !c.is_empty()).cloned().collect::<Vec<_>>().join(" "));
    }
    let rows = rows[h..].to_vec();
    b.rows += rows.len().saturating_sub(1);
    if rows.len() > 2 {
        b.push(BlockKind::Para, summary(&rows));
    }
    let left = MAX_CHARS / 2;
    let mut size = 0;
    let keep = rows.iter().take_while(|r| { size += r.iter().map(String::len).sum::<usize>(); size < left }).count();
    b.cut |= keep < rows.len();
    b.push(BlockKind::Table { rows: rows.into_iter().take(keep.max(1)).collect() }, String::new());
}

/// "1.234,56", "1,234.56", "%12", "₺ 45", "(300)" -> number. Codes such as "0532…" and dates are not numbers.
pub fn parse_num(s: &str) -> Option<f64> {
    let t = s.trim().trim_start_matches(['₺', '$', '€', '%']).trim_end_matches(['₺', '$', '€', '%']);
    let t = t.trim().trim_end_matches("TL").trim_end_matches("TRY").trim();
    let (t, neg) = match t.strip_prefix('(').and_then(|x| x.strip_suffix(')')) { Some(x) => (x, true), None => (t, false) };
    let t = t.replace(['\u{a0}', ' '], "");
    let digits = t.trim_start_matches(['-', '+']);
    if digits.is_empty() || digits.len() > 20 || !digits.starts_with(|c: char| c.is_ascii_digit()) || digits.chars().any(|c| !c.is_ascii_digit() && c != '.' && c != ',') {
        return None;
    }
    if digits.len() > 1 && digits.starts_with('0') && digits.as_bytes()[1].is_ascii_digit() {
        return None;
    }
    let (dots, commas) = (digits.matches('.').count(), digits.matches(',').count());
    let grouped = |sep: char| digits.split(sep).skip(1).all(|g| g.split(['.', ',']).next().is_some_and(|x| x.len() == 3));
    let plain = match (dots, commas) {
        (0, 0) => t,
        (_, 1) if dots > 0 && digits.rfind(',') > digits.rfind('.') => t.replace('.', "").replace(',', "."),
        (1, _) if commas > 0 => t.replace(',', ""),
        (0, 1) => t.replace(',', "."),
        (0, _) if grouped(',') => t.replace(',', ""),
        (1, 0) => t,
        (_, 0) if grouped('.') => t.replace('.', ""),
        _ => return None,
    };
    plain.parse::<f64>().ok().map(|v| if neg { -v } else { v })
}

/// In a Turkish column "1.500" means fifteen hundred: true when every dotted value looks like a thousands group.
fn dot_groups(col: &[&str]) -> bool {
    let dotted: Vec<&&str> = col.iter().filter(|c| c.contains('.')).collect();
    !dotted.is_empty()
        && col.iter().all(|c| {
            let c = c.trim_matches(|x: char| !x.is_ascii_digit());
            c.split(',').next().unwrap_or("").split('.').skip(1).all(|g| g.len() == 3)
        })
}

fn summary(rows: &[Vec<String>]) -> String {
    let body = &rows[1..];
    let mut out = vec![format!("Özet (sunucuda hesaplandı): {} satır, {} sütun.", body.len(), rows[0].len())];
    for (c, head) in rows[0].iter().enumerate() {
        let head = if head.is_empty() { format!("{}. sütun", c + 1) } else { head.clone() };
        // A total row at the bottom would double every sum.
        let is_total = |r: &Vec<String>| r.iter().find(|x| !x.is_empty()).is_some_and(|x| { let f = crate::clean::fold(x); f.starts_with("toplam") || f.starts_with("genel toplam") || f == "total" });
        let col: Vec<&str> = body.iter().filter(|r| !is_total(r)).filter_map(|r| r.get(c)).map(String::as_str).filter(|v| !v.is_empty()).collect();
        if col.is_empty() {
            continue;
        }
        let tr = dot_groups(&col);
        let nums: Vec<f64> = col.iter().filter_map(|v| if tr { parse_num(&v.replace('.', "")) } else { parse_num(v) }).collect();
        if nums.len() * 10 >= col.len() * 9 {
            let sum: f64 = nums.iter().sum();
            let (lo, hi) = nums.iter().fold((f64::MAX, f64::MIN), |(l, h), v| (l.min(*v), h.max(*v)));
            let note = if nums.len() < col.len() { format!(", {} değer sayı değil", col.len() - nums.len()) } else { String::new() };
            out.push(format!("{head}: toplam {}, ortalama {}, en az {}, en çok {}, {} değer{note}", number(sum), number((sum / nums.len() as f64 * 100.0).round() / 100.0), number(lo), number(hi), nums.len()));
        } else {
            let mut n: HashMap<&str, usize> = HashMap::new();
            for v in &col {
                *n.entry(v).or_default() += 1;
            }
            let kinds = n.len();
            // Names and free text are different in every row; only repeating values are worth counting.
            if kinds <= 40 && kinds * 2 <= col.len() {
                let mut v: Vec<_> = n.into_iter().collect();
                v.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
                let more = if v.len() > 12 { format!(" ve {} değer daha", v.len() - 12) } else { String::new() };
                out.push(format!("{head}: {}{more}", v.iter().take(12).map(|(k, n)| format!("{k} ({n})")).collect::<Vec<_>>().join(", ")));
            }
        }
        if out.len() > 25 {
            break;
        }
    }
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turkish_numbers() {
        for (s, v) in [("1.234,56", 1234.56), ("1,234.56", 1234.56), ("12,5", 12.5), ("12.5", 12.5), ("₺ 1.250.000", 1_250_000.0), ("%18", 18.0), ("(300)", -300.0), ("45 TL", 45.0), ("-7", -7.0)] {
            assert_eq!(parse_num(s), Some(v), "{s}");
        }
        for s in ["05321234567", "12.05.2026", "abc", "", "3a", "1.2.3"] {
            assert_eq!(parse_num(s), None, "{s}");
        }
    }

    #[test]
    fn csv_quotes_and_delimiter() {
        let t = "Ad;Not;Tutar\n\"Ali; Veli\";\"çok \"\"iyi\"\"\";1.500\nAyşe;;2.500\n";
        assert_eq!(delimiter(t), ';');
        assert_eq!(records(t, ';')[1], ["Ali; Veli", "çok \"iyi\"", "1.500"]);
        assert_eq!(delimiter("a,b\n\"1,5\",2\n3,4"), ',');
    }

    #[test]
    fn summary_adds_up() {
        let r = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        let s = summary(&[r(&["Şehir", "Tutar"]), r(&["Ankara", "1.500"]), r(&["Ankara", "2.500"]), r(&["İzmir", "1.000"]), r(&["İzmir", "3.000"]), r(&["Toplam", "8.000"])]);
        assert!(s.contains("Tutar: toplam 8000, ortalama 2000, en az 1000, en çok 3000, 4 değer"), "{s}");
        assert!(s.contains("Şehir: Ankara (2), İzmir (2)"), "{s}");
    }

    #[test]
    fn title_rows_and_empty_columns() {
        let mut b = Builder::default();
        csv("2026 Raporu;;;\nAd;;Puan;Sınıf\nAli;;90;A\nVeli;;80;B\n", &mut b);
        assert_eq!(b.blocks[0].text, "2026 Raporu");
        assert!(matches!(&b.blocks.last().unwrap().kind, BlockKind::Table { rows } if rows[0] == ["Ad", "Puan", "Sınıf"] && rows.len() == 3));
        assert_eq!(b.rows, 2);
    }
}
