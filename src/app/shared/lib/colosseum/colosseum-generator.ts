import { BALANCE } from '../../config/balance.config';
import {
    COLOSSEUM_ARCHETYPES,
    COLOSSEUM_GIANTS,
    COLOSSEUM_IDLE_MOVES,
    COLOSSEUM_LEGENDS,
    COLOSSEUM_LINES,
    COLOSSEUM_MEGAS,
    COLOSSEUM_MID,
    COLOSSEUM_SMALL,
    COLOSSEUM_TYPE_CLASHES,
    type ColosseumArchetype,
} from '../../config/colosseum.config';
import { mixSeed } from '../dungeon/rng';
import { EnemyAI } from '../dungeon/turn-system/enemy-ai';
import { getDefaultMoveset } from '../dungeon/turn-system/entity-stats-factory';
import { filterImplementedMoves } from '../dungeon/turn-system/move-support';
import { getPMDMove, pmdDefaultMoveset, pmdGenerations } from '../pokemon-data';
import { mulberry32 } from '@singularity/pmd-contracts';
import { estimateOdds, favouriteShare, priceIsHonest, type ColosseumOdds } from './colosseum-book';
import type { ColosseumFighterSpec, ColosseumMatchup, ColosseumSide } from './colosseum-types';

/**
 * The bank builder's generator (doc 64 §2.2). It proposes a matchup from an
 * archetype, then SIZES it: the horde's head count is binary-searched until
 * the favourite's win share lands in the bout's band. Levels nudge only when
 * no count in the bout's head-count range can reach the band.
 *
 * The roster rules (owner, 2026-10-26):
 *  - a side fields at least `minSpeciesPerSide[bout]` species where its head
 *    count allows, so the late bouts are mixed armies;
 *  - the two sides never share a species: no mirror, no near-mirror;
 *  - within a side, fighters of one species differ: a level either side of
 *    the side's (`levelSpread`) and, where the species has learned more,
 *    a different four of its moves;
 *  - some wear the shiny coat (`shinyChance`), and the Finale (`spectacle`)
 *    is led by legends and a mega on each side.
 *
 * Offline only (the harness). It is async because a moveset comes from the
 * learnset loader, and every moveset is frozen into the row it builds, so a
 * client never loads a learnset at bout time.
 */

const C = BALANCE.colosseum;
type Row = (typeof C.ladder)[number];

/** A side's species: STARS stand one body each; the ARMY fills the rest. */
export interface SideRecipe {
    stars: { species: string; mega?: string }[];
    army: string[];
}

/** How a candidate is shaped before it is sized. */
export interface ColosseumCandidate {
    bout: number;
    archetype: ColosseumArchetype['id'];
    eliteSide: ColosseumSide;
    elite: SideRecipe;
    horde: SideRecipe;
    eliteCount: number;
    eliteLevel: number;
    hordeLevel: number;
    /** Seeds each fighter's own level, moves and coat (stable as the horde is sized). */
    variety: number;
}

export interface GeneratedRow {
    matchup: ColosseumMatchup;
    odds: ColosseumOdds;
    /** Sims spent finding it (the builder's cost report). */
    simsSpent: number;
}

function intIn(rng: () => number, lo: number, hi: number): number {
    return lo + Math.floor(rng() * (hi - lo + 1));
}

function pickN<T>(rng: () => number, pool: readonly T[], n: number, not: ReadonlySet<T> = new Set()): T[] {
    const left = pool.filter(p => !not.has(p));
    const out: T[] = [];
    while (out.length < n && left.length > 0) out.push(left.splice(Math.floor(rng() * left.length), 1)[0]!);
    return out;
}

function pickArchetype(bout: number, rng: () => number): ColosseumArchetype {
    const weights = COLOSSEUM_ARCHETYPES.map(a => a.weights[bout] ?? 0);
    let roll = rng() * weights.reduce((s, w) => s + w, 0);
    for (let i = 0; i < weights.length; i++) {
        roll -= weights[i]!;
        if (roll < 0) return COLOSSEUM_ARCHETYPES[i]!;
    }
    return COLOSSEUM_ARCHETYPES[0]!;
}

/** The most copies of one species a side of `count` fighters may field. */
export function copiesCap(count: number): number {
    return Math.max(C.speciesCopies.min, Math.ceil(count / C.speciesCopies.perBodies));
}

