import { mulberry32 } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../app/shared/config/dungeon-registry';
import { getMoveMechanics, getPMDMove, getPMDSpriteInfo, levelUpLearnset, pmdGenerations } from '../../app/shared/lib/pokemon-data';
import { isLegendarySpecies } from '../../app/shared/lib/pokemon-data/legendary';
import type { PMDMoveRange } from '../../app/shared/lib/pokemon-data/pmd-types';
import { expectedHitCount } from '../../app/shared/lib/pokemon-data/move-rules/multi-hit';
import { mixSeed } from '../../app/shared/lib/util/rng';
import { eggMovesFor } from '../../app/features/dungeon/lib/progression';
import { DUNGEON_SPAWN_TABLES } from '../../app/features/dungeon/config/dungeon-spawn-tables.generated';
import { createEntityStats, getDefaultMoveset } from '../../app/features/dungeon/lib/turn-system/entity-stats-factory';
import { isMoveImplemented } from '../../app/features/dungeon/lib/turn-system/move-support';
import { baseStatTotal } from '../../app/features/colosseum/lib/colosseum-kit-effects';
import type { OwnEntry } from '../../app/features/colosseum/lib/colosseum-own';
import { pitMoveDamages, pitMoveUsable } from '../../app/features/colosseum/lib/colosseum-pit-moves';
import { tmTutorMoves } from '../../app/features/town/lib/tm-tutor';

/**
 * What the harness's `owner` and `ownerMax` bots bring (doc 64 §15.5): an
 * ordinary roster, and the best case a player could build. Who may come is
 * the game's own rule (`ownRefusal`), asked by the harness and again by the
 * receipt; nothing here repeats it.
 */

const gen9 = pmdGenerations.get(9);

// ─── An ordinary roster ────────────────────────────────────────────────────

/** Pokémon on an ordinary roster, and the level its moves are the default ones of. */
const ROSTER_SIZE = 12;
const ROSTER_LEVEL = 30;
const ROSTER_SALT = 0x0e12;

/** Every species wild in a dungeon a Lv 30 team has reached, by its spawn weight, with its default moves at Lv 30. */
export type OrdinaryPool = readonly { species: string; weight: number; moves: string[] }[];

export async function ordinaryPool(): Promise<OrdinaryPool> {
    const weights = new Map<string, number>();
    for (const dungeon of DUNGEON_REGISTRY) {
        if (dungeonLevel(dungeon.index) > ROSTER_LEVEL) continue;
        for (const { species, weight } of DUNGEON_SPAWN_TABLES[dungeon.id] ?? []) {
            if (!isLegendarySpecies(species)) weights.set(species, (weights.get(species) ?? 0) + weight);
        }
    }
    return Promise.all([...weights].map(async ([species, weight]) => ({ species, weight, moves: await getDefaultMoveset(species, ROSTER_LEVEL) })));
}

/** The run's roster: `ROSTER_SIZE` different species, each draw by spawn weight. */
export function ordinaryRoster(pool: OrdinaryPool, runSeed: number): OwnEntry[] {
    const rng = mulberry32(mixSeed(runSeed, ROSTER_SALT));
    const left = [...pool];
    const out: OwnEntry[] = [];
    while (out.length < ROSTER_SIZE && left.length > 0) {
        let roll = rng() * left.reduce((s, p) => s + p.weight, 0);
        let at = left.findIndex(p => (roll -= p.weight) < 0);
        if (at < 0) at = left.length - 1;
        const [{ species, moves }] = left.splice(at, 1) as [OrdinaryPool[number]];
        out.push({ id: `own-${out.length}`, species, moves: [...moves] });
    }
    return out;
}

// ─── The best case ─────────────────────────────────────────────────────────

/** A species with four of the strongest moves it can learn. */
export interface BestBuild {
    species: string;
    moves: string[];
}

export const buildEntry = (b: BestBuild): OwnEntry => ({ id: `best-${b.species}`, species: b.species, moves: [...b.moves] });

/** Every damaging move a player can put on this species: by level (its earlier stages' too, a move is kept on evolving), TM or egg. */
async function teachableMoves(species: string): Promise<string[]> {
    const names = new Set<string>([...(await tmTutorMoves(species)), ...eggMovesFor(species)]);
    let stage: string | undefined = species;
    for (let step = 0; stage && step < 4; step++) {
        for (const [, move] of await levelUpLearnset(stage)) names.add(move);
        const prevo: unknown = gen9.species.get(stage)?.prevo;
        stage = typeof prevo === 'string' && prevo ? prevo : undefined;
    }
    return [...names].filter(m => isMoveImplemented(m) && pitMoveUsable(m) && pitMoveDamages(m));
}

/** A first guess at a move's worth to this species, only to choose what the sims try: damage a turn, STAB, accuracy and the better stat. */
function moveWorth(species: string, name: string): number {
    const move = getPMDMove(name);
    const rules = getMoveMechanics(name);
    // Taking its user out, or damage by a rule of its own (a level, a share of HP): not a "strongest move".
    if (rules.selfKo || rules.explosion || rules.damageRule) return 0;
    const dex = gen9.species.get(species);
    const stats = createEntityStats(species, ROSTER_LEVEL);
    const attack = (move.category === 'Physical' ? stats.atk : stats.spAtk) / Math.max(stats.atk, stats.spAtk);
    const stab = dex?.types.some(t => t === move.type) ? 1.5 : 1;
    const turns = rules.charge || rules.recharge ? 2 : 1;
    const accuracy = rules.accuracy > 0 ? rules.accuracy / 100 : 1;
    return (move.basePower * expectedHitCount(rules.hits) * stab * accuracy * attack) / turns;
}

