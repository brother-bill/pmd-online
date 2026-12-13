import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import type { Specie } from '@pkmn/data';
import { BALANCE } from '../../../../shared/config/balance.config';
import { hasSprite } from '../../../../shared/config/sprite-coverage';
import { habitatOf } from '../../../../shared/lib/camp-housing/camp-housing';
import type { MinigameCell, MinigameDef } from '../../../../shared/lib/minigames/minigame-def';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data/pmd-generations';
import { mixSeed, randInt, shuffleInPlace } from '../../../../shared/lib/util/rng';
import { SENTRY_DUTY_FOOTPRINTS } from './sentry-duty-footprints';

/**
 * Sentry Duty (design doc 87 §5): the guild gate's one-seat guessing game.
 *
 * Ten visitors come to the gate, one at a time. Each is one of four species,
 * and the clues arrive one at a time, vague to exact: the footprint (only
 * for a species that has one), then type, weight, Friend Area and family.
 * Naming the visitor on the first clue earns 3, then 2, then 1. A wrong pick
 * removes that choice and reveals the next clue, so after three misses the
 * last choice standing is the answer and pays nothing.
 *
 * A pure `MinigameDef` (doc 26 §2) with one seat: no Angular, no Phaser, no
 * clock. Everything random is drawn in `init` from the seed it is handed,
 * through `rng.ts`'s helpers on a private stream, so the same day and player
 * deal the same ten visitors with the same choices anywhere. The state
 * carries species names, clue KEYS and their params, never English; a param
 * whose value a player reads translated (a type, a Friend Area) is the raw
 * id (`Fire`, `energetic-forest`), for the UI to name.
 *
 * The def is built per player by `sentryDutyDef(pool)`, because the visitors
 * are species that player has met: the contract's `init(seed, seats)` has no
 * room for a pool, so the factory closes over it.
 */

/** One clue: an i18n key and its params. Plain JSON, like the rest of the state. */
export interface SentryDutyClue {
    key: string;
    params: Record<string, string | number>;
    /**
     * The visitor's silhouette shows beside this clue. Set on the first TEXT
     * clue only: the silhouette never scores alone, so it is never a clue of
     * its own.
     */
    silhouette: boolean;
}

/** One visitor at the gate. */
export interface SentryDutyVisitor {
    /** The species it is (a `@pkmn/data` name). */
    answer: string;
    /** The species offered, the answer among them, in display order. */
    choices: string[];
    /** Every clue it will give, in reveal order. */
    clues: SentryDutyClue[];
}

/** How a finished visitor went. */
export interface SentryDutyResult {
    answer: string;
    /** Wrong picks before the right one. */
    misses: number;
    points: number;
}

export interface SentryDutyState {
    visitors: SentryDutyVisitor[];
    /** Index of the visitor at the gate; `visitors.length` once the round is over. */
    current: number;
    /** Choices already ruled out for the current visitor, in pick order. */
    removed: string[];
    /** Finished visitors, in order. */
    results: SentryDutyResult[];
    /** Points so far. */
    score: number;
}

export interface SentryDutyMove {
    /** The species named for the visitor at the gate. */
    species: string;
}

/** The round's prize, from `BALANCE.sentryDutyRewards`. */
export interface SentryDutyReward {
    poke: number;
    itemId: string;
    rankPoints: number;
}

export const SENTRY_DUTY_ID = 'sentry-duty';

/** Clue keys. Literal, so the i18n spec sees every one of them. */
export const SENTRY_DUTY_KEYS = {
    footprint: 'story.sentry_duty.clue.footprint',
    typeOne: 'story.sentry_duty.clue.type_one',
    typeTwo: 'story.sentry_duty.clue.type_two',
    area: 'story.sentry_duty.clue.area',
    prevo: 'story.sentry_duty.clue.family_prevo',
    evo: 'story.sentry_duty.clue.family_evo',
    board: 'story.sentry_duty.board',
    choice: 'story.sentry_duty.cell.choice',
    ruledOut: 'story.sentry_duty.cell.ruled_out',
    end: 'story.sentry_duty.end.done',
} as const;

/** One key per weight band, lightest first (`BALANCE.sentryDutyWeightBandsKg`). */
export const SENTRY_DUTY_WEIGHT_KEYS = [
    'story.sentry_duty.clue.weight.tiny',
    'story.sentry_duty.clue.weight.light',
    'story.sentry_duty.clue.weight.medium',
    'story.sentry_duty.clue.weight.heavy',
    'story.sentry_duty.clue.weight.huge',
] as const;

/**
 * Who fills the gate when a player has met too few species for a round: the
 * starters and town regulars, every one with a sprite. Only enough of them
 * to reach a full round are added, lowest dex number first.
 */
