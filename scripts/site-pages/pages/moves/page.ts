/**
 * `/wiki/moves/<type>/` (#5123): one page per move type, under the `moves`
 * wiki section's page (`/wiki/moves/`, written by `pages/wiki-sections/`).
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
 *   move the reason the in-game wiki gives (`MOVE_SUPPORT.blocked`, the
 *   buckets of its `BLOCKED_MOVES` table).
 *
 * `learnedMoves` is the level-up list a species page shows ("Moves it
 * learns", `pages/pokemon/`), linking here through `moveHref`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

import type { TypeName } from '@pkmn/data';

import { isMoveImplemented } from '../../../../src/app/features/dungeon/lib/turn-system/move-support.ts';
import { MOVE_SUPPORT } from '../../../../src/app/features/wiki/wiki.content.ts';
import { getPMDMove, moveDetails, pmdGenerations } from '../../../../src/app/shared/lib/pokemon-data/pmd-move-adapter.ts';
import { moveDamageRule } from '../../../../src/app/shared/lib/pokemon-data/pmd-move-power.ts';
import { pmdLevelUpMoves } from '../../../../src/app/shared/lib/pokemon-data/pmd-learnset.ts';
import type { PMDMoveRange } from '../../../../src/app/shared/lib/pokemon-data/pmd-types.ts';
import { itemListNode } from '../../core/head.ts';
import { html, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage, SitePath } from '../../core/page.ts';

/** The `moves` wiki section's page, which these pages sit under. */
export const PARENT_PATH = '/wiki/moves/';

/** The generation the engine reads moves from (`isMoveImplemented`'s default). */
const GEN = 9;

/** The eighteen types, in the games' usual order: the order of the pages. */
export const MOVE_TYPES: readonly TypeName[] = [
    'Normal',
    'Fire',
    'Water',
    'Electric',
    'Grass',
    'Ice',
    'Fighting',
    'Poison',
    'Ground',
    'Flying',
    'Psychic',
    'Bug',
    'Rock',
    'Ghost',
    'Dragon',
    'Dark',
    'Steel',
    'Fairy',
];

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

/**
 * What each range word means on the grid, from the range comments in
 * `pmd-types.ts` and `RangeResolver`. A line stops at a wall. A mapped `Record`, so a new range
 * does not compile until it has a line here.
 */
export const RANGE_MEANINGS: Readonly<Record<PMDMoveRange, string>> = {
    'front-1': 'the tile in front of the user',
    'front-1-wide': 'the tile in front and the two tiles diagonal to it',
    'front-2': 'a straight line up to two tiles ahead, stopping at the first Pokémon it reaches',
    'front-area': 'a fan of six tiles ahead: the front three and the row behind them',
    'front-10': 'a straight line up to ten tiles ahead, stopping at the first Pokémon it reaches',
    'front-10-piercing': 'a straight line up to ten tiles ahead, through every Pokémon in it',
    'front-endlessly': 'a straight line until it reaches a wall or a Pokémon',
    'around-1': 'the eight tiles around the user',
    'around-2': 'every tile within two of the user',
    room: 'the whole room the user is in, or the tiles within two of it in a corridor',
    floor: 'the whole floor',
    self: 'the user alone',
};

let rangeLabels: Readonly<Record<PMDMoveRange, string>> | undefined;

/** The move card's word for a range. */
export function rangeLabel(range: PMDMoveRange): string {
    return (rangeLabels ??= readRangeLabels())[range];
}

/**
 * A move's row id: its name lowercased with everything but letters and
 * digits dropped, which is @pkmn's `toID`. That is the dex id for every move
 * but the seventeen Hidden Power types, which share the id `hiddenpower`
 * (`Hidden Power Bug` is `#hiddenpowerbug`).
 */