/**
 * Distinct species a side of `count` bodies fields (sheet requests, §2.3):
 * at least the bout's floor and enough that no species passes
 * `copiesCap`, up to `maxSpeciesPerSide`.
 */
function speciesSlots(rng: () => number, count: number, bout: number): number {
    const floor = Math.max(C.minSpeciesPerSide[bout] ?? 1, Math.ceil(count / copiesCap(count)));
    const ceiling = Math.max(floor, Math.min(C.maxSpeciesPerSide, Math.ceil(count / 3)));
    return Math.max(1, Math.min(count, intIn(rng, floor, ceiling)));
}

/**
 * Spare species drawn past a side's slots: a species whose learnset has no
 * damaging pit move at the bout's level is skipped for the next one, so the
 * side still meets its slots and its copy cap.
 */
const SPARE_SPECIES = 3;

const army = (species: readonly string[]): SideRecipe => ({ stars: [], army: [...species] });

const typeCache = new Map<string, readonly string[]>();
function speciesTypes(species: string): readonly string[] {
    let types = typeCache.get(species);
    if (!types) {
        types = pmdGenerations.get(9).species.get(species)?.types ?? [];
        typeCache.set(species, types);
    }
    return types;
}

/** The species of `pool` carrying `type`. */
function ofType(pool: readonly string[], type: string): string[] {
    return pool.filter(s => speciesTypes(s).includes(type));
}

/** Every species a recipe fields. */
export function recipeSpecies(r: SideRecipe): string[] {
    return [...r.stars.map(s => s.species), ...r.army];
}

/** Propose a candidate for `bout` (unsized: the horde count is the knob). */
export function proposeCandidate(bout: number, rng: () => number): ColosseumCandidate {
    const row: Row = C.ladder[bout]!;
    const archetype = pickArchetype(bout, rng);
    const bodies = intIn(rng, row.bodies[0], row.bodies[1]);
    const share = archetype.eliteShare[0] + rng() * (archetype.eliteShare[1] - archetype.eliteShare[0]);
    // The horde holds at most `maxPerSide`, so a big bout's elite side grows
    // to make up the head count (a 30v30 Finale is two armies).
    const eliteCount = Math.max(
        1,
        Math.min(archetype.eliteMax ?? C.maxPerSide, C.maxPerSide, Math.max(Math.round(bodies * share), bodies - C.maxPerSide)),
    );
    const hordeLevel = intIn(rng, row.levels[0], row.levels[1]);
    const eliteLevel = Math.min(100, hordeLevel + intIn(rng, archetype.levelGap[0], archetype.levelGap[1]));
    const eliteSlots = speciesSlots(rng, eliteCount, bout);
    // The horde is sized after it is drawn (its count is the knob), so it
    // draws species for the largest horde the bout allows.
    const hordeMax = Math.max(1, Math.min(C.maxPerSide, row.bodies[1] - eliteCount));
    const hordeSlots = speciesSlots(rng, Math.max(hordeMax, bodies - eliteCount), bout);
    // Spares, so a species with no usable move does not leave the side short.
    const eliteDraw = eliteSlots + SPARE_SPECIES;
    const hordeDraw = hordeSlots + SPARE_SPECIES;
    let elite: SideRecipe;
    let horde: SideRecipe;
    switch (archetype.id) {
        case 'swarm': {
            elite = army(pickN(rng, COLOSSEUM_GIANTS, eliteDraw));
            horde = army(pickN(rng, COLOSSEUM_SMALL, hordeDraw, new Set(elite.army)));
            break;
        }
        case 'evolution': {
            // Lines whose two stages appear nowhere else in the draw, so a
            // middle stage is never on both sides.
            const lines: (readonly [string, string])[] = [];
            const seen = new Set<string>();
            for (const line of pickN(rng, COLOSSEUM_LINES, COLOSSEUM_LINES.length)) {
                if (lines.length >= Math.max(eliteDraw, hordeDraw)) break;
                if (seen.has(line[0]) || seen.has(line[1])) continue;
                seen.add(line[0]);
                seen.add(line[1]);
                lines.push(line);
            }
            elite = army(lines.slice(0, eliteDraw).map(l => l[1]));
            horde = army(lines.slice(0, hordeDraw).map(l => l[0]));
            break;
        }
        case 'typeClash': {
            const [eliteType, hordeType] = COLOSSEUM_TYPE_CLASHES[Math.floor(rng() * COLOSSEUM_TYPE_CLASHES.length)]!;
            elite = army(pickN(rng, ofType([...COLOSSEUM_MID, ...COLOSSEUM_GIANTS], eliteType), eliteDraw));
            const hordePool = ofType([...COLOSSEUM_SMALL, ...COLOSSEUM_MID], hordeType).filter(sp => !speciesTypes(sp).includes(eliteType));
            horde = army(pickN(rng, hordePool, hordeDraw, new Set(elite.army)));
            break;
        }
        case 'legend': {
            elite = { stars: pickN(rng, COLOSSEUM_LEGENDS, eliteCount).map(species => ({ species })), army: [] };
            horde = army(pickN(rng, [...COLOSSEUM_SMALL, ...COLOSSEUM_MID], hordeDraw));
            break;
        }
        case 'spectacle': {
            // Two legends and a mega lead the elite, one of each the horde;
            // each army is mid and giant species, none on both sides.
            const legends = pickN(rng, COLOSSEUM_LEGENDS, 3);
            const megas = pickN(rng, COLOSSEUM_MEGAS, 2);
            const taken = new Set<string>([...legends, ...megas.map(m => m[0])]);
            const pool = [...COLOSSEUM_GIANTS, ...COLOSSEUM_MID];
            const eliteArmy = pickN(rng, pool, Math.max(1, eliteSlots - 3) + SPARE_SPECIES, taken);
            eliteArmy.forEach(sp => taken.add(sp));
            const hordeArmy = pickN(rng, pool, Math.max(1, hordeSlots - 2) + SPARE_SPECIES, taken);
            elite = { stars: [{ species: legends[0]! }, { species: legends[1]! }, { species: megas[0]![0], mega: megas[0]![1] }], army: eliteArmy };
            horde = { stars: [{ species: legends[2]! }, { species: megas[1]![0], mega: megas[1]![1] }], army: hordeArmy };
            break;
        }
        case 'warband':
        default: {
            elite = army(pickN(rng, COLOSSEUM_MID, eliteDraw));
            horde = army(pickN(rng, [...COLOSSEUM_SMALL, ...COLOSSEUM_MID], hordeDraw, new Set(elite.army)));
        }
    }
    return {
        bout,
        archetype: archetype.id,
        eliteSide: rng() < 0.5 ? 'red' : 'blue',
        elite,
        horde,
        eliteCount,
        eliteLevel,
        hordeLevel,
        variety: Math.floor(rng() * 0x7fffffff),
    };
}

