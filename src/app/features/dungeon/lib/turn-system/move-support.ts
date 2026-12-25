import { getMoveMechanics, getPMDMove, isStoringMove, pmdGenerations, PROTECTION_STATES_BY_NAME } from '../../../../shared/lib/pokemon-data';
import { mapDexStatus } from './status-engine';
import type { WeatherType } from './dungeon-turn.store';
import type { StatusType } from '../../../../shared/types/status';

/**
 * The weather-setting moves the engine actually flips floor weather for
 * (turn-engine `checkWeatherMove`, every execution path: the leader, the
 * partners (#6988), the foes, MP mirrors and puppets).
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
 * grants. The protecting rows are built from `move-rules/protection.ts`
 * (doc 83 §3.14), which holds the per-move data: the guards (Protect,
 * Detect, Endure, the shields, the team guards) and the other protecting
 * states (Reflect, Light Screen, Safeguard, Mist). This table is what
 * `isMoveImplemented` whitelists and what the enemy AI reads a move's state
 * from; the resolver reads the guards off `getMoveMechanics(...).guard`.
 */
export const DEFENSIVE_STATUS_MOVES: Record<string, StatusType> = {
    // Built at module load, before the dex has loaded, so these rows come
    // by display name from the rule file and never through the dex.
    ...PROTECTION_STATES_BY_NAME,
    // EoS's reactive states: each is cast on the user and answers the hits
    // it takes while it lasts (`CombatResolver.reflectDamage`). These rows
    // are the counter rule's (`COUNTER_EFFECTS` in `move-rules/counter.ts`,
    // where EoS's Payback lays Counter too); `move-rules-parity.spec.ts`
    // holds them equal. Spelled out rather than built from the dex, which is
    // not loaded yet when this module is. Their dex category stays
    // Physical/Special, but none of them deals damage itself. Shell Trap's
    // trap answers with the move itself, so where no trap can be sprung it
    // is that strike on its own turn instead (`answersWithStrike`,
    // `TurnEngineContext.trapsSpring`).
    Counter: 'counter',
    Payback: 'counter',
    'Mirror Coat': 'mirrorCoat',
    'Metal Burst': 'metalBurst',
    'Shell Trap': 'shellTrap',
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
 * The Explorers of Sky rule is the specification: the user takes a nap, sleeps
 * for a while, and only THEN wakes with full HP and no status problems (its
 * line in pmd-move-descriptions.ts says the same). So the resolver branches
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
    //  - Future Sight and Doom Desire give the user Set Damage, a set 30 HP
    //    on every attack it lands for a few turns — not the mainline's
    //    delayed hit, which is Gates to Infinity's and later (doc 83 §3.17).
    //    Both are status moves in EoS; `PMD_MOVE_OVERRIDES` says so.
    'Lock-On': 'sureShot',
    'Mind Reader': 'sureShot',
    'Lucky Chant': 'luckyChant',
    Wish: 'wish',
    'Future Sight': 'setDamage',
    'Doom Desire': 'setDamage',
    // Dungeon moves 2/2: the same shape, aimed at a foe.
    //  - Block, Mean Look, Spider Web: EoS's Shadow Hold, which is this
    //    engine's `immobilized` (cannot walk, may still attack). Laid with no
    //    author (SOURCELESS_INFLICTED): a Shadow Hold is not a Bind, so
    //    nobody squeezes and walking away frees nobody. Fairy Lock is Super
    //    Mystery Dungeon's version for the foes around the user.
    //  - Quash: Super Mystery Dungeon makes it the one status move that
    //    flinches (Cringe).
    //  - Imprison: EoS's Paused on the enemy in front, 5-12 turns.
    //  - Destiny Bond: EoS lays the link on the ENEMY, remembering its caster.
    // Heal Block and Gastro Acid are not here: their dex volatiles are the
    // EoS statuses, and `mapDexStatus` maps them.
    Block: 'immobilized',
    'Mean Look': 'immobilized',
    'Spider Web': 'immobilized',
    'Fairy Lock': 'immobilized',
    Quash: 'cringe',
    Imprison: 'paused',
    'Destiny Bond': 'destinyBond',
    // Perish Song: the dex keeps it in an `onHitField` we do not run, so it
    // has no volatile to map. EoS lays the count on each foe on the floor
    // (its canon range) that the song reaches, one accuracy roll each.
    'Perish Song': 'perishSong',
    // The four type changes laid on a target (doc 98), which the dex keeps in
    // an `onHit` we do not run. In no Explorers game; `live-types.ts` says
    // what each state does to its holder's types.
    Soak: 'soaked',
    'Magic Powder': 'magicPowdered',
    "Forest's Curse": 'forestCursed',
    'Trick-or-Treat': 'trickOrTreated',
};

