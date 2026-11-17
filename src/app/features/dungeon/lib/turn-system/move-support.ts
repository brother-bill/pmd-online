import { getPMDMove, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { mapDexStatus } from './status-engine';
import type { WeatherType } from './dungeon-turn.store';
import type { StatusType } from '../../../../shared/types/status';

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
    // EoS's reactive states (movelist.txt): each is cast on the user and
    // answers the hits it takes while it lasts (`CombatResolver.reflectDamage`).
    // Their dex category stays Physical/Special — that is the category they
    // answer — but none of them deals damage itself.
    Counter: 'counter',
    'Mirror Coat': 'mirrorCoat',
    'Metal Burst': 'metalBurst',
};

/**
 * The moves whose dex data alone can't route them (doc 30 §1.1). Everything
 * else in G4b and G4c — Leech Seed, Taunt, Encore, Attract, Ingrain, Torment,
 * Disable — needs no table at all: `mapDexStatus` maps their volatiles, so
 * the generic status path applies them, `isMoveImplemented` sees them, and
 * the AI scores them. These can't ride that path:
 *
 *  - **Curse** is two different moves wearing one name. The dex carries the
 *    Ghost version statically (`volatileStatus: 'curse'`) and generates the
 *    non-Ghost stat spread in `onModifyMove`, which we don't run — so a
 *    Gengar's Curse has to be aimed at the foe in front and paid for in HP,
 *    while everyone else's is the Attack/Defense/Speed trade, spelled out in
 *    `NON_GHOST_CURSE_BOOSTS` because the dex won't hand it over.
 *  - **Substitute** stands a body on the FLOOR rather than putting a state
 *    on anybody, so there is no status to map. PMD calls the same thing a
 *    Decoy; `Decoy Maker` is not a dex move, so this is the one name.
 *
 * Like DEFENSIVE_STATUS_MOVES, this is the single source of truth: the
 * resolver branches on exactly these names and `isMoveImplemented`
 * whitelists exactly these names.
 */
export const CURSE_MOVE = 'Curse';
export const DECOY_MOVE = 'Substitute';

/**
 * The third of the four (doc 30 §1.1, G4c). Ingrain, Torment and
 * Disable all carry a `volatileStatus` that `mapDexStatus` now maps, so they
 * needed no entry anywhere; Perish Song carries NONE — in the dex it is an
 * `onHitField` hook we don't run, so there is no volatile to whitelist and no
 * target list to resolve. It is branched by name in the resolver, where it
 * reaches every hostile on the FLOOR (its canon EoS range, and the range the
 * shipped EoS description already promises: "afflicts all enemies on the
 * floor"). `RangeResolver` cannot answer that — a floor is not a tile list —
 * which is the other half of why this is a name and not a table row.
 */
export const PERISH_SONG_MOVE = 'Perish Song';

/**
 * Ingrain, named for ONE caller: the enemy AI's setup picker (`trySetupState`),
 * which is the branch that spends a turn on something the user casts on
 * ITSELF rather than at a foe in range. Everything else about Ingrain rides
 * the generic status path off its dex volatile, so this is not a whitelist
 * entry and `isMoveImplemented` deliberately does not consult it.
 *
 * Named rather than derived from `target: 'self'` because that test would
 * quietly drag Safeguard in with it — Safeguard's canon PMD range is the
 * whole party in the room, and the setup picker would then be choosing on
 * behalf of Pokémon it is not looking at.
 */
export const INGRAIN_MOVE = 'Ingrain';

/**
 * Rest (doc 30 §1.1, G4d) — the FOURTH move the dex can't route, and the one
 * with the least on its dex entry of any of them.
 *
 * `moves.get('Rest')` carries a category and nothing else: no `status`, no
 * `volatileStatus`, no `boosts`, no `heal`. Both halves of Rest live in an
 * `onHit` hook we do not run, so `isMoveImplemented` answered no and
 * `filterImplementedMoves` has been stripping it out of every learnset —
 * which is correct behaviour for a move the engine could not perform, and is
 * exactly what this ticket is here to end.
 *
 * The shipped EoS description is the specification: "Gives the user a Napping
 * status. A Pokémon with the Napping status falls asleep, THEN LATER awakens
 * with all HP restored and status problems healed." So the resolver branches
 * on this name to lay `napping` on the user, and `StatusEngine.wakeFromNap`
 * pays the heal out when — and only when — the clock reaches zero. Whoever
 * later teaches the dex to hand over an `onHit` must not let Rest fall back
 * onto the generic path: a `status: 'slp'` plus a full `heal` would sleep the
 * user AND heal it on the same turn, which is a free full restore with a nap
 * thrown in after.
 */
export const NAPPING_MOVE = 'Rest';

