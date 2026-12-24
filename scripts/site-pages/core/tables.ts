/**
 * The box around every table of a static page. A table wider than a phone
 * scrolls sideways inside its box, so the page itself never does.
 *
 * `renderPage` boxes a page's whole body, so a page module writes a plain
 * `<table>` and cannot forget the box. The box takes keyboard focus (the
 * arrow keys scroll it) and is named after its table: the caption, else the
 * nearest heading above. It is a group, not a region: a page of twenty tables
 * would otherwise be a page of twenty landmarks. On a wide screen `site.css`
 * takes the box, and its tab stop, away again.
 */

const TABLE = /<table\b[\s\S]*?<\/table>/g;
const BOX = /<div class="site-table"[^>]*>(<table\b[\s\S]*?<\/table>)<\/div>/g;

/** The words of rendered markup, safe inside a double-quoted attribute (its entities are kept as they are). */
function labelText(markup: string): string {
    return markup
        .replace(/<[^>]*>/g, ' ')
        .replace(/"/g, '&quot;')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Rendered body markup with every table in its box. `fallback` (markup) names a table with no caption and no heading above it. */
export function boxTables(markup: string, fallback: string): string {
    return markup.replace(TABLE, (table, offset: number) => {
        const caption = /<caption\b[^>]*>([\s\S]*?)<\/caption>/.exec(table)?.[1];
        const heading = () => [...markup.slice(0, offset).matchAll(/<h[2-6]\b[^>]*>([\s\S]*?)<\/h[2-6]>/g)].at(-1)?.[1];
        const label = labelText(caption ?? heading() ?? fallback);
        return `<div class="site-table" role="group" aria-label="${label}" tabindex="0">${table}</div>`;
    });
}

/** The markup as it was before {@link boxTables}: the boxes are the frame's, not the page's text (`lastmod.ts`). */
export function unboxTables(markup: string): string {
    return markup.replace(BOX, '$1');
}
