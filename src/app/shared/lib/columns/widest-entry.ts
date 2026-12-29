/** A full-width glyph (kana, kanji) takes about the room of two Latin letters. */
const FULL_WIDTH_FROM = 0x2e80;

function roughWidth(text: string): number {
    let width = 0;
    for (const glyph of text) width += (glyph.codePointAt(0) ?? 0) >= FULL_WIDTH_FROM ? 2 : 1;
    return width;
}

/** `text` as the inside of a CSS string: the two characters that could end it, and line breaks, escaped. */
function cssEscaped(text: string): string {
    return text.replace(/["\\]/g, '\\$&').replace(/[\n\r\f]+/g, ' ');
}

/**
 * A list column's entries as one CSS string, an entry per line, for the
 * `.pmd-col` cells of `styles.scss`: each cell draws the string invisibly
 * under its own text, so the browser makes every cell of the column as wide
 * as the widest entry of the WHOLE list, in the font, language and size it is
 * drawn in, whatever row it is in and whichever rows a paged list shows.
 *
 * `none` when no row has an entry: the cell then takes no width. Entries under
 * half the longest one's length are left out (a proportional face never makes
 * those the widest), so a hundred names stay a short string.
 */
export function widestEntry(entries: Iterable<string>): string {
    const unique = [...new Set(entries)].filter(entry => entry !== '');
    if (unique.length === 0) return 'none';
    const longest = Math.max(...unique.map(roughWidth));
    // "\a " is a line break in a CSS string; the space ends the escape.
    return `"${unique.filter(entry => roughWidth(entry) * 2 >= longest).map(cssEscaped).join('\\a ')}"`;
}
