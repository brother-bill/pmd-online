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
 * too — Detect and King's Shield are Protect with a different animation, and
 * so are the later guards (Obstruct, Silk Trap, Burning Bulwark, Max Guard):
 * none of them is in a Mystery Dungeon game, and their contact punishments
 * are a mainline flourish on the same block.
 * Deliberately NOT here: Barrier / Iron Defense / Amnesia, which are stat
 * stages the resolver already applies, and the guard-the-side moves
 * (Quick Guard, Wide Guard, Crafty Shield) — PMD has no side to guard
 * (WITHHELD_MOVE_REASONS).
 */
export const DEFENSIVE_STATUS_MOVES: Record<string, StatusType> = {
    Protect: 'protect',
    Detect: 'protect',
    "King's Shield": 'protect',
    'Spiky Shield': 'protect',
    'Baneful Bunker': 'protect',
    Obstruct: 'protect',
    'Silk Trap': 'protect',
    'Burning Bulwark': 'protect',
    'Max Guard': 'protect',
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
    // Dungeon moves 1/2: the same shape, cast on the user or its team. The
    // dex keeps each of these in a hook or a side/slot condition we do not
    // run, and EoS gives each a status of its own:
    //  - Lock-On and Mind Reader give the USER Sure Shot (the dex aims them
    //    at the foe; the canon range table already files them as the user).
    //  - Lucky Chant gives the team in the room Lucky Chant.
    //  - Wish gives the user Wish, a raised natural recovery — not the
    //    mainline's delayed heal a turn later.
    'Lock-On': 'sureShot',
    'Mind Reader': 'sureShot',
    'Lucky Chant': 'luckyChant',
    Wish: 'wish',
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
 * Dungeon moves 1/2: the self and team moves whose effect the dex keeps in
 * an `onHit`, a `condition` or a side condition we do not run. Like every
 * table above, each is the single source of truth: the resolver branches on
 * exactly these names, `isMoveImplemented` whitelists exactly these names,
 * and the enemy AI reads them from here. Where a move is in Explorers of
 * Sky its numbers are EoS's (Bulbapedia, "Pokémon Mystery Dungeon series");
 * where it is not, the mainline effect is the base.
 */

/**
 * Stat stages these moves raise, in the dex's own `boosts` shape so each
 * drops straight into `applyStatStages` (Speed moves the travel level, as
 * every Speed change does). One EoS level is one mainline stage.
 *
 *  - Stockpile: +1 Defense and Sp. Def per stock (EoS), on top of the stock
 *    it stores for Spit Up and Swallow.
 *  - Tailwind: the team in the room +1 travel speed (EoS).
 *  - Helping Hand: the room's teammates, not the user, +1 Attack and
 *    Sp. Atk (EoS).
 *  - Take Heart: +1 Sp. Atk and Sp. Def, and its user's afflictions cured
 *    (TEAM_CURE_MOVES).
 *  - Gear Up, Magnetic Flux: only a Plus or Minus holder (PLUS_MINUS_MOVES).
 *    Magnetic Flux is +2 each, Super Mystery Dungeon's "sharply".
 */
export const MOVE_BOOSTS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
    Stockpile: { def: 1, spd: 1 },
    Tailwind: { spe: 1 },
    'Helping Hand': { atk: 1, spa: 1 },
    'Take Heart': { spa: 1, spd: 1 },
    'Gear Up': { atk: 1, spa: 1 },
    'Magnetic Flux': { def: 2, spd: 2 },
};

/** The MOVE_BOOSTS rows that reach only a Pokémon with Plus or Minus. */
export const PLUS_MINUS_MOVES: ReadonlySet<string> = new Set(['Gear Up', 'Magnetic Flux']);

/**
 * Acupressure (EoS): each Pokémon it reaches gets +2 in ONE of Attack,
 * Defense, Sp. Atk and Sp. Def, rolled per Pokémon among the four that are
 * not already at the top. All four maxed is a failure.
 */
export const ACUPRESSURE_MOVE = 'Acupressure';
export const ACUPRESSURE_STATS: readonly string[] = ['atk', 'def', 'spa', 'spd'];
export const ACUPRESSURE_STAGES = 2;

