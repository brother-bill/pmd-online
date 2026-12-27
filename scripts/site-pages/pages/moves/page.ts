/**
 * `/wiki/moves/<type>/` (#5123): one page per move type, under the `moves`
 * wiki section's page (`/wiki/moves/`, written by `pages/wiki-sections/`).
 *
 * The facts, and the words for them, are `features/wiki/lib/move-facts.ts`,
 * which the game's wiki reads too; this module only lays them out.
 *
 * The moves are the ones the wiki's own Moves section counts: every
 * generation-9 move of `pmdGenerations` (`MOVE_SUPPORT.total`). Each is one
 * table row, anchored by its name in @pkmn's id form (`moveAnchor`:
 * `/wiki/moves/fire/#flamethrower`), with:
 * - its category, power, accuracy, PP and range as the engine resolves the
 *   move (`getPMDMove`: the generated Explorers of Sky data in
 *   `pmd-move-data.generated.ts` under the hand overrides, then the canon
 *   ranges). Power is the move card's number, or `Varies` / `Fixed` / `KO`
 *   for a move whose damage follows a rule (`moveDamageRule`) rather than a
 *   power; an accuracy of 0 is a sure hit. The range is the move card's own
 *   word (`dungeon.hud.moves.range.*` in `public/i18n/en.json`), explained
 *   under the table;
 * - what it does, `moveDetails(...).description`: this game's line in
 *   `pmd-move-descriptions.ts` (or a hand override's), @pkmn's short
 *   description for a move that table does not cover;
 * - whether it works in the game, `isMoveImplemented`, and for a withheld
 *   move the reason the in-game wiki gives (`blockedReason`, the buckets of
 *   its `BLOCKED_MOVES` table);
 * - a Discuss button to the move's Discord post (`discussButton`, by the row's
 *   id), under what the move does. Not a column of its own: a ninth column
 *   made the page itself scroll sideways on a 1024px screen, where the table
 *   has no scroll box (`site.css`).
 *
 * A move with a page of its own (`pages/move/`: every move a Pokémon learns
 * here) has its name linked there, and its search result is that page. The
 * row stays, so an old link to it still lands. Any other move's "In the game"
 * cell says why it has no page (`withheldReason`, `unlearnedText`), and the
 * site search opens its row here (`searchRows`).
 *
 * Every other page names a move with `moveLink`: a species page's moves
 * (`pages/pokemon/`), a TM's (`pages/items/`) and the list on `/wiki/moves/`
 * open the move's own page, or its row here when it has none.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

import type { TypeName } from '@pkmn/data';

import {
    inGameText,
    MOVE_TYPES,
    NO_DESCRIPTION,
    RANGE_MEANINGS,
    RULE_POWER,
    typeMoves,
    unlearnedText,
    type MoveFacts,
} from '../../../../src/app/features/wiki/lib/move-facts.ts';
import type { PMDMoveRange } from '../../../../src/app/shared/lib/pokemon-data/pmd-types.ts';
import { discussButton, discussForm } from '../../core/discuss-button.ts';
import { itemListNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage, SitePath } from '../../core/page.ts';
import { speciesSlug } from '../dungeons/wiki-data.ts';

/** The `moves` wiki section's page, which these pages sit under. */
export const PARENT_PATH = '/wiki/moves/';

/** The site path of a type's page. */
export function typePath(type: string): SitePath {
    return `${PARENT_PATH}${type.toLowerCase()}/`;
}

/** The English pack the range words come from. */
const EN_PACK = fileURLToPath(new URL('../../../../public/i18n/en.json', import.meta.url));

/** The move card's word for each range (`dungeon.hud.moves.range.*`). */
function readRangeLabels(): Readonly<Record<PMDMoveRange, string>> {
    const pack = JSON.parse(readFileSync(EN_PACK, 'utf8')) as { dungeon?: { hud?: { moves?: { range?: Record<string, unknown> } } } };
    const labels = pack.dungeon?.hud?.moves?.range ?? {};
    const out = {} as Record<PMDMoveRange, string>;
    for (const range of Object.keys(RANGE_MEANINGS) as PMDMoveRange[]) {
        const label = labels[range];
        if (typeof label !== 'string') throw new Error(`en.json has no dungeon.hud.moves.range.${range}`);
        out[range] = label;
    }
    return out;
}

let rangeLabels: Readonly<Record<PMDMoveRange, string>> | undefined;

/** The move card's word for a range. */
export function rangeLabel(range: PMDMoveRange): string {
    return (rangeLabels ??= readRangeLabels())[range];
}

/** The link to a move's row. */
export function moveHref(move: Pick<MoveFacts, 'id' | 'type'>): string {
    return `${typePath(move.type)}#${move.id}`;
}

/**
 * A move's own page (`pages/move/`), its words hyphenated as a species' are:
 * `/wiki/move/u-turn/`. Not under `/wiki/moves/`, where `psychic/` is the
 * type's page. Only a move somebody learns has one: ask {@link movePage}.
 */
export function movePath(move: Pick<MoveFacts, 'name'>): SitePath {
    return `/wiki/move/${speciesSlug(move.name)}/`;
}