/**
 * The MOVE_INFLICTED_STATUSES rows laid with no `sourceId`. An `immobilized`
 * that remembers its author is a Bind, which the status tick squeezes and
 * frees when the binder walks off; a Shadow Hold is neither.
 */
export const SOURCELESS_INFLICTED: ReadonlySet<StatusType> = new Set<StatusType>(['immobilized']);

/** Uproar, named for the enemy AI, which has no model for a room-wide wake. */
export const UPROAR_MOVE = 'Uproar';

/**
 * The EoS move effects that are not a hit on the tiles in range, branched by
 * name in `CombatResolver.resolveStrike` (`damageRule: 'resolver'` in
 * pmd-move-overrides.ts). Their dex category is a damaging one, so
 * `isMoveImplemented` already offers them; these names are the one place
 * the resolver and the AI agree on which moves they are.
 *
 *  - **Beat Up** summons the user's team to surround it (no damage).
 *  - **Fling** and **Strength** throw the foe in front at another foe.
 *
 * The Bide wait (Bide, Revenge, Avalanche) and Comeuppance's payback are the
 * counter rule's (`counterEffect` in `move-rules/counter.ts`), not names here.
 */
export const BEAT_UP_MOVE = 'Beat Up';
export const FLING_MOVE = 'Fling';
export const STRENGTH_MOVE = 'Strength';

/**
 * The moves that throw the Pokémon in front (EoS's `DoMoveHurl`, whose
 * relevant moves are Strength and Fling): `CombatResolver.resolveHurl`.
 */
export const HURL_MOVES: ReadonlySet<string> = new Set([FLING_MOVE, STRENGTH_MOVE]);

/**
 * With no second foe to throw at, does this hurl still throw its target
 * clear (EoS's `TryHurl`)? Fling, which fails there, keeps the rule it has.
 */
export function hurlsAlone(moveName: string): boolean {
    return moveName !== FLING_MOVE;
}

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
 * Stat stages these moves raise, in the dex's own `boosts` shape but counted
 * in STEPS on the 0–20 scale, as EoS counts them (its `BoostDefensiveStat(…,
 * 1)` is one step), so each drops straight into `applyStageSteps` (Speed
 * moves the travel level, as every Speed change does).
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

/**
 * Moves used on the user that Lunar Veil does not share (doc 88 §8 EX-6h).
 * Explorers of Sky widens a move whose range line is its plain "User"
 * (`IsMoveRangeStringUser`, read off `waza_p.bin`), and these are not:
 *
 *  - **Curse** is turned away by name (`GetEntityMoveTargetAndRange`).
 *  - **Synthesis** and **Swallow** have a "User" line of their own (21).
 *  - **Charge** is filed with the two-turn moves.
 *  - **Belly Drum** is widened, but its first Pokémon spends the Belly the
 *    rest would need (`DoMoveBellyDrum` asks for the user's), so it only
 *    ever works once.
 *  - **Substitute** is aimed at the Pokémon in front there, not at its user
 *    (`waza_p.bin`: target 2, range line 30), so it is never widened. Here it
 *    stands a decoy up for its user, and Lunar Veil still leaves it alone
 *    (owner's rule: match EoS). **Shed Tail**, newer, stands the same decoy
 *    and follows it.
 */
export const UNSHARED_SELF_MOVES: ReadonlySet<string> = new Set([
    CURSE_MOVE, 'Synthesis', 'Swallow', 'Charge', 'Belly Drum', DECOY_MOVE, 'Shed Tail',
]);

/**
 * Whether a shared self move can land on `mate`. Grudge leaves a flag only
 * the body's owner keeps (`EntityStats.grudge`) and no hit carries it to
 * another player's game, so it reaches this game's own Pokémon only.
 */