/** Power Trick (EoS): the user's Attack and Defense stages trade places. */
export const POWER_TRICK_MOVE = 'Power Trick';

/**
 * Belly Drum (EoS): Attack to the top stage, Belly down to 1; no effect at a
 * Belly of 1 or less. A body with no Belly (only the team has one) pays the
 * mainline price in HP instead (`BALANCE.bellyDrumHpFraction`).
 */
export const BELLY_DRUM_MOVE = 'Belly Drum';

/**
 * Moves that cure every AFFLICTION of each Pokémon they reach
 * (`StatusEngine.cureAfflictions`): Heal Bell, Aromatherapy and Refresh on
 * the team in the room (EoS), Take Heart on its user, Jungle Healing and
 * Lunar Blessing on the team beside their heal (no PMD counterpart).
 * Healing Wish cures as well, in its own branch (HEALING_WISH_MOVE).
 */
export const TEAM_CURE_MOVES: ReadonlySet<string> = new Set([
    'Refresh',
    'Heal Bell',
    'Aromatherapy',
    'Take Heart',
    'Jungle Healing',
    'Lunar Blessing',
]);

/**
 * How a heal the dex keeps in an `onHit` is sized:
 *  - `fraction`: a share of the target's max HP, with a larger share in a
 *    sandstorm for Shore Up (mainline).
 *  - `weather`: Explorers of Sky's fixed HP by the floor's weather
 *    (`BALANCE.weatherHealHp`) — Moonlight, Morning Sun, Synthesis.
 *  - `stockpile`: Swallow, by the stocks it spends (`BALANCE.swallowHealHp`);
 *    no stocks is a failure.
 */
export type MoveHealRule =
    | { kind: 'fraction'; num: number; den: number; sandstorm?: readonly [number, number] }
    | { kind: 'weather' }
    | { kind: 'stockpile' };

/**
 * The heals. Heal Pulse is Gates to Infinity's 25% (its first PMD game);
 * Floral Healing, Jungle Healing, Lunar Blessing and Shore Up are in no PMD
 * game and keep the mainline share. Moonlight and Morning Sun reach the team
 * on the whole floor (EoS), which `RangeResolver` answers for a floor-wide
 * `party` range.
 */
export const MOVE_HEALS: Readonly<Record<string, MoveHealRule>> = {
    'Heal Pulse': { kind: 'fraction', num: 1, den: 4 },
    'Floral Healing': { kind: 'fraction', num: 1, den: 2 },
    'Jungle Healing': { kind: 'fraction', num: 1, den: 4 },
    'Lunar Blessing': { kind: 'fraction', num: 1, den: 4 },
    'Shore Up': { kind: 'fraction', num: 1, den: 2, sandstorm: [2, 3] },
    Moonlight: { kind: 'weather' },
    'Morning Sun': { kind: 'weather' },
    Synthesis: { kind: 'weather' },
    Swallow: { kind: 'stockpile' },
};

/**
 * Healing Wish (EoS): the user's teammates in the room are restored to full
 * HP and cured, then the user drops to 1 HP. With no teammate in reach it
 * fails and costs nothing. Branched by name because the canon range is the
 * team INCLUDING the user, and the user is the one body it does not heal.
 */
export const HEALING_WISH_MOVE = 'Healing Wish';

/**
 * Aurora Veil (Rescue Team DX, its one PMD game): the team in the room is
 * screened against every move — this engine's Reflect AND Light Screen —
 * and it fails unless the floor's weather is Hail (or Snow, Hail's
 * successor).
 */
export const AURORA_VEIL_MOVE = 'Aurora Veil';

/**
 * Shed Tail: Substitute's decoy (DECOY_MOVE) for half the user's HP. The
 * mainline switch-out has no dungeon meaning; the body it leaves is the
 * whole of the move here. Not enough HP to pay is a failure.
 */
export const SHED_TAIL_MOVE = 'Shed Tail';

/**
 * Grudge (EoS): a Grudge for the rest of the floor — if the user faints,
 * the move that knocked it out loses all its PP. It is the Grudge Trap's
 * flag (`EntityStats.grudge`), which the engine already settles when the
 * user falls and clears on the next floor.
 */
export const GRUDGE_MOVE = 'Grudge';

/** Teleport (EoS): the user warps somewhere else on the floor (`warpEntity`). */
export const TELEPORT_MOVE = 'Teleport';

