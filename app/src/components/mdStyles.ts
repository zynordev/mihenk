import { fonts, type Theme } from '../theme';

export function mdStyles(t: Theme) {
  return {
    body: { color: t.body, fontSize: 16.5, lineHeight: 25, fontFamily: fonts.sans },
    paragraph: { marginTop: 0, marginBottom: 10 },
    heading1: { fontSize: 24, fontFamily: fonts.serifMedium, marginBottom: 8, color: t.text },
    heading2: { fontSize: 20, fontFamily: fonts.serifMedium, marginBottom: 6, color: t.text },
    heading3: { fontSize: 17, fontFamily: fonts.sansSemi, marginBottom: 4, color: t.text },
    strong: { fontFamily: fonts.sansSemi, fontWeight: 'normal' as const },
    code_inline: { backgroundColor: t.codeBg, color: t.text, borderRadius: 4, paddingHorizontal: 4, fontFamily: fonts.mono },
    fence: {
      backgroundColor: t.codeBg,
      color: t.text,
      borderColor: t.border,
      borderRadius: 10,
      padding: 12,
      fontFamily: fonts.mono,
      fontSize: 14,
    },
    code_block: {
      backgroundColor: t.codeBg,
      color: t.text,
      borderColor: t.border,
      borderRadius: 10,
      padding: 12,
      fontFamily: fonts.mono,
      fontSize: 14,
    },
    blockquote: { backgroundColor: t.surface, borderLeftColor: t.accent, borderLeftWidth: 3, paddingHorizontal: 10 },
    link: { color: t.accent, textDecorationLine: 'underline' as const },
    table: { borderColor: t.border },
    th: { borderColor: t.border, padding: 6 },
    td: { borderColor: t.border, padding: 6 },
    tr: { borderColor: t.border },
    hr: { backgroundColor: t.border },
    bullet_list_icon: { color: t.text },
    ordered_list_icon: { color: t.text },
  };
}