export function sharedMoveReaches(moveName: string, mate: { readonly isRemotePeer?: boolean }): boolean {
    return moveName !== GRUDGE_MOVE || mate.isRemotePeer !== true;
}

/**
 * Whether Lunar Veil shares this move with the party on the floor: every
 * move used on the user itself that the engine performs, but for those
 * above. A self move newer than Explorers of Sky follows its family. A move
 * that calls another (Metronome) is not one: the move it calls is asked.
 */
export function isSharedSelfMove(moveName: string): boolean {
    if (UNSHARED_SELF_MOVES.has(moveName) || MOVE_CALLERS[moveName] || !isMoveImplemented(moveName)) return false;
    const move = getPMDMove(moveName);
    return move.range === 'self' || move.target === 'self';
}

/**
 * The self stat boosts a PARTNER may spend a turn on (#5608), and which
 * attacking stages each one raises on its user: `atk` feeds a Physical
 * move, `spAtk` a Special one. Read by ONE caller, the partner AI's buff
 * rung (`EnemyAI.tryAllyBuff`), which casts one only when the raised stage
 * feeds the partner's best damaging move. Like INGRAIN_MOVE this is not a
 * whitelist: every row rides the dex's own `boosts` through the generic
 * status path, and `ally-buff.spec.ts` holds each row to them.
 *
 * Deliberately left out: the boosts that charge for themselves in a way
 * the rung does not weigh (Shell Smash's lowered defenses, Belly Drum,
 * Fillet Away, Clangorous Soul, No Retreat), Geomancy's charge turn, and
 * the stages no damage roll reads (Iron Defense, Agility, Amnesia).
 */
export const SELF_ATTACK_BOOSTS: Readonly<Record<string, readonly Extract<StageKey, 'atk' | 'spAtk'>[]>> = {
    'Swords Dance': ['atk'],
    'Bulk Up': ['atk'],
    'Dragon Dance': ['atk'],
    Howl: ['atk'],
    'Hone Claws': ['atk'],
    Meditate: ['atk'],
    Sharpen: ['atk'],
    Coil: ['atk'],
    'Shift Gear': ['atk'],
    'Victory Dance': ['atk'],
    'Nasty Plot': ['spAtk'],
    'Calm Mind': ['spAtk'],
    'Quiver Dance': ['spAtk'],
    'Tail Glow': ['spAtk'],
    Growth: ['atk', 'spAtk'],
    'Work Up': ['atk', 'spAtk'],
};

/**
 * Status moves whose stages double on a sunny floor: Growth, +1 Attack and
 * Sp. Atk, is +2 each in sun (the main series since generation 5, owner
 * 2026-12-10 over Explorers of Sky's lone +1 Sp. Atk; the +1 each is its
 * override row in pmd-move-overrides.ts).
 */
export const SUN_DOUBLED_BOOST_MOVES: ReadonlySet<string> = new Set(['Growth']);

/**
 * A status move's stages as cast on this floor: doubled in sun for a
 * SUN_DOUBLED_BOOST_MOVES row, as they stand otherwise.
 */
export function weatherScaledBoosts<T extends Partial<Record<string, number | undefined>>>(
    moveName: string,
    boosts: T,
    weather: string | null | undefined,
): T {
    if (weather !== 'sunny' || !SUN_DOUBLED_BOOST_MOVES.has(moveName)) return boosts;
    const doubled: Partial<Record<string, number>> = {};
    for (const [stat, steps] of Object.entries(boosts)) {
        if (steps !== undefined) doubled[stat] = steps * 2;
    }
    return doubled as T;
}

/** The MOVE_BOOSTS rows that reach only a Pokémon with Plus or Minus. */
export const PLUS_MINUS_MOVES: ReadonlySet<string> = new Set(['Gear Up', 'Magnetic Flux']);

