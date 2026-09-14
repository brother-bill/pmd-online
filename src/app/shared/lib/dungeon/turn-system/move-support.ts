import { getPMDMove, pmdGenerations } from '../../pokemon-data';
import { mapDexStatus } from './status-engine';
import type { WeatherType } from './dungeon-turn.store';
import type { StatusType } from './entity-types';

/**
 * The weather-setting moves the engine actually flips floor weather for
 * (turn-engine `checkWeatherMove`, every execution path incl. MP mirrors).
 * The single source of truth: `isMoveImplemented` whitelists exactly these,
 * so a dex move with a `weather` field the engine doesn't map (e.g. Chilly
 * Reception) stays blocked.
 */
export const WEATHER_SETTING_MOVES: Record<string, WeatherType> = {
    'Sunny Day': 'sunny',
    'Rain Dance': 'rain',
    Sandstorm: 'sandstorm',
    Hail: 'hail',
    Snowscape: 'hail',
};

/**
 * The defensive-state moves (doc 30 §1.1, G4a) and the PMD state each one
 * grants its USER. Like WEATHER_SETTING_MOVES this is the single source of
 * truth: the resolver handles exactly these names, `isMoveImplemented`
 * whitelists exactly these names, so a move can never be offered by the
 * learnset and then shrug in the log.
 *
 * The whole protect family collapses onto one state, which is what PMD does
 * too — Detect and King's Shield are Protect with a different animation.
 * Deliberately NOT here: Barrier / Iron Defense / Amnesia, which are stat
 * stages the resolver already applies, and the guard-the-side moves
 * (Quick Guard, Wide Guard, Crafty Shield) — PMD has no side to guard.
 */
export const DEFENSIVE_STATUS_MOVES: Record<string, StatusType> = {
    Protect: 'protect',
    Detect: 'protect',
    "King's Shield": 'protect',
    'Spiky Shield': 'protect',
    'Baneful Bunker': 'protect',
    Reflect: 'reflect',
    'Light Screen': 'lightScreen',
    Safeguard: 'safeguard',
    Mist: 'mist',
};

/**
 * The "no mislabeled moves" contract: a move may only be OFFERED (spawn
 * movesets, level-up learning, boss kits) if the dungeon engine actually
 * performs its labeled behavior.
 *
 *  - Damaging moves (Physical/Special) always work: plain damage through
 *    the calc (fixed/weight/level-based damage included), and combat-
 *    resolver applies drain + recoil from dex data. OHKO moves are the
 *    exception — not modelled, blocked.
 *  - Status moves are implemented iff their dex data maps onto something
 *    resolveStatusEffect applies: stat stages (`boosts`), a status or
 *    volatile that maps into the PMD status set, or self-heal — or they set
 *    a floor weather the engine models (WEATHER_SETTING_MOVES), or they
 *    grant one of the defensive states (DEFENSIVE_STATUS_MOVES). Hazards,
 *    cures, Leech Seed / Taunt / Encore and the like are still not modelled
 *    → still blocked (G4b picks those up).
 *
 * Runtime keeps its own honesty net for legacy saved movesets: an
 * unimplemented status move that still reaches the resolver prints
 * "<move> doesn't have an effect yet." rather than pretending.
 */
export function isMoveImplemented(moveName: string, genNum = 9): boolean {
    const move = pmdGenerations.get(genNum).moves.get(moveName);
    if (!move) return false;
    if (move.ohko) return false;
    if (move.category !== 'Status') return true;
    if (WEATHER_SETTING_MOVES[moveName]) return true;
    if (DEFENSIVE_STATUS_MOVES[moveName]) return true;
    return !!(
        move.boosts ||
        (move.status && mapDexStatus(String(move.status))) ||
        (move.volatileStatus && mapDexStatus(String(move.volatileStatus))) ||
        move.heal
    );
}

/**
 * Does this move hit EVERY non-user in its range — teammates included?
 * That's the PMD `target: 'all'` family (Surf, Muddy Water, Boomburst,
 * Explosion…), which is canon and deliberately kept (doc 07 §3.5), but the
 * UI has to say so out loud before you fire one next to your partner.
 *
 * Data-only: no grid, no facing — pair it with the live blast check when
 * you need "is someone actually standing in it right now".
 */
export function hitsAllySide(moveName: string): boolean {
    try {
        const move = getPMDMove(moveName);
        return move.target === 'all' && move.category !== 'Status';
    } catch {
        return false;
    }
}

/** Keep only implemented moves (order preserved). */
export function filterImplementedMoves(moves: string[], genNum = 9): string[] {
    return moves.filter(m => isMoveImplemented(m, genNum));
}
