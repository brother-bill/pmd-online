/**
 * Ability coverage audit (Discord pass dec7, owner 2026-12-06): every ability
 * a Pokémon holds here, what the dungeon engine does with it, and how many
 * species rely on it. Writes `docs/audit/ability-coverage.md`.
 *
 *   pnpm run audit:abilities              print the summary
 *   pnpm run audit:abilities -- --write   write the report
 *   pnpm run audit:abilities -- --check   fail when the report is stale
 *
 * "Holds" is the game's own reading: BOTH of a species' abilities at once
 * (`eosAbilities`, which `createEntityStats` takes), over every species in
 * the dex, each other forme a dungeon has (Galarian Ponyta), plus each Mega forme's
 * and each Primal's one ability, which is the wiki's
 * `abilityHolders` too. Hidden abilities are never held, so they are not
 * counted.
 *
 * What an ability does is read off the shipped code, never restated:
 *
 *   - a row in `PMD_ABILITY_EFFECTS` names its mechanic, and the engine
 *     reads every kind but `declined`;
 *   - an ability with no row still reaches the damage roll when
 *     @smogon/calc knows it (`calcAbilityOf` hands the calc an unlisted
 *     ability). Whether it does is MEASURED: `calculatePMDDamage`, the shipped
 *     function, is run over a grid of moves, weathers and HP with the ability
 *     on the attacker and then the defender, against the same call without
 *     it. A difference anywhere means the damage half of the ability works
 *     (and only that half: no row means no status, stat or field effect).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { DUNGEON_SPAWN_TABLES } from '../src/app/features/dungeon/config/dungeon-spawn-tables.generated';
import { PARTNER_CANDIDATES } from '../src/app/features/story/config/partner-registry';
import { QUIZ_STARTER_SPECIES } from '../src/app/features/story/scenes/personality-quiz/quiz-sitting';
import { PMD_ABILITY_EFFECTS } from '../src/app/shared/lib/pokemon-data/pmd-ability-effects';
import { calcAbilityActsOn, calcAbilityOf, calculatePMDDamage, isCalcAbility } from '../src/app/shared/lib/pokemon-data/pmd-damage';
import { pmdGenerations } from '../src/app/shared/lib/pokemon-data/pmd-generations';
import { bossMegaFormes, megaFormes, primalFormes } from '../src/app/shared/lib/pokemon-data/pmd-mega';
import { eosAbilities } from '../src/app/shared/lib/pokemon-data/pmd-species-adapter';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
export const AUDIT_DOC_PATH = 'docs/audit/ability-coverage.md';

const gen = pmdGenerations.get(9);

// ─── Who holds what ────────────────────────────────────────────────────────

export interface Holder {
    /** Species (or Mega forme) name as the dex spells it. */
    name: string;
    num: number;
    /** Every ability this body holds at once. */
    abilities: readonly string[];
    /** Met in a dungeon (a spawn table) or picked as a starter or partner. */
    inGame: boolean;
}

/** Species a player meets: every spawn table, the quiz starters and the partners. */
export function inGameSpecies(): ReadonlySet<string> {
    const out = new Set<string>([...QUIZ_STARTER_SPECIES, ...PARTNER_CANDIDATES]);
    for (const table of Object.values(DUNGEON_SPAWN_TABLES)) for (const entry of table) out.add(entry.species);
    return out;
}

export function holders(): Holder[] {
    const met = inGameSpecies();
    const out: Holder[] = [];
    for (const species of gen.species) {
        // A forme counts once a player meets it: the regional ones in the wild
        // have abilities no base species has (Gorilla Tactics, Surge Surfer).
        if (species.num <= 0 || (species.forme && !met.has(species.name))) continue;
        const abilities = eosAbilities(species.name);
        if (abilities.length === 0) continue;
        out.push({ name: species.name, num: species.num, abilities, inGame: met.has(species.name) });
    }
    for (const mega of [...megaFormes(), ...primalFormes(), ...bossMegaFormes()]) {
        out.push({
            name: mega.megaSpecies,
            num: gen.species.get(mega.baseSpecies)?.num ?? 0,
            abilities: [mega.ability],
            inGame: met.has(mega.baseSpecies),
        });
    }
    return out.sort((a, b) => a.num - b.num || a.name.localeCompare(b.name, 'en'));
}