/**
 * Acupressure (EoS): each Pokémon it reaches gets +2 steps in ONE of
 * Attack, Defense, Sp. Atk and Sp. Def (`DoMoveAcupressure`), rolled per
 * Pokémon among the four that are not already at the top. All four maxed is
 * a failure.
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
 *  - `weather`: a share of the target's max HP by the floor's weather
 *    (`BALANCE.weatherHealShare`: half clear, three quarters in sun, a
 *    quarter in any other weather, the later games' rule over Explorers of
 *    Sky's fixed HP, owner 2026-12-10) — Moonlight, Morning Sun, Synthesis.
 *  - `stockpile`: Swallow, by the stocks it spends (`BALANCE.swallowHealHp`);
 *    no stocks is a failure.
 */
export type MoveHealRule =
    | { kind: 'fraction'; num: number; den: number; sandstorm?: readonly [number, number] }
    | { kind: 'weather' }
    | { kind: 'stockpile' };

/**
 * The heals. Heal Pulse heals the mainline half its description promises
 * (owner 2026-12-19: "Match mainline descriptions"; it was Gates to
 * Infinity's 25%, and the move panel said 50%). Floral Healing, Jungle
 * Healing, Lunar Blessing and Shore Up are in no PMD game and keep the
 * mainline share too. `heal-lines.spec.ts` holds each heal's line to it. Moonlight and Morning Sun reach the team
 * on the whole floor (EoS), which `RangeResolver` answers for a floor-wide
 * `party` range.
 */
export const MOVE_HEALS: Readonly<Record<string, MoveHealRule>> = {
    'Heal Pulse': { kind: 'fraction', num: 1, den: 2 },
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
 * Dungeon moves 2/2: the foe-facing and floor-wide moves whose effect the dex
 * keeps in an `onHit`, a `condition` or a field hook we do not run. Same
 * contract as the first half's tables: the resolver branches on exactly
 * these names, `isMoveImplemented` whitelists exactly these names, the enemy
 * AI reads them from here, and EoS's numbers win where the move is in
 * Explorers of Sky.
 */

/** The stat stages a stage-copying or stage-swapping move moves, by key. */
export type StageKey = 'atk' | 'def' | 'spAtk' | 'spDef' | 'accuracy' | 'evasion';
const EVERY_STAGE: readonly StageKey[] = ['atk', 'def', 'spAtk', 'spDef', 'accuracy', 'evasion'];

/**
 * Moves that trade stat stages between the user and the Pokémon in front
 * (EoS): Power Swap the two attacks, Guard Swap the two defenses, Heart
 * Swap all six. Speed is a travel level here, never a stage, so no swap
 * reaches it.
 */
export const STAGE_SWAP_MOVES: Readonly<Record<string, readonly StageKey[]>> = {
    'Power Swap': ['atk', 'spAtk'],
    'Guard Swap': ['def', 'spDef'],
    'Heart Swap': EVERY_STAGE,
};

/** Psych Up (EoS): the user copies the six stages of the Pokémon in front. */
export const PSYCH_UP_MOVE = 'Psych Up';
export const PSYCH_UP_STAGES: readonly StageKey[] = EVERY_STAGE;

/**
 * Haze (EoS): every Pokémon in the room, the user too, goes back to neutral
 * stages. Branched before range resolution so the user is one of them.
 */
export const HAZE_MOVE = 'Haze';

/** Topsy-Turvy (Super Mystery Dungeon): the target's stages turn over. */
export const TOPSY_TURVY_MOVE = 'Topsy-Turvy';

/**
 * Defog (EoS): each enemy in the room loses one level of evasion and its
 * Mist, Safeguard, Reflect and Light Screen; a Fog on the floor clears.
 */
export const DEFOG_MOVE = 'Defog';
export const DEFOG_CLEARS: readonly StatusType[] = ['mist', 'safeguard', 'reflect', 'lightScreen'];

/**
 * Stage drops that only land on a poisoned target (Venom Drench, Super
 * Mystery Dungeon: Attack, Sp. Atk and travel speed), one step each.
 */
export const POISONED_ONLY_BOOSTS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
    'Venom Drench': { atk: -1, spa: -1, spe: -1 },
};

/**
 * Strength Sap (no PMD game; the mainline effect): the user regains HP equal
 * to the target's Attack, and the target's Attack falls one step, a mainline
 * stage by doc 83 §4.9's rate.
 */
export const STRENGTH_SAP_MOVE = 'Strength Sap';