/**
 * Could the pit's AI ever pick this move? `EnemyAI.mayChoose`, less the
 * moves the bank's probe never saw picked (`COLOSSEUM_IDLE_MOVES`).
 */
export function pitMoveUsable(move: string): boolean {
    return EnemyAI.mayChoose(move) && !COLOSSEUM_IDLE_MOVES.has(move);
}

function damaging(move: string): boolean {
    try {
        return getPMDMove(move).category !== 'Status';
    } catch {
        return false;
    }
}

const movePoolCache = new Map<string, Promise<string[] | null>>();

/**
 * Every move a species at `level` might fight with in the pit, most recently
 * learned last: the EoS level-up list (the last eight it learned), less what
 * the pit's AI never picks. Null when none of it does damage (§2.3).
 */
export function fighterMovePool(species: string, level: number): Promise<string[] | null> {
    const key = `${species}@${level}`;
    let hit = movePoolCache.get(key);
    if (!hit) {
        const eos = pmdDefaultMoveset(species, level, 8);
        const source = eos ? Promise.resolve(filterImplementedMoves(eos)) : getDefaultMoveset(species, level);
        hit = source.then(moves => {
            const usable = moves.filter(pitMoveUsable);
            return usable.some(damaging) ? usable : null;
        });
        movePoolCache.set(key, hit);
    }
    return hit;
}

/** A species' default frozen moveset in the pit: the last four usable moves it learned. */
export async function fighterMoves(species: string, level: number): Promise<string[] | null> {
    const pool = await fighterMovePool(species, level);
    return pool ? pool.slice(-4) : null;
}

/**
 * One fighter's four: the default four for its first body, then a mix that
 * swaps one or two of them for older moves of the pool, always keeping a
 * damaging move.
 */