/**
 * Moves whose Explorers of Sky effect is a status the dex entry does not
 * carry (doc 30 §1.1) — the producers of the last three exotics. Like
 * DEFENSIVE_STATUS_MOVES this is the single source of truth: the resolver's
 * status path lays exactly these, `isMoveImplemented` whitelists exactly
 * these, and the enemy AI reads its granted state from here.
 *
 * Each REPLACES its dex entry rather than adding to it, and each for the
 * reason the shipped description gives:
 *
 *  - **Smokescreen** is `boosts: { accuracy: -1 }` in the dex, and "afflicts
 *    the targeted enemy with a Whiffer status" in EoS. It used to ride the
 *    boosts path; it no longer lowers a stage as well.
 *  - **Worry Seed** is an ability swap (to Insomnia) in an `onHit` we do not
 *    run, so it was blocked outright. EoS makes the target Sleepless, and
 *    "doesn't affect a Pokémon with the Truant ability" — the resolver keeps
 *    that exception.
 *  - **Uproar** is a 90-power Special attack in the dex, which with its
 *    canon "user and team members in the room" range meant it HIT the
 *    caster's own team. EoS's Uproar deals no damage: it makes the user and
 *    the room's team Sleepless and wakes whoever was asleep. Its category is
 *    corrected to Status in `PMD_MOVE_OVERRIDES` so every reader of
 *    `getPMDMove` — the resolver, the AI, the menu — agrees.
 *
 * Embargo is not here: its dex volatile maps (`mapDexStatus`).
 */
export const MOVE_INFLICTED_STATUSES: Readonly<Record<string, StatusType>> = {
    Smokescreen: 'whiffer',
    'Worry Seed': 'sleepless',
    Uproar: 'sleepless',
};

/** Uproar, named for the enemy AI, which has no model for a room-wide wake. */
export const UPROAR_MOVE = 'Uproar';

/**
 * The EoS move effects that are not a hit on the tiles in range, branched by
 * name in `CombatResolver.resolveStrike` (`damageRule: 'resolver'` in
 * pmd-move-overrides.ts). Their dex category is a damaging one, so
 * `isMoveImplemented` already offers them; these names are the one place
 * the resolver and the AI agree on which moves they are.
 *
 *  - **Bide** stores the damage it takes over a two-turn charge and pays it
 *    back doubled.
 *  - **Beat Up** summons the user's team to surround it (no damage).
 *  - **Fling** throws the foe in front at another foe.
 *  - **Comeuppance** (no EoS counterpart) keeps the mainline payback.
 */
export const BIDE_MOVE = 'Bide';
export const BEAT_UP_MOVE = 'Beat Up';
export const FLING_MOVE = 'Fling';
export const COMEUPPANCE_MOVE = 'Comeuppance';

/**
 * Non-Ghost Curse's mainline spread, in the dex's own `boosts` shape so it
 * drops straight into `applyStatStages` (which then maps `spe` onto the PMD
 * travel-speed level, as it does for every other Speed change).
 */
export const NON_GHOST_CURSE_BOOSTS: Record<string, number> = { atk: 1, def: 1, spe: -1 };

/**
 * The "no mislabeled moves" contract: a move may only be OFFERED (spawn
 * movesets, level-up learning, boss kits) if the dungeon engine actually
 * performs its labeled behavior.
 *
 *  - Damaging moves (Physical/Special) always work: plain damage through
 *    the calc (fixed/weight/level-based damage and the one-hit KOs
 *    included), combat-resolver applies drain + recoil from dex data, and
 *    the moves whose EoS effect is not damage at all are branched by name
 *    (DEFENSIVE_STATUS_MOVES' reactive states, BIDE_MOVE and friends).
 *  - Status moves are implemented iff their dex data maps onto something
 *    resolveStatusEffect applies: stat stages (`boosts`), a status or
 *    volatile that maps into the PMD status set, or self-heal — or they set
 *    a floor weather the engine models (WEATHER_SETTING_MOVES), or they
 *    grant one of the defensive states (DEFENSIVE_STATUS_MOVES), or they are
 *    one of the four moves the dex can't describe (CURSE_MOVE, DECOY_MOVE,
 *    PERISH_SONG_MOVE, NAPPING_MOVE), or they inflict a status the dex
 *    does not describe (MOVE_INFLICTED_STATUSES). Hazards, cures,
 *    side-wide buffs and the like are still not modelled → still blocked.
 *
 * Runtime keeps its own honesty net for legacy saved movesets: an
 * unimplemented status move that still reaches the resolver prints
 * "<move> doesn't have an effect yet." rather than pretending.
 */
export function isMoveImplemented(moveName: string, genNum = 9): boolean {
    const move = pmdGenerations.get(genNum).moves.get(moveName);
    if (!move) return false;
    if (move.category !== 'Status') return true;
    if (WEATHER_SETTING_MOVES[moveName]) return true;
    if (DEFENSIVE_STATUS_MOVES[moveName]) return true;
    if (moveName === CURSE_MOVE || moveName === DECOY_MOVE) return true;
    if (moveName === PERISH_SONG_MOVE || moveName === NAPPING_MOVE) return true;
    if (MOVE_INFLICTED_STATUSES[moveName]) return true;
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

/**
 * Does casting this move strike anybody? False for a Status move, for the
 * reactive states (their dex category is a damaging one, but the cast only
 * puts a state on the user) and for Bide, whose cast is the wait. Extra
 * Striker and the weather double-strike repeat only a cast that does.
 */
export function strikesOnCast(moveName: string): boolean {
    if (DEFENSIVE_STATUS_MOVES[moveName] || moveName === BIDE_MOVE) return false;
    try {
        return getPMDMove(moveName).category !== 'Status';
    } catch {
        return true;
    }
}

/** Keep only implemented moves (order preserved). */
export function filterImplementedMoves(moves: string[], genNum = 9): string[] {
    return moves.filter(m => isMoveImplemented(m, genNum));
}
