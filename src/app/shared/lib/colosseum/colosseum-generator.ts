import { BALANCE } from '../../config/balance.config';
import {
    COLOSSEUM_ARCHETYPES,
    COLOSSEUM_GIANTS,
    COLOSSEUM_LEGENDS,
    COLOSSEUM_LINES,
    COLOSSEUM_MID,
    COLOSSEUM_SMALL,
    COLOSSEUM_TYPE_CLASHES,
    type ColosseumArchetype,
} from '../../config/colosseum.config';
import { getDefaultMoveset } from '../dungeon/turn-system/entity-stats-factory';
import { getPMDMove } from '../pokemon-data';
import { estimateOdds, favouriteShare, priceIsHonest, type ColosseumOdds } from './colosseum-book';
import type { ColosseumFighterSpec, ColosseumMatchup, ColosseumSide } from './colosseum-types';

/**
 * The bank builder's generator (doc 64 §2.2). It proposes a matchup from an
 * archetype, then SIZES it: the horde's head count is binary-searched until
 * the favourite's win share lands in the bout's band. Levels nudge only when
 * no count in the bout's head-count range can reach the band.
 *
 * Offline only (the harness). It is async because a moveset comes from the
 * learnset loader, and every moveset is frozen into the row it builds, so a
 * client never loads a learnset at bout time.
 */

const C = BALANCE.colosseum;
type Row = (typeof C.ladder)[number];

/** How a candidate is shaped before it is sized. */
export interface ColosseumCandidate {
    bout: number;
    archetype: ColosseumArchetype['id'];
    eliteSide: ColosseumSide;
    eliteSpecies: string[];
    hordeSpecies: string[];
    eliteCount: number;
    eliteLevel: number;
    hordeLevel: number;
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

function pickN<T>(rng: () => number, pool: readonly T[], n: number): T[] {
    const left = [...pool];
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

/** Distinct species a side of `count` bodies fields (sheet requests, §2.3). */
function speciesSlots(rng: () => number, count: number): number {
    return Math.max(1, Math.min(C.maxSpeciesPerSide, Math.ceil(count / 4), intIn(rng, 1, C.maxSpeciesPerSide)));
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
    const eliteSlots = speciesSlots(rng, eliteCount);
    const hordeSlots = speciesSlots(rng, bodies - eliteCount);
    let eliteSpecies: string[];
    let hordeSpecies: string[];
    switch (archetype.id) {
        case 'swarm':
            eliteSpecies = pickN(rng, COLOSSEUM_GIANTS, eliteSlots);
            hordeSpecies = pickN(rng, COLOSSEUM_SMALL, hordeSlots);
            break;
        case 'evolution': {
            const lines = pickN(rng, COLOSSEUM_LINES, Math.min(eliteSlots, hordeSlots));
            eliteSpecies = lines.map(l => l[1]);
            hordeSpecies = lines.map(l => l[0]);
            break;
        }
        case 'typeClash': {
            const [elite, horde] = COLOSSEUM_TYPE_CLASHES[Math.floor(rng() * COLOSSEUM_TYPE_CLASHES.length)]!;
            eliteSpecies = pickN(rng, elite, eliteSlots);
            hordeSpecies = pickN(rng, horde, hordeSlots);
            break;
        }
        case 'mirror': {
            const species = pickN(rng, COLOSSEUM_MID, Math.min(eliteSlots, 2));
            eliteSpecies = species;
            hordeSpecies = [...species];
            break;
        }
        case 'legend':
            eliteSpecies = pickN(rng, COLOSSEUM_LEGENDS, eliteCount);
            hordeSpecies = pickN(rng, [...COLOSSEUM_SMALL, ...COLOSSEUM_MID], hordeSlots);
            break;
        case 'warband':
        default:
            eliteSpecies = pickN(rng, COLOSSEUM_MID, eliteSlots);
            hordeSpecies = pickN(rng, [...COLOSSEUM_SMALL, ...COLOSSEUM_MID], hordeSlots);
    }
    return {
        bout,
        archetype: archetype.id,
        eliteSide: rng() < 0.5 ? 'red' : 'blue',
        eliteSpecies,
        hordeSpecies,
        eliteCount,
        eliteLevel,
        hordeLevel,
    };
}

const movesetCache = new Map<string, Promise<string[] | null>>();

/** A frozen moveset with at least one damaging move, or null (§2.3). */
export function fighterMoves(species: string, level: number): Promise<string[] | null> {
    const key = `${species}@${level}`;
    let hit = movesetCache.get(key);
    if (!hit) {
        hit = getDefaultMoveset(species, level).then(moves => {
            const damaging = moves.some(m => {
                try {
                    return getPMDMove(m).category !== 'Status';
                } catch {
                    return false;
                }
            });
            return damaging ? moves : null;
        });
        movesetCache.set(key, hit);
    }
    return hit;
}

async function side(species: readonly string[], count: number, level: number): Promise<ColosseumFighterSpec[] | null> {
    const usable: { species: string; moves: string[] }[] = [];
    for (const name of species) {
        const moves = await fighterMoves(name, level);
        if (moves) usable.push({ species: name, moves });
    }
    if (usable.length === 0) return null;
    return Array.from({ length: count }, (_, i) => {
        const u = usable[i % usable.length]!;
        return { species: u.species, level, moves: [...u.moves] };
    });
}

/** Build the matchup a candidate describes at a given horde head count. */
export async function buildMatchup(c: ColosseumCandidate, hordeCount: number, id: string): Promise<ColosseumMatchup | null> {
    const elite = await side(c.eliteSpecies, c.eliteCount, c.eliteLevel);
    const horde = await side(c.hordeSpecies, hordeCount, c.hordeLevel);
    if (!elite || !horde) return null;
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
