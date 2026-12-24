/**
 * The list at the top of `/wiki/moves/` (doc 101 §4 and §8, ticket 6): every
 * move of the game in one table, by name. The page itself is the `moves` wiki
 * section's, written by `pages/wiki-sections/`, which draws this list between
 * the section's summary and its topics.
 *
 * A move's name opens its own page (`movePath`). A move with no page opens its
 * row on its type's page (`moveHref`), and says why it has none under its
 * name: the game withholds it, or nobody learns it (`noPageText`).
 *
 * The list has no ids. The headings under it keep theirs (`#range`,
 * `#withheld-moves`), and `/wiki/moves/<type>/#<move>` stays the one address
 * of a move's row. It is not a `searchRows` page either: each move
 * is in the search once already, by its page or its row on its type's.
 *
 * On a phone `site.css` (`.site-move-list`) draws each row as a short block,
 * so nothing scrolls sideways. The column headings are out of sight there, so
 * each cell carries its own in `data-label`; the category needs none. The
 * roles repeat what the elements mean because a browser may drop a table's
 * meaning once its display is no longer a table's.
 */
import { moveFacts, type MoveFacts } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext } from '../../core/page.ts';
import { moveHref, movePage, noPageText, rangeLabel } from './page.ts';

/** The list's caption, which also names the box it scrolls in. */
export const MOVE_LIST_CAPTION = 'Moves, by name';

/** The column headings, in order: the type pages' own, and the type. */
export const MOVE_LIST_HEADINGS = ['Move', 'Type', 'Category', 'Power', 'Accuracy', 'PP', 'Range'] as const;

function row(move: MoveFacts, site: SiteContext): Html {
    const why = noPageText(move, site);
    return html`<tr role="row"><th role="rowheader" scope="row">${site.link(movePage(move, site) ?? moveHref(move), move.name)}${
        why && html` <small>${why}</small>`
    }</th><td role="cell" data-label="Type">${move.type}</td><td role="cell">${move.category}</td><td role="cell" data-label="Power">${
        move.power
    }</td><td role="cell" data-label="Accuracy">${move.accuracy}</td><td role="cell" data-label="PP">${
        move.pp
    }</td><td role="cell" data-label="Range">${rangeLabel(move.range)}</td></tr>
`;
}

/** Every move, by name. */
export function renderMoveList(site: SiteContext): Html {
    return html`<table class="site-move-list" role="table">
<caption>${MOVE_LIST_CAPTION}</caption>
<thead role="rowgroup"><tr role="row">${MOVE_LIST_HEADINGS.map(heading => html`<th role="columnheader" scope="col">${heading}</th>`)}</tr></thead>
<tbody role="rowgroup">
${moveFacts().map(move => row(move, site))}</tbody>
</table>
`;
}