/** Moves of these ranges hit the next tile at most. */
const CLOSE = new Set<PMDMoveRange>(['front-1', 'front-1-wide', 'around-1', 'self']);
const reaches = (move: string) => !CLOSE.has(getPMDMove(move).range);

/** Foes a move is guessed to hit, by its range (one for any other): Discharge and Heat Wave take a whole pit. */
const FOES_HIT: Partial<Record<PMDMoveRange, number>> = {
    'front-1-wide': 1.3,
    'front-10-piercing': 1.4,
    'front-area': 1.5,
    'around-1': 1.5,
    'around-2': 2,
    room: 2,
    floor: 2,
};

interface Movesets {
    sets: string[][];
    /** The mean worth of its four strongest moves. */
    worth: number;
}
const movesetCache = new Map<string, Promise<Movesets>>();

/**
 * The movesets worth trying: the four strongest, the four strongest that
 * reach past the next tile, and the four strongest counting the foes they
 * hit. The pit's AI fires the first one that reaches, in slot order, so
 * those lead.
 */
function movesetsFor(species: string): Promise<Movesets> {
    let hit = movesetCache.get(species);
    if (!hit) movesetCache.set(species, (hit = readMovesets(species)));
    return hit;
}

async function readMovesets(species: string): Promise<Movesets> {
    const moves = (await teachableMoves(species))
        .map(move => ({ move, worth: moveWorth(species, move), foes: FOES_HIT[getPMDMove(move).range] ?? 1 }))
        .filter(m => m.worth > 0);
    type Rated = (typeof moves)[number];
    const four = (list: readonly Rated[], by: (m: Rated) => number) =>
        [...list].sort((a, b) => by(b) - by(a) || a.move.localeCompare(b.move)).slice(0, 4);
    const lead = (list: readonly Rated[]) => {
        const names = list.map(m => m.move);
        return [...names.filter(reaches), ...names.filter(m => !reaches(m))];
    };
    const strongest = four(moves, m => m.worth);
    const sets = [
        lead(strongest),
        lead(four(moves.filter(m => reaches(m.move)), m => m.worth)),
        lead(four(moves, m => m.worth * m.foes)),
    ].filter(set => set.length > 0);
    return {
        sets: [...new Map(sets.map(set => [set.join('|'), set])).values()],
        worth: strongest.reduce((sum, m) => sum + m.worth, 0) / Math.max(1, strongest.length),
    };
}

/** Species that go to the sims, builds that go to the second round, and the best kept: enough that a card holding a few leaves a choice. */
const SCREENED = 36;
const SECOND_ROUND = 14;
const KEPT = 8;
/** Reference cards a build has played by the end of each round. */
const ROUND_CARDS = [8, 24] as const;
/** The reference cards `bestBuilds` asks its caller for. */
export const SCREEN_CARDS = ROUND_CARDS[1];

/**
 * The strongest builds under a base stat total (`below`; null for any
 * size), best first. A product of bulk, attack and moves picks the
 * `SCREENED` species worth simulating. Then `share`, the caller's private
 * sims on reference cards `from` to `to`, ranks every moveset of theirs in
 * two rounds, only the best of the first playing the second.
 */
export async function bestBuilds(
    below: number | null,
    level: number,
    share: (b: BestBuild, from: number, to: number) => number,
): Promise<BestBuild[]> {
    const rows: { species: string; sets: string[][]; guess: number }[] = [];
    for (const dex of gen9.species) {
        const total = baseStatTotal({ species: dex.name });
        if (total === 0 || (below !== null && total >= below)) continue;
        // A battle forme is not a species a roster holds.
        if (dex.battleOnly || isLegendarySpecies(dex.name) || getPMDSpriteInfo(dex.name).isSubstitute) continue;
        const { sets, worth } = await movesetsFor(dex.name);
        if (sets.length === 0) continue;
        const s = createEntityStats(dex.name, level);
        rows.push({ species: dex.name, sets, guess: s.maxHp * (s.def + s.spDef) * Math.max(s.atk, s.spAtk) * worth });
    }
    rows.sort((a, b) => b.guess - a.guess || a.species.localeCompare(b.species));
    const [short, long] = ROUND_CARDS;
    const second = rows
        .slice(0, SCREENED)
        .flatMap(({ species, sets }) => sets.map(moves => ({ species, moves, share: share({ species, moves }, 0, short) })))
        .sort((a, b) => b.share - a.share)
        .slice(0, SECOND_ROUND)
        .map(b => ({ ...b, share: (b.share * short + share(b, short, long) * (long - short)) / long }))
        .sort((a, b) => b.share - a.share);
    const best = new Map<string, BestBuild>();
    for (const { species, moves } of second) if (!best.has(species)) best.set(species, { species, moves });
    return [...best.values()].slice(0, KEPT);
}