/**
 * Purify (no PMD game; the mainline effect): the target's afflictions are
 * cured, and the user regains half its max HP for it. Nothing to cure is a
 * failure.
 */
export const PURIFY_MOVE = 'Purify';

/** Pain Split (EoS): the user's and the target's HP are shared out evenly. */
export const PAIN_SPLIT_MOVE = 'Pain Split';

/**
 * Psycho Shift (EoS): the user's afflictions move onto the Pokémon in front.
 * A state that names its author or a move (a Leech Seed, a Bind, an Encore)
 * belongs to that author and stays where it is.
 */
export const PSYCHO_SHIFT_MOVE = 'Psycho Shift';

/**
 * Spite (EoS): the move the target last used drops to 0 PP. A teammate's
 * mirror on a shared floor keeps its PP on its owner's screen, so Spite at
 * one fails there rather than zero a copy nobody reads.
 */
export const SPITE_MOVE = 'Spite';

/**
 * Trick Room (EoS): every other Pokémon on the floor gains or loses one
 * travel-speed level, a coin flip each (Gates to Infinity's speed reversal
 * is a later game's).
 */
export const TRICK_ROOM_MOVE = 'Trick Room';

/**
 * Roar and Whirlwind (EoS): the target in front is blown up to
 * `BALANCE.blowAwayTiles` straight back; a wall it hits costs it
 * `BALANCE.blowAwayDamage`, and a Pokémon it hits costs both of them that.
 * Circle Throw and Dragon Tail (Gates to Infinity, Super Mystery Dungeon)
 * do the same after their hit lands: a damaging move here is resolved as a
 * hit first.
 */
export const BLOW_AWAY_MOVES: ReadonlySet<string> = new Set(['Roar', 'Whirlwind', 'Circle Throw', 'Dragon Tail']);

/**
 * MOVE_BOOSTS rows that reach only one type (Super Mystery Dungeon): Flower
 * Shield the team's Grass types, Rototiller its grounded Grass types.
 */
export const TYPE_GATED_BOOSTS: Readonly<Record<string, { type: string; grounded: boolean }>> = {
    'Flower Shield': { type: 'Grass', grounded: false },
    Rototiller: { type: 'Grass', grounded: true },
};

/**
 * The floor conditions (EoS's "dungeon status") the engine keeps beside the
 * weather: one per move, each on the floor for `BALANCE.floorConditionTurns`.
 *
 *  - mudSport, waterSport (EoS): Electric, Fire moves deal half damage.
 *  - gravity (EoS): Flying types, Levitate and Magnet Rise lose their
 *    immunity to Ground moves, for the rest of the floor.
 *  - magicRoom (Gates to Infinity): no item can be used, eaten or thrown.
 *  - wonderRoom (Super): every Pokémon's Defense and Sp. Def trade places.
 *  - the four terrains (Super; Psychic Terrain's numbers are the
 *    mainline's): a grounded attacker's move of the terrain's type deals
 *    half again as much; Electric Terrain keeps the grounded awake, Misty
 *    Terrain halves Dragon moves on the grounded and keeps every major
 *    status off them, Grassy Terrain triples the team's natural recovery and
 *    halves Earthquake, Bulldoze and Magnitude. One terrain at a time.
 *  - ionDeluge (Super): Normal moves become Electric.
 */
export type { FloorConditionType } from './floor-condition-type';
export { GRASSY_HALVED_MOVES, TERRAIN_ENDING_MOVE, TERRAIN_TYPES, TERRAINS } from './floor-condition-type';
import type { FloorConditionType } from './floor-condition-type';

export const FLOOR_CONDITION_MOVES: Readonly<Record<string, FloorConditionType>> = {
    'Mud Sport': 'mudSport',
    'Water Sport': 'waterSport',
    Gravity: 'gravity',
    'Magic Room': 'magicRoom',
    'Wonder Room': 'wonderRoom',
    'Electric Terrain': 'electricTerrain',
    'Grassy Terrain': 'grassyTerrain',
    'Misty Terrain': 'mistyTerrain',
    'Psychic Terrain': 'psychicTerrain',
    'Ion Deluge': 'ionDeluge',
};


