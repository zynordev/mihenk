//! Text normalization: Unicode cleanup, whitespace, hyphenation and Turkish-aware folding.

use unicode_normalization::UnicodeNormalization;

/// NFKC (turns ligatures like "ﬁ" into "fi", full-width digits into ASCII), drops control,
/// zero-width and soft-hyphen characters, unifies odd spaces and collapses whitespace runs.
pub fn normalize(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut pending_space = false;
    for c in s.nfkc() {
        let c = match c {
            '\u{00AD}' | '\u{200B}' | '\u{200C}' | '\u{200D}' | '\u{2060}' | '\u{FEFF}' => continue,
            '\u{2010}' | '\u{2011}' => '-',
            '\u{00A0}' | '\u{2000}'..='\u{200A}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\t' => ' ',
            '\u{FFFD}' => continue,
            c if c.is_control() && c != '\n' => continue,
            c => c,
        };
        if c == ' ' || c == '\n' {
            pending_space = !out.is_empty();
            continue;
        }
        if pending_space {
            out.push(' ');
            pending_space = false;
        }
        out.push(c);
    }
    collapse_leaders(&out)
}

/// Table-of-contents dot leaders ("Giriş ........ 3") cost many tokens and carry nothing.
fn collapse_leaders(s: &str) -> String {
    if !s.contains("....") && !s.contains("_____") && !s.contains("····") {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut run = 0usize;
    let mut run_char = ' ';
    let flush = |out: &mut String, run: usize, ch: char| {
        if run >= 4 {
            if !out.ends_with(' ') {
                out.push(' ');
            }
            out.push('…');
            out.push(' ');
        } else {
            for _ in 0..run {
                out.push(ch);
            }
        }
    };
    for c in s.chars() {
        if matches!(c, '.' | '_' | '·') && (run == 0 || c == run_char) {
            run += 1;
            run_char = c;
            continue;
        }
        flush(&mut out, run, run_char);
        run = 0;
        if c == ' ' && out.ends_with(' ') {
            continue;
        }
        out.push(c);
    }
    flush(&mut out, run, run_char);
    out.trim().to_string()
}

/// Joins two lines of one paragraph, undoing end-of-line hyphenation ("kay-\nnaklanmaktadır").
pub fn join_lines(a: &mut String, b: &str) {
    if a.is_empty() {
        a.push_str(b);
        return;
    }
    let ends_hyphen = a.ends_with('-') && a.chars().rev().nth(1).is_some_and(|c| c.is_alphabetic());
    let next_lower = b.chars().next().is_some_and(|c| c.is_lowercase());
    if ends_hyphen && next_lower {
        a.pop();
        a.push_str(b);
    } else if ends_hyphen {
        // A compound split at its own hyphen ("Elektrik-\nElektronik") keeps the hyphen, loses the gap.
        a.push_str(b);
    } else {
        a.push(' ');
        a.push_str(b);
    }
}

/// Turkish-aware lowercase + diacritic folding for search: "İSTANBUL'da" -> "istanbul'da", "çığ" -> "cig".
pub fn fold(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        let f = match c {
            'I' | 'ı' => 'i',
            'İ' | 'î' | 'Î' | 'í' => 'i',
            'Ç' | 'ç' => 'c',
            'Ğ' | 'ğ' => 'g',
            'Ö' | 'ö' | 'ô' => 'o',
            'Ş' | 'ş' => 's',
            'Ü' | 'ü' | 'û' | 'Û' => 'u',
            'Â' | 'â' | 'á' => 'a',
            'é' | 'ê' | 'è' => 'e',
            c => {
                for l in c.to_lowercase() {
                    out.push(l);
                }
                continue;
            }
        };
        out.push(f);
    }
    out
}

/// Key used to spot running headers/footers: folded, digits replaced, whitespace removed.
pub fn repeat_key(s: &str) -> String {
    fold(s)
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| if c.is_ascii_digit() { '#' } else { c })
        .collect()
}

/// Key used to spot verbatim duplicate body paragraphs across pages (digits are preserved).
pub fn exact_key(s: &str) -> String {
    fold(s).chars().filter(|c| !c.is_whitespace()).collect()
}

/// "3", "- 3 -", "3/12", "Sayfa 3 / 12", "Page 3 of 12", "iii" ...
pub fn is_page_number(s: &str) -> bool {
    let f = fold(s.trim());
    let t = f.trim_matches(|c: char| c == '-' || c == '–' || c == '—' || c.is_whitespace() || c == '|');
    if t.is_empty() {
        return false;
    }
    let t = t
        .strip_prefix("sayfa")
        .or_else(|| t.strip_prefix("page"))
        .or_else(|| t.strip_prefix("s."))
        .unwrap_or(t)
        .trim();
    let words: Vec<&str> = t.split(|c: char| c.is_whitespace() || c == '/').filter(|w| !w.is_empty()).collect();
    if words.is_empty() || words.len() > 3 {
        return false;
    }
    let num = |w: &str| w.chars().all(|c| c.is_ascii_digit()) && w.len() <= 4;
    let roman = |w: &str| w.len() <= 6 && w.chars().all(|c| matches!(c, 'i' | 'v' | 'x' | 'l'));
    match words.as_slice() {
        [a] => num(a) || roman(a),
        [a, b] => num(a) && num(b),
        [a, of, b] => num(a) && num(b) && (*of == "of" || *of == "/"),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_ligatures_and_spaces() {
        assert_eq!(normalize("ef\u{FB01}cient \u{00A0}  test\u{00AD}ing\n"), "efficient testing");
    }

    #[test]
    fn collapses_dot_leaders() {
        assert_eq!(normalize("Giriş ............ 3"), "Giriş … 3");
        assert_eq!(normalize("v1.2.3"), "v1.2.3");
    }

    #[test]
    fn dehyphenates_only_real_breaks() {
        let mut a = "büyük bölümü kay-".to_string();
        join_lines(&mut a, "naklanmaktadır");
        assert_eq!(a, "büyük bölümü kaynaklanmaktadır");
        let mut b = "Elektrik-".to_string();
        join_lines(&mut b, "Elektronik");
        assert_eq!(b, "Elektrik-Elektronik");
    }

    #[test]
    fn folds_turkish() {
        assert_eq!(fold("İSTANBUL'da Çığ ŞÜPHE"), "istanbul'da cig suphe");
    }

    #[test]
    fn page_numbers() {
        for s in ["3", "- 12 -", "3 / 12", "Sayfa 3 / 12", "Page 4 of 20", "iv"] {
            assert!(is_page_number(s), "{s}");
        }
        for s in ["2025 yılında", "Tablo 3", "3. Değerlendirme", ""] {
            assert!(!is_page_number(s), "{s}");
        }
    }
}