// ─── What the engine does with each ───────────────────────────────────────

export type AbilityState =
    /** A row whose mechanic the engine reads. */
    | 'works'
    /** A row whose effect is the damage roll's (`smogonDamage`). */
    | 'works-damage'
    /** A row that says, with a reason, it does nothing here. */
    | 'declined'
    /** No row, and the damage calculator changes a hit for it. */
    | 'calc-only'
    /** No row, and nothing changes. */
    | 'inert';

const STATE_LABEL: Record<AbilityState, string> = {
    works: 'Works',
    'works-damage': 'Works (damage roll)',
    declined: 'Declined, with a reason',
    'calc-only': 'Damage half only, undocumented',
    inert: 'Does nothing',
};

/** A move the probe grid swings, chosen for the flag or type an ability keys off. */
const PROBE_MOVES = [
    'Tackle', 'Quick Attack', 'Crunch', 'Mach Punch', 'Dark Pulse', 'Hyper Voice', 'Leaf Blade',
    'Night Slash', 'Bullet Seed', 'Flamethrower', 'Surf', 'Thunderbolt', 'Ice Beam', 'Earthquake',
    'Psychic', 'Shadow Ball', 'Moonblast', 'Dragon Claw', 'Flash Cannon', 'X-Scissor', 'Rock Slide',
    'Hurricane', 'Brave Bird', 'Sludge Bomb', 'Close Combat', 'Fly',
] as const;
const PROBE_WEATHERS = [undefined, 'sunny', 'rain', 'sandstorm', 'hail'] as const;
const PROBE_HP = [1, 0.2] as const;
/** A neutral body on both sides: it holds Synchronize, which no hit reads. */
const PROBE_BODY = 'Mew';

export interface ProbeHit {
    side: 'attacker' | 'defender';
    move: string;
    weather?: string;
    hp: number;
    ratio: number;
}

function rollsOf(move: string, weather: string | undefined, hp: number, side: 'attacker' | 'defender', ability?: string): number {
    const abilities = ability ? [ability] : [];
    const result = calculatePMDDamage(PROBE_BODY, PROBE_BODY, move, {
        attackerLevel: 50,
        defenderLevel: 50,
        attackerAbilities: side === 'attacker' ? abilities : [],
        defenderAbilities: side === 'defender' ? abilities : [],
        attackerHpFraction: side === 'attacker' ? hp : 1,
        defenderHpFraction: side === 'defender' ? hp : 1,
        ...(weather ? { weather } : {}),
    });
    return result.damageRolls.reduce((sum, roll) => sum + roll, 0);
}

const baselineCache = new Map<string, number>();

/** The first grid point where the ability changes the hit, or undefined. */
export function probeDamage(ability: string): ProbeHit | undefined {
    for (const side of ['attacker', 'defender'] as const) {
        for (const move of PROBE_MOVES) {
            for (const weather of PROBE_WEATHERS) {
                for (const hp of PROBE_HP) {
                    const key = `${side}|${move}|${weather}|${hp}`;
                    let base = baselineCache.get(key);
                    if (base === undefined) {
                        base = rollsOf(move, weather, hp, side);
                        baselineCache.set(key, base);
                    }
                    const withIt = rollsOf(move, weather, hp, side, ability);
                    if (Math.abs(withIt - base) > 1e-9) return { side, move, weather, hp, ratio: base === 0 ? 0 : withIt / base };
                }
            }
        }
    }
    return undefined;
}

export interface AbilityRow {
    name: string;
    gen: number;
    state: AbilityState;
    /** Every body holding it, in dex order. */
    holders: readonly Holder[];
    /** Holders with nothing else that works: the ones this ability is all they have. */
    reliant: readonly Holder[];
    /** For a `calc-only` row, where the probe first saw it. */
    probe?: ProbeHit;
    /** The main series' summary, for an ability with no row here. */
    mainSeries: string;
    /** For a declined row, why. */
    reason?: string;
}

