/**
 * `/wiki/open-moves/` (#7235): the moves and abilities PMD Online does not
 * yet play the way Pokémon Mystery Dungeon does, on one public page.
 *
 * It is built from the AUDIT CODE at build time, never from the committed
 * audit docs (`docs/design/83-move-balance-audit.md`,
 * `docs/audit/ability-coverage.md`), so every production `pnpm run build`
 * regenerates it from the game it ships with:
 *
 * 1. **Moves that play differently from Mystery Dungeon**: the priority rows
 *    with `gaps` from `classify(await enumerateMoves(shippedSources()))`
 *    (`scripts/audit-move-mechanics.ts`), grouped by the doc-83
 *    category that owns the fix (`OWNER_LABEL`). Each row: the move,
 *    linked to its row on its type page (`moveHref`), what the game does
 *    today (each `gap.gap`), how it is tracked (`CATEGORY_TICKETS` in
 *    `scripts/audit-move-mechanics.reference.ts`), and its Bulbapedia page.
 * 2. **Not yet checked, and owned by no category**: the priority rows with
 *    `unchecked` set and no gap, tracked by `AUDIT_TRACKING` (their own row,
 *    else `UNCHECKED_GROUP`), and the rows with a gap whose owner is `none`,
 *    tracked by their own `AUDIT_TRACKING` row. Either list may be empty,
 *    and an empty one says "None today.", as doc 83a does.
 * 3. **Withheld moves**, by the in-game wiki's reason (`MOVE_SUPPORT.blocked`,
 *    in the order of its `BLOCKED_MOVES` table).
 * 4. **Abilities**, from `classify(holders())` and `calcCollisions`
 *    (`scripts/audit-ability-coverage.ts`) with its `AUDIT_TRACKING`: the
 *    declined ones with the table's reason, the ones not built, the ones
 *    with only their damage half, the bodies whose second damage ability the
 *    calculator never sees, then the species with no working ability.
 *
 * One move, one row. A move with gaps in two categories sits under the
 * first of them in the page's order and lists every gap with its own
 * tracking; a move with any gap no category owns sits in section 2 rather
 * than section 1, again with all of its gaps. So the ids are unique without
 * a suffix: `move-<moveAnchor>` (`features/wiki/lib/move-facts.ts`, unique where the dex
 * id is not: the Hidden Power types) and `ability-<id>` (@pkmn's `toID` of
 * the ability's name). A Pokémon row (a calculator collision, a species
 * with no working ability) is `pokemon-<speciesSlug>`; the two lists cannot
 * share a body, since a collision's body holds two abilities that work.
 *
 * `openTopics()` is the list of what a row's "Discuss" button opens
 * (`discussButton`, the last cell): one topic per move or ability row,
 * `move:<moveAnchor>` or `ability:<id>`, at most 64 characters (api-time's
 * `topicId` limit, `TOPIC_KEY_MAX`), and the spec holds the buttons drawn to
 * exactly that list. A Pokémon row has no topic of its own: what is open
 * there is its abilities, which do.
 *
 * Cost, measured 2026-12-20 on the fleet box (16 cores visible, load ~2.5):
 * `site:pages` over a production build took 32.4s with this page and 30.8s
 * without it (three alternating runs of each, the page folder moved aside),
 * so the page adds about 1.5s. Each audit alone runs in 2-4s as its own
 * `--check`, most of that module loading the other pages share. That is
 * far under the ticket's 30s, so the page runs both audits whole and
 * computes no subset of its own.
 */