export function moveAnchor(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** One move as a row shows it. */
export interface MoveFacts {
    /** The row's anchor, `moveAnchor(name)`. */
    id: string;
    name: string;
    type: TypeName;
    category: string;
    /** The power cell: a number, `Varies`, `Fixed`, `KO` or `—`. */
    power: string;
    /** `Sure hit` or `<n>%`. */
    accuracy: string;
    pp: number;
    range: PMDMoveRange;
    description: string | undefined;
    implemented: boolean;
    /** The in-game wiki's reason, for a withheld move. */
    withheldReason: string | undefined;
}

/** What the power cell says for a move whose damage follows a rule. */
export const RULE_POWER = { fixed: 'Fixed', ohko: 'KO', other: 'Varies' } as const;

/** The power cell: the move card's number, a rule's word, or a dash for a status move. */
export function powerText(move: { id: string; category: string; basePower: number }): string {
    if (move.category === 'Status') return '—';
    const rule = moveDamageRule(move.id);
    if (rule === 'fixed') return RULE_POWER.fixed;
    if (rule === 'ohko') return RULE_POWER.ohko;
    if (rule) return RULE_POWER.other;
    return move.basePower > 0 ? String(move.basePower) : '—';
}

/** The accuracy cell: 0 is a sure hit. */
export function accuracyText(accuracy: number): string {
    return accuracy === 0 ? 'Sure hit' : `${accuracy}%`;
}

/** The in-game wiki's reason for each withheld move, read off `MOVE_SUPPORT.blocked`. */
function withheldReasons(): Map<string, string> {
    const byName = new Map<string, string>();
    for (const [reason, names] of MOVE_SUPPORT.blocked) for (const name of names) byName.set(name, reason);
    return byName;
}

let allMoves: readonly MoveFacts[] | undefined;
let byName: ReadonlyMap<string, MoveFacts> | undefined;

/** Every move, by name. */
export function moveFacts(): readonly MoveFacts[] {
    if (allMoves) return allMoves;
    const reasons = withheldReasons();
    allMoves = [...pmdGenerations.get(GEN).moves]
        .map((dex): MoveFacts => {
            const move = getPMDMove(dex.name, GEN);
            const details = moveDetails(dex.name, GEN);
            const implemented = isMoveImplemented(dex.name, GEN);
            return {
                id: moveAnchor(dex.name),
                name: dex.name,
                type: move.type,
                category: move.category,
                power: powerText(move),
                accuracy: accuracyText(move.accuracy),
                pp: move.maxPp,
                range: move.range,
                description: details.description,
                implemented,
                withheldReason: implemented ? undefined : reasons.get(dex.name),
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id));
    return allMoves;
}

/** A move by its name, as the learnsets spell it. */
export function moveByName(name: string): MoveFacts | undefined {
    byName ??= new Map(moveFacts().map(move => [move.name, move]));
    return byName.get(name);
}

/** A type's moves, by name. */
export function typeMoves(type: string): MoveFacts[] {
    return moveFacts().filter(move => move.type === type);
}

/** The link to a move's row. */
export function moveHref(move: Pick<MoveFacts, 'id' | 'type'>): string {
    return `${typePath(move.type)}#${move.id}`;
}

/** The "In the game" cell's words. */
export function inGameText(move: Pick<MoveFacts, 'implemented' | 'withheldReason'>): string {
    if (move.implemented) return 'Works';
    return `Withheld: ${move.withheldReason ?? 'Something else the engine does not model'}`;
}

/** What a row says for a move neither description table knows. */
export const NO_DESCRIPTION = 'No description yet.';

// ─── Learnsets ───

/** Where a species' level-up list comes from. */
export type LearnsetSource = 'explorers' | 'mainline';

/** One row of a species' level-up list. Level 0 is the mainline games' move learned on evolving. */
export interface LearnedMove {
    level: number;
    move: MoveFacts;
}

export interface Learnset {
    source: LearnsetSource;
    moves: LearnedMove[];
}

/**
 * A species' level-up moves, in the engine's source order (`move-learn.ts`):
 * the Explorers of Sky table (`pmd-learnset.generated.ts`) where it has the
 * species, as listed, with a level and move repeated in the table shown
 * once; @pkmn's level-up sources otherwise, each move at the earliest level
 * any generation teaches it (the move relearner's rule, `relearnableMoves`),
 * by level then name. A move the dex has no generation-9 entry for is left
 * out, as the engine leaves it out. Withheld moves stay in the list: the row
 * says the game skips them.
 */
export async function learnedMoves(speciesName: string): Promise<Learnset> {
    const eos = pmdLevelUpMoves(speciesName);
    if (eos) {
        const seen = new Set<string>();
        const moves: LearnedMove[] = [];
        for (const [level, name] of eos) {
            const key = `${level}|${name}`;
            const move = moveByName(name);
            if (seen.has(key) || !move) continue;
            seen.add(key);
            moves.push({ level, move });
        }
        return { source: 'explorers', moves };
    }
    const gen = pmdGenerations.get(GEN);
    const learnset = await gen.learnsets.get(speciesName);
    const moves: LearnedMove[] = [];
    for (const [id, sources] of Object.entries(learnset?.learnset ?? {})) {
        const levels = sources.map(source => /^\d+L(\d+)$/.exec(source)).filter(match => match !== null).map(match => Number(match[1]));
        if (levels.length === 0) continue;
        const name = gen.moves.get(id)?.name;
        const move = name ? moveByName(name) : undefined;
        if (move) moves.push({ level: Math.min(...levels), move });
    }
    moves.sort((a, b) => a.level - b.level || a.move.name.localeCompare(b.move.name, 'en'));
    return { source: 'mainline', moves };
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

function row(move: MoveFacts): Html {
    return html`<tr id="${move.id}">
<th scope="row">${move.name}</th>
<td>${move.category}</td>
<td>${move.power}</td>
<td>${move.accuracy}</td>
<td>${move.pp}</td>
<td>${rangeLabel(move.range)}</td>
<td>${move.description ?? NO_DESCRIPTION}</td>
<td>${inGameText(move)}</td>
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
<table>
<caption>${type} moves in PMD Online</caption>
<thead><tr><th scope="col">Move</th><th scope="col">Category</th><th scope="col">Power</th><th scope="col">Accuracy</th><th scope="col">PP</th><th scope="col">Range</th><th scope="col">What it does</th><th scope="col">In the game</th></tr></thead>
<tbody>
${moves.map(row)}</tbody>
</table>
${rangeLegend(moves)}${typeNav(type, site)}`;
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
            body: site => body(type, site),
            jsonLd: site => [
                itemListNode(
                    `${type} moves in PMD Online`,
                    moves.map(move => ({ name: move.name, url: `${site.url(path)}#${move.id}`, ...(move.description ? { description: move.description } : {}) })),
                ),
            ],
        };
    });
}