function stateOf(name: string, probes: Map<string, ProbeHit | undefined>): AbilityState {
    const row = PMD_ABILITY_EFFECTS[name];
    if (row) {
        if (row.mechanic.kind === 'declined') return 'declined';
        return row.mechanic.kind === 'smogonDamage' ? 'works-damage' : 'works';
    }
    if (!probes.has(name)) probes.set(name, probeDamage(name));
    return probes.get(name) ? 'calc-only' : 'inert';
}

/** The two sides of a hit, each of which hands the calc one ability. */
const SIDES = ['attacker', 'defender'] as const;

/**
 * Bodies holding two abilities whose damage effect only @smogon/calc applies.
 * The calc's Pokemon holds one ability a side (`calcAbilityOf`: one that acts
 * on that side, a described one before an undescribed one, then slot order),
 * so a second one of the same side never happens.
 */
export function calcCollisions(rows: readonly AbilityRow[], bodies: readonly Holder[]): { body: Holder; lost: string }[] {
    const damaging = new Set(
        rows.filter(row => row.state === 'calc-only' || (row.state === 'works-damage' && isCalcAbility(row.name))).map(row => row.name),
    );
    const out: { body: Holder; lost: string }[] = [];
    for (const body of bodies) {
        const held = body.abilities.filter(name => damaging.has(name));
        if (held.length < 2) continue;
        // The calc is asked once a side of the hit, so each ability is lost
        // only when neither side it acts on holds it.
        const lost = held.filter(name => !SIDES.some(side => calcAbilityActsOn(name, side) && calcAbilityOf(body.abilities, side) === name));
        if (lost.length > 0) out.push({ body, lost: lost.join(', ') });
    }
    return out;
}

/** Does this ability give its holder something? A damage half counts. */
function doesSomething(state: AbilityState): boolean {
    return state !== 'declined' && state !== 'inert';
}

export function classify(bodies: readonly Holder[]): AbilityRow[] {
    const probes = new Map<string, ProbeHit | undefined>();
    const byAbility = new Map<string, Holder[]>();
    for (const body of bodies) {
        for (const ability of body.abilities) byAbility.set(ability, [...(byAbility.get(ability) ?? []), body]);
    }
    const states = new Map<string, AbilityState>();
    for (const name of byAbility.keys()) states.set(name, stateOf(name, probes));
    const rows: AbilityRow[] = [];
    for (const [name, held] of byAbility) {
        const state = states.get(name)!;
        const reliant = held.filter(body => !body.abilities.some(other => doesSomething(states.get(other)!)));
        const row = PMD_ABILITY_EFFECTS[name];
        rows.push({
            name,
            gen: gen.abilities.get(name)?.gen ?? 0,
            state,
            holders: held,
            reliant,
            ...(probes.get(name) ? { probe: probes.get(name)! } : {}),
            mainSeries: gen.abilities.get(name)?.shortDesc ?? '',
            ...(row?.mechanic.kind === 'declined' ? { reason: row.mechanic.reason } : {}),
        });
    }
    // Most common first: the species a player meets, then the whole dex.
    return rows.sort((a, b) =>
        count(b.holders, true) - count(a.holders, true) ||
        b.holders.length - a.holders.length ||
        a.name.localeCompare(b.name, 'en'),
    );
}

function count(bodies: readonly Holder[], inGameOnly: boolean): number {
    return inGameOnly ? bodies.filter(body => body.inGame).length : bodies.length;
}

// ─── The report ────────────────────────────────────────────────────────────