const FALLBACK_POOL: readonly string[] = [
    'Bulbasaur', 'Charmander', 'Squirtle', 'Pikachu', 'Meowth', 'Psyduck', 'Machop',
    'Cubone', 'Eevee', 'Chikorita', 'Cyndaquil', 'Totodile', 'Treecko', 'Torchic',
    'Mudkip', 'Skitty',
];

/**
 * The day's seed for one player: the game day key mixed with the player id,
 * so a player gets one round a day and two players get different rounds.
 */
export function sentryDutySeed(dayKey: string, playerId: string): number {
    return mixSeed(hashString(dayKey), hashString(playerId));
}

function species(name: string): Specie | undefined {
    const found = pmdGenerations.get(9).species.get(name);
    return found?.exists ? found : undefined;
}

/** A species that can stand at the gate: known to the dex, with a sprite. */
function eligible(name: string): Specie | undefined {
    const found = species(name);
    return found && hasSprite(found.num) ? found : undefined;
}

/**
 * The pool a round draws from: the caller's met species that have a sprite,
 * one entry per species, topped up from `FALLBACK_POOL` to a full round, in
 * dex order (so the caller's order never changes the deal).
 */
export function sentryDutyPool(met: readonly string[]): string[] {
    const byName = new Map<string, Specie>();
    for (const name of met) {
        const found = eligible(name);
        if (found) byName.set(found.name, found);
    }
    const wanted = Math.max(BALANCE.sentryDutyVisitors, BALANCE.sentryDutyChoices);
    for (const name of FALLBACK_POOL) {
        if (byName.size >= wanted) break;
        const found = eligible(name);
        if (found) byName.set(found.name, found);
    }
    return [...byName.values()]
        .sort((a, b) => a.num - b.num || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map(found => found.name);
}

/** Index of the weight band `kg` falls in (0 lightest … 4 heaviest). */
export function weightBand(kg: number): number {
    const bounds = BALANCE.sentryDutyWeightBandsKg;
    const index = bounds.findIndex(bound => kg < bound);
    return index < 0 ? bounds.length : index;
}

/** The family clue: a relative of `answer` that is not one of the choices, or null. */
function familyClue(found: Specie, choices: readonly string[]): SentryDutyClue | null {
    const relatives: { name: string; key: string }[] = [];
    if (found.prevo) relatives.push({ name: found.prevo, key: SENTRY_DUTY_KEYS.prevo });
    for (const evo of found.evos ?? []) relatives.push({ name: evo, key: SENTRY_DUTY_KEYS.evo });
    // A form of a choice gives that choice away (Raichu-Alola beside Raichu),
    // so relatives and choices are compared by base species, and a relative
    // in its base form is named before a regional one.
    const choiceBases = new Set(choices.map(name => species(name)?.baseSpecies ?? name));
    const candidates = relatives
        .map(relative => ({ ...relative, found: species(relative.name) }))
        .filter(relative => relative.found && !choiceBases.has(relative.found.baseSpecies));
    const named = candidates.find(relative => !relative.found?.forme) ?? candidates[0];
    return named?.found
        ? { key: named.key, params: { species: named.found.name }, silhouette: false }
        : null;
}

/** Every clue a visitor gives, vague to exact. */
export function cluesFor(answer: string, choices: readonly string[]): SentryDutyClue[] {
    const found = species(answer);
    if (!found) return [];
    const clues: SentryDutyClue[] = [];
    if (SENTRY_DUTY_FOOTPRINTS.has(found.name)) {
        clues.push({ key: SENTRY_DUTY_KEYS.footprint, params: { dexNo: found.num }, silhouette: false });
    }
    const [type, type2] = found.types;
    clues.push(
        type2
            ? { key: SENTRY_DUTY_KEYS.typeTwo, params: { type, type2 }, silhouette: true }
            : { key: SENTRY_DUTY_KEYS.typeOne, params: { type }, silhouette: true },
    );
    clues.push({ key: SENTRY_DUTY_WEIGHT_KEYS[weightBand(found.weightkg)], params: {}, silhouette: false });
    clues.push({ key: SENTRY_DUTY_KEYS.area, params: { area: habitatOf(found.name) }, silhouette: false });
    const family = familyClue(found, choices);
    if (family) clues.push(family);
    return clues;
}

function sharesType(a: string, b: string): boolean {
    const typesA: readonly string[] = species(a)?.types ?? [];
    return (species(b)?.types ?? []).some(type => typesA.includes(type));
}

/** Deal one visitor: three wrong choices, same type first, and the answer in a random slot. */
function dealVisitor(answer: string, pool: readonly string[], rng: () => number): SentryDutyVisitor {
    const others = pool.filter(name => name !== answer);
    const same = shuffleInPlace(others.filter(name => sharesType(name, answer)), rng);
    const rest = shuffleInPlace(others.filter(name => !sharesType(name, answer)), rng);
    const choices = [...same, ...rest].slice(0, BALANCE.sentryDutyChoices - 1);
    choices.splice(randInt(choices.length + 1, rng), 0, answer);
    return { answer, choices, clues: cluesFor(answer, choices) };
}

/** Points for naming the visitor after `misses` wrong picks. */
export function sentryDutyPoints(misses: number): number {
    return BALANCE.sentryDutyPointsByClue[misses] ?? 0;
}

/** The best score a round can reach. */
export function sentryDutyMaxScore(): number {
    return BALANCE.sentryDutyVisitors * sentryDutyPoints(0);
}

/** The prize for a round that scored `score`: the highest band it reaches. */
export function sentryDutyReward(score: number): SentryDutyReward {
    let best: (typeof BALANCE.sentryDutyRewards)[number] = BALANCE.sentryDutyRewards[0];
    for (const band of BALANCE.sentryDutyRewards) {
        if (score >= band.minScore && band.minScore >= best.minScore) best = band;
    }
    return { poke: best.poke, itemId: best.itemId, rankPoints: best.rankPoints };
}

/** The clues the current visitor has shown so far: one more per wrong pick. */
export function revealedClues(state: SentryDutyState): SentryDutyClue[] {
    const visitor = state.visitors[state.current];
    if (!visitor) return [];
    return visitor.clues.slice(0, Math.min(visitor.clues.length, state.removed.length + 1));
}

/**
 * Build the def for one player's pool of met species. The pool is cleaned by
 * `sentryDutyPool` (sprite-less species dropped, topped up to a full round).
 */
export function sentryDutyDef(met: readonly string[]): MinigameDef<SentryDutyState, SentryDutyMove> {
    const pool = sentryDutyPool(met);
    return {
        id: SENTRY_DUTY_ID,
        minSeats: 1,
        maxSeats: 1,
        spectators: false,

        init(seed) {
            // A private stream: the deal never touches the gameplay stream.
            const rng = mulberry32(seed | 0);
            const answers = shuffleInPlace([...pool], rng).slice(0, BALANCE.sentryDutyVisitors);
            return {
                visitors: answers.map(answer => dealVisitor(answer, pool, rng)),
                current: 0,
                removed: [],
                results: [],
                score: 0,
            };
        },

        legal(state, seat) {
            const visitor = state.visitors[state.current];
            if (seat !== 0 || !visitor) return [];
            return visitor.choices
                .filter(name => !state.removed.includes(name))
                .map(name => ({ species: name }));
        },

        apply(state, _seat, move) {
            const visitor = state.visitors[state.current];
            if (move.species !== visitor.answer) {
                return { ...state, removed: [...state.removed, move.species] };
            }
            const misses = state.removed.length;
            const points = sentryDutyPoints(misses);
            return {
                ...state,
                current: state.current + 1,
                removed: [],
                results: [...state.results, { answer: visitor.answer, misses, points }],
                score: state.score + points,
            };
        },

        terminal(state) {
            if (state.current < state.visitors.length) return null;
            return { winner: null, reasonKey: SENTRY_DUTY_KEYS.end, scores: [state.score] };
        },

        score(state) {
            return [state.score];
        },

        view(state, focus) {
            const visitor = state.visitors[state.current];
            const over = !visitor;
            const cells: MinigameCell[] = (visitor?.choices ?? []).map(name => {
                const ruledOut = state.removed.includes(name);
                const found = species(name);
                return {
                    labelKey: ruledOut ? SENTRY_DUTY_KEYS.ruledOut : SENTRY_DUTY_KEYS.choice,
                    labelParams: { species: name },
                    ...(found ? { art: { kind: 'portrait' as const, dexNo: found.num } } : {}),
                    owner: null,
                    selectable: !ruledOut && focus?.seat === 0,
                };
            });
            return {
                cols: Math.max(1, cells.length),
                rows: cells.length > 0 ? 1 : 0,
                cells,
                labelKey: SENTRY_DUTY_KEYS.board,
                labelParams: {
                    visitor: Math.min(state.current + 1, state.visitors.length),
                    total: state.visitors.length,
                    score: state.score,
                },
                turnSeat: over ? null : 0,
                log: revealedClues(state).map(clue => ({ key: clue.key, params: clue.params })),
            };
        },

        pick(state, seat, cell) {
            const name = state.visitors[state.current]?.choices[cell];
            if (seat !== 0 || !name || state.removed.includes(name)) return { select: null };
            return { move: { species: name } };
        },
    };
}