/** The path of a move's own page, or undefined for a move without one. */
export function movePage(move: Pick<MoveFacts, 'name'>, site: SiteContext): SitePath | undefined {
    return site.page(movePath(move))?.path;
}

/** A move's name, linked to its own page, or to its row on its type's page when it has none. */
export function moveLink(move: Pick<MoveFacts, 'id' | 'name' | 'type'>, site: SiteContext): Html {
    return site.link(movePage(move, site) ?? moveHref(move), move.name);
}

/** Why a move has no page of its own, or null when it has one. */
export function noPageText(move: MoveFacts, site: SiteContext): string | null {
    if (movePage(move, site)) return null;
    return move.implemented ? unlearnedText(move) : inGameText(move);
}

// ─── Pages ───

/** The `<title>` of a type's page. */
export function typeTitle(type: string): string {
    return `${type} moves | PMD Online wiki`;
}

function countWords(n: number, one: string, many: string): string {
    return n === 1 ? `1 ${one}` : `${n} ${many}`;
}

function typeDescription(type: string, moves: readonly MoveFacts[]): string {
    return `All ${moves.length} ${type}-type moves in PMD Online, the free Pokémon Mystery Dungeon fan game: power, accuracy, PP, range and whether each one works.`;
}

function row(move: MoveFacts, site: SiteContext): Html {
    const unlearned = move.implemented && noPageText(move, site);
    return html`<tr id="${move.id}">
<th scope="row">${site.link(movePath(move), move.name)}</th>
<td>${move.category}</td>
<td>${move.power}</td>
<td>${move.accuracy}</td>
<td>${move.pp}</td>
<td>${rangeLabel(move.range)}</td>
<td>${move.description ?? NO_DESCRIPTION}<br>
${discussButton('move', move.id, move.name)}</td>
<td>${inGameText(move)}${unlearned && html`. ${unlearned}.`}</td>
</tr>
`;
}

function rangeLegend(moves: readonly MoveFacts[]): Html {
    const used = (Object.keys(RANGE_MEANINGS) as PMDMoveRange[]).filter(range => moves.some(move => move.range === range));
    return html`<h2 id="range-words">What the ranges mean</h2>
<ul>
${used.map(range => html`<li><strong>${rangeLabel(range)}</strong>: ${RANGE_MEANINGS[range]}.</li>
`)}</ul>
<p>Power is the number the move card shows. <strong>${RULE_POWER.other}</strong> is a move whose damage follows a rule of its own (the user’s HP, the target’s weight, the PP left), <strong>${RULE_POWER.fixed}</strong> one that deals a set amount, and <strong>${RULE_POWER.ohko}</strong> one that knocks the target out when it hits. A status move has no power.</p>
`;
}

function typeNav(current: string, site: SiteContext): Html {
    return html`<nav aria-label="Move types">
<h2 id="move-types">Other move types</h2>
<ul>
${MOVE_TYPES.filter(type => type !== current).map(
    type => html`<li>${site.link(typePath(type), `${type} moves`)}</li>
`,
)}</ul>
</nav>
`;
}

function body(type: TypeName, site: SiteContext): Html {
    const moves = typeMoves(type);
    const works = moves.filter(move => move.implemented).length;
    const withheld = moves.length - works;
    const count = moves.length === 1 ? 'There is 1 move of this type' : `There are ${moves.length} moves of this type`;
    const split =
        withheld === 0
            ? `${count}, and every one of them works in the game.`
            : `${count}. ${countWords(works, 'works', 'work')} in the game, and ${countWords(withheld, 'is withheld', 'are withheld')}: never learned, never used by a wild Pokémon and never given to a boss.`;
    return html`<p class="site-lede">${type}-type moves in PMD Online, as a dungeon uses them, by name.</p>
<p>${split} How moves, PP and ranges work is in ${site.link(PARENT_PATH, 'Moves')}.</p>
${discussForm(html`<table>
<caption>${type} moves in PMD Online</caption>
<thead><tr><th scope="col">Move</th><th scope="col">Category</th><th scope="col">Power</th><th scope="col">Accuracy</th><th scope="col">PP</th><th scope="col">Range</th><th scope="col">What it does</th><th scope="col">In the game</th></tr></thead>
<tbody>
${moves.map(move => row(move, site))}</tbody>
</table>`)}${rangeLegend(moves)}${typeNav(type, site)}`;
}

export function pages(): SitePage[] {
    return MOVE_TYPES.map((type, index): SitePage => {
        const path = typePath(type);
        const moves = typeMoves(type);
        return {
            path,
            title: typeTitle(type),
            description: typeDescription(type, moves),
            h1: `${type} moves`,
            parent: PARENT_PATH,
            hub: { label: `${type} moves`, order: index },
            searchRows: true,
            body: site => body(type, site),
            jsonLd: site => [
                itemListNode(
                    `${type} moves in PMD Online`,
                    moves.map(move => ({ name: move.name, url: site.url(movePage(move, site) ?? `${path}#${move.id}`), ...(move.description ? { description: move.description } : {}) })),
                ),
            ],
        };
    });
}