import { moveAnchor, moveByName } from '../../../../src/app/features/wiki/lib/move-facts.ts';
import { BLOCKED_MOVES, MOVE_SUPPORT } from '../../../../src/app/features/wiki/wiki.content.ts';
import {
    bulbapediaUrl,
    classify as classifyMoves,
    enumerateMoves,
    OWNER_LABEL,
    shippedSources,
    trackingHead,
    type GapOwner,
    type MoveRow,
} from '../../../audit-move-mechanics.ts';
import { AUDIT_TRACKING as MOVE_TRACKING, CATEGORY_TICKETS, UNCHECKED_GROUP, type Tracking } from '../../../audit-move-mechanics.reference.ts';
import {
    AUDIT_TRACKING as ABILITY_TRACKING,
    calcCollisions,
    classify as classifyAbilities,
    holders,
    probeText,
    type AbilityRow,
    type Holder,
} from '../../../audit-ability-coverage.ts';
import { DISCUSS_HEADING, discussButton, discussForm } from '../../core/discuss-button.ts';
import { html, join, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage } from '../../core/page.ts';
import { speciesPath, speciesSlug, WIKI_CONTENTS_PATH, WIKI_TITLE_SUFFIX } from '../dungeons/wiki-data.ts';
import { moveHref } from '../moves/page.ts';

export const OPEN_MOVES_PATH = '/wiki/open-moves/';

export const OPEN_MOVES_H1 = 'Moves and abilities still open';

/** api-time's `topicId` limit: a topic key is at most this many characters. */
export const TOPIC_KEY_MAX = 64;

/** What an empty list says, as the audit docs say it. */
export const NONE_TODAY = 'None today.';

/** The tracking cell for a gap or candidate with no tracking row (the audit doc's lint would fail it). */
export const NOT_TRACKED = 'Not tracked yet';

// ─── Ids ───

