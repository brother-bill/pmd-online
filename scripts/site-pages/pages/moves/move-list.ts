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
 * Over it stand the filters (ticket 7): a form that its script,
 * `move-filters.ts`, shows and runs. Without the script it stays hidden and
 * the whole list is there. Each control's `name` is its word in a shared
 * address (`/wiki/moves/?type=fire`), and each option's its value there, so
 * neither may change once shipped. The page names `/wiki/moves/` as its real
 * address whatever the filters are. The script's contract, which this file
 * writes and `move-filters.spec.ts` holds: `[data-move-filters]` with
 * `data-learners` (who learns what, `move-learners.ts`), its status line
 * `[data-move-count]` and its button `[data-move-clear]`; an option of a
 * column's filter matches the cell that says the same words, or its
 * `data-cell`, or a power from `data-min` to `data-max`.
 *
 * On a phone `site.css` (`.site-move-list`) draws each row as a short block,
 * so nothing scrolls sideways. The column headings are out of sight there, so
 * each cell carries its own in `data-label`; the category needs none. The
 * roles repeat what the elements mean because a browser may drop a table's
 * meaning once its display is no longer a table's.
 */
import { fileURLToPath, URL } from 'node:url';

import { MOVE_TYPES, moveFacts, RANGE_MEANINGS, RULE_POWER, type MoveFacts } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import type { PMDMoveRange } from '../../../../src/app/shared/lib/pokemon-data/pmd-types.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext } from '../../core/page.ts';
import { moveHref, movePage, noPageText, rangeLabel } from './page.ts';

/** The list's caption, which also names the box it scrolls in. */
export const MOVE_LIST_CAPTION = 'Moves, by name';

/** The column headings, in order: the type pages' own, and the type. */
export const MOVE_LIST_HEADINGS = ['Move', 'Type', 'Category', 'Power', 'Accuracy', 'PP', 'Range'] as const;

/** The filters' script. */
export const MOVE_FILTERS_SCRIPT = fileURLToPath(new URL('./move-filters.ts', import.meta.url));

/** One choice of a filter: its value in the address, its words, and what it matches when that is not the words. */
interface FilterOption {
    value: string;
    label: string;
    /** The cell it matches. */
    cell?: string;
    /** The powers it matches, both ends included. */
    min?: number;
    max?: number;
}

/** The powers to choose from: four bands of about the same size, then the words the Power column uses. */
export const POWER_OPTIONS: readonly FilterOption[] = [
    { value: 'under-50', label: 'Under 50', min: 1, max: 49 },
    { value: '50-79', label: '50 to 79', min: 50, max: 79 },
    { value: '80-99', label: '80 to 99', min: 80, max: 99 },
    { value: '100-up', label: '100 or more', min: 100 },
    { value: 'varies', label: RULE_POWER.other },
    { value: 'fixed', label: RULE_POWER.fixed },
    { value: 'ko', label: RULE_POWER.ohko },
    { value: 'none', label: 'None', cell: '—' },
];

/** The ways to learn a move, by the values `move-filters.ts` knows. */
const HOW_OPTIONS: readonly FilterOption[] = [
    { value: 'level', label: 'By level' },
    { value: 'tm', label: 'From a TM' },
    { value: 'egg', label: 'As an egg move' },
];

/** The ranges some move has, in the ranges' own order. */
function rangeOptions(): FilterOption[] {
    const used = new Set(moveFacts().map(move => move.range));
    return (Object.keys(RANGE_MEANINGS) as PMDMoveRange[]).filter(range => used.has(range)).map(range => ({ value: range, label: rangeLabel(range) }));
}

function selectField(label: string, name: string, any: string, options: readonly FilterOption[]): Html {
    return html`<label>${label}<select name="${name}"><option value="">${any}</option>${options.map(
        ({ value, label: words, cell, min, max }) =>
            html`<option value="${value}"${cell !== undefined && html` data-cell="${cell}"`}${min !== undefined && html` data-min="${min}"`}${
                max !== undefined && html` data-max="${max}"`
            }>${words}</option>`,
    )}</select></label>
`;
}

/** The filters, hidden until their script shows them. */
function renderFilters(site: SiteContext): Html {
    const sameWords = (words: readonly string[]) => words.map(label => ({ value: label.toLowerCase(), label }));
    return html`<div data-move-filters${site.data && html` data-learners="${site.data}"`} hidden>
<form class="site-filters" aria-label="Filter the moves">
<label>Name<input type="search" name="name" autocomplete="off" spellcheck="false"></label>
${selectField('Type', 'type', 'Any type', sameWords(MOVE_TYPES))}${selectField('Category', 'category', 'Any category', sameWords(['Physical', 'Special', 'Status']))}${
        selectField('Power', 'power', 'Any power', POWER_OPTIONS)
    }${selectField('Range', 'range', 'Any range', rangeOptions())}<label>Learned by<input type="text" name="learned-by" list="move-learner-names" spellcheck="false"></label>
<datalist id="move-learner-names"></datalist>
${selectField('How it learns it', 'how', 'Any way', HOW_OPTIONS)}</form>
<div class="site-filter-count">
<p id="move-filter-count" role="status" data-move-count></p>
<button class="site-button" type="button" data-move-clear>Clear the filters</button>
</div>
</div>
`;
}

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

/** Every move, by name, under its filters. */
export function renderMoveList(site: SiteContext): Html {
    return html`${renderFilters(site)}<table class="site-move-list" role="table">
<caption>${MOVE_LIST_CAPTION}</caption>
<thead role="rowgroup"><tr role="row">${MOVE_LIST_HEADINGS.map(heading => html`<th role="columnheader" scope="col">${heading}</th>`)}</tr></thead>
<tbody role="rowgroup">
${moveFacts().map(move => row(move, site))}</tbody>
</table>
`;
}
