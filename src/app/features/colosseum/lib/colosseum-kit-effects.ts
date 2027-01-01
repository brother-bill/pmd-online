import { BALANCE } from '../../../shared/config/balance.config';
import { evolutionTargets } from '../../dungeon/lib/progression/evolution';
import { calcPMDTypeEffectiveness, getPMDMove, getPMDSpecies, getPMDSpriteInfo, oldFormeMoveType, pmdGenerations, userMoveDetails } from '../../../shared/lib/pokemon-data';
import type { TypeName } from '@pkmn/data';
import { kitEffects } from './colosseum-kit';
import { COLOSSEUM_RULES, type ColosseumRules } from './colosseum-rules';
import type { ColosseumFighterSpec, ColosseumMatchup, ColosseumSide, KitPiece } from './colosseum-types';
import { otherSide } from './colosseum-types';

/**
 * The kit effects that change WHO fights (doc 64 §4.3), resolved before the
 * sim builds a single fighter: an evolution, a move tutor and a
 * reinforcement each rewrite the backed side's specs. The sim fights, and
 * the presenter draws, the KITTED matchup (`kittedMatchup`), so an evolved
 * Charmander is a Charmeleon on screen as well as in the damage calc.
 *
 * The order is fixed: evolve, then teach, then call the reinforcements (a
 * reinforcement is a copy of the side as it then stands).
 */

const C = BALANCE.colosseum;

/** The species a fighter evolves into for the Link Cable, or null (none, a mega, no sprite). */
export function evolvedSpecies(spec: ColosseumFighterSpec): string | null {
    if (spec.mega) return null;
    for (const { toSpecies } of evolutionTargets(spec.species)) {
        const info = getPMDSpriteInfo(toSpecies);
        if (info.hasSprite && !info.isSubstitute) return toSpecies;
    }
    return null;
}

function basePower(move: string): number {
    try {
        const m = getPMDMove(move);
        return m.category === 'Status' ? -1 : (m.basePower ?? 0);
    } catch {
        return -1;
    }
}

/**
 * `spec` as the species it evolved into. Its looks come along, less the form
 * it arrived as, which names a form of the old species.
 */
function evolvedSpec(spec: ColosseumFighterSpec, species: string): ColosseumFighterSpec {
    if (!spec.looks) return { ...spec, species };
    const { arrivedAs: _oldForm, ...looks } = spec.looks;
    return { ...spec, species, looks };
}

/** A fighter's moves with its weakest (a status move first, else the lowest power) swapped for `move`. */
export function tutoredMoves(moves: readonly string[], move: string): string[] {
    if (moves.includes(move)) return [...moves];
    if (moves.length < 4) return [...moves, move];
    let weakest = 0;
    for (let i = 1; i < moves.length; i++) if (basePower(moves[i]!) < basePower(moves[weakest]!)) weakest = i;
    const out = [...moves];
    out[weakest] = move;
    return out;
}

/** A fighter's base stat total, in the forme it fights as (a mega's own). 0 for a species the dex lacks. */
export function baseStatTotal(spec: Pick<ColosseumFighterSpec, 'species' | 'mega'>): number {
    const stats = getPMDSpecies(spec.mega ? `${spec.species}-${spec.mega}` : spec.species)?.baseStats;
    return stats ? stats.hp + stats.atk + stats.def + stats.spa + stats.spd + stats.spe : 0;
}

/**
 * The side's strongest fighter, who the reinforcements copy: the highest
 * level, then the highest base stat total, then the first among equals.
 * The base stats matter in the army run, where every member fights at the
 * bout's one level: on level alone the copies were always the starter
 * (#7349, a Lumineon copied over a Gengar).
 */
function strongest(specs: readonly ColosseumFighterSpec[]): ColosseumFighterSpec {
    let best = specs[0]!;
    let bestTotal = baseStatTotal(best);
    for (const s of specs.slice(1)) {
        const total = baseStatTotal(s);
        if (s.level > best.level || (s.level === best.level && total > bestTotal)) {
            best = s;
            bestTotal = total;
        }
    }
    return best;
}

/** The most fighters a side may reach with reinforcements: its cap, and the tiles its formation area holds. */
export function reinforcementCap(pit: { w: number; h: number }, sideCap: number = C.maxPerSide): number {
    return Math.min(sideCap, pit.h * C.formationDepth);
}

/**
 * The backed side's specs after its kit. Reinforcements are capped so the
 * side never passes `sideCap` (`maxPerSide`, or the army run's `teamCap`)
 * or its formation area (they are appended, so fighter i of the matchup is
 * still fighter i, and a placed formation still fits).
 */