/** An ability's id: @pkmn's `toID` of its name (`Color Change` → `colorchange`). */
export function abilityId(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** A move row's id on this page. */
export function moveRowId(name: string): string {
    return `move-${moveAnchor(name)}`;
}

/** An ability row's id on this page. */
export function abilityRowId(name: string): string {
    return `ability-${abilityId(name)}`;
}

/** A Pokémon row's id on this page. */
export function pokemonRowId(name: string): string {
    return `pokemon-${speciesSlug(name)}`;
}

// ─── The data ───

/** The tracking tables the page reads. Shipped by default; a fixture in the spec. */
export interface OpenTracking {
    /** `AUDIT_TRACKING` of the move audit: by dex id, or `UNCHECKED_GROUP`. */
    moveCandidates: Readonly<Record<string, Tracking>>;
    /** `CATEGORY_TICKETS`: the ticket that owns each category's differences. */
    moveCategories: Readonly<Partial<Record<GapOwner, Tracking>>>;
    /** `AUDIT_TRACKING` of the ability audit: by name, or by candidate kind. */
    abilities: Readonly<Record<string, Tracking>>;
}

export const SHIPPED_TRACKING: OpenTracking = {
    moveCandidates: MOVE_TRACKING,
    moveCategories: CATEGORY_TICKETS,
    abilities: ABILITY_TRACKING,
};

/** One way a move plays differently, with how it is tracked. */
export interface OpenGap {
    gap: string;
    owner: GapOwner;
    /** `#id`, `none (<reason>)`, or `NOT_TRACKED`. */
    tracked: string;
}

/** One move row. */
export interface OpenMove {
    name: string;
    /** The row's id, `move-<moveAnchor>`. */
    id: string;
    gaps: readonly OpenGap[];
    /** For an unchecked move: what the dex says it does. */
    dexSays?: string;
    /** The unchecked move's tracking. */
    tracked?: string;
    bulbapedia: string;
}

/** A group of section 1: one owner category's moves. */
export interface MoveGroup {
    owner: GapOwner;
    /** The heading: the audit's owner label, capitalized. */
    label: string;
    /** The heading's id, `differs-<owner>`. */
    id: string;
    moves: readonly OpenMove[];
}

/** A withheld move: never learned, never used by a wild Pokémon, never given to a boss. */
export interface WithheldMove {
    name: string;
    id: string;
    description: string | undefined;
    bulbapedia: string;
}

export interface WithheldGroup {
    reason: string;
    id: string;
    moves: readonly WithheldMove[];
}

export interface OpenAbility {
    name: string;
    id: string;
    inGame: number;
    dex: number;
    /** A declined ability's reason; a calc-only one's probe; otherwise the main-series line. */
    detail: string;
    mainSeries: string;
    /** `#id`, `none (<reason>)`, `NOT_TRACKED`; for a declined ability, nothing (it is decided). */
    tracked?: string;
}

export interface OpenBody {
    name: string;
    id: string;
    abilities: readonly string[];
    inGame: boolean;
    /** For a calculator collision: the ability whose damage half is lost, and its tracking. */
    lost?: string;
    tracked?: string;
}

export interface OpenData {
    differs: readonly MoveGroup[];
    unchecked: readonly OpenMove[];
    unowned: readonly OpenMove[];
    withheld: readonly WithheldGroup[];
    declined: readonly OpenAbility[];
    notBuilt: readonly OpenAbility[];
    damageHalf: readonly OpenAbility[];
    collisions: readonly OpenBody[];
    noWorkingAbility: readonly OpenBody[];
}

function capitalize(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function trackedText(tracking: Tracking | undefined): string {
    return tracking ? trackingHead(tracking) : NOT_TRACKED;
}

/** The order the audit doc's Differences section uses: by label. */
function ownerOrder(a: GapOwner, b: GapOwner): number {
    return OWNER_LABEL[a].localeCompare(OWNER_LABEL[b], 'en');
}

/** Section 1 and 2 from the move audit's rows. */
export function moveSections(rows: readonly MoveRow[], tracking: OpenTracking = SHIPPED_TRACKING): Pick<OpenData, 'differs' | 'unchecked' | 'unowned'> {
    const priority = rows.filter(row => row.priority);
    const openGaps = (row: MoveRow): OpenGap[] =>
        row.gaps.map(gap => ({
            gap: gap.gap,
            owner: gap.owner,
            tracked: trackedText(gap.owner === 'none' ? tracking.moveCandidates[row.id] : tracking.moveCategories[gap.owner]),
        }));
    const openMove = (row: MoveRow): OpenMove => ({ name: row.name, id: moveRowId(row.name), gaps: openGaps(row), bulbapedia: bulbapediaUrl(row.name) });

    const differing = priority.filter(row => row.gaps.length > 0);
    const unowned = differing.filter(row => row.gaps.some(gap => gap.owner === 'none'));
    const owned = differing.filter(row => !unowned.includes(row));
    const owners = [...new Set(owned.flatMap(row => row.gaps.map(gap => gap.owner)))].sort(ownerOrder);
    const placed = new Set<MoveRow>();
    const differs: MoveGroup[] = [];
    for (const owner of owners) {
        const moves = owned.filter(row => !placed.has(row) && row.gaps.some(gap => gap.owner === owner));
        if (moves.length === 0) continue;
        moves.forEach(row => placed.add(row));
        differs.push({ owner, label: capitalize(OWNER_LABEL[owner]), id: `differs-${owner}`, moves: moves.map(openMove) });
    }
    const unchecked = priority
        .filter(row => row.gaps.length === 0 && row.unchecked)
        .map(row => ({
            ...openMove(row),
            dexSays: row.unchecked!.trim(),
            tracked: trackedText(tracking.moveCandidates[row.id] ?? tracking.moveCandidates[UNCHECKED_GROUP]),
        }));
    return { differs, unchecked, unowned: unowned.map(openMove) };
}

/** Section 3: the in-game wiki's withheld moves, in its table's order of reasons. */
export function withheldSection(): WithheldGroup[] {
    return BLOCKED_MOVES.rows.map(([reason]) => ({
        reason,
        id: `withheld-${reason.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
        moves: [...(MOVE_SUPPORT.blocked.get(reason) ?? [])]
            .sort((a, b) => a.localeCompare(b, 'en'))
            .map(name => ({ name, id: moveRowId(name), description: moveByName(name)?.description, bulbapedia: bulbapediaUrl(name) })),
    }));
}

/** Section 4 from the ability audit's rows and bodies. */
export function abilitySections(
    rows: readonly AbilityRow[],
    bodies: readonly Holder[],
    tracking: OpenTracking = SHIPPED_TRACKING,
): Pick<OpenData, 'declined' | 'notBuilt' | 'damageHalf' | 'collisions' | 'noWorkingAbility'> {
    const ability = (row: AbilityRow, detail: string, tracked?: Tracking | null): OpenAbility => ({
        name: row.name,
        id: abilityRowId(row.name),
        inGame: row.holders.filter(body => body.inGame).length,
        dex: row.holders.length,
        detail,
        mainSeries: row.mainSeries,
        ...(tracked === null ? {} : { tracked: trackedText(tracked) }),
    });
    const of = (kind: string, name: string) => tracking.abilities[name] ?? tracking.abilities[kind];
    const reliant = new Set(rows.flatMap(row => row.reliant));
    return {
        declined: rows.filter(row => row.state === 'declined').map(row => ability(row, row.reason ?? '', null)),
        notBuilt: rows.filter(row => row.state === 'inert').map(row => ability(row, row.mainSeries, of('inert', row.name))),
        damageHalf: rows
            .filter(row => row.state === 'calc-only')
            .map(row => ability(row, row.probe ? probeText(row.probe) : '', of('calc-only', row.name))),
        collisions: calcCollisions(rows, bodies).map(({ body, lost }) => ({
            name: body.name,
            id: pokemonRowId(body.name),
            abilities: body.abilities,
            inGame: body.inGame,
            lost,
            tracked: trackedText(of('calc-collision', body.name)),
        })),
        noWorkingAbility: bodies
            .filter(body => reliant.has(body))
            .map(body => ({ name: body.name, id: pokemonRowId(body.name), abilities: body.abilities, inGame: body.inGame })),
    };
}

let shipped: Promise<OpenData> | undefined;

/** The page's data from the shipped audits, computed once per process. */
export function openData(): Promise<OpenData> {
    shipped ??= (async () => {
        const moves = classifyMoves(await enumerateMoves(shippedSources()));
        const bodies = holders();
        return { ...moveSections(moves), withheld: withheldSection(), ...abilitySections(classifyAbilities(bodies), bodies) };
    })();
    return shipped;
}

// ─── Topics ───

export interface OpenTopic {
    /** `move:<moveAnchor>` or `ability:<id>`, at most `TOPIC_KEY_MAX` characters. */
    key: string;
    name: string;
    kind: 'move' | 'ability';
    /** The heading the row sits under on the page. */
    group: string;
}

export const UNCHECKED_HEADING = 'Not yet checked against Bulbapedia';
export const UNOWNED_HEADING = 'Differences no category ticket owns';
export const DECLINED_HEADING = 'Declined, with a reason';
export const NOT_BUILT_HEADING = 'Not built yet';
export const DAMAGE_HALF_HEADING = 'Only their damage half works';

/** One topic per move and ability row of the page, in its order. */
export function topicsOf(data: OpenData): OpenTopic[] {
    const move = (group: string) => (row: { name: string }): OpenTopic => ({ key: `move:${moveAnchor(row.name)}`, name: row.name, kind: 'move', group });
    const ability = (group: string) => (row: OpenAbility): OpenTopic => ({ key: `ability:${abilityId(row.name)}`, name: row.name, kind: 'ability', group });
    return [
        ...data.differs.flatMap(group => group.moves.map(move(group.label))),
        ...data.unchecked.map(move(UNCHECKED_HEADING)),
        ...data.unowned.map(move(UNOWNED_HEADING)),
        ...data.withheld.flatMap(group => group.moves.map(move(`Withheld: ${group.reason}`))),
        ...data.declined.map(ability(DECLINED_HEADING)),
        ...data.notBuilt.map(ability(NOT_BUILT_HEADING)),
        ...data.damageHalf.map(ability(DAMAGE_HALF_HEADING)),
    ];
}

/** Every row a discussion can hang on: the shipped page's topics. */
export async function openTopics(): Promise<OpenTopic[]> {
    return topicsOf(await openData());
}

// ─── Rendering ───

function moveLink(name: string, site: SiteContext): Html {
    const facts = moveByName(name);
    return facts ? site.link(moveHref(facts), name) : html`${name}`;
}

function moveDiscuss(move: { name: string }): Html {
    return discussButton('move', moveAnchor(move.name), move.name);
}

function abilityDiscuss(row: OpenAbility): Html {
    return discussButton('ability', abilityId(row.name), row.name);
}

function bulbapediaLink(name: string, url: string): Html {
    return html`<a href="${url}">${name} on Bulbapedia</a>`;
}

/** Each gap as a list item when there are several, plain text when one. */
function gapsCell(move: OpenMove, part: (gap: OpenGap) => string): Html {
    const values = [...new Set(move.gaps.map(part))];
    if (values.length === 1) return html`${values[0]}`;
    return html`<ul>
${values.map(value => html`<li>${value}</li>
`)}</ul>`;
}

function trackedCell(tracked: string): string {
    return tracked === NOT_TRACKED || tracked.startsWith('none (') ? tracked : `Tracked as ${tracked}`;
}

const MOVE_HEAD = html`<thead><tr><th scope="col">Move</th><th scope="col">What the game does today</th><th scope="col">Tracking</th><th scope="col">Mystery Dungeon reference</th><th scope="col">${DISCUSS_HEADING}</th></tr></thead>`;

function gapTable(caption: string, moves: readonly OpenMove[], site: SiteContext): Html {
    return discussForm(html`<table>
<caption>${caption}</caption>
${MOVE_HEAD}
<tbody>
${moves.map(
    move => html`<tr id="${move.id}">
<th scope="row">${moveLink(move.name, site)}</th>
<td>${gapsCell(move, gap => gap.gap)}</td>
<td>${gapsCell(move, gap => trackedCell(gap.tracked))}</td>
<td>${bulbapediaLink(move.name, move.bulbapedia)}</td>
<td>${moveDiscuss(move)}</td>
</tr>
`,
)}</tbody>
</table>`);
}

function uncheckedTable(moves: readonly OpenMove[], site: SiteContext): Html {
    return discussForm(html`<table>
<caption>${UNCHECKED_HEADING}</caption>
<thead><tr><th scope="col">Move</th><th scope="col">What the main series says it does</th><th scope="col">Tracking</th><th scope="col">Mystery Dungeon reference</th><th scope="col">${DISCUSS_HEADING}</th></tr></thead>
<tbody>
${moves.map(
    move => html`<tr id="${move.id}">
<th scope="row">${moveLink(move.name, site)}</th>
<td>${move.dexSays}</td>
<td>${trackedCell(move.tracked ?? NOT_TRACKED)}</td>
<td>${bulbapediaLink(move.name, move.bulbapedia)}</td>
<td>${moveDiscuss(move)}</td>
</tr>
`,
)}</tbody>
</table>`);
}

function withheldTable(group: WithheldGroup, site: SiteContext): Html {
    return html`<h3 id="${group.id}">${group.reason}</h3>
${discussForm(html`<table>
<caption>Withheld moves: ${group.reason}</caption>
<thead><tr><th scope="col">Move</th><th scope="col">What it does</th><th scope="col">Mystery Dungeon reference</th><th scope="col">${DISCUSS_HEADING}</th></tr></thead>
<tbody>
${group.moves.map(
    move => html`<tr id="${move.id}">
<th scope="row">${moveLink(move.name, site)}</th>
<td>${move.description ?? 'No description yet.'}</td>
<td>${bulbapediaLink(move.name, move.bulbapedia)}</td>
<td>${moveDiscuss(move)}</td>
</tr>
`,
)}</tbody>
</table>`)}`;
}

function heldBy(row: OpenAbility): string {
    return `${row.inGame} met in the game (${row.dex} in the Pokédex)`;
}

function abilityTable(caption: string, detailHeading: string | null, rows: readonly OpenAbility[]): Html {
    const tracked = rows.some(row => row.tracked !== undefined);
    return discussForm(html`<table>
<caption>${caption}</caption>
<thead><tr><th scope="col">Ability</th><th scope="col">Held by</th>${detailHeading && html`<th scope="col">${detailHeading}</th>`}<th scope="col">Main-series effect</th>${tracked && html`<th scope="col">Tracking</th>`}<th scope="col">${DISCUSS_HEADING}</th></tr></thead>
<tbody>
${rows.map(
    row => html`<tr id="${row.id}">
<th scope="row">${row.name}</th>
<td>${heldBy(row)}</td>
${detailHeading && html`<td>${row.detail}</td>
`}<td>${row.mainSeries}</td>
${tracked && html`<td>${trackedCell(row.tracked ?? NOT_TRACKED)}</td>
`}<td>${abilityDiscuss(row)}</td>
</tr>
`,
)}</tbody>
</table>`);
}

function declinedTable(rows: readonly OpenAbility[]): Html {
    return discussForm(html`<table>
<caption>${DECLINED_HEADING}</caption>
<thead><tr><th scope="col">Ability</th><th scope="col">Held by</th><th scope="col">Why it does nothing here</th><th scope="col">${DISCUSS_HEADING}</th></tr></thead>
<tbody>
${rows.map(
    row => html`<tr id="${row.id}">
<th scope="row">${row.name}</th>
<td>${heldBy(row)}</td>
<td>${row.detail}</td>
<td>${abilityDiscuss(row)}</td>
</tr>
`,
)}</tbody>
</table>`);
}

function pokemonLink(body: OpenBody, site: SiteContext): Html {
    return site.link(speciesPath(body.name), body.name);
}

/** A body's abilities, each linked to its row here when it has one. */
function abilitiesCell(body: OpenBody, rowIds: ReadonlySet<string>): Html {
    return join(
        body.abilities.map(name => (rowIds.has(abilityRowId(name)) ? html`<a href="#${abilityRowId(name)}">${name}</a>` : html`${name}`)),
        ', ',
    );
}

function collisionTable(rows: readonly OpenBody[], site: SiteContext, rowIds: ReadonlySet<string>): Html {
    return html`<table>
<caption>A second damage ability the calculator never sees</caption>
<thead><tr><th scope="col">Pokémon</th><th scope="col">Abilities</th><th scope="col">Damage half lost</th><th scope="col">Tracking</th></tr></thead>
<tbody>
${rows.map(
    body => html`<tr id="${body.id}">
<th scope="row">${pokemonLink(body, site)}</th>
<td>${abilitiesCell(body, rowIds)}</td>
<td>${body.lost}</td>
<td>${trackedCell(body.tracked ?? NOT_TRACKED)}</td>
</tr>
`,
)}</tbody>
</table>
`;
}

function noWorkingTable(rows: readonly OpenBody[], site: SiteContext, rowIds: ReadonlySet<string>): Html {
    return html`<table>
<caption>Pokémon with no working ability</caption>
<thead><tr><th scope="col">Pokémon</th><th scope="col">Abilities</th><th scope="col">Met in the game</th></tr></thead>
<tbody>
${rows.map(
    body => html`<tr id="${body.id}">
<th scope="row">${pokemonLink(body, site)}</th>
<td>${abilitiesCell(body, rowIds)}</td>
<td>${body.inGame ? 'Yes' : 'No'}</td>
</tr>
`,
)}</tbody>
</table>
`;
}

function orNone(list: readonly unknown[], table: () => Html): Html {
    return list.length === 0 ? html`<p>${NONE_TODAY}</p>
` : table();
}

function count(n: number, one: string, many: string): string {
    return n === 1 ? `1 ${one}` : `${n} ${many}`;
}

export function openBody(data: OpenData, site: SiteContext): Html {
    const differing = data.differs.reduce((n, group) => n + group.moves.length, 0);
    const withheld = data.withheld.reduce((n, group) => n + group.moves.length, 0);
    const abilityRowIds = new Set([...data.declined, ...data.notBuilt, ...data.damageHalf].map(row => row.id));
    return html`<p class="site-lede">Every move and ability PMD Online does not yet play the way Pokémon Mystery Dungeon does, and what is tracked to change it.</p>
<p>This page is rebuilt from the game’s own move and ability audits every time the game is built, so it always matches the version you play. Today that is ${count(differing, 'move that plays differently', 'moves that play differently')}, ${count(withheld, 'withheld move', 'withheld moves')} and ${count(data.declined.length + data.notBuilt.length + data.damageHalf.length, 'ability', 'abilities')} that do less than in the main series. Every move the game uses is listed by type under ${site.link('/wiki/moves/', 'Moves')}.</p>
<h2 id="plays-differently">Moves that play differently from Mystery Dungeon</h2>
<p>Moves a wild Pokémon, a boss, a dojo opponent or a starter uses, or that could turn a fight in one turn, which do not do here what Bulbapedia’s Mystery Dungeon pages say, or what the game’s own move rules ask. They are grouped by the kind of rule a fix changes.</p>
${orNone(data.differs, () =>
    join(
        data.differs.map(
            group => html`<h3 id="${group.id}">${group.label}</h3>
${gapTable(`Moves that play differently: ${group.label}`, group.moves, site)}`,
        ),
    ),
)}<h2 id="not-checked">Moves not yet checked, and moves no category owns</h2>
<h3 id="unchecked">${UNCHECKED_HEADING}</h3>
<p>Damaging moves in use whose main-series effect no part of the game names. Each one plays as plain damage until somebody checks it against Bulbapedia.</p>
${orNone(data.unchecked, () => uncheckedTable(data.unchecked, site))}<h3 id="unowned">${UNOWNED_HEADING}</h3>
<p>Differences that none of the move-rule categories covers, each with a decision of its own.</p>
${orNone(data.unowned, () => gapTable(UNOWNED_HEADING, data.unowned, site))}<h2 id="withheld">Withheld moves</h2>
<p>Moves the game never teaches and no wild Pokémon or boss ever uses, because the dungeon cannot model what they do yet. They are grouped by the reason the in-game wiki gives.</p>
${orNone(data.withheld, () => join(data.withheld.map(group => withheldTable(group, site))))}<h2 id="abilities">Abilities</h2>
<p>A Pokémon here holds both of its species’ regular abilities at once. These are the ones that do less than in the main series.</p>
<h3 id="abilities-declined">${DECLINED_HEADING}</h3>
${orNone(data.declined, () => declinedTable(data.declined))}<h3 id="abilities-not-built">${NOT_BUILT_HEADING}</h3>
${orNone(data.notBuilt, () => abilityTable(NOT_BUILT_HEADING, null, data.notBuilt))}<h3 id="abilities-damage-half">${DAMAGE_HALF_HEADING}</h3>
<p>The damage calculator applies these, so a hit changes, but nothing else they do happens.</p>
${orNone(data.damageHalf, () => abilityTable(DAMAGE_HALF_HEADING, 'Where the damage changes', data.damageHalf))}<h3 id="abilities-calc-collisions">A second damage ability the calculator never sees</h3>
<p>Pokémon whose two abilities both change damage through the calculator, which holds only one of them.</p>
${orNone(data.collisions, () => collisionTable(data.collisions, site, abilityRowIds))}<h2 id="no-working-ability">Pokémon with no working ability</h2>
<p>Every ability these Pokémon hold is declined or not built yet.</p>
${orNone(data.noWorkingAbility, () => noWorkingTable(data.noWorkingAbility, site, abilityRowIds))}`;
}

export async function pages(): Promise<SitePage[]> {
    const data = await openData();
    return [
        {
            path: OPEN_MOVES_PATH,
            title: `${OPEN_MOVES_H1}${WIKI_TITLE_SUFFIX}`,
            description: 'The moves and abilities PMD Online does not yet play the way Pokémon Mystery Dungeon does, rebuilt from the game’s audits on every build.',
            h1: OPEN_MOVES_H1,
            parent: WIKI_CONTENTS_PATH,
            hub: { label: OPEN_MOVES_H1 },
            body: site => openBody(data, site),
        },
    ];
}
