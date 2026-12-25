#import "@preview/cmarker:0.1.10"
#import "@preview/mitex:0.2.8": mitex

#let veri = json("belge.json")
#let vurgu = rgb("#b4161f")
#let soluk = rgb("#6b6b6b")
#let cizgi = rgb("#d9d6cf")

#set document(title: veri.baslik, author: "Mihenk")
#set text(font: ("Barlow", "Noto Sans", "Noto Sans Arabic", "Noto Sans SC", "Noto Sans Thai", "Noto Emoji"), size: 10.5pt, lang: "tr", fill: rgb("#1b1b1b"))
#set par(justify: true, leading: 0.72em, spacing: 1.05em)
#set page(
  paper: "a4",
  margin: (x: 2.2cm, top: 2.2cm, bottom: 2.3cm),
  footer: context {
    set text(size: 8pt, fill: soluk)
    line(length: 100%, stroke: 0.5pt + cizgi)
    v(-4pt)
    grid(columns: (1fr, auto), [Mihenk · #veri.model ile oluşturuldu, bilgileri doğrulayın · #veri.tarih], [#counter(page).display() / #counter(page).final().first()])
  },
)
#set heading(numbering: none)
#show heading: set par(justify: false)
#show heading: set text(weight: "semibold")
#show heading.where(level: 1): it => block(above: 1.6em, below: 0.9em, text(size: 16pt, it.body))
#show heading.where(level: 2): it => block(above: 1.4em, below: 0.75em, text(size: 13pt, it.body))
#show heading.where(level: 3): it => block(above: 1.3em, below: 0.8em, text(size: 11.5pt, it.body))
#set list(indent: 0.4em, body-indent: 0.6em, spacing: 0.75em, marker: (text(fill: vurgu)[•], text(fill: soluk)[–]))
#set enum(indent: 0.4em, body-indent: 0.6em, spacing: 0.75em)
#show link: it => if type(it.dest) == str and it.dest.match(regex("^(https?://|mailto:)")) != none { text(fill: vurgu, it) } else { it.body }
#show raw: set text(font: "IBM Plex Mono", size: 9pt)
#show raw.where(block: true): it => block(width: 100%, fill: rgb("#f5f3ee"), stroke: 0.5pt + cizgi, radius: 4pt, inset: 9pt, { set par(justify: false); it })
#show raw.where(block: false): it => box(fill: rgb("#f5f3ee"), inset: (x: 2.5pt), outset: (y: 2.5pt), radius: 2pt, it)
#set table(stroke: 0.5pt + cizgi, inset: 6pt, fill: (_, y) => if y == 0 { rgb("#f5f3ee") })
#show table.cell: set par(justify: false)
#show table.cell: set text(size: 9.5pt)
#show table.cell.where(y: 0): set text(weight: "semibold")
#show quote.where(block: true): it => block(width: 100%, stroke: (left: 2.5pt + vurgu), inset: (left: 10pt, y: 3pt), text(fill: rgb("#444444"), it.body))
#show figure: set block(breakable: true)

#block(below: 1.4em, {
  set par(justify: false, leading: 0.5em)
  text(size: 22pt, weight: "bold", veri.baslik)
  v(-6pt)
  line(length: 2.6cm, stroke: 2.5pt + vurgu)
})

#cmarker.render(
  veri.metin,
  raw-typst: false,
  set-document-title: false,
  h1-level: 1,
  math: if veri.formul { mitex } else { (body, block: false) => raw(body, block: block) },
  scope: (image: (path, alt: none, ..x) => text(fill: soluk, if alt == none [\[görsel\]] else [\[görsel: #alt\]])),
  html: (img: ("void", attrs => none)),
)

#if veri.kaynaklar.len() > 0 {
  heading(level: 2)[Kaynaklar]
  set text(size: 9.5pt)
  set par(justify: false)
  enum(..veri.kaynaklar.map(k => [#k.baslik #if k.url != "" { linebreak(); link(k.url, text(size: 8.5pt, k.url)) }]))
}