export function kittedSide(
    specs: readonly ColosseumFighterSpec[],
    kit: readonly KitPiece[] | undefined,
    pit: { w: number; h: number },
    sideCap: number = C.maxPerSide,
): ColosseumFighterSpec[] {
    const effects = kitEffects(kit);
    let out = specs.map(s => ({ ...s, moves: [...s.moves] }));
    if (effects.some(e => e.kind === 'evolve')) {
        out = out.map(s => {
            const to = evolvedSpecies(s);
            return to ? evolvedSpec(s, to) : s;
        });
    }
    for (const e of effects) {
        if (e.kind === 'tutor') out = out.map(s => ({ ...s, moves: tutoredMoves(s.moves, e.move) }));
    }
    const extra = effects.reduce((n, e) => (e.kind === 'reinforce' ? n + e.count : n), 0);
    if (extra > 0 && out.length > 0) {
        const model = strongest(out);
        // Never past the side's cap, nor the tiles its formation area holds.
        const room = Math.max(0, reinforcementCap(pit, sideCap) - out.length);
        for (let i = 0; i < Math.min(extra, room); i++) {
            // A plain one of its species: the copy is not the player's own, so no looks.
            out.push({ species: model.species, level: model.level, moves: [...model.moves] });
        }
    }
    return out;
}

/**
 * What a kit's reinforcements do for `side` in this bout, for the screens
 * (#7349): how many the kit promises, how many join, the cap that stops the
 * rest, and who they copy (null when none join). Null when the kit has no
 * reinforcement.
 */
export interface KitReinforcements {
    promised: number;
    joining: number;
    cap: number;
    species: string | null;
}

export function kitReinforcements(matchup: ColosseumMatchup, side: ColosseumSide, kit: readonly KitPiece[] | undefined): KitReinforcements | null {
    const promised = kitEffects(kit).reduce((n, e) => (e.kind === 'reinforce' ? n + e.count : n), 0);
    if (promised <= 0) return null;
    const own = matchup[side].length;
    const kitted = kittedSide(matchup[side], kit, matchup.pit, matchup.sideCap);
    const joining = kitted.length - own;
    return { promised, joining, cap: reinforcementCap(matchup.pit, matchup.sideCap), species: joining > 0 ? kitted[own]!.species : null };
}

/** The matchup as it is fought with these kits on. A side with no kit is untouched. */
export function kittedMatchup(matchup: ColosseumMatchup, kits: Partial<Record<ColosseumSide, readonly KitPiece[]>> | undefined): ColosseumMatchup {
    if (!kits?.red?.length && !kits?.blue?.length) return matchup;
    return {
        ...matchup,
        red: kits.red?.length ? kittedSide(matchup.red, kits.red, matchup.pit, matchup.sideCap) : matchup.red,
        blue: kits.blue?.length ? kittedSide(matchup.blue, kits.blue, matchup.pit, matchup.sideCap) : matchup.blue,
    };
}

const TERA_TYPES: readonly TypeName[] = [
    'Normal', 'Fire', 'Water', 'Grass', 'Electric', 'Ice', 'Fighting', 'Poison', 'Ground',
    'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
];

/**
 * The Tera Shard's type for `side`: the one type that takes the least from
 * the other side's damaging moves, each move counted once per fighter that
 * knows it, as the type its card shows (`userMoveDetails`: an Ogerpon stored
 * in a mask's form). A mask only held changes nothing here. Ties go to the
 * first in the list (Normal first), so it is fixed for a matchup. By rules 1
 * and 2 a breed's Raging Bull and Revelation Dance counted as Normal, as
 * their cards said then.
 */
export function teraTypeFor(matchup: ColosseumMatchup, side: ColosseumSide, rules: ColosseumRules = COLOSSEUM_RULES): TypeName {
    const counts = new Map<string, number>();
    for (const f of matchup[otherSide(side)]) {
        for (const move of f.moves) {
            try {
                const m = userMoveDetails(move, f);
                const type = rules < 3 ? (oldFormeMoveType(f.species, undefined, move) ?? getPMDMove(move).type) : m.type;
                if (m.category !== 'Status') counts.set(type, (counts.get(type) ?? 0) + 1);
            } catch {
                // not a move the dex knows: it deals nothing
            }
        }
    }
    const gen = pmdGenerations.get(9);
    let best: TypeName = 'Normal';
    let bestScore = Infinity;
    for (const t of TERA_TYPES) {
        let score = 0;
        for (const [moveType, n] of counts) score += n * calcPMDTypeEffectiveness(moveType as TypeName, [t], gen);
        if (score < bestScore - 1e-9) {
            best = t;
            bestScore = score;
        }
    }
    return best;
}