function cell(text: string): string {
    return text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function names(bodies: readonly Holder[], limit = 12): string {
    const list = bodies.map(body => (body.inGame ? `**${body.name}**` : body.name));
    return list.length > limit ? `${list.slice(0, limit).join(', ')} and ${list.length - limit} more` : list.join(', ');
}

/** Where the damage probe first saw an ability, as the report's Probe column says it. */
export function probeText(probe: ProbeHit): string {
    const where = probe.weather ? ` in ${probe.weather}` : '';
    const hp = probe.hp < 1 ? ` at ${Math.round(probe.hp * 100)}% HP` : '';
    return `${probe.side === 'attacker' ? 'its' : 'into it:'} ${probe.move}${where}${hp} ×${probe.ratio.toFixed(2)}`;
}

// ─── Tracking ──────────────────────────────────────────────────────────────

/**
 * How one piece of the audit's undone work is tracked: the ticket that holds
 * it (`#1234`, or another repository's `api-time#620`), or `none` with the
 * reason it needs no ticket. It becomes the opening of the doc's Open items
 * bullet (docs/design/README.md, "Open items"; `pnpm run lint:doc-followups`).
 */
export type Tracking = { readonly ticket: string } | { readonly none: string };

/** The three kinds of candidate the audit lists under `## Needs a decision`. */
export type CandidateKind = 'inert' | 'calc-only' | 'calc-collision';

/**
 * The tracking of each Needs a decision candidate: keyed by a
 * `CandidateKind` for every candidate of that kind without a row of its own,
 * or by name (the ability, or for a `calc-collision` the Pokémon) for one
 * tracked apart from its kind. A candidate with neither renders an Open items
 * bullet with no ticket, which `lint:doc-followups` fails, so a new candidate
 * cannot land untracked.
 *
 * The owner's call (2026-12-06, Discord pass dec7): audit first, then
 * implement the missing abilities, most common first. The audit and its first
 * pass were fleet ticket #5791 (55915eaa6, #2474). The implementation is
 * #6486, one ticket for all three kinds, worked through in the report's
 * order (owner, 2026-12-12).
 */
export const AUDIT_TRACKING: Readonly<Record<string, Tracking>> = {
    /** Build each ability that does nothing, in the report's order (most common first). */
    inert: { ticket: '#6486' },
    /** Give each damage-half-only ability its own row, and build the half the calc cannot do. */
    'calc-only': { ticket: '#6486' },
    /** Apply the second damage ability of a body whose calc Pokémon holds one. */
    'calc-collision': { ticket: '#6486' },
    // The two left of the regional forms' abilities (doc 109 §3.2).
    'Curious Medicine': { none: 'proposed by fleet job 12382: a floor begins with every stat change gone, so it needs a moment of its own to act' },
    Mimicry: { none: 'proposed by fleet job 12382: a type that follows the terrain, with doc 98' },
};

const TRACKING_FILE = 'scripts/audit-ability-coverage.ts';

/** An Open items bullet's opening: the ticket id, or `none (<reason>)`. */
function trackingHead(tracking: Tracking): string {
    return 'ticket' in tracking ? tracking.ticket : `none (${tracking.none})`;
}

/** One candidate: its name, kind, and the words each section says about it. */
interface Candidate {
    name: string;
    kind: CandidateKind;
    /** The Needs a decision bullet's text after the name. */
    finding: string;
    /** The Open items bullet's text for a candidate tracked on its own. */
    work: string;
    /** How the group bullet lists it. */
    listed: string;
}

const KIND_LABEL: Record<CandidateKind, string> = {
    inert: 'does nothing',
    'calc-only': 'only its damage half',
    'calc-collision': 'a second damage ability the calculator never sees',
};

function heldBy(row: AbilityRow): string {
    const reliant = row.reliant.length > 0 ? `, ${row.reliant.length} of them with no other ability that works` : '';
    return `held by ${count(row.holders, true)} species met in game (${row.holders.length} in the dex${reliant})`;
}

function mainSeries(row: AbilityRow): string {
    return row.mainSeries ? ` Main series: "${row.mainSeries}"` : '';
}

/** Every candidate, in the report's order: the inert abilities, the damage halves, then the collisions. */
function candidates(rows: readonly AbilityRow[], bodies: readonly Holder[]): Candidate[] {
    const out: Candidate[] = [];
    for (const row of rows.filter(r => r.state === 'inert')) {
        out.push({
            name: row.name,
            kind: 'inert',
            finding: `does nothing; ${heldBy(row)}.${mainSeries(row)}`,
            work: 'build it (it does nothing today).',
            listed: row.name,
        });
    }
    for (const row of rows.filter(r => r.state === 'calc-only')) {
        const probe = row.probe ? ` (${probeText(row.probe)})` : '';
        out.push({
            name: row.name,
            kind: 'calc-only',
            finding: `only its damage half works${probe}, with no row of its own, so the game shows the main-series line and the rest does not happen; ${heldBy(row)}.${mainSeries(row)}`,
            work: 'give it a row and build the rest (only its damage half works today).',
            listed: row.name,
        });
    }
    for (const { body, lost } of calcCollisions(rows, bodies)) {
        const kept = calcAbilityOf(body.abilities);
        out.push({
            name: body.name,
            kind: 'calc-collision',
            finding: `holds ${body.abilities.join(' and ')}, both damage abilities the calculator applies, and the calculator's Pokémon holds only ${kept}, so ${lost}'s damage half never happens${body.inGame ? '' : ' (not met in game)'}.`,
            work: `apply ${lost}'s damage half beside ${kept}.`,
            listed: `${body.name} (${lost})`,
        });
    }
    return out;
}

/** The group bullet's sentence for the candidates of one kind with no row of their own. */
function groupWork(kind: CandidateKind, listed: readonly string[]): string {
    const abilities = listed.length === 1 ? 'the 1 ability' : `the ${listed.length} abilities`;
    switch (kind) {
        case 'inert':
            return `Build ${abilities} that do nothing, most common first: ${listed.join(', ')}.`;
        case 'calc-only':
            return `Give ${abilities} with only their damage half a row of their own, and build the rest of each: ${listed.join(', ')}.`;
        case 'calc-collision':
            return `Apply the second damage ability the calculator never sees: ${listed.join(', ')}.`;
    }
}

/**
 * The `## Needs a decision` and `## Open items` sections (docs/design/README.md,
 * "Open items"). The candidates are the abilities that do nothing, those with
 * only their damage half, and the bodies whose second damage ability the
 * calculator never sees, one bullet each with the name first, most common
 * first. Open items names every candidate: under its own tracking row, the
 * rest of its kind under the kind's row, and a candidate with neither in a
 * bullet with no ticket, which `lint:doc-followups` fails.
 */
export function renderTracking(
    rows: readonly AbilityRow[],
    bodies: readonly Holder[],
    tracking: Readonly<Record<string, Tracking>> = AUDIT_TRACKING,
): string[] {
    const list = candidates(rows, bodies);
    const lines: string[] = [];
    lines.push('## Needs a decision');
    lines.push('');
    lines.push(
        `The candidates this audit finds: each ability that does nothing, each with only its damage half, and each body whose second damage ability the calculator never sees. The owner's call (2026-12-06) is to implement them, most common first, which is the order here. Their tracking is \`AUDIT_TRACKING\` in \`${TRACKING_FILE}\`.`,
    );
    lines.push('');
    if (list.length === 0) lines.push('None today.');
    for (const candidate of list) lines.push(`- **${candidate.name}**: ${candidate.finding}`);
    lines.push('');
    lines.push('## Open items');
    lines.push('');
    const grouped = new Map<CandidateKind, Candidate[]>();
    for (const candidate of list) {
        const own = tracking[candidate.name];
        if (own) lines.push(`- ${trackingHead(own)} **${candidate.name}**: ${candidate.work}`);
        else grouped.set(candidate.kind, [...(grouped.get(candidate.kind) ?? []), candidate]);
    }
    for (const [kind, members] of grouped) {
        const group = tracking[kind];
        if (group) {
            lines.push(`- ${trackingHead(group)} ${groupWork(kind, members.map(member => member.listed))}`);
            continue;
        }
        for (const member of members) {
            lines.push(
                `- **${member.name}** (${KIND_LABEL[kind]}) has no tracking row: add its ticket id, or none (<reason>), under its name or \`${kind}\` in \`AUDIT_TRACKING\` (\`${TRACKING_FILE}\`).`,
            );
        }
    }
    if (list.length === 0) lines.push('- none (the audit finds no ability left to build)');
    return lines;
}

/** The whole document, as `--write` writes it. */
export function renderAudit(
    rows: readonly AbilityRow[],
    bodies: readonly Holder[],
    tracking: Readonly<Record<string, Tracking>> = AUDIT_TRACKING,
): string {
    const of = (state: AbilityState) => rows.filter(row => row.state === state);
    const reliantBodies = bodies.filter(body => rows.some(row => row.reliant.includes(body)));
    const lines: string[] = [];
    lines.push('# Ability coverage audit');
    lines.push('');
    lines.push('<!-- GENERATED by scripts/audit-ability-coverage.ts (pnpm run audit:abilities -- --write). Do not hand-edit:');
    lines.push('     `--check` fails when this file is stale. -->');
    lines.push('');
    lines.push('Every ability a Pokémon holds in this game, what the dungeon engine does with');
    lines.push('it, and how many species rely on it (player reports, Discord pass dec7,');
    lines.push('2026-12-04 to 12-06: "Water Bubble, Strong Jaw do nothing", "many abilities are');
    lines.push('currently non functional"). The owner\'s call (2026-12-06): audit first, then');
    lines.push('implement the missing ones, most common first, and no hidden-ability swaps.');
    lines.push('');
    lines.push('A Pokémon holds BOTH of its species\' regular abilities at once (`eosAbilities`:');
    lines.push('slots 0 and 1 of today\'s dex, for every species). A hidden ability is never');
    lines.push('held, so none is counted. A Mega forme holds its one ability.');
    lines.push('Counts cover every species in the dex, and each other form a dungeon has; **bold** names, and the "In game" counts,');
    lines.push('are the species a player meets: a dungeon spawn table, a quiz starter or a partner.');
    lines.push('');
    lines.push('## Summary');
    lines.push('');
    lines.push(`- **${rows.length}** abilities are held by **${bodies.length}** species and Mega formes.`);
    for (const state of ['works', 'works-damage', 'calc-only', 'inert', 'declined'] as const) {
        const list = of(state);
        lines.push(`- ${STATE_LABEL[state]}: **${list.length}** abilities, held by ${list.reduce((n, row) => n + row.holders.length, 0)} bodies (${list.reduce((n, row) => n + count(row.holders, true), 0)} in game).`);
    }
    lines.push(`- **${reliantBodies.length}** species and formes (${reliantBodies.filter(body => body.inGame).length} in game) have no ability that does anything.`);
    lines.push('');
    lines.push('## How to read the states');
    lines.push('');
    lines.push('- **Works:** a row in `PMD_ABILITY_EFFECTS` whose mechanic `ability-engine.ts` or the turn system reads.');
    lines.push('- **Works (damage roll):** a `smogonDamage` row: `pmd-damage.ts` applies it, or hands it to @smogon/calc by name.');
    lines.push('- **Damage half only, undocumented:** no row, so the game shows the main-series summary and the wiki lists it as not built. But `calcAbilityOf` hands it to @smogon/calc, and the probe saw it change a hit (`calculatePMDDamage` over a grid of moves, weathers and HP, with the ability on one side and then the other, against the same call without it). Whatever the ability does besides damage (a status immunity, a stat change, a field effect) does not happen.');
    lines.push('- **Does nothing:** no row, and the probe saw no hit change.');
    lines.push('- **Declined:** a `declined` row; the reason is the table\'s own.');
    lines.push('- **Reliant:** holders whose every ability is "Does nothing" or "Declined".');
    lines.push('');
    lines.push('## Abilities that do nothing');
    lines.push('');
    lines.push('Most common first (species met in game, then the whole dex). The implementation order.');
    lines.push('');
    lines.push('| Ability | Gen | In game | Dex | Reliant | Pokémon with it | Main-series effect |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const row of of('inert')) {
        lines.push(`| ${cell(row.name)} | ${row.gen} | ${count(row.holders, true)} | ${row.holders.length} | ${row.reliant.length} | ${cell(names(row.holders))} | ${cell(row.mainSeries)} |`);
    }
    lines.push('');
    lines.push('## Abilities with only their damage half');
    lines.push('');
    lines.push('The probe column is the first grid point that moved: "its Crunch ×1.50" is the holder attacking, "into it: Flamethrower ×0.50" the holder being hit.');
    lines.push('');
    lines.push('| Ability | Gen | In game | Dex | Probe | Pokémon with it | Main-series effect |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const row of of('calc-only')) {
        lines.push(`| ${cell(row.name)} | ${row.gen} | ${count(row.holders, true)} | ${row.holders.length} | ${cell(probeText(row.probe!))} | ${cell(names(row.holders))} | ${cell(row.mainSeries)} |`);
    }
    lines.push('');
    lines.push('## Declined');
    lines.push('');
    lines.push('| Ability | In game | Dex | Reliant | Why |');
    lines.push('|---|---|---|---|---|');
    for (const row of of('declined')) {
        lines.push(`| ${cell(row.name)} | ${count(row.holders, true)} | ${row.holders.length} | ${row.reliant.length} | ${cell(row.reason ?? '')} |`);
    }
    lines.push('');
    const collisions = calcCollisions(rows, bodies);
    lines.push('## A second damage ability the calculator never sees');
    lines.push('');
    lines.push('Both of these bodies\' abilities change damage through @smogon/calc, whose Pokémon holds one ability (`calcAbilityOf`: one with a row in the table before one without, then slot order). The other one\'s damage half does not happen.');
    lines.push('');
    if (collisions.length === 0) {
        lines.push('None.');
    } else {
        lines.push('| Pokémon | Abilities | Lost |');
        lines.push('|---|---|---|');
        for (const { body, lost } of collisions) {
            lines.push(`| ${body.inGame ? `**${cell(body.name)}**` : cell(body.name)} | ${cell(body.abilities.join(', '))} | ${cell(lost)} |`);
        }
    }
    lines.push('');
    lines.push(...renderTracking(rows, bodies, tracking));
    lines.push('');
    lines.push('## Species with no working ability');
    lines.push('');
    lines.push('Every ability they hold does nothing or is declined.');
    lines.push('');
    lines.push('| Pokémon | Abilities |');
    lines.push('|---|---|');
    for (const body of reliantBodies) {
        lines.push(`| ${body.inGame ? `**${cell(body.name)}**` : cell(body.name)} | ${cell(body.abilities.join(', '))} |`);
    }
    lines.push('');
    lines.push('## Every ability that works');
    lines.push('');
    lines.push('| Ability | State | In game | Dex |');
    lines.push('|---|---|---|---|');
    for (const row of rows.filter(r => r.state === 'works' || r.state === 'works-damage')) {
        lines.push(`| ${cell(row.name)} | ${STATE_LABEL[row.state]} | ${count(row.holders, true)} | ${row.holders.length} |`);
    }
    lines.push('');
    return lines.join('\n');
}

// ─── Entry ─────────────────────────────────────────────────────────────────

export function run(argv: readonly string[]): number {
    const bodies = holders();
    const rows = classify(bodies);
    const text = renderAudit(rows, bodies);
    const path = join(APP, AUDIT_DOC_PATH);
    if (argv.includes('--check')) {
        let current = '';
        try {
            current = readFileSync(path, 'utf8');
        } catch {
            // Missing reads as stale.
        }
        if (current !== text) {
            console.error(`✗ ${AUDIT_DOC_PATH} is stale: run pnpm run audit:abilities -- --write`);
            return 1;
        }
        console.log(`✓ ${AUDIT_DOC_PATH} is current (${rows.length} abilities)`);
        return 0;
    }
    if (argv.includes('--write')) {
        writeFileSync(path, text);
        console.log(`wrote ${AUDIT_DOC_PATH} (${rows.length} abilities)`);
        return 0;
    }
    for (const row of rows.filter(r => r.state === 'inert' || r.state === 'calc-only')) {
        console.log(`${row.state.padEnd(9)} ${row.name.padEnd(18)} in game ${String(count(row.holders, true)).padStart(3)}  dex ${String(row.holders.length).padStart(3)}  reliant ${row.reliant.length}${row.probe ? `  ${probeText(row.probe)}` : ''}`);
    }
    return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    process.exit(run(process.argv.slice(2)));
}
