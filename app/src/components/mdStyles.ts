import { createElement, type ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import type { ASTNode, RenderRules } from 'react-native-markdown-display';
import { fonts, type Theme } from '../theme';

export function mdStyles(t: Theme) {
  return {
    body: { color: t.body, fontSize: 17, lineHeight: 27, fontFamily: fonts.sans },
    paragraph: { marginTop: 0, marginBottom: 12 },
    heading1: { fontSize: 25, lineHeight: 33, fontFamily: fonts.serifMedium, marginTop: 14, marginBottom: 8, color: t.text },
    heading2: { fontSize: 21, lineHeight: 28, fontFamily: fonts.serifMedium, marginTop: 12, marginBottom: 6, color: t.text },
    heading3: { fontSize: 17.5, lineHeight: 25, fontFamily: fonts.sansSemi, marginTop: 10, marginBottom: 5, color: t.text },
    strong: { fontFamily: fonts.sansSemi, fontWeight: 'normal' as const },
    em: { fontStyle: 'italic' as const },
    bullet_list: { marginBottom: 10 },
    ordered_list: { marginBottom: 10 },
    list_item: { marginBottom: 5 },
    bullet_list_icon: { color: t.muted, marginLeft: 6, marginRight: 10 },
    ordered_list_icon: { color: t.muted, marginLeft: 4, marginRight: 8 },
    code_inline: {
      backgroundColor: t.codeBg,
      color: t.text,
      borderWidth: 0,
      borderRadius: 6,
      paddingHorizontal: 5,
      paddingVertical: 1,
      fontFamily: fonts.mono,
      fontSize: 14.5,
    },
    fence: {
      backgroundColor: t.codeBg,
      color: t.text,
      borderColor: t.border,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 12,
      padding: 14,
      marginVertical: 8,
      fontFamily: fonts.mono,
      fontSize: 13.5,
      lineHeight: 21,
    },
    code_block: {
      backgroundColor: t.codeBg,
      color: t.text,
      borderColor: t.border,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 12,
      padding: 14,
      marginVertical: 8,
      fontFamily: fonts.mono,
      fontSize: 13.5,
      lineHeight: 21,
    },
    blockquote: {
      backgroundColor: t.surface,
      borderLeftColor: t.accent,
      borderLeftWidth: 3,
      paddingHorizontal: 14,
      paddingVertical: 8,
      marginLeft: 0,
      marginVertical: 8,
      borderTopRightRadius: 8,
      borderBottomRightRadius: 8,
    },
    link: { color: t.accent, textDecorationLine: 'underline' as const },
    table: { borderColor: t.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, marginVertical: 8, overflow: 'hidden' as const },
    th: { borderColor: t.border, padding: 8 },
    td: { borderColor: t.border, padding: 8 },
    tr: { borderColor: t.border, borderBottomWidth: StyleSheet.hairlineWidth },
    hr: { backgroundColor: t.border, height: StyleSheet.hairlineWidth, marginVertical: 14 },
  };
}

/**
 * react-native-markdown-display varsayilan kurallarinda selectable prop'u yoktur.
 * textgroup (tum paragraf/baslik/liste/tablo/alinti metinleri) ve kod bloklarini
 * selectable yaparak Android'de basili tutma ile metin secme ve sistem kopyalama menusunu acar.
 */
export function mdRules(t: Theme): RenderRules {
  const renderCode = (node: ASTNode, _children: ReactNode[], _parent: ASTNode[], styles: any, inheritedStyles: any = {}) => {
    let { content } = node;
    if (typeof content === 'string' && content.charAt(content.length - 1) === '\n') {
      content = content.substring(0, content.length - 1);
    }
    const style = node.type === 'fence' ? styles.fence : styles.code_block;
    return createElement(Text, { key: node.key, selectable: true, selectionColor: t.selection, style: [inheritedStyles, style] }, content);
  };

  return {
    textgroup: (node, children, parent, styles) => {
      const inHeading = parent?.some((p) => p.type.startsWith('heading'));
      return createElement(
        Text,
        {
          key: node.key,
          selectable: true,
          selectionColor: t.selection,
          style: inHeading
            ? styles.textgroup
            : [styles.textgroup, { fontSize: 17, lineHeight: 27, fontFamily: fonts.sans, color: t.body }],
        },
        children,
      );
    },
    code_block: renderCode,
    fence: renderCode,
  };
}