/**
 * The self and team moves still withheld, each with why (dungeon moves 1/2).
 * A move here is never offered; the wiki lists the gap from the same check.
 * The foe-facing withheld moves are the second half's, and not listed here.
 */
export const WITHHELD_MOVE_REASONS: Readonly<Record<string, string>> = {
    'Quick Guard': 'Guards a battle side against priority moves; a dungeon has no sides or priority.',
    'Wide Guard': 'Guards a battle side against spread moves; a dungeon has no sides to guard.',
    'Crafty Shield': 'Guards a battle side against status moves; a dungeon has no sides to guard.',
    'Mat Block': 'A first-turn side guard; a dungeon has no first turn or sides.',
    'Happy Hour': 'Doubles prize money after a battle; a dungeon pays no prize money.',
    Celebrate: 'Does nothing at all, by design; offering it would be a wasted move slot.',
    'Ally Switch': 'Swaps battle positions with a partner; needs a swap-places action the resolver does not have.',
    'After You': 'Moves a target up the battle turn order; a dungeon turn has no such order.',
    'Baton Pass': 'EoS swaps places with each Pokémon in the room in turn; no chained swap is built.',
    'Revival Blessing': 'Revives a fainted party member; a fainted teammate leaves the floor.',
    'Lunar Dance': 'EoS restores every teammate PP too; a teammate PP refill has no co-op wire field.',
    'Stuff Cheeks': 'Eats the held Berry; held-Berry eating from a move is not built.',
    Recycle: 'EoS repairs Used TMs, an item this game does not have.',
    'Tidy Up': 'Its clearing of hazards and decoys has no dungeon rule.',
    'Dragon Cheer': 'Raises allies one critical stage; the engine has no critical stages, only Focus Energy.',
    Assist: 'Calls another move; calling a move from inside a move is not built.',
    Metronome: 'Calls a random move; calling a move from inside a move is not built.',
    Copycat: 'Calls the foe’s last move; calling a move from inside a move is not built.',
    'Sleep Talk': 'Calls one of its moves while asleep; calling a move from inside a move is not built.',
    'Nature Power': 'Calls a terrain move; calling a move from inside a move is not built.',
    'Mirror Move': 'EoS bounces moves back at their user; move reflection is not built.',
    'Magic Coat': 'EoS reflects status moves back; move reflection is not built.',
    Snatch: 'EoS steals the floor’s self moves; move stealing is not built.',
    'Conversion 2': 'EoS retypes the user against each hit; live type changes are not built.',
    Conversion: 'Changes the user’s type; live type changes are not built.',
    Camouflage: 'Changes the user’s type to the terrain’s; live type changes are not built.',
    Splash: 'EoS hops to a random adjacent tile; a hop with collision damage is not built.',
    'Destiny Bond': 'EoS links the ENEMY in front; a foe-facing move, left to the second half.',
    Imprison: 'EoS pauses the enemies on the floor; a foe-facing move, left to the second half.',
};

/** Every name dungeon moves 1/2 branches on, for `isMoveImplemented`. */
const SELF_AND_TEAM_MOVES: ReadonlySet<string> = new Set([
    ...Object.keys(MOVE_BOOSTS),
    ...TEAM_CURE_MOVES,
    ...Object.keys(MOVE_HEALS),
    ACUPRESSURE_MOVE,
    POWER_TRICK_MOVE,
    BELLY_DRUM_MOVE,
    HEALING_WISH_MOVE,
    AURORA_VEIL_MOVE,
    SHED_TAIL_MOVE,
    GRUDGE_MOVE,
    TELEPORT_MOVE,
]);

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
 *    does not describe (MOVE_INFLICTED_STATUSES), or they are one of the
 *    self and team moves dungeon moves 1/2 tabled (MOVE_BOOSTS,
 *    TEAM_CURE_MOVES, MOVE_HEALS and the names beside them). Hazards,
 *    side guards, move-callers and the moves in WITHHELD_MOVE_REASONS are
 *    still not modelled → still blocked.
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
    if (WITHHELD_MOVE_REASONS[moveName] !== undefined) return false;
    if (SELF_AND_TEAM_MOVES.has(moveName)) return true;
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