/** The rooms: cast again while one stands, it ends (Gates to Infinity). */
export const TOGGLED_CONDITIONS: ReadonlySet<FloorConditionType> = new Set<FloorConditionType>([
    'magicRoom',
    'wonderRoom',
]);



/**
 * The moves that call another move (EoS): the called move resolves in the
 * caller's place, costs no PP of its own and is picked on the seeded stream.
 *
 *  - Metronome: any move this game offers.
 *  - Assist: any move a Pokémon on the floor knows.
 *  - Copycat, Mimic: the last move the Pokémon in front used (EoS's Mimic
 *    uses it at once; the copy for the floor is Super Mystery Dungeon's).
 *  - Me First: a damaging move of the Pokémon in front's, at
 *    `BALANCE.meFirstPowerScale` its damage; it fails if there is none.
 *
 * Never called (CALLED_MOVE_EXCLUDED): another caller, a two-turn charge,
 * and the moves the turn engine finishes by the CASTER's name — the
 * weather and floor-condition setters — because on a shared floor every
 * other screen only learns the caller's name. (Double Team was one until
 * 2026-12-14: its timed speed-up was the engine's. It is evasion only now,
 * which the resolver applies, so a caller may call it.)
 */
export type MoveCaller = 'metronome' | 'assist' | 'copycat' | 'meFirst';
export const MOVE_CALLERS: Readonly<Record<string, MoveCaller>> = {
    Metronome: 'metronome',
    Assist: 'assist',
    Copycat: 'copycat',
    Mimic: 'copycat',
    'Me First': 'meFirst',
};

/**
 * Every status move still withheld, each with why (dungeon moves 1/2 and
 * 2/2). A move here is never offered; the wiki lists the gap from the same
 * check, and `move-support.spec.ts` fails on a withheld status move with no
 * row here. Grouped by what is missing, so a future shared mechanic can see
 * every move it would unlock.
 */
