export function onayla(baslik: string, metin: string, evet: () => void) {
  if (window.confirm(`${baslik}\n\n${metin}`)) evet();
}