function variedMoves(pool: readonly string[], rng: () => number, first: boolean): string[] {
    const last = pool.slice(-4);
    if (first || pool.length <= 4) return last;
    const older = pool.slice(0, -4);
    const out = [...last];
    const swaps = intIn(rng, 1, Math.min(2, older.length));
    for (let k = 0; k < swaps; k++) {
        const from = older.splice(Math.floor(rng() * older.length), 1)[0]!;
        out[Math.floor(rng() * out.length)] = from;
    }
    return out.some(damaging) ? out : last;
}

async function buildSide(
    recipe: SideRecipe,
    count: number,
    level: number,
    bout: number,
    seed: number,
): Promise<ColosseumFighterSpec[] | null> {
    const rng = mulberry32(seed);
    const spread = C.levelSpread;
    const shinyChance = C.shinyChance[bout] ?? 0;
    const out: ColosseumFighterSpec[] = [];
    const seen = new Set<string>();
    const fighter = async (species: string, lvl: number, mega?: string): Promise<ColosseumFighterSpec | null> => {
        // A mega knows what its base species knows (the dex keeps no
        // learnset for a forme).
        const pool = await fighterMovePool(species, lvl);
        if (!pool) return null;
        const spec: ColosseumFighterSpec = { species, level: lvl, moves: variedMoves(pool, rng, !seen.has(species)) };
        seen.add(species);
        if (mega) spec.mega = mega;
        if (rng() < shinyChance) spec.shiny = true;
        return spec;
    };
    for (const star of recipe.stars.slice(0, count)) {
        const spec = await fighter(star.species, level, star.mega);
        if (spec) out.push(spec);
    }
    // The army fills the rest: as few species as the copy cap allows, and
    // never fewer than its share of the bout's floor (the drawn spares
    // stand in for a species with no usable move).
    const armyCount = count - out.length;
    const cap = copiesCap(count);
    const want = Math.max(Math.ceil(armyCount / cap), Math.min(recipe.army.length - SPARE_SPECIES, armyCount));
    const usableArmy: string[] = [];
    for (const species of recipe.army) {
        if (usableArmy.length >= want) break;
        if (await fighterMovePool(species, level)) usableArmy.push(species);
    }
    if (armyCount > 0 && usableArmy.length * cap < armyCount) return null;
    if (usableArmy.length === 0 && out.length < count) return out.length > 0 && recipe.army.length === 0 ? out : null;
    for (let i = 0; out.length < count; i++) {
        const species = usableArmy[i % usableArmy.length]!;
        const lvl = Math.max(2, Math.min(100, level + intIn(rng, -spread, spread)));
        const spec = await fighter(species, lvl);
        if (!spec) return null;
        out.push(spec);
    }
    return out.length > 0 ? out : null;
}

/** Build the matchup a candidate describes at a given horde head count. */
export async function buildMatchup(c: ColosseumCandidate, hordeCount: number, id: string): Promise<ColosseumMatchup | null> {
    const elite = await buildSide(c.elite, c.eliteCount, c.eliteLevel, c.bout, mixSeed(c.variety, 1));
    const horde = await buildSide(c.horde, hordeCount, c.hordeLevel, c.bout, mixSeed(c.variety, 2));
    if (!elite || !horde) return null;
    // A short type pool, or a species with no usable moves, can leave a side
    // under the bout's species floor: that candidate is dropped, not shipped.
    if (!meetsSpeciesFloor(elite, c.bout) || !meetsSpeciesFloor(horde, c.bout)) return null;
    if (!withinCopiesCap(elite) || !withinCopiesCap(horde)) return null;
    const pit = C.ladder[c.bout]!.pit;
    return {
        id,
        bout: c.bout,
        archetype: c.archetype,
        red: c.eliteSide === 'red' ? elite : horde,
        blue: c.eliteSide === 'red' ? horde : elite,
        pit: { w: pit[0], h: pit[1] },
    };
}

/** Does a side field the bout's species floor (or every body a different species, when smaller)? */
function meetsSpeciesFloor(side: readonly ColosseumFighterSpec[], bout: number): boolean {
    return new Set(side.map(f => f.species)).size >= Math.min(C.minSpeciesPerSide[bout] ?? 1, side.length);
}

