/**
 * Folds text for name search, so a query matches however it was typed: case, accents and the
 * Turkish dotted/dotless i are ignored ("sukru" finds "Şükrü", "ivan" finds "Ivan" under any UI
 * locale, "ISIK" finds "Işık").
 */
export function foldForSearch(text: string) {
  return text
    .replace(/[İIı]/g, "i")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}