export const WITHHELD_MOVE_REASONS: Readonly<Record<string, string>> = {
    // No battle sides, turn order or switching in a dungeon. (The side
    // guards play as team guards in the room: doc 83 §3.14.)
    'Court Change': 'Swaps the two battle sides’ conditions; a dungeon has no sides.',
    'After You': 'Moves a target up the battle turn order; a dungeon turn has no such order.',
    Instruct: 'Makes the target use its last move again at once; a dungeon turn has no such order.',
    'Chilly Reception': 'Snow plus switching out; a dungeon has no switching, and Snowscape is the snow.',
    'Happy Hour': 'Doubles prize money after a battle; a dungeon pays no prize money.',
    Celebrate: 'Does nothing at all, by design; offering it would be a wasted move slot.',
    // Moving bodies the resolver has no action for.
    'Ally Switch': 'Swaps battle positions with a partner; needs a swap-places action the resolver does not have.',
    'Baton Pass': 'EoS swaps places with each Pokémon in the room in turn; no chained swap is built.',
    'Parting Shot': 'Super also swaps the user with the teammate behind it; no swap-places action is built.',
    Splash: 'EoS hops to a random adjacent tile; a hop with collision damage is not built.',
    // Ability swaps by a move, and the type changes whose type is chosen in
    // play. (Those with one fixed result, Soak and its three siblings, are
    // statuses: doc 98.)
    'Skill Swap': 'Swaps abilities; a body’s ability is not on the co-op wire, so a swap would hold on one screen.',
    'Role Play': 'Copies the target’s ability; a body’s ability is not on the co-op wire.',
    Entrainment: 'Gives the target the user’s ability; a body’s ability is not on the co-op wire.',
    'Simple Beam': 'Turns the target’s ability into Simple; a body’s ability is not on the co-op wire.',
    Doodle: 'Copies the target’s ability onto the team; a body’s ability is not on the co-op wire.',
    Conversion: 'Changes the user’s type; live type changes are not built.',
    'Conversion 2': 'EoS retypes the user against each hit; live type changes are not built.',
    Camouflage: 'Changes the user’s type to the terrain’s; live type changes are not built.',
    'Reflect Type': 'Copies the target’s types; live type changes are not built.',
    Electrify: 'Super retypes every move the target uses to Electric; per-body move retyping is not built.',
    Transform: 'EoS turns the user into another species; a body’s species, sprite and moves are fixed for the floor.',
    Sketch: 'Rewrites the user’s saved moveset for good; a dungeon move cannot edit a moveset.',
    // Raw stats: the damage calc rebuilds them from the species every hit.
    'Power Split': 'Averages raw Attack stats; the damage calc rebuilds raw stats from the species, so a split would not reach it.',
    'Guard Split': 'Averages raw Defense stats; the damage calc rebuilds raw stats from the species, so a split would not reach it.',
    'Speed Swap': 'Swaps raw Speed; speed here is a timed travel level per body, with no swap.',
    // Items.
    Trick: 'Swaps held items with a foe; a team member’s held item is its owner’s save, with no co-op wire field for a swap.',
    Switcheroo: 'Swaps held items with a foe; a team member’s held item is its owner’s save, with no co-op wire field for a swap.',
    Bestow: 'Hands the held item to the target; a held item moving between bodies has no co-op wire field.',
    'Stuff Cheeks': 'Eats the held Berry; held-Berry eating from a move is not built.',
    Teatime: 'Every Pokémon eats its held Berry; held-Berry eating from a move is not built.',
    Recycle: 'EoS repairs Used TMs, an item this game does not have.',
    // Traps laid mid-floor: a floor's traps come from its seed.
    Spikes: 'EoS lays a trap tile under the user; a floor’s traps come from its seed, and a laid one has no co-op wire field.',
    'Toxic Spikes': 'EoS lays a trap tile under the user; a floor’s traps come from its seed, and a laid one has no co-op wire field.',
    'Stealth Rock': 'EoS lays a trap tile under the user; a floor’s traps come from its seed, and a laid one has no co-op wire field.',
    'Sticky Web': 'Super also makes the target’s held item sticky, and a held item’s state has no co-op wire field.',
    'Tidy Up': 'Its clearing of hazards and decoys has no dungeon rule.',
    // States nothing here carries.
    'Miracle Eye': 'Lifts a Dark type’s Psychic immunity for the floor; the damage calc has no switch for that immunity.',
    Telekinesis: 'Gates to Infinity’s lift is a hold, an evasion drop and a Ground immunity at once; no state carries all three.',
    Spotlight: 'Rescue Team DX makes the target a decoy its own side attacks; the Decoy state only steers the other side.',
    Powder: 'Super makes the target’s next Fire move blow up in its face; a move that fails into damage is not built.',
    Octolock: 'Holds the target and lowers its defenses every turn; a hold that drains stages each turn is not built.',
    'Dragon Cheer': 'Raises allies one critical stage; the engine has no critical stages, only Focus Energy.',
    // Reflecting, stealing and passive calling.
    'Mirror Move': 'EoS bounces moves back at their user; move reflection is not built.',
    'Magic Coat': 'EoS reflects status moves back; move reflection is not built.',
    Snatch: 'EoS steals the floor’s self moves; move stealing is not built.',
    'Sleep Talk': 'Fires one of its moves while its user sleeps, and a sleeping Pokémon gets no turn here.',
    'Nature Power': 'EoS picks the called move from each dungeon’s own table, which this game does not carry.',
    // Revival and PP for the team.
    'Revival Blessing': 'Revives a fainted party member; a fainted teammate leaves the floor.',
    'Lunar Dance': 'EoS restores every teammate PP too; a teammate PP refill has no co-op wire field.',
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

/** Every name dungeon moves 2/2 branches on, for `isMoveImplemented`. */
const FOE_AND_FLOOR_MOVES: ReadonlySet<string> = new Set([
    ...Object.keys(STAGE_SWAP_MOVES),
    ...Object.keys(POISONED_ONLY_BOOSTS),
    ...Object.keys(TYPE_GATED_BOOSTS),
    ...Object.keys(FLOOR_CONDITION_MOVES),
    ...Object.keys(MOVE_CALLERS),
    ...BLOW_AWAY_MOVES,
    PSYCH_UP_MOVE,
    HAZE_MOVE,
    TOPSY_TURVY_MOVE,
    DEFOG_MOVE,
    STRENGTH_SAP_MOVE,
    PAIN_SPLIT_MOVE,
    PSYCHO_SHIFT_MOVE,
    PURIFY_MOVE,
    SPITE_MOVE,
    TRICK_ROOM_MOVE,
]);

/**
 * May a move caller call this move? Not another caller, not a two-turn
 * charge, not a move the turn engine finishes by the caster's name (the
 * weather and floor-condition setters), and only a move this game offers
 * at all.
 */
export function isCallableMove(moveName: string): boolean {
    if (MOVE_CALLERS[moveName] || WEATHER_SETTING_MOVES[moveName] || FLOOR_CONDITION_MOVES[moveName]) return false;
    if (moveName === 'Struggle' || isStoringMove(moveName)) return false;
    const move = pmdGenerations.get(9).moves.get(moveName);
    if (!move || getMoveMechanics(moveName).charge) return false;
    return isMoveImplemented(moveName);
}

let metronomePool: readonly string[] | null = null;

/** Metronome's pool: every callable move, in name order (one `pick` over it). */
export function metronomeMoves(): readonly string[] {
    metronomePool ??= [...pmdGenerations.get(9).moves]
        .map(move => move.name)
        .filter(isCallableMove)
        .sort();
    return metronomePool;
}

/**
 * Is this a heal move Heal Block refuses (`canEntityUseMove`)? A status move
 * the dex flags as healing — Recover, Moonlight, Wish, Strength Sap. A
 * damaging drain still lands; its HP just does not come back.
 */
export function isHealBlockedMove(moveName: string): boolean {
    const move = pmdGenerations.get(9).moves.get(moveName);
    return !!move && move.category === 'Status' && !!move.flags.heal;
}

/**
 * Is this a sound-based move (the dex's `sound` flag: Sing, Growl, Hyper
 * Voice, Boomburst)? Throat Chop refuses one (`canEntityUseMove`), damaging
 * or not, and it is the same flag Soundproof reads to turn one away
 * (`abilityBlocksMoveFlag`).
 */
export function isSoundMove(moveName: string): boolean {
    return !!pmdGenerations.get(9).moves.get(moveName)?.flags.sound;
}

/**
 * Non-Ghost Curse's spread, in the dex's own `boosts` shape counted in steps
 * (one each, EoS's count), so it drops straight into `applyStageSteps`
 * (which maps `spe` onto the PMD travel-speed level, as it does for every
 * other Speed change).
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
 *    (DEFENSIVE_STATUS_MOVES' reactive states, the Bide wait and friends).
 *  - Status moves are implemented iff their dex data maps onto something
 *    resolveStatusEffect applies: stat stages (`boosts`), a status or
 *    volatile that maps into the PMD status set, or self-heal — or they set
 *    a floor weather the engine models (WEATHER_SETTING_MOVES), or they
 *    grant one of the defensive states (DEFENSIVE_STATUS_MOVES), or they are
 *    one of the three moves the dex can't describe (CURSE_MOVE, DECOY_MOVE,
 *    NAPPING_MOVE), or they inflict a status the dex does not describe (MOVE_INFLICTED_STATUSES), or they are one of the
 *    self and team moves dungeon moves 1/2 tabled (MOVE_BOOSTS,
 *    TEAM_CURE_MOVES, MOVE_HEALS and the names beside them), or they are
 *    one of dungeon moves 2/2's foe and floor moves (FOE_AND_FLOOR_MOVES:
 *    the stage swaps, the trades, the floor conditions, the move callers).
 *    Hazards, side guards and every move in WITHHELD_MOVE_REASONS are still
 *    not modelled → still blocked.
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
    if (moveName === NAPPING_MOVE) return true;
    if (MOVE_INFLICTED_STATUSES[moveName]) return true;
    if (WITHHELD_MOVE_REASONS[moveName] !== undefined) return false;
    if (SELF_AND_TEAM_MOVES.has(moveName)) return true;
    if (FOE_AND_FLOOR_MOVES.has(moveName)) return true;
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
 * puts a state on the user) and for the Bide wait (Bide, Revenge,
 * Avalanche). Extra Striker and the weather double-strike repeat only a
 * cast that does.
 */
export function strikesOnCast(moveName: string): boolean {
    if (DEFENSIVE_STATUS_MOVES[moveName] || isStoringMove(moveName)) return false;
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