/** Does no species on the side pass `copiesCap`? */
export function withinCopiesCap(side: readonly ColosseumFighterSpec[]): boolean {
    const counts = new Map<string, number>();
    for (const f of side) counts.set(f.species, (counts.get(f.species) ?? 0) + 1);
    return [...counts.values()].every(n => n <= copiesCap(side.length));
}

/** Do the two sides share a species? (Never, by construction; the bank spec holds it.) */
export function sidesOverlap(m: Pick<ColosseumMatchup, 'red' | 'blue'>): boolean {
    const red = new Set(m.red.map(f => f.species));
    return m.blue.some(f => red.has(f.species));
}

export interface GenerateOptions {
    /** The candidate's seed: it fixes the proposal and every sim seed below it. */
    seed: number;
    rng: () => number;
    sizingSims?: number;
    finalSims?: number;
    /** How many level nudges before the candidate is dropped. */
    attempts?: number;
}

/**
 * Propose and size one row for `bout`, or return null when the candidate
 * cannot be brought into the band (the builder then tries another).
 */
export async function generateRow(bout: number, options: GenerateOptions): Promise<GeneratedRow | null> {
    const { rng, seed } = options;
    const sizingSims = options.sizingSims ?? C.bankSizingSims;
    const finalSims = options.finalSims ?? C.bankSims;
    const row: Row = C.ladder[bout]!;
    const c = proposeCandidate(bout, rng);
    const target = row.band[0] + rng() * (row.band[1] - row.band[0]);
    // Half the rows make the horde the favourite: the paper favourite
    // (the elite) is then the sim's underdog, the late bouts' deception.
    const eliteTarget = rng() < 0.5 ? target : 1 - target;
    const id = `${bout}-${c.archetype}-${(seed >>> 0).toString(16)}`;
    let simsSpent = 0;

    const eliteShareAt = async (n: number): Promise<number | null> => {
        const m = await buildMatchup(c, n, id);
        if (!m) return null;
        simsSpent += sizingSims;
        return estimateOdds(m, sizingSims, seed ^ n)[c.eliteSide];
    };

    for (let attempt = 0; attempt < (options.attempts ?? 5); attempt++) {
        const nLo = Math.max(1, Math.min(C.maxPerSide, row.bodies[0] - c.eliteCount));
        const nHi = Math.max(nLo, Math.min(C.maxPerSide, row.bodies[1] - c.eliteCount));
        const pLo = await eliteShareAt(nLo);
        if (pLo === null) return null;
        if (pLo < eliteTarget - 0.05) {
            c.eliteLevel = Math.min(100, c.eliteLevel + 2);
            continue;
        }
        const pHi = nHi === nLo ? pLo : await eliteShareAt(nHi);
        if (pHi === null) return null;
        if (pHi > eliteTarget + 0.05) {
            c.eliteLevel = Math.max(2, c.eliteLevel - 2);
            continue;
        }
        // The elite's share falls as the horde grows: bisect for the count
        // whose share is nearest the target.
        let lo = nLo;
        let hi = nHi;
        let best = Math.abs(pLo - eliteTarget) <= Math.abs(pHi - eliteTarget) ? nLo : nHi;
        let bestGap = Math.min(Math.abs(pLo - eliteTarget), Math.abs(pHi - eliteTarget));
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            const p = (await eliteShareAt(mid))!;
            if (Math.abs(p - eliteTarget) < bestGap) {
                best = mid;
                bestGap = Math.abs(p - eliteTarget);
            }
            if (p > eliteTarget) lo = mid;
            else hi = mid;
        }
        // Measure, and once give the neighbouring count a chance: the sizing
        // probes are noisy (48 sims) and the band can be narrow.
        const inBand = (o: ColosseumOdds) => {
            const fav = favouriteShare(o);
            return fav >= row.band[0] && fav <= row.band[1] && priceIsHonest(o, bout);
        };
        let n = best;
        for (let measure = 0; measure < 2; measure++) {
            const matchup = (await buildMatchup(c, n, id))!;
            const odds = estimateOdds(matchup, finalSims, seed);
            simsSpent += finalSims;
            if (inBand(odds)) return { matchup, odds, simsSpent };
            const next = odds[c.eliteSide] > eliteTarget ? n + 1 : n - 1;
            if (next < nLo || next > nHi) break;
            n = next;
        }
        return null;
    }
    return null;
}
