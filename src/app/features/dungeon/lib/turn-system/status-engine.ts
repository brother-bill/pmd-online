import type { DamageSource } from './defeat-report';
import type { TypeName } from '@pkmn/data';
import { heldBonuses } from './held-item-gate';
import { gameplayRng } from '../../../../shared/lib/util/rng';
import { REACTIVE_STATE_RULES } from '../../../../shared/lib/pokemon-data/move-rules/counter';
import { getMoveMechanics } from '../../../../shared/lib/pokemon-data';
import { BALANCE } from '../../../../shared/config/balance.config';
import { isAdjacent } from '../../../../shared/lib/grid/grid-util';
import {
    abilityBlocksStatus,
    abilityPoisonsAnyType,
    abilityCountsAsAsleep,
    abilityBoostsSpeedOnCringe,
    abilityCuresInWeather,
    abilityEndTurnCureChance,
    abilityNamed,
    abilityAfflictedSpeed,
    abilityHighestStatSpeed,
    abilityStatusBleed,
    abilityStatusDuration,
    abilityBypassesScreens,
    abilityTeamCurer,
    abilityTeamVeilAgainstStatus,
    hasAbilityMechanic,
} from './ability-engine';
import { MAJOR_STATUSES_AND_DROWSY } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { iqBlocksStatus, iqStatusDurationBonus } from './iq-skills';
import { exclusivePiercesScreens, exclusiveWeatherSpeeds } from '../exclusive/exclusive-mechanics';
import { isOppositeGender } from './gender';
import type { ApplyStatusOptions, DungeonEntity, EntityStatus } from './entity-types';
import { screenScalar } from './landed-damage';
import type { StatusType } from '../../../../shared/types/status';
import { traversalOf, type TerrainTraversal } from './terrain-traversal';
import type { GridPosition } from '../../../../shared/types/grid';
import { berryGuardBlocks, isBerryGuard, type BerryGuard } from '../../../../shared/lib/berry-guards/berry-guards';
import {
    holdTravelSpeed,
    raiseTravelSpeedBase,
    tickTravelSpeedChanges,
    travelSpeedRestoredKey,
} from './travel-speed';
import { logLine, type AddMessage, type LogEntityRef, type LogLine } from '../../../../shared/lib/log-line/log-line';
import {
    GUARD_HOLDING_STATES,
    guardHolds,
    type GuardedAttack,
} from '../../../../shared/lib/pokemon-data/move-rules/protection';
import { who } from './log-ref';
import { activeTerrain, isAloft } from './floor-conditions';
import { heldAbilities } from './held-abilities';
import { hasLiveType, liveTypes, typeStateChangesNothing, typeStatesReplacedBy } from './live-types';
import type { FloorConditionType } from './floor-condition-type';

/**
 * One `applyMsg`/`expireMsg` row: the status's own line, named by key.
 * Every entry in STATUS_META goes through here rather than spelling a
 * sentence, which is what keeps the table translatable (doc 30 §1.7).
 */
const msg = (key: string) => (name: LogName): LogLine => logLine(key, { name });

/** A status line's subject: a side-tagged ref (doc 69 §5.1), or a bare name. */
type LogName = string | LogEntityRef;

/**
 * A status's NAME as a nested log param (`dungeon.status.name.*`, the HUD
 * chip's family), so a sentence or a report that names a status translates it
 * at render time. `STATUS_META[type].label` stays the English word for the
 * wiki (data-known).
 */
export function statusNameLine(type: StatusType): LogLine {
    return { key: `dungeon.status.name.${type}` };
}

/** Shared refusal for status gates, including move-only gates in the resolver. */
export function statusUnaffectedMessage(entity: DungeonEntity): LogLine {
    return logLine('story.dungeon.status.unaffected', { name: who(entity) });
}

/**
 * The two questions the G4b sourced states ask of the board during a tick
 * (doc 30 §1.1). A narrow slice of TurnEngineContext on purpose: it is the
 * whole dependency, so the engine satisfies it by passing `this` and a spec
 * satisfies it with an object literal.
 */
export interface StatusTickEnv {
    recordFatalDamage?(target: DungeonEntity, hit: DamageSource): void;
    getEntitiesById(id: string): DungeonEntity | undefined;
    /** Room id for a tile, 0xFF for a hallway (same contract as the engine). */
    getRoomIndex?(pos: GridPosition): number;
    /**
     * Per-body multiplier on this tick's damage; absent or `1` is parity.
     * The board decides who is scaled, not this file — today's one caller is
     * `BALANCE.allyStatusTickScale`, the knob that lets the owner soften a
     * party member's DoT without touching the tables (doc 30 §1.1).
     *
     * It is asked here rather than applied to the returned total so that the
     * log line, the HP the caller subtracts, and the HP a Leech Seed hands
     * its seeder are all the same scaled number.
     */
    tickDamageScale?(entity: DungeonEntity): number;
    /**
     * The floor's sky, for Hydration. Optional like the rest: without it the
     * ability simply doesn't fire, which is the same "hold, don't guess"
     * behaviour the sourced states already have when `env` is absent.
     */
    getWeather?(): string | null;
    /**
     * Everyone standing on the floor (`TurnEngineContext.getFloorBodies`),
     * for Healer: a teammate near the ticking body may cure it. Without it
     * Healer never fires, as Hydration never does without `getWeather`.
     */
    getFloorBodies?(): readonly DungeonEntity[];
}

/**
 * A scaled tick beat, in whole HP. Parity short-circuits to the exact table
 * value so the determinism goldens see byte-identical arithmetic; a scale of
 * 0 is a real off switch, and anything between rounds to the nearest HP.
 */
/** A bleed's beat under an ability's scalar: whole HP, at least 1 unless zeroed. */
function bledDamage(damage: number, scalar: number): number {
    if (scalar === 1) return damage;
    if (scalar <= 0) return 0;
    return Math.max(1, Math.floor(damage * scalar));
}

function scaleTickDamage(damage: number, scale: number): number {
    if (scale === 1 || damage <= 0) return damage;
    if (scale <= 0) return 0;
    return Math.max(0, Math.round(damage * scale));
}

/**
 * A beat sized off the body's own max HP: `max(minimum, floor(maxHp *
 * fraction))`, before the tick scale (`scaleTickDamage`) is applied.
 */
function maxHpBeat(maxHp: number, fraction: number, minimum: number): number {
    return Math.max(minimum, Math.floor(maxHp * fraction));
}

/**
 * One Curse beat on `entity`, unscaled: EoS's quarter of max HP (at least
 * `curseMinDamage`), and on a boss no more than `curseBossMaxHpFraction` of
 * its own (BALANCE's Curse knobs say where each number comes from).
 */
export function curseBeatDamage(entity: DungeonEntity): number {
    const { maxHp } = entity.stats;
    const beat = maxHpBeat(maxHp, BALANCE.curseMaxHpFraction, BALANCE.curseMinDamage);
    if (!entity.isBoss) return beat;
    return Math.min(beat, maxHpBeat(maxHp, BALANCE.curseBossMaxHpFraction, BALANCE.curseMinDamage));
}

/** One Bind / Wrap squeeze on `entity`, unscaled: a share of its max HP, at least `bindMinDamage`. */
export function bindBeatDamage(entity: DungeonEntity): number {
    return maxHpBeat(entity.stats.maxHp, BALANCE.bindMaxHpFraction, BALANCE.bindMinDamage);
}

/** Hallway marker shared with the dungeon data manager's room indices. */
const HALLWAY_ROOM = 0xff;

/**
 * Is the seeder close enough to keep draining? EoS's rule is "adjacent or in
 * the same room", and the two halves cover each other: the room test is what
 * makes a seed a room-wide threat, and the adjacency test is what keeps it
 * working in a corridor, where every tile is the same 0xFF "hallway" and a
 * room comparison would say yes to the whole floor.
 */
function withinDrainRange(
    seeded: DungeonEntity,
    seeder: DungeonEntity,
    env: StatusTickEnv,
): boolean {
    if (isAdjacent(seeded.position, seeder.position)) return true;
    const room = env.getRoomIndex?.(seeded.position);
    if (room === undefined || room === HALLWAY_ROOM) return false;
    return env.getRoomIndex?.(seeder.position) === room;
}

interface StatusMeta {
    /** Display label for messages and HUD chips. */
    label: string;
    /**
     * Emoji for the message log and the AT name — NOT the sprite indicator
     * any more (that is `icon`, drawn from `icon/` since A2). It stays
     * because a log line and a screen-reader label still want one character.
     */
    glyph: string;
    /**
     * `icon/` sheet key for the badge above the sprite and the HUD chip
     * (design doc 30 §3.1). Every family in that table is animated, one row,
     * square frames — `status-badge-icons.spec.ts` holds each of these keys
     * against the shipped manifest, so a typo here is a red test, not a
     * silently missing badge.
     *
     * Where doc 30 §3.1 names the family, this follows it: Sleep/Burn/
     * Freeze/Confuse/Yawn are their own sheets, and poison/bad poison are
     * `Skull_Green`/`Skull_Purple`. The rest are picks, because the dump has
     * no art for them: paralysis has no sheet at all (`Cycle_Yellow` is the
     * nearest thing to an electric jitter), cringe and immobilized are X's
     * over a spent turn, and petrified takes `Shield_Tan` for the stone
     * shell — which leaves Shield_Blue/Green/Yellow/Pink free for the
     * Protect/Reflect/Light Screen/Safeguard states G4a will add.
     */
    icon: string;
    /**
     * A `beam/manifest.json` beam played straight down onto the victim as
     * the status LANDS (doc 30 §3.3, ticket A5). Only paralysis has one so
     * far — `Lightning_RSE`, the GBA-style bolt, which is the one beam in
     * the dump that reads as a status rather than as a cast: no Head, no
     * Tail, a 32² Body and nothing else. The badge above the sprite
     * (`icon`) says the status is ON; this says it just arrived.
     *
     * Read through `statusBeamKey()` by the callers that actually apply a
     * status, NOT emitted from `apply()` — this file is deliberately free of
     * `EventBus`, which drags the real Phaser bundle in and cannot boot
     * under jsdom. Every spec that so much as touches an entity's stats
     * imports this module transitively, so an import here is a hundred red
     * spec files, not a design preference.
     */
    beam?: string;
    /** Major statuses are mutually exclusive (PMD rule); volatiles stack. */
    major: boolean;
    /**
     * A state the holder put on ITSELF (the G4a defensive half). Everything
     * that asks "is this Pokémon statused?" — the enemy AI's status-move
     * heuristic, any future debuff read — means the afflictions, so it asks
     * `hasAfflictingStatus` rather than `statuses.length`.
     */
    beneficial?: boolean;
    /**
     * What the holder's own move cost it, or did to it on purpose, with no
     * harm in it to be cured of (Double Shock's spent Electric, Roost's
     * folded wings: doc 98). Not an affliction (`isAffliction`): no cure
     * takes it off, no Natural Cure or Self-Curer shortens it, and Guts and
     * Hex do not read it. Not `beneficial` either, which calls it a guard.
     */
    ownPrice?: boolean;
    /**
     * The `icon/` sheet family A2 draws above the afflicted sprite (doc 30
     * §3.1). The FAMILY key only — no `.Suffix` — because the manifest names
     * a sheet `Skull_Dark.None` and picking the suffix is the sheet loader's
     * job, not this table's. Absent means "A2 hasn't chosen art for this one
     * yet"; the emoji `glyph` is the fallback either way, and is what the
     * HUD chip and the floating text still use today.
     *
     * Colours inside a family are interchangeable (`Fist_<Color>` ships 8):
     * these are the ones doc 30 §1.1 named, and swapping one is a one-line
     * edit here, not a hunt through the renderer.
     */
    
    /** [min, max] turns rolled on application; null = until cured / floor end. */
    duration: [number, number] | null;
    /**
     * The state also ends as its holder's own next turn starts (`canAct`),
     * with its `expireMsg`, whether or not that turn is then taken: Shell
     * Trap's trap, which holds "that turn" only (doc 83 §3.15), and Glaive
     * Rush's Wide Open, which lasts "until the user's next turn" (§3.11).
     * `duration` is then only the bound for a holder that never gets one.
     */
    endsAtOwnTurn?: boolean;
    /** Types that can never receive this status. */
    immuneTypes: TypeName[];
    /**
     * Bosses never receive this status at all (doc 03 §1: "no petrify"),
     * unless the boss's own data admits it (`bossAdmits`).
     */
    bossBlocked?: boolean;
    /** Hard turn cap on bosses, applied after the halved-duration rule. */
    bossMaxTurns?: number;
    /**
     * A boss that does receive this status takes its whole length: the
     * halving and `bossMaxTurns` are skipped. For a countdown whose END is
     * the harm (Perish Song), where a shorter count would hurt the boss
     * sooner instead of sparing it.
     */
    bossFullDuration?: boolean;
    /**
     * Accuracy stages this state takes off (negative) the HOLDER's own
     * attacks, on the PMD 0–20 scale — the same units as a Sand Attack's
     * stage drop and Compound Eyes' bonus, and added at the same place:
     * `CombatResolver.checkAccuracy`, never written into `statStages`, so
     * the penalty ends with the state rather than outliving it the way a
     * stored stage would. Read through `statusAccuracyStages`.
     */
    accuracyStages?: number;
    /**
     * The line printed as it lands. `data` is the state's own payload — the
     * second argument exists for Disable, the one state whose message is
     * meaningless without naming the move it just shut ("had a move sealed!"
     * tells the player nothing they can act on). Every other row ignores it.
     */
    applyMsg: (name: LogName, data?: EntityStatus['data']) => LogLine;
    /** `null` for the states that vanish without a line (cringe, recharging). */
    expireMsg: (name: LogName) => LogLine | null;
}

/**
 * One cure berry's guard. `beneficial`, so no cure, Wonder Tile or Natural
 * Cure takes it off, and a boss that was thrown one keeps the whole count.
 */
function berryGuard(type: BerryGuard, label: string, glyph: string, icon: string): StatusMeta {
    return {
        label,
        glyph,
        icon,
        major: false,
        beneficial: true,
        duration: [BALANCE.berryGuardTurns, BALANCE.berryGuardTurns],
        immuneTypes: [],
        bossFullDuration: true,
        applyMsg: msg(`dungeon.log.status.${type}.applied`),
        expireMsg: msg(`dungeon.log.status.${type}.expired`),
    };
}

export const STATUS_META: Record<StatusType, StatusMeta> = {
    sleep: {
        label: 'Sleep',
        glyph: '💤',
        icon: 'Sleep.None',
        major: true,
        // Explorers of Sky's 3 to 6 (Bulbapedia, "Sleep (status condition)").
        duration: [3, 6],
        immuneTypes: [],
        bossMaxTurns: 1,
        applyMsg: msg('dungeon.log.status.sleep.applied'),
        expireMsg: msg('dungeon.log.status.sleep.expired'),
    },
    poison: {
        label: 'Poison',
        glyph: '🟣',
        icon: 'Skull_Green.None',
        major: true,
        duration: null,
        immuneTypes: ['Poison', 'Steel'],
        applyMsg: msg('dungeon.log.status.poison.applied'),
        expireMsg: msg('dungeon.log.status.poison.expired'),
    },
    badPoison: {
        label: 'Bad Poison',
        glyph: '☠️',
        icon: 'Skull_Purple.None',
        major: true,
        duration: null,
        immuneTypes: ['Poison', 'Steel'],
        applyMsg: msg('dungeon.log.status.badPoison.applied'),
        expireMsg: msg('dungeon.log.status.badPoison.expired'),
    },
    burn: {
        label: 'Burn',
        glyph: '🔥',
        icon: 'Burn.None',
        major: true,
        duration: null,
        immuneTypes: ['Fire'],
        applyMsg: msg('dungeon.log.status.burn.applied'),
        expireMsg: msg('dungeon.log.status.burn.expired'),
    },
    paralysis: {
        label: 'Paralysis',
        glyph: '⚡',
        icon: 'Cycle_Yellow.None',
        beam: 'Lightning_RSE',
        major: true,
        // Not EoS's 2 to 3 turns, on purpose. EoS's paralysis is a flat
        // lock (no attacking for 2-3 turns, Bulbapedia's Paralysis page);
        // this game's is mainline's coin flip per turn
        // (`paralysisSkipChance`, never two skips running), and 4 to 7 turns
        // of it costs about as many turns as EoS's lock does.
        duration: [4, 7],
        immuneTypes: ['Electric'],
        applyMsg: msg('dungeon.log.status.paralysis.applied'),
        expireMsg: msg('dungeon.log.status.paralysis.expired'),
    },
    freeze: {
        label: 'Freeze',
        glyph: '❄️',
        icon: 'Freeze.None',
        major: true,
        // Explorers of Sky thaws a frozen Pokémon after 1 to 3 turns
        // (Bulbapedia, "Freeze (status condition)", the Mystery Dungeon
        // section, read 2026-12-05). This was 3 to 5, Rescue Team's 4-5.
        duration: [1, 3],
        immuneTypes: ['Ice'],
        bossMaxTurns: 1,
        applyMsg: msg('dungeon.log.status.freeze.applied'),
        expireMsg: msg('dungeon.log.status.freeze.expired'),
    },
    confusion: {
        label: 'Confusion',
        glyph: '💫',
        icon: 'Confuse.None',
        major: false,
        // Explorers of Sky: 7 to 12 turns (Bulbapedia, "Confusion (status
        // condition)", the Mystery Dungeon section; pmdsky-debug's
        // CONFUSED_TURN_RANGE is the same span counted from 6). This was
        // mainline's 4 to 7.
        duration: [7, 12],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.confusion.applied'),
        expireMsg: msg('dungeon.log.status.confusion.expired'),
    },
    yawn: {
        label: 'Yawn',
        glyph: '🥱',
        icon: 'Yawn.None',
        major: false,
        // Explorers of Sky: asleep 3 turns after the yawn (Bulbapedia's Sleep page).
        duration: [3, 3],
        immuneTypes: [],
        bossMaxTurns: 2,
        applyMsg: msg('dungeon.log.status.yawn.applied'),
        expireMsg: msg('dungeon.log.status.yawn.expired'),
    },
    cringe: {
        label: 'Cringe',
        glyph: '😖',
        icon: 'X_Gray.None',
        major: false,
        duration: [1, 1],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.cringe.applied'),
        expireMsg: () => null,
    },
    recharging: {
        label: 'Recharging',
        glyph: '😮‍💨',
        icon: 'Cycle_White.None',
        major: false,
        duration: [1, 1],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.recharging.applied'),
        expireMsg: () => null,
    },
    petrified: {
        label: 'Petrified',
        glyph: '🗿',
        icon: 'Shield_Tan.None',
        major: true,
        duration: [10, 10],
        immuneTypes: [],
        bossBlocked: true,
        applyMsg: msg('dungeon.log.status.petrified.applied'),
        expireMsg: msg('dungeon.log.status.petrified.expired'),
    },
    immobilized: {
        label: 'Immobilized',
        glyph: '🕸️',
        icon: 'X_Green.None',
        major: false,
        duration: [2, 4],
        immuneTypes: [],
        bossBlocked: true,
        applyMsg: msg('dungeon.log.status.immobilized.applied'),
        expireMsg: msg('dungeon.log.status.immobilized.expired'),
    },
    // Wrap's two halves (EoS's `TryInflictWrappedStatus`), laid together and
    // ended together (`StatusEngine.layWrap`). A move's own turns
    // (`EOS_WRAP_TURNS`) replace these; they are the length on a copy that
    // hears the state by name alone (co-op).
    wrapped: {
        label: 'Wrapped',
        glyph: '🪢',
        // A squeeze, in the family of the states that bleed.
        icon: 'Skull_Brown.None',
        major: false,
        duration: [2, 4],
        immuneTypes: [],
        bossBlocked: true,
        applyMsg: msg('dungeon.log.status.wrapped.applied'),
        expireMsg: msg('dungeon.log.status.wrapped.expired'),
    },
    wrapping: {
        label: 'Wrapping',
        glyph: '🪢',
        // The other end of the same hold: the same brown.
        icon: 'Sword_Brown.None',
        major: false,
        // The price of its own move, so no cure takes it off and nothing
        // reads it as an affliction. A boss pays it in full: its target is
        // held for as long.
        ownPrice: true,
        duration: [2, 4],
        immuneTypes: [],
        bossFullDuration: true,
        applyMsg: msg('dungeon.log.status.wrapping.applied'),
        expireMsg: () => null,
    },

    // ─── The defensive half (doc 30 §1.1, G4a) ───
    // Self-applied, never "an affliction": beneficial rows are excluded from
    // hasAfflictingStatus, and the boss caps below exist so a guardian that
    // carries one of these can't stand behind it indefinitely.
    protect: {
        label: 'Protect',
        glyph: '🛡️',
        icon: 'Shield_Green.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.protectTurns.min, BALANCE.protectTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.protectBossMaxTurns,
        applyMsg: msg('dungeon.log.status.protect.applied'),
        expireMsg: msg('dungeon.log.status.protect.expired'),
    },
    reflect: {
        label: 'Reflect',
        glyph: '🔷',
        icon: 'Shield_Blue.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.screenTurns, BALANCE.screenTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.reflect.applied'),
        expireMsg: msg('dungeon.log.status.reflect.expired'),
    },
    lightScreen: {
        label: 'Light Screen',
        glyph: '🔶',
        icon: 'Shield_Purple.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.screenTurns, BALANCE.screenTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.lightScreen.applied'),
        expireMsg: msg('dungeon.log.status.lightScreen.expired'),
    },
    safeguard: {
        label: 'Safeguard',
        glyph: '🔰',
        icon: 'Sword_Shield_White.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.safeguardTurns, BALANCE.safeguardTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.safeguard.applied'),
        expireMsg: msg('dungeon.log.status.safeguard.expired'),
    },
    mist: {
        label: 'Mist',
        glyph: '🌫️',
        icon: 'Shield_White.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.mistTurns, BALANCE.mistTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.mist.applied'),
        expireMsg: msg('dungeon.log.status.mist.expired'),
    },

    // ─── The utility half (doc 30 §1.1, G4b) ───
    // Afflictions that remember WHO laid them (or WHAT they locked) in
    // `EntityStatus.data`. Each one is capped on bosses for the same reason
    // the defensive half is: a guardian that can be Taunted into silence or
    // Encored into one move for the whole fight is not a fight.
    leechSeed: {
        label: 'Leech Seed',
        glyph: '🌱',
        icon: 'Cycle_Green.None',
        major: false,
        // Until the floor ends or the seeder does — EoS's seed does not tick
        // itself away, it is removed by leaving. `tick` handles both exits.
        duration: null,
        immuneTypes: ['Grass'],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.leechSeed.applied'),
        expireMsg: msg('dungeon.log.status.leechSeed.expired'),
    },
    curse: {
        label: 'Curse',
        glyph: '👻',
        icon: 'Skull_DarkBlue.None',
        major: false,
        duration: [BALANCE.curseTurns.min, BALANCE.curseTurns.max],
        immuneTypes: [],
        // One beat at most, and none when the halved length is shorter than
        // the cadence (`curseBossMaxHpFraction` sizes that beat).
        bossMaxTurns: BALANCE.curseEveryTurns,
        applyMsg: msg('dungeon.log.status.curse.applied'),
        expireMsg: msg('dungeon.log.status.curse.expired'),
    },
    taunt: {
        label: 'Taunt',
        glyph: '👊',
        icon: 'Fist_Red.None',
        major: false,
        duration: [BALANCE.tauntTurns, BALANCE.tauntTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.taunt.applied'),
        expireMsg: msg('dungeon.log.status.taunt.expired'),
    },
    encore: {
        label: 'Encore',
        glyph: '❌',
        icon: 'X_Red.None',
        major: false,
        duration: [BALANCE.encoreTurns, BALANCE.encoreTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.encore.applied'),
        expireMsg: msg('dungeon.log.status.encore.expired'),
    },
    infatuation: {
        label: 'Infatuation',
        glyph: '💕',
        icon: 'Question_Pink.None',
        major: false,
        duration: [BALANCE.infatuationTurns.min, BALANCE.infatuationTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.infatuation.applied'),
        expireMsg: msg('dungeon.log.status.infatuation.expired'),
    },

    // ─── The dex-described four (doc 30 §1.1, G4c) ───
    // Their volatiles were already in the dex; what was missing was a state
    // for `mapDexStatus` to name, which is the only reason `move-support.ts`
    // had to hide their moves. Each duration below is EoS's own rule, quoted
    // in the balance knob that carries it.
    ingrain: {
        label: 'Ingrain',
        glyph: '🌿',
        icon: 'Shield_Brown.None',
        major: false,
        // Self-cast, like the G4a guards: the AI's "already statused?" read
        // must not count a foe that rooted itself as an afflicted one, and a
        // Wonder Tile must not strip a regen the holder chose to pay for.
        beneficial: true,
        duration: [BALANCE.ingrainTurns, BALANCE.ingrainTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.ingrain.applied'),
        expireMsg: msg('dungeon.log.status.ingrain.expired'),
    },
    perishSong: {
        label: 'Perish Song',
        glyph: '🎶',
        icon: 'Skull_White.None',
        // Not major: EoS's song lands on a sleeping, burned, seeded floor
        // all the same — there is nothing for it to be exclusive WITH.
        major: false,
        duration: [BALANCE.perishSongTurns, BALANCE.perishSongTurns],
        immuneTypes: [],
        // Bosses resist it (owner 2026-12-07): the boss block, with the one
        // opt-in a boss's own data can give (`BossDef.hearsPerishSong`, read
        // by `bossAdmits`). A boss it does reach counts down from the full
        // three: the boss halving would make the song FAINT it sooner, the
        // opposite of what the halving is for.
        bossBlocked: true,
        bossFullDuration: true,
        applyMsg: msg('dungeon.log.status.perishSong.applied'),
        // The expiry message is the faint itself (see `tick`), so there is
        // nothing to say here — an "it wore off!" would be a lie. `null` is
        // how this table spells "no line", the same as cringe and recharging.
        expireMsg: () => null,
    },
    torment: {
        label: 'Torment',
        glyph: '🚫',
        icon: 'X_Purple.None',
        major: false,
        // EoS: "the effect persists as long as the target remains on the
        // floor" — untimed by rule. That also puts it on the Wonder Tile's
        // "needs an item" side, with the poisons and the seed.
        duration: null,
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.torment.applied'),
        expireMsg: msg('dungeon.log.status.torment.expired'),
    },
    disable: {
        label: 'Disable',
        glyph: '🔒',
        icon: 'X_Brown.None',
        major: false,
        duration: [BALANCE.disableTurns, BALANCE.disableTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: (n, data) =>
            data?.moveName
                ? logLine('dungeon.log.status.disable.applied', { name: n, move: data.moveName })
                : logLine('dungeon.log.status.disable.applied-unnamed', { name: n }),
        expireMsg: msg('dungeon.log.status.disable.expired'),
    },

    // ─── The exotic eight (doc 30 §1.1, G4d) ───
    // The half of doc 30's "not in StatusType" list this ticket built. Unlike
    // G4c these had no dex volatile waiting to be whitelisted, so each row
    // below names a producer as well as a state — and the four whose producer
    // is an item or an ability say so, because "which move casts this" has no
    // answer for them and a reader will look for one.
    napping: {
        label: 'Napping',
        glyph: '😴',
        icon: 'Cycle_DarkBlue.None',
        // Major, and it supersedes nothing: Rest is cast on a healthy-enough
        // body by choice, so the one-major rule refusing it on a burned
        // Pokémon is the same "cure that first" the rest of the table has.
        major: true,
        duration: [BALANCE.nappingTurns, BALANCE.nappingTurns],
        immuneTypes: [],
        // A boss that naps heals to full — capped hard for the same reason
        // sleep is, and for one more: the nap's payout does not scale down.
        bossMaxTurns: 1,
        applyMsg: msg('dungeon.log.status.napping.applied'),
        // The waking line IS the reward (see `wakeFromNap`), so there is
        // nothing generic to say here.
        expireMsg: () => null,
    },
    nightmare: {
        label: 'Nightmare',
        glyph: '🌑',
        icon: 'Skull_Blue.None',
        // Major: it is a sleep, and the shipped description agrees —
        // "incapable of action". `apply` lets it REPLACE an ordinary sleep
        // rather than bouncing off it, which is the one exception to the
        // one-major rule in this table and the reason Bad Dreams can work.
        major: true,
        duration: [BALANCE.nightmareTurns, BALANCE.nightmareTurns],
        immuneTypes: [],
        bossMaxTurns: 1,
        applyMsg: msg('dungeon.log.status.nightmare.applied'),
        expireMsg: msg('dungeon.log.status.nightmare.expired'),
    },
    blinker: {
        label: 'Blinker',
        glyph: '🙈',
        icon: 'Question_Blue.None',
        major: false,
        duration: [BALANCE.blinkerTurns, BALANCE.blinkerTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.blinker.applied'),
        expireMsg: msg('dungeon.log.status.blinker.expired'),
    },
    terrified: {
        label: 'Terrified',
        glyph: '😱',
        icon: 'Exclaim_Red.None',
        major: false,
        duration: [BALANCE.terrifiedTurns, BALANCE.terrifiedTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.terrified.applied'),
        expireMsg: msg('dungeon.log.status.terrified.expired'),
    },
    muzzled: {
        label: 'Muzzled',
        glyph: '🤐',
        icon: 'Question_Green.None',
        major: false,
        duration: [BALANCE.muzzledTurns, BALANCE.muzzledTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.muzzled.applied'),
        expireMsg: msg('dungeon.log.status.muzzled.expired'),
    },
    exposed: {
        label: 'Exposed',
        glyph: '👁️',
        icon: 'Exclaim_Yellow.None',
        major: false,
        // Untimed by EoS's rule, like Torment: being SEEN is not something
        // that wears off — the Ghost leaves the floor or it stays exposed.
        // That also puts it on the Wonder Tile's "needs an item" side, which
        // is the right side: a tile that un-saw you would be a strange tile.
        duration: null,
        // Only a Ghost has anything to lose, and `apply` refuses everyone
        // else outright rather than laying an inert badge on a Machop.
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.exposed.applied'),
        expireMsg: msg('dungeon.log.status.exposed.expired'),
    },
    invisible: {
        label: 'Invisible',
        glyph: '🫥',
        icon: 'Cycle_Blue.None',
        major: false,
        // The team's own orb, like Protect's — never an affliction, so the
        // AI's "is it already statused" read and a Wonder Tile both leave it.
        beneficial: true,
        duration: [BALANCE.invisibleTurns, BALANCE.invisibleTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.invisible.applied'),
        expireMsg: msg('dungeon.log.status.invisible.expired'),
    },
    magnetRise: {
        label: 'Magnet Rise',
        glyph: '🧲',
        icon: 'Shield_Yellow.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.magnetRiseTurns, BALANCE.magnetRiseTurns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.magnetRise.applied'),
        expireMsg: msg('dungeon.log.status.magnetRise.expired'),
    },

    // ─── The three G4d's audit named (doc 30 §1.1) ───
    // Each has a move for a producer and a shipped description for a spec.
    // Their durations live here, in the table, rather than in BALANCE: they
    // are the per-status rule the way sleep's [3, 6] is, and none of them
    // has a second number (a damage, a cadence) that would want a knob.
    // Boss caps are the exotic eight's, for the eight's reason.
    whiffer: {
        label: 'Whiffer',
        glyph: '💨',
        // No sheet in the icon set means "whiffed"; a pale sword — the
        // attack itself, drained of colour — is the pick. One line to swap.
        icon: 'Sword_White.None',
        major: false,
        duration: [10, 10],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        // The floor of the 0–20 scale from neutral: x0.25 on every roll the
        // holder makes. "Fails to deliver ALMOST all of its moves" is the
        // shipped description, and a quarter is as far as the stage table
        // goes — a sure-hit move stays sure, as it does under Sand Attack.
        accuracyStages: -10,
        applyMsg: msg('dungeon.log.status.whiffer.applied'),
        expireMsg: msg('dungeon.log.status.whiffer.expired'),
    },
    sleepless: {
        label: 'Sleepless',
        glyph: '👀',
        icon: 'Exclaim_DarkBlue.None',
        // Not major: a burned Pokémon can still be kept awake, and Uproar
        // lays it on a whole room of teammates who may be carrying anything.
        major: false,
        // Not `beneficial` either, although Uproar is cast on your own side:
        // Worry Seed is its other producer, and on a foe it is the thing
        // standing between that foe and its Rest. A Wonder Tile or a Natural
        // Cure lifting it is the same "status problem" reading either way.
        duration: [10, 10],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.sleepless.applied'),
        expireMsg: msg('dungeon.log.status.sleepless.expired'),
    },
    embargo: {
        label: 'Embargo',
        glyph: '⛔',
        icon: 'Question_Red.None',
        major: false,
        duration: [10, 10],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.embargo.applied'),
        expireMsg: msg('dungeon.log.status.embargo.expired'),
    },

    // ─── The reactive three (EoS, movelist.txt's status glossary) ───
    // Counter, Mirror Coat and Metal Burst are not payback MOVES in EoS but
    // states the user wears for EoS's 7 to 12 turns (Metal Burst 8 to 11,
    // `REACTIVE_STATE_RULES` in `move-rules/counter.ts`), and while it
    // lasts, a hit the holder survives goes back at whoever dealt it
    // (`CombatResolver.reflectDamage`). Self-cast, so beneficial —
    // a Wonder Tile must not strip a guard the holder paid a turn for.
    counter: {
        label: 'Counter',
        glyph: '🥊',
        icon: 'Sword_Shield_Red.None',
        major: false,
        beneficial: true,
        duration: [...REACTIVE_STATE_RULES.counter.turns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.counter.applied'),
        expireMsg: msg('dungeon.log.status.counter.expired'),
    },
    mirrorCoat: {
        label: 'Mirror Coat',
        glyph: '🪞',
        icon: 'Sword_Shield_Pink.None',
        major: false,
        beneficial: true,
        duration: [...REACTIVE_STATE_RULES.mirrorCoat.turns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.mirrorCoat.applied'),
        expireMsg: msg('dungeon.log.status.mirrorCoat.expired'),
    },
    metalBurst: {
        label: 'Metal Burst',
        glyph: '💥',
        icon: 'Sword_Shield_LightBlue.None',
        major: false,
        beneficial: true,
        duration: [...REACTIVE_STATE_RULES.metalBurst.turns],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.metalBurst.applied'),
        expireMsg: msg('dungeon.log.status.metalBurst.expired'),
    },
    // Shell Trap (doc 83 §3.15): the fourth reactive state, laid until the
    // holder's next turn. A physical hit from a foe next to it springs it
    // (`CombatResolver.reflectDamage`), and the holder answers with Shell
    // Trap itself, once (`TurnEngine.answerTraps`). Beneficial for the
    // same reason as the three above.
    shellTrap: {
        label: 'Shell Trap',
        glyph: '🐢',
        icon: 'Sword_Shield_Tan.None',
        major: false,
        beneficial: true,
        duration: [...REACTIVE_STATE_RULES.shellTrap.turns],
        endsAtOwnTurn: true,
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.shellTrap.applied'),
        expireMsg: msg('dungeon.log.status.shellTrap.expired'),
    },

    // ─── The self and team states (dungeon moves 1/2) ───
    // Each is the EoS status its move gives, cast on the user or its team,
    // so every one is beneficial: a Wonder Tile, Hydration and Natural Cure
    // leave them standing, and the AI's "is it statused" read ignores them.
    // Durations are EoS's (BALANCE), and the boss cap is the defensive
    // half's, for the defensive half's reason.
    enduring: {
        label: 'Enduring',
        glyph: '🧱',
        icon: 'Shield_Red.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.enduringTurns.min, BALANCE.enduringTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.enduring.applied'),
        expireMsg: msg('dungeon.log.status.enduring.expired'),
    },
    focusEnergy: {
        label: 'Focus Energy',
        glyph: '🎯',
        icon: 'Fist_Yellow.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.focusEnergyTurns.min, BALANCE.focusEnergyTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.focusEnergy.applied'),
        expireMsg: msg('dungeon.log.status.focusEnergy.expired'),
    },
    aquaRing: {
        label: 'Aqua Ring',
        glyph: '💧',
        icon: 'Cycle_Purple.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.aquaRingTurns.min, BALANCE.aquaRingTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.aquaRing.applied'),
        expireMsg: msg('dungeon.log.status.aquaRing.expired'),
    },
    wish: {
        label: 'Wish',
        glyph: '🌠',
        icon: 'Exclaim_White.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.wishTurns.min, BALANCE.wishTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.wish.applied'),
        expireMsg: msg('dungeon.log.status.wish.expired'),
    },
    setDamage: {
        label: 'Set Damage',
        glyph: '🔮',
        // A violet sword: the holder's attacks, fixed by a psychic sight.
        icon: 'Sword_Purple.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.setDamageTurns.min, BALANCE.setDamageTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.setDamage.applied'),
        expireMsg: msg('dungeon.log.status.setDamage.expired'),
    },
    sureShot: {
        label: 'Sure Shot',
        glyph: '🔭',
        icon: 'Question_Yellow.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.sureShotTurns.min, BALANCE.sureShotTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.sureShot.applied'),
        expireMsg: msg('dungeon.log.status.sureShot.expired'),
    },
    luckyChant: {
        label: 'Lucky Chant',
        glyph: '🍀',
        icon: 'Shield_Pink.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.luckyChantTurns.min, BALANCE.luckyChantTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.luckyChant.applied'),
        expireMsg: msg('dungeon.log.status.luckyChant.expired'),
    },
    followMe: {
        label: 'Decoy',
        glyph: '📣',
        icon: 'Exclaim_Pink.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.followMeTurns.min, BALANCE.followMeTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.followMe.applied'),
        expireMsg: msg('dungeon.log.status.followMe.expired'),
    },

    // ─── The foe-facing states (dungeon moves 2/2) ───
    // Each is the EoS status its move lays on an ENEMY, so every one is an
    // affliction: a Wonder Tile, a Heal Bell or Natural Cure takes it off.
    paused: {
        label: 'Paused',
        glyph: '⏸️',
        icon: 'Question_White.None',
        major: false,
        duration: [BALANCE.pausedTurns.min, BALANCE.pausedTurns.max],
        immuneTypes: [],
        // Sleep's cap: a guardian that cannot act for a dozen turns is a
        // boss fight won by one move.
        bossMaxTurns: 1,
        applyMsg: msg('dungeon.log.status.paused.applied'),
        expireMsg: msg('dungeon.log.status.paused.expired'),
    },
    healBlock: {
        label: 'Heal Block',
        glyph: '🚫',
        icon: 'Cycle_Pink.None',
        major: false,
        duration: [BALANCE.healBlockTurns.min, BALANCE.healBlockTurns.max],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.healBlock.applied'),
        expireMsg: msg('dungeon.log.status.healBlock.expired'),
    },
    gastroAcid: {
        label: 'Gastro Acid',
        glyph: '🧪',
        icon: 'Skull_Yellow.None',
        major: false,
        duration: [BALANCE.gastroAcidTurns.min, BALANCE.gastroAcidTurns.max],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.gastroAcid.applied'),
        expireMsg: msg('dungeon.log.status.gastroAcid.expired'),
    },
    destinyBond: {
        label: 'Destiny Bond',
        glyph: '🔗',
        icon: 'Skull_Red.None',
        major: false,
        duration: [BALANCE.destinyBondTurns, BALANCE.destinyBondTurns],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.destinyBond.applied'),
        expireMsg: msg('dungeon.log.status.destinyBond.expired'),
    },

    // ─── The team guards (doc 83 §3.14) ───
    // Laid on the user and its team in the room, each turning away one kind
    // of move (`guardHolds`). Protect's length and boss cap: they are its
    // siblings, narrower and wider.
    wideGuard: {
        label: 'Wide Guard',
        glyph: '🧱',
        icon: 'Shield_DarkBlue.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.protectTurns.min, BALANCE.protectTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.protectBossMaxTurns,
        applyMsg: msg('dungeon.log.status.wideGuard.applied'),
        expireMsg: msg('dungeon.log.status.wideGuard.expired'),
    },
    quickGuard: {
        label: 'Quick Guard',
        glyph: '⚡',
        icon: 'Sword_Shield_Orange.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.protectTurns.min, BALANCE.protectTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.protectBossMaxTurns,
        applyMsg: msg('dungeon.log.status.quickGuard.applied'),
        expireMsg: msg('dungeon.log.status.quickGuard.expired'),
    },
    craftyShield: {
        label: 'Crafty Shield',
        glyph: '✨',
        icon: 'Sword_Shield_Purple.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.protectTurns.min, BALANCE.protectTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.protectBossMaxTurns,
        applyMsg: msg('dungeon.log.status.craftyShield.applied'),
        expireMsg: msg('dungeon.log.status.craftyShield.expired'),
    },
    matBlock: {
        label: 'Mat Block',
        glyph: '🟫',
        icon: 'Sword_Shield_Brown.None',
        major: false,
        beneficial: true,
        duration: [BALANCE.protectTurns.min, BALANCE.protectTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.protectBossMaxTurns,
        applyMsg: msg('dungeon.log.status.matBlock.applied'),
        expireMsg: msg('dungeon.log.status.matBlock.expired'),
    },

    // ─── The lookalike seeds' two (doc 06 §3.12, #6643) ───
    // Each has one producer, its seed: eaten, or thrown at whoever it hits.
    dropeye: {
        label: 'Dropeye',
        glyph: '🌫️',
        // Blinker's sheet family in another blue: both are the eyes.
        icon: 'Question_DarkBlue.None',
        major: false,
        duration: [BALANCE.dropeyeTurns.min, BALANCE.dropeyeTurns.max],
        immuneTypes: [],
        bossMaxTurns: BALANCE.defensiveStatusBossMaxTurns,
        applyMsg: msg('dungeon.log.status.dropeye.applied'),
        expireMsg: msg('dungeon.log.status.dropeye.expired'),
    },
    slip: {
        label: 'Slip',
        glyph: '🌊',
        icon: 'Exclaim_Blue.None',
        major: false,
        // A way across water is no harm done, so the AI's "already statused"
        // read, a nap's payout and a Wonder Tile all leave it, as they leave
        // Magnet Rise.
        beneficial: true,
        // Explorers of Sky's 127 turns are its "infinite": until the floor
        // ends. Untimed also means it never runs out under a walker standing
        // on water, which would strand it there.
        duration: null,
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.slip.applied'),
        expireMsg: msg('dungeon.log.status.slip.expired'),
    },

    // ─── Charged (#6486, part 21) ───
    // The main series' Charge effect, laid by two abilities (Wind Power,
    // Electromorphosis) when a hit lands on their holder. Its next
    // Electric-type move deals `BALANCE.chargedPowerScalar` times the
    // damage, and using one spends it (`CombatResolver.strikes`).
    charged: {
        label: 'Charged',
        glyph: '⚡',
        // A power-up's sword, in an Electric yellow no other status wears.
        icon: 'Sword_Yellow.None',
        major: false,
        // Its own power stored up: no harm done, so a Heal Seed, a Wonder
        // Tile and the AI's "already statused" read all leave it.
        beneficial: true,
        // The main series keeps the charge until an Electric move uses it.
        // Here that is until the floor ends, as Slip's is.
        duration: null,
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.charged.applied'),
        expireMsg: msg('dungeon.log.status.charged.expired'),
    },

    // ─── Throat Chop (doc 83 §3.11, #7114) ───
    // Laid by a landed Throat Chop. Its holder cannot use a sound-based move
    // (`isSoundMove`), which `canEntityUseMove` refuses as Heal Block refuses
    // a heal move, so the menu grays the slot. An affliction: a Wonder Tile,
    // a Heal Seed or a team cure takes it off.
    throatChop: {
        label: 'Throat Chop',
        glyph: '🤐',
        // A chop, in the Dark type's blue.
        icon: 'Fist_DarkBlue.None',
        major: false,
        duration: [BALANCE.throatChopTurns, BALANCE.throatChopTurns],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.throatChop.applied'),
        expireMsg: msg('dungeon.log.status.throatChop.expired'),
    },

    // ─── Wide Open (doc 83 §3.11) ───
    // Glaive Rush's drawback, laid on its own user when the move lands
    // (`MoveMechanicFields.selfStatus`). Until the holder's next turn every
    // strike on it skips the accuracy roll (`strikeIsSureHit`) and deals
    // `BALANCE.wideOpenDamageScalar` times the damage (`wideOpenScalarFor`).
    wideOpen: {
        label: 'Wide Open',
        glyph: '🎯',
        // An alarm over the holder: open to every strike. A 16-px sheet no
        // other row wears (the Exposed_* sheets are 8 px, too small).
        icon: 'Exclaim_Purple.None',
        major: false,
        // A price the holder pays, not a boon it holds: an affliction, as a
        // recharge is. Timed, so a Wonder Tile, a Heal Seed or a team cure
        // takes it off, and Hex and Guts read it as any affliction.
        duration: [BALANCE.wideOpenTurns, BALANCE.wideOpenTurns],
        endsAtOwnTurn: true,
        // A boss keeps the whole bound: halved, it would end at the close of
        // the round that laid it, before the team's next move.
        bossFullDuration: true,
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.wideOpen.applied'),
        expireMsg: msg('dungeon.log.status.wideOpen.expired'),
    },

    // ─── Grounded (doc 83 §3.11) ───
    // Smack Down's and Thousand Arrows' top-level `smackdown` volatile, on
    // every landed hit. The holder is on the ground for `isGrounded` and the
    // damage calc (`defenderGrounded`): a Flying type takes Ground moves at
    // the chart's neutral, a Levitate holder takes them at all, and a Magnet
    // Rise comes down (`supersededBy`). Refused on a body that does not fly
    // or float (`statusRefused`). Where it may WALK does not change: a flier
    // over water or a chasm is never stranded there.
    grounded: {
        label: 'Grounded',
        glyph: '⬇️',
        // Knocked down: the brown (earth) arrow no other row wears.
        icon: 'Arrow_Down_Brown.None',
        major: false,
        // A foe's doing, so an affliction: timed, a Wonder Tile or a Heal
        // Seed takes it off, and Hex and Guts read it as any affliction.
        duration: [BALANCE.groundedTurns, BALANCE.groundedTurns],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.grounded.applied'),
        expireMsg: msg('dungeon.log.status.grounded.expired'),
    },

    // ─── Live type changes (doc 98) ───
    // What each does to its holder's types is `liveTypes`'s (live-types.ts),
    // which every type rule and the damage calc read. The first four are laid
    // on a target: afflictions, timed, one replacing another
    // (`typeStatesReplacedBy`). The main series holds them until a switch,
    // which a dungeon has no word for, so they last Gastro Acid's 6-8 turns.
    soaked: {
        label: 'Soaked',
        glyph: '💦',
        // The arrows no stat stage wears (`STAT_ARROW_COLOR`): dark blue here,
        // tan for Roosting.
        icon: 'Arrow_Down_DarkBlue.None',
        major: false,
        duration: [BALANCE.typeChangeTurns.min, BALANCE.typeChangeTurns.max],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.soaked.applied'),
        expireMsg: msg('dungeon.log.status.soaked.expired'),
    },
    magicPowdered: {
        label: 'Magic Powder',
        glyph: '✨',
        icon: 'Skull_Pink.None',
        major: false,
        duration: [BALANCE.typeChangeTurns.min, BALANCE.typeChangeTurns.max],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.magicPowdered.applied'),
        expireMsg: msg('dungeon.log.status.magicPowdered.expired'),
    },
    forestCursed: {
        label: "Forest's Curse",
        glyph: '🌿',
        icon: 'Exclaim_Green.None',
        major: false,
        duration: [BALANCE.typeChangeTurns.min, BALANCE.typeChangeTurns.max],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.forestCursed.applied'),
        expireMsg: msg('dungeon.log.status.forestCursed.expired'),
    },
    trickOrTreated: {
        label: 'Trick-or-Treat',
        glyph: '🎃',
        icon: 'Question_Purple.None',
        major: false,
        duration: [BALANCE.typeChangeTurns.min, BALANCE.typeChangeTurns.max],
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.trickOrTreated.applied'),
        expireMsg: msg('dungeon.log.status.trickOrTreated.expired'),
    },
    // Double Shock's price: Electric is gone until the floor ends, as the
    // main series keeps it gone until the user leaves the field.
    discharged: {
        label: 'Discharged',
        glyph: '🪫',
        icon: 'Cycle_Red.None',
        major: false,
        ownPrice: true,
        duration: null,
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.discharged.applied'),
        expireMsg: msg('dungeon.log.status.discharged.expired'),
    },
    // Roost: no Flying until the user's next turn, which `endsAtOwnTurn`
    // ends. The clock only bounds it for a holder that never gets one.
    roosting: {
        label: 'Roosting',
        glyph: '🪶',
        icon: 'Arrow_Down_Tan.None',
        major: false,
        ownPrice: true,
        duration: [BALANCE.roostingTurns, BALANCE.roostingTurns],
        endsAtOwnTurn: true,
        bossFullDuration: true,
        immuneTypes: [],
        applyMsg: msg('dungeon.log.status.roosting.applied'),
        expireMsg: msg('dungeon.log.status.roosting.expired'),
    },

    // ─── The cure berries' guards (doc 07 §6) ───
    // Laid by `StatusEngine.layBerryGuard`. Last in the table, so a badge row
    // with no room left drops a guard before a condition. Each wears a shield
    // in its condition's color; the shields ran out at four, so burn and Lum
    // take the two swords nothing else wears.
    poisonGuard: berryGuard('poisonGuard', 'Poison Guard', '🍑', 'Sword_Shield_Green.None'),
    paralysisGuard: berryGuard('paralysisGuard', 'Paralysis Guard', '🍒', 'Sword_Shield_Yellow.None'),
    sleepGuard: berryGuard('sleepGuard', 'Sleep Guard', '🫐', 'Sword_Shield_DarkBlue.None'),
    burnGuard: berryGuard('burnGuard', 'Burn Guard', '🥬', 'Sword_Red.None'),
    freezeGuard: berryGuard('freezeGuard', 'Freeze Guard', '🍐', 'Sword_Shield_Blue.None'),
    lumGuard: berryGuard('lumGuard', 'Lum Guard', '🍏', 'Sword_Green.None'),
};

/** The four things a Pokémon may try to do on a turn it gets. */
export type StatusAction = 'move' | 'attack' | 'useItem' | 'throwItem';

/**
 * How a status takes the WHOLE turn away before any prompt opens:
 *  - `'lost'` every turn it holds (sleep, freeze, petrified);
 *  - `'lostOnce'` one turn, and the state is spent with it (cringe, the
 *    recharge after Hyper Beam);
 *  - `{ skipChance }` rolled each turn on the seeded stream (paralysis,
 *    infatuation). A turn the roll spares is a normal turn.
 */
export type StatusTurnRule =
    | 'lost'
    | 'lostOnce'
    | {
          skipChance: () => number;
          /**
           * A turn after a skipped one always goes ahead (doc 83 §5.1). Its
           * roll is still drawn, so the seeded stream is where it was.
           */
          neverTwiceRunning?: boolean;
      };

export interface StatusActionRule {
    /** Walk a step. */
    move: boolean;
    /** The regular attack and the moveset. */
    attack: boolean;
    /** Eat, drink, use an orb or a seed from the bag. */
    useItem: boolean;
    /** Throw from the bag. */
    throwItem: boolean;
    /** Takes the turn before the prompt (see `StatusTurnRule`). */
    turn?: StatusTurnRule;
    /** The line printed when this state takes the turn, or refuses a step. */
    refusedKey?: string;
}

const FREE: StatusActionRule = { move: true, attack: true, useItem: true, throwItem: true };
const NOTHING = { move: false, attack: false, useItem: false, throwItem: false } as const;

/**
 * What each status still lets its holder do: walk, attack, use an item, throw
 * one (owner playtest 2026-10-06: "as close to Explorers of Sky as
 * possible"). The ONE table. `canAct` reads `turn` and `walkBlocker` reads
 * `move`. The rows that only narrow a column (Taunt, Terrified, Muzzled,
 * Embargo) keep their own gates where the action happens, and
 * `status-actions.spec.ts` holds each of those gates to its row here.
 *
 * ORDER MATTERS for the rows with a `turn`. `canAct` walks them top to
 * bottom and stops at the first that takes the turn, so it decides which
 * line prints and whether a paralysis roll is drawn at all. That draw is
 * part of the seeded stream the combat golden pins, so the turn rows sit
 * first, in the order `canAct` always checked them.
 *
 * EoS rules, by row:
 *  - sleep, napping, nightmare, frozen and petrified hold the whole turn;
 *    cringe and recharging take exactly one turn;
 *  - paralysis keeps its skip chance, and on a turn it spares everything works;
 *  - confusion allows everything; a step, a swing or a THROW may go off in
 *    a random direction (`confusionRedirectChance`);
 *  - wrapped and wrapping (Wrap) take the whole turn of both bodies;
 *  - immobilized (Bind, Sand Tomb, Spider Web, Arena Trap) and Ingrain
 *    stop WALKING only. Until 2026-10-06 immobilized took the whole turn, so
 *    a Sand Tombed player could not even eat an Oran Berry.
 */
export const STATUS_ACTIONS: Record<StatusType, StatusActionRule> = {
    // ─── Turn takers, in `canAct`'s order ───
    cringe: { ...NOTHING, turn: 'lostOnce', refusedKey: 'dungeon.log.status.cringe.blocked' },
    recharging: { ...NOTHING, turn: 'lostOnce', refusedKey: 'dungeon.log.status.recharging.blocked' },
    sleep: { ...NOTHING, turn: 'lost', refusedKey: 'dungeon.log.status.sleep.blocked' },
    // Separate lines for the three sleeps: a nap ends in a full heal and a
    // nightmare in HP gone, and the player needs to know which one it is.
    napping: { ...NOTHING, turn: 'lost', refusedKey: 'dungeon.log.status.napping.blocked' },
    nightmare: { ...NOTHING, turn: 'lost', refusedKey: 'dungeon.log.status.nightmare.blocked' },
    freeze: { ...NOTHING, turn: 'lost', refusedKey: 'dungeon.log.status.freeze.blocked' },
    petrified: { ...NOTHING, turn: 'lost', refusedKey: 'dungeon.log.status.petrified.blocked' },
    // Paused (Imprison, EoS): "incapable of action" — the whole turn, every
    // turn it lasts. A new row, so no existing state's draw moves.
    paused: { ...NOTHING, turn: 'lost', refusedKey: 'dungeon.log.status.paused.blocked' },
    // Wrap (EoS: neither the wrapped Pokémon nor the one wrapped around it
    // can act). Above the two coin flips, which then draw nothing.
    wrapped: { ...NOTHING, turn: 'lost', refusedKey: 'dungeon.log.status.wrapped.blocked' },
    wrapping: { ...NOTHING, turn: 'lost', refusedKey: 'dungeon.log.status.wrapping.blocked' },
    paralysis: {
        ...FREE,
        turn: { skipChance: () => BALANCE.paralysisSkipChance, neverTwiceRunning: true },
        refusedKey: 'dungeon.log.status.paralysis.blocked',
    },
    // Rolled LAST, so it only draws on a turn the holder would otherwise
    // have taken: the same rule paralysis keeps, and what stops two coin-flip
    // states forking the seeded stream by where they sit in the array.
    infatuation: {
        ...FREE,
        turn: { skipChance: () => BALANCE.infatuationSkipChance },
        refusedKey: 'dungeon.log.status.infatuation.blocked',
    },

    // ─── Held in place: no walking, everything else ───
    immobilized: { ...FREE, move: false, refusedKey: 'dungeon.log.status.immobilized.blocked' },
    ingrain: { ...FREE, move: false, refusedKey: 'dungeon.log.status.ingrain.anchored' },

    // ─── Narrowed, gated where the action happens ───
    // Only damaging moves and the regular attack (`terrifiedBlocksMove`, and
    // the resolver for the swing). Status moves still work.
    terrified: { ...FREE, attack: false },
    // Can't use or throw items (`isEmbargoed`, in ItemUseHandler).
    embargo: { ...FREE, useItem: false, throwItem: false },
    // Can't EAT (`isMuzzled`). Orbs and non-food seeds still work, so the
    // column stays true: the narrowing lives in the item handler.
    muzzled: FREE,
    // Taunt, Encore, Torment and Disable shut certain MOVES
    // (`canEntityUseMove`). The moveset as a whole is still open.
    taunt: FREE,
    encore: FREE,
    torment: FREE,
    disable: FREE,

    // ─── Everything allowed ───
    confusion: FREE,
    poison: FREE,
    badPoison: FREE,
    burn: FREE,
    yawn: FREE,
    protect: FREE,
    reflect: FREE,
    lightScreen: FREE,
    safeguard: FREE,
    mist: FREE,
    leechSeed: FREE,
    curse: FREE,
    perishSong: FREE,
    blinker: FREE,
    exposed: FREE,
    invisible: FREE,
    magnetRise: FREE,
    whiffer: FREE,
    sleepless: FREE,
    counter: FREE,
    mirrorCoat: FREE,
    metalBurst: FREE,
    shellTrap: FREE,
    enduring: FREE,
    focusEnergy: FREE,
    aquaRing: FREE,
    wish: FREE,
    sureShot: FREE,
    setDamage: FREE,
    luckyChant: FREE,
    followMe: FREE,
    // Heal Block shuts HP coming back (`isHealBlocked`, at every heal), and
    // its heal moves through `canEntityUseMove`; Gastro Acid shuts the
    // ability (`ability-engine`'s `mechanicOf`). Destiny Bond takes nothing.
    healBlock: FREE,
    gastroAcid: FREE,
    destinyBond: FREE,
    wideGuard: FREE,
    quickGuard: FREE,
    craftyShield: FREE,
    matBlock: FREE,
    // Dropeye narrows the leader's sight (`hasDropeye`), and Slip widens
    // where its holder may walk (`statusTraversal`); neither takes an action.
    dropeye: FREE,
    slip: FREE,
    // Charged powers up a move (`chargedPowerScalar`); it takes no action.
    charged: FREE,
    // Throat Chop shuts the sound moves through `canEntityUseMove`
    // (`isThroatChopped`); every other action is left alone.
    throatChop: FREE,
    // Wide Open only changes what strikes on the holder do; it takes no action.
    wideOpen: FREE,
    // Grounded only changes what Ground moves do to the holder; it takes no action.
    grounded: FREE,
    // The live type changes (doc 98) change what a type rule answers, never
    // what the holder may do.
    soaked: FREE,
    magicPowdered: FREE,
    forestCursed: FREE,
    trickOrTreated: FREE,
    discharged: FREE,
    roosting: FREE,
    // The cure berries' guards only refuse a condition (`statusRefused`).
    poisonGuard: FREE,
    paralysisGuard: FREE,
    sleepGuard: FREE,
    burnGuard: FREE,
    freezeGuard: FREE,
    lumGuard: FREE,
};

/**
 * Does a status take this body's whole turn by rule, with no roll (sleep,
 * freeze, petrified, a nap, a cringe, a recharge, Paused …)? The coin-flip
 * states (paralysis, infatuation) are not read: asking them would draw.
 * Nothing is spent. Dancer reads it, so a body that could not act does not
 * dance (`TurnEngine.answerDance`).
 */
export function losesTurnOutright(entity: DungeonEntity): boolean {
    return getStatuses(entity).some(status => {
        const turn = STATUS_ACTIONS[status.type]?.turn;
        return turn === 'lost' || turn === 'lostOnce';
    });
}

/** The rows `canAct` asks, in table order. */
const TURN_RULES = (Object.entries(STATUS_ACTIONS) as [StatusType, StatusActionRule][]).filter(
    ([, rule]) => rule.turn !== undefined,
);

/**
 * What stops this body WALKING on a turn it gets: Ingrain or a hold
 * (immobilized). The turn takers are left out on purpose, because they never
 * reach a step at all. Read by the engine's `canMoveTo` (every AI step,
 * every confusion redirect) and by the leader's own step in `DungeonPlayer`.
 */
export function walkBlocker(entity: DungeonEntity): StatusType | null {
    const held = getStatuses(entity);
    if (held.length === 0) return null;
    for (const type of Object.keys(STATUS_ACTIONS) as StatusType[]) {
        const rule = STATUS_ACTIONS[type];
        if (rule.move || rule.turn !== undefined) continue;
        if (held.some(s => s.type === type)) return type;
    }
    return null;
}

/**
 * The sleep family (doc 30 §1.1): every state that means "this Pokémon is
 * asleep", rather than just the one called Sleep.
 *
 * Derived nowhere and enumerated here on purpose — there is no field in
 * `STATUS_META` that means "asleep", and inventing one (`asleep: true`) would
 * be a flag with three users. The three users are what this list is for: Bad
 * Dreams' aura, the AI's "is this one a free hit", and the wake-on-damage
 * roll, all of which mean the family and not the single state. The fourth is
 * the sprite's sleep pose (`showsSleepPose`).
 */
export const SLEEP_STATUSES: readonly StatusType[] = ['sleep', 'napping', 'nightmare'];

/** Is this Pokémon asleep by any of the three names? */
export function isAsleep(entity: DungeonEntity): boolean {
    return SLEEP_STATUSES.some(type => hasStatus(entity, type));
}

/** `EntityStatus.turnsLeft` of a state with no clock: it holds until something ends it. */
const UNTIMED = -1;

/**
 * Is this a wild Pokémon that was asleep when the team arrived
 * (`wild-sleep.ts`)? Its Sleep has no clock, and no move, item or trap lays
 * one like it: theirs always roll `STATUS_META.sleep.duration`. It ends
 * when somebody walks up or it is hurt (`StatusEngine.rouse`).
 */
export function sleepsUntilRoused(entity: DungeonEntity): boolean {
    return getStatuses(entity).some(s => s.type === 'sleep' && s.turnsLeft === UNTIMED);
}

/**
 * Put a wild Pokémon to sleep as the floor is built. No line and no draw: it
 * was asleep before anybody came. False, and nothing laid, on a body Sleep
 * cannot land on (Insomnia, Vital Spirit, Comatose…) and on an Early Bird:
 * Explorers of Sky gives 26 of its 27 species with one of those abilities a
 * 0% chance (doc 02 §5.2).
 */
export function layWildSleep(entity: DungeonEntity): boolean {
    if (statusRefused(entity, 'sleep') || hasAbilityMechanic(entity, 'sleepDurationScalar')) return false;
    entity.statuses = [...getStatuses(entity), { type: 'sleep', turnsLeft: UNTIMED }];
    entity.updateStatusIndicator?.(entity.statuses);
    return true;
}

/**
 * Does whatever asks "is this TARGET asleep" count this Pokémon as asleep?
 * A sleeper by any of the three names, or a Comatose holder, which is never
 * asleep by status and acts as normal, but is treated as asleep by what is
 * done to a sleeper (Bad Dreams today). Never the question for whether a
 * body can act: that is the statuses' own (`canAct`).
 */
export function countsAsAsleep(entity: DungeonEntity): boolean {
    return isAsleep(entity) || abilityCountsAsAsleep(entity);
}

/**
 * Does a body carrying this status row lie in its sleep pose
 * (`PMDAnimationDriver.setAsleep`)? Any of the sleep family does.
 *
 * Yawn does NOT. It is the drowsy turn BEFORE the sleep, and Explorers of
 * Sky draws it with the badge alone; the pose arrives with the sleep its
 * expiry lays (`tickStatuses`).
 *
 * Read off the row `updateStatusIndicator` receives, not off an entity, so
 * the badge and the pose cannot disagree, and so a teammate's ghost (which
 * has a presence row and no entity) answers the same question the same way.
 */
export function showsSleepPose(statuses: readonly Pick<EntityStatus, 'type'>[]): boolean {
    return statuses.some(s => SLEEP_STATUSES.includes(s.type));
}

/**
 * What Sleepless shuts out, and what laying it takes off (doc 30 §1.1):
 * the sleep family plus Yawn, the drowsiness that ends in one.
 *
 * Both halves come from Explorers of Sky keeping every one of these in a
 * SINGLE slot — a Pokémon is asleep, napping, dreaming, drowsy or sleepless,
 * never two at once. So while Sleepless holds none of the others can land,
 * and laying it on a sleeper REPLACES the sleep: Uproar's shipped
 * description says it "also awakens sleeping team members", and Worry Seed
 * on a sleeper is the same slot being overwritten. A nap ended that way
 * pays nothing, the same as a nap ended by a hit.
 */
export const SLEEPLESS_BLOCKS: readonly StatusType[] = [...SLEEP_STATUSES, 'yawn'];

/** What a body that just woke refuses: every way back to sleep. */
const SLEEP_RECOVERY: readonly StatusType[] = ['sleep', 'nightmare', 'yawn'];

/** The holds a body just let go of refuses until it has had a turn. */
const HOLD_RECOVERY: readonly StatusType[] = ['immobilized', 'wrapped'];

/** Wrap's two states: a body in either is in EoS's one frozen-class slot. */
const WRAP_STATES: readonly StatusType[] = ['wrapped', 'wrapping'];

/**
 * Chain-disable (doc 83 §5.1): when one of these states comes off a body,
 * by its counter, a hit, a cure or a nap's end, the body refuses the listed
 * states until it starts a turn of its own (`EntityStats.statusRecovery`,
 * cleared by `StatusEngine.canAct`). One Spore user, or a room of them, can
 * put a body back to sleep, but never before it has had a turn awake.
 *
 * Explorers of Sky has no such rule to follow. Bulbapedia's Sleep and
 * Paralysis pages describe none for the Explorers games, and pmdsky-debug
 * names no re-sleep check among the move handlers
 * (`symbols/overlay29/move_effects.yml`, `DoMoveSleep`), so this is doc 83's
 * rule, which the owner's brief for #5461 asks for: a target cannot be kept
 * asleep or paralyzed for good by one attacker.
 */
export const RECOVERY_GUARDS: Partial<Record<StatusType, readonly StatusType[]>> = {
    sleep: SLEEP_RECOVERY,
    napping: SLEEP_RECOVERY,
    nightmare: SLEEP_RECOVERY,
    paralysis: ['paralysis'],
    // A hold (doc 83 §3.9, `move-rules/trapping.ts`). Explorers of Sky never
    // lays one over one that still holds (each `TryInflict…Status` logs
    // "already …"), but nothing in it refuses a body just freed, so a sure
    // trap from a user that acts first (Wrap, Mean Look) held its target for
    // good. Every source obeys this: a move, Arena Trap, an EoS move.
    immobilized: HOLD_RECOVERY,
    // Wrap costs its target whole turns, so it is held to the same rule: a
    // body just unwrapped gets a turn before anything holds it again.
    wrapped: HOLD_RECOVERY,
};

/** Whether `type` is one this body may not be given again yet (`RECOVERY_GUARDS`). */
export function isRecovering(entity: DungeonEntity, type: StatusType): boolean {
    return entity.stats.statusRecovery?.includes(type) ?? false;
}

/**
 * One damage-over-time rule: `damage` HP on tick `firstTurn` of the state's
 * own counter, then every `everyTurns` ticks after it. Leaving `firstTurn`
 * out puts the first beat on tick `everyTurns`, so nightmare waits a
 * whole period, while the EoS poisons and burn hit at the end of the next turn
 * (`BALANCE.statusDot`).
 */
export interface DotRule {
    readonly damage: number;
    readonly everyTurns: number;
    readonly firstTurn?: number;
}

/**
 * Does a beat of `rule` land on `tick`, the state's own counter (1 on its
 * first tick)? The counter lives in `status.data`, so it starts again from 0
 * whenever the state is cured and laid again.
 */
export function dotBeatLands(rule: DotRule, tick: number): boolean {
    const every = Math.max(1, rule.everyTurns);
    const first = rule.firstTurn ?? every;
    return tick >= first && (tick - first) % every === 0;
}

/**
 * Damage-over-time cadence (`DotRule`, read by `dotBeatLands`). The numbers
 * are BALANCE knobs (`statusDot`) — this table only says WHICH states bleed,
 * which is a rule, not a magnitude.
 */
const DOT_TABLE: Partial<Record<StatusType, DotRule>> = {
    poison: BALANCE.statusDot.poison,
    badPoison: BALANCE.statusDot.badPoison,
    burn: BALANCE.statusDot.burn,
    // Nightmare bleeds like the poisons do — a flat beat on a cadence — so
    // it belongs in the table rather than in `tickSourcedState`: nothing
    // about it depends on where a second body is standing.
    nightmare: {
        damage: BALANCE.nightmareDamage,
        everyTurns: BALANCE.nightmareEveryTurns,
    },
};

/** A state that hands HP back on a cadence (`StatusEngine.tickRegen`). */
interface RegenRule {
    heal: number;
    everyTurns: number;
    /** The `dungeon.log.*` line each beat prints. */
    healedKey: string;
}

/**
 * The regen states: Ingrain (G4c, rooted for it) and Aqua Ring (EoS: 8 HP
 * every 4 turns, free to walk). The numbers are BALANCE knobs; this table
 * only says WHICH states heal, the way DOT_TABLE says which ones bleed.
 */
const REGEN_TABLE: Partial<Record<StatusType, RegenRule>> = {
    ingrain: {
        heal: BALANCE.ingrainHeal,
        everyTurns: BALANCE.ingrainEveryTurns,
        healedKey: 'dungeon.log.status.ingrain.healed',
    },
    aquaRing: {
        heal: BALANCE.aquaRingHeal,
        everyTurns: BALANCE.aquaRingEveryTurns,
        healedKey: 'dungeon.log.status.aquaRing.healed',
    },
};

/** The `dungeon.log.*` line a DoT beat prints, by state. */
const DOT_HURT_KEY: Partial<Record<StatusType, string>> = {
    burn: 'dungeon.log.status.burn.hurt',
    nightmare: 'dungeon.log.status.nightmare.hurt',
};

/**
 * Can a Wonder Tile shake this status off? (doc 07 §5)
 *
 * The owner's rule: stepping on one resets status conditions EXCEPT the
 * ones the mainline Mystery Dungeon games will not let a tile cure — the
 * ones that need an item. Rather than a hand-kept switch that a new status
 * can quietly miss, the partition is DERIVED from two facts the table
 * already states, and the resulting two lists are enumerated and locked in
 * `status-engine.spec.ts` so a new row cannot land on the wrong side in
 * silence:
 *
 *  1. `beneficial` (or a move's own price, `ownPrice`) — Protect, Reflect, Light Screen, Safeguard and Mist are
 *     states the holder put on ITSELF. A tile that stripped your own
 *     Reflect would be a hazard wearing a boon's sprite. Never cured.
 *  2. `duration === null` — an affliction with no timer is exactly the EoS
 *     class that lasts until an ITEM clears it or the floor ends: poison
 *     (Pecha Berry), bad poison, burn (Rawst Berry) and Leech Seed (Heal
 *     Seed / leaving the floor, and it belongs to whoever planted it).
 *     Never cured — this is the exception the owner named.
 *
 * Everything else carries its own turn counter: sleep, paralysis, freeze,
 * confusion, yawn, cringe, recharging, petrified, immobilized, infatuation,
 * taunt, encore and curse all run out on their own, so a tile ending them
 * early is a shortcut, not a new rule.
 */
export function curableByWonderTile(type: StatusType): boolean {
    const meta = STATUS_META[type];
    if (!meta) return false;
    if (!isAffliction(type)) return false;
    return meta.duration !== null;
}

/** The two halves of the Wonder Tile rule above, for docs and specs. */
export function wonderTileCureLists(): { cured: StatusType[]; kept: StatusType[] } {
    const types = Object.keys(STATUS_META) as StatusType[];
    return {
        cured: types.filter(curableByWonderTile),
        kept: types.filter(t => !curableByWonderTile(t)),
    };
}


export function getStatuses(entity: DungeonEntity): EntityStatus[] {
    return entity.statuses ?? [];
}

/**
 * The beam that plays when this status LANDS, or undefined for the ones
 * that arrive quietly (doc 30 §3.3, A5). See `StatusMeta.beam` for why the
 * emission is the caller's job and not this module's.
 */
export function statusBeamKey(type: StatusType): string | undefined {
    return STATUS_META[type]?.beam;
}

export function hasStatus(entity: DungeonEntity, type: StatusType): boolean {
    return getStatuses(entity).some(s => s.type === type);
}

/** Poisoned or badly poisoned: what Venom Drench and Venoshock read. */
export function isPoisoned(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'poison') || hasStatus(entity, 'badPoison');
}

/**
 * Is anything actually WRONG with this entity? The defensive half (Protect,
 * the screens, Safeguard, Mist) lives in the same array, so a plain
 * `statuses.length` reads a Reflect as an affliction — which is how a
 * screened-up foe would have gone from "worth a Thunder Wave" to "already
 * statused, don't bother" for the AI.
 */
export function hasAfflictingStatus(entity: DungeonEntity): boolean {
    return getStatuses(entity).some(s => isAffliction(s.type));
}

/**
 * The one read of "is this status a harm, not a boon?", per type. What every
 * whole-body cure takes off: the team cures (`cureAfflictions`) and the two
 * items whose list is `'all'`, the Heal Seed and the Lum Berry (owner,
 * 2026-12-19, doc 06 §3.12: cures remove only bad statuses, so Slip,
 * Invisible, the screens and the rest of the eater's own boons stay).
 */
export function isAffliction(type: StatusType): boolean {
    return !STATUS_META[type].beneficial && !STATUS_META[type].ownPrice;
}

/**
 * Protect family (Protect / Detect and the shields): the holder takes no
 * damage and no status FROM MOVES. Traps, items, weather and the belly clock
 * all still reach it — PMD only ever guarded against moves.
 */
export function isMoveProof(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'protect');
}

/**
 * The guard on `holder` that turns this move away, or `undefined`: Protect
 * for every move, a team guard for its one kind (`guardHolds`, doc 83
 * §3.14). The whole status comes back, so a shield's `data.moveName` says
 * which shield it was.
 */
export function guardAgainst(holder: DungeonEntity, attack: GuardedAttack): EntityStatus | undefined {
    for (const state of GUARD_HOLDING_STATES) {
        const status = getStatuses(holder).find(s => s.type === state);
        if (status && guardHolds(state, attack)) return status;
    }
    return undefined;
}

/**
 * Damage multiplier the target's screens let through for a move of this
 * category. Reflect covers Physical (the regular attack included — it is
 * cast with Tackle's Physical category), Light Screen covers Special. An
 * `attacker` with Infiltrator passes both (`abilityBypassesScreens`), and so
 * does one whose bag item pierces them (`exclusivePiercesScreens`, doc 88
 * §8 EX-6a), which passes these two and not Safeguard or Mist.
 */
export function screenScalarFor(entity: DungeonEntity, category?: string, attacker?: DungeonEntity): number {
    if (abilityBypassesScreens(attacker, entity)) return 1;
    if (attacker && attacker.id !== entity.id && exclusivePiercesScreens(attacker.stats)) return 1;
    return screenScalar(category, {
        reflect: hasStatus(entity, 'reflect'),
        lightScreen: hasStatus(entity, 'lightScreen'),
    });
}

/**
 * Mist: a FOE cannot lower the holder's stat stages. Self-inflicted drops
 * (Overheat's own Sp. Atk fall) still land, same rule as Clear Body, and so
 * does a drop from an Infiltrator holder (`abilityBypassesScreens`).
 */
export function mistBlocksStatDrop(target: DungeonEntity, source?: DungeonEntity): boolean {
    return !!source && source.id !== target.id && hasStatus(target, 'mist') && !abilityBypassesScreens(source, target);
}

/** The stored `data` of one active status, or undefined when it isn't up. */
export function statusData(
    entity: DungeonEntity,
    type: StatusType,
): EntityStatus['data'] | undefined {
    return getStatuses(entity).find(s => s.type === type)?.data;
}

/**
 * Taunt (doc 30 §1.1): a taunted Pokémon may only use DAMAGING moves. This
 * is the whole rule — `TurnEngine.canEntityUseMove` folds it in, so the
 * refusal reaches the AI's move scoring, the menu's greying, the ranged and
 * defensive pickers and the player's own cast through the one gate they all
 * already ask. Nothing special-cases Taunt anywhere else.
 *
 * The regular attack is not a move and is never blocked: Taunt shuts your
 * options, it never leaves you standing there.
 */
export function tauntBlocksMove(entity: DungeonEntity, category?: string): boolean {
    return category === 'Status' && hasStatus(entity, 'taunt');
}

/** The move an Encore has locked this entity into, or null. */
export function encoredMove(entity: DungeonEntity): string | null {
    return statusData(entity, 'encore')?.moveName ?? null;
}

/**
 * Torment (doc 30 §1.1, G4c): the holder may not use the move it last used.
 *
 * EoS words it as "prevents the target from using the last move it used", and
 * that is read LIVE rather than frozen at cast time — which is the same rule
 * as the mainline's "never twice in a row", arrived at from the other side.
 * Cast something else and the tormented move frees up behind you.
 *
 * Deliberately not stored in `data`: a snapshot taken when Torment landed
 * would shut ONE move for the whole floor, which is Disable's job, and the
 * two would then be the same state wearing two badges.
 */
export function tormentBlocksMove(entity: DungeonEntity, moveName: string): boolean {
    return hasStatus(entity, 'torment') && entity.stats.lastMoveUsed === moveName;
}

/**
 * Blood Moon and Gigaton Hammer (doc 83 §3.8, `repeatLockout`): the user
 * may not use the move twice running, unless that last use failed. No
 * status holds it: it is read off the user's own record, the way Torment's
 * is, so it binds every body with no state of its own.
 *
 * "Running" is `lastMoveUsed`'s sense of it: the regular attack is not a
 * move and leaves the lock where it was, and so does a turn spent walking,
 * waiting or using an item. Another move frees it, and so do the stairs
 * (`clearFloorScopedPartyState`). A called move (Metronome's) records the
 * caller, so a Gigaton Hammer that Metronome picked shuts nothing.
 */
export function repeatLockoutBlocksMove(entity: DungeonEntity, moveName: string): boolean {
    return (
        entity.stats.lastMoveUsed === moveName &&
        entity.stats.lastMoveFailed !== true &&
        getMoveMechanics(moveName).repeatLockout
    );
}

/** The single move a Disable has sealed on this entity, or null. */
export function disabledMove(entity: DungeonEntity): string | null {
    return statusData(entity, 'disable')?.moveName ?? null;
}

/**
 * Ingrain (doc 30 §1.1, G4c): rooted to the tile it is standing on.
 *
 * EoS: "incapable of moving but regains HP every few turns" — the root is
 * the price of the regen. Two gates read this and no more: the engine's
 * `canMoveTo` (every AI-driven step, and the leader's confusion redirect)
 * and `warpEntity` (the one displacement path — Warp Trap, Gust Trap, Warp
 * Orb, Warp Seed, the warp-foes orb). Acting is untouched: a rooted Pokémon
 * still swings, still casts, still throws.
 */
export function isRooted(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'ingrain');
}

/**
 * Terrified (doc 30 §1.1, G4d): too frightened to attack.
 *
 * The exact inverse of `tauntBlocksMove` — Taunt allows only damaging moves,
 * Terrified allows only status ones — and it folds into the SAME
 * `canEntityUseMove` gate for the same reason, so the AI's scoring, the
 * menu's greying and the player's cast all get it with no branch of their own.
 *
 * Unlike Taunt, the regular attack IS blocked: a swing is the attack this
 * state is named for, and a Terrified Pokémon that could still hit things
 * with spacebar would be a badge with nothing behind it. That one is refused
 * in the combat resolver, which is the only place the regular attack exists.
 */
export function terrifiedBlocksMove(entity: DungeonEntity, category?: string): boolean {
    return category !== 'Status' && hasStatus(entity, 'terrified');
}

/**
 * Blinker (doc 30 §1.1, G4d): the holder can see one tile around itself and
 * no map at all. Read by `TurnEngine.visibleArea`, which is already the ONE
 * thing the mask, the minimap's memory and the Z-target list all ask — so
 * "you cannot target what you cannot see" holds for a blinded leader without
 * a second radius check anywhere (see visible-tiles.ts).
 */
export function isBlinded(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'blinker') || yRaySpecsBlind(entity);
}

/**
 * Y-Ray Specs (a lookalike, doc 06 §3.12, #6643): any holder that is not a
 * leader has Blinker for as long as it holds them, and no longer. Derived
 * from the hand rather than applied as a status, so taking the Specs off
 * ends it that instant and an Eyedrop Seed cannot. A leader (this player's,
 * or a party peer's, who leads their own team) is excluded: the Specs cut
 * a leader's MAP instead (`minimapHidesFor`), and never its sight. Read
 * through `heldBonuses`, so Klutz turns it off.
 */
export function yRaySpecsBlind(entity: DungeonEntity): boolean {
    if (entity.isPlayer || entity.isRemotePeer) return false;
    return heldBonuses(entity)?.blindsNonLeader === true;
}

/**
 * Muzzled (doc 30 §1.1, G4d): the holder cannot EAT. Not "cannot use items"
 * — an orb, a seed that is not food and a held band all still work; the belly
 * keeps falling on its own clock and the bag's answer to it is shut.
 */
export function isMuzzled(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'muzzled');
}

/**
 * Heal Block (dungeon moves 2/2, EoS): "incapable of restoring HP", natural
 * recovery included. Asked at every place HP comes back — a heal move, a
 * drain, natural recovery, Aqua Ring, Ingrain, an Oran Berry — and by
 * `canEntityUseMove`, which refuses a move whose whole effect is a heal
 * (`isHealBlockedMove` in move-support.ts) so the menu can gray it.
 */
export function isHealBlocked(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'healBlock');
}

/**
 * Throat Chop (doc 83 §3.11, #7114): its holder cannot use a sound-based
 * move. Asked by `canEntityUseMove` with `isSoundMove` (move-support.ts), so
 * the menu grays the slot and the cast is refused, as Heal Block's are.
 */
export function isThroatChopped(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'throatChop');
}

/**
 * Destiny Bond (dungeon moves 2/2, EoS): every body `caster` has linked —
 * each one holds a `destinyBond` whose `sourceId` is the caster. Read by
 * `CombatResolver.shareDestinyBond` whenever the caster takes move damage.
 */
export function destinyBondedTo(caster: DungeonEntity, bodies: readonly DungeonEntity[]): DungeonEntity[] {
    return bodies.filter(
        body =>
            body.id !== caster.id &&
            body.stats.hp > 0 &&
            (body.statuses ?? []).some(s => s.type === 'destinyBond' && s.data?.sourceId === caster.id),
    );
}

/**
 * Invisible (doc 30 §1.1, G4d): enemy AI cannot pick this one as a target.
 *
 * Deliberately NOT a targeting rule for moves: an invisible Pokémon standing
 * in a Surf is still standing in a Surf, and a foe that already has it in
 * range keeps hitting it. What this shuts is the SEARCH — `EnemyAI.findTarget`
 * walks past it — which is what "invisible" means on a grid where everything
 * else is decided by where the bodies are.
 */
export function isInvisibleToEnemies(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'invisible');
}

/**
 * Exposed (doc 30 §1.1, G4d): a Ghost that has been seen. Two rules read it:
 * Normal- and Fighting-type moves reach it at the type chart's own value
 * (EoS: `GhostImmunityIsActive` reads the Exposed flag, the same switch
 * Scrappy throws; `strikeDamageContext` passes it to the damage calc as
 * `defenderExposed`), and it stops walking through walls. The second used
 * to be the only one, which is why Foresight looked like it did nothing.
 */
export function isExposed(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'exposed');
}

/**
 * Dropeye (the Dropeye Seed, doc 06 §3.12): poor vision. Read by
 * `TurnEngine.visibleArea` for the leader, as `isBlinded` is: the sight box
 * stays, the lit room goes (visible-tiles.ts). Explorers of Sky's
 * `HasDropeyeStatus`.
 */
export function hasDropeye(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'dropeye');
}

/**
 * Slip (the Slip Seed, doc 06 §3.12): the holder walks on water. Explorers of
 * Sky's `GetMobilityTypeCheckSlip` makes it a water walker, which crosses
 * neither lava nor a chasm. Read through `statusTraversal`.
 */
export function isSlipped(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'slip');
}

/**
 * Where this body may walk NOW: its species' traversal (`traversalOf`, cached
 * on its stats), with what its statuses change applied on top. Exposed takes
 * a Ghost's walls away, and Slip adds water. Never written back into
 * `stats.traversal`, which is memoized off species and ability and outlives
 * a floor, so no status can bake itself into it.
 *
 * The one read for every walker: the engine's `isWalkableFor` (allies, foes
 * and every AI path) and the scene's own check on the leader's step, so the
 * two can never disagree about a tile.
 */
export function statusTraversal(entity: Pick<DungeonEntity, 'stats' | 'statuses'>): TerrainTraversal {
    const traversal = traversalOf(entity.stats);
    const statuses = entity.statuses ?? [];
    if (statuses.length === 0) return traversal;
    const walls = traversal.walls && !statuses.some(s => s.type === 'exposed');
    const water = traversal.water || statuses.some(s => s.type === 'slip');
    if (walls === traversal.walls && water === traversal.water) return traversal;
    return { ...traversal, walls, water };
}

/**
 * Magnet Rise (doc 30 §1.1, G4d): "levitates and can't be hit by Ground-type
 * moves", in the shipped description's own words. Type immunity rather than
 * a miss: the move resolves, finds nothing to land on and says so, which is
 * the same shape the damage calc's own 0× effectiveness already prints.
 */
export function floatsOverGround(entity: DungeonEntity, moveType?: string): boolean {
    return moveType === 'Ground' && hasStatus(entity, 'magnetRise') && !isHeldDown(entity);
}

/**
 * Grounded (Smack Down, Thousand Arrows, doc 83 §3.11): the holder is on the
 * ground whatever its type, ability or Magnet Rise. `isGrounded` reads it for
 * the floor's rules, `floatsOverGround` for Magnet Rise, and the damage calc
 * through `defenderGrounded` for Levitate and a Flying type.
 */
export function isHeldDown(entity: Pick<DungeonEntity, 'statuses'>): boolean {
    return entity.statuses?.some(s => s.type === 'grounded') === true;
}

/**
 * The accuracy stages the holder's own states put on every roll it makes
 * (`StatusMeta.accuracyStages`) — today only Whiffer's. Summed, so a second
 * state of the shape is a row in the table and not a branch here; the
 * caller clamps to the 0–20 scale with everything else it adds.
 */
export function statusAccuracyStages(entity: DungeonEntity): number {
    return getStatuses(entity).reduce(
        (sum, s) => sum + (STATUS_META[s.type]?.accuracyStages ?? 0),
        0,
    );
}

/** Sleepless (doc 30 §1.1): nothing in `SLEEPLESS_BLOCKS` can land. */
export function isSleepless(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'sleepless');
}

/**
 * Embargo (doc 30 §1.1): "a Pokémon with the Embargo status can't use
 * items", in the shipped move description's words. The whole of "use" —
 * eating, smashing an orb, reading a TM AND throwing — and nothing that is
 * not the holder's own act: a teammate may still feed it or throw to it,
 * and its HELD item keeps working, because holding is not using.
 * `ItemUseHandler` is the one gate.
 */
export function isEmbargoed(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'embargo');
}

/**
 * Enduring (Endure, EoS): a hit that would knock the holder out leaves it at
 * 1 HP instead, for as long as the state lasts. Read where move damage
 * lands (`CombatResolver`), beside Sturdy, which is the same rule with a
 * full-HP condition on it.
 */
export function isEnduring(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'enduring');
}

/**
 * Focus Energy (EoS): the critical ratio becomes 999%, so every move the
 * holder lands is a critical hit. Battle Armor, Shell Armor, the Critical
 * Dodger IQ skill and Lucky Chant still turn it away, as EoS's do.
 */
export function critAssured(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'focusEnergy');
}

/**
 * Charged (Wind Power, Electromorphosis, #6486 part 21): the holder's next
 * Electric-type move deals `BALANCE.chargedPowerScalar` times the damage,
 * and spends the charge (`CombatResolver.strikes`).
 */
export function isCharged(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'charged');
}

/**
 * Wide Open (Glaive Rush, doc 83 §3.11): until the holder's next turn, every
 * strike on it is a sure hit (`strikeIsSureHit`) and deals
 * `wideOpenScalarFor` times the damage.
 */
export function isWideOpen(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'wideOpen');
}

/**
 * The factor a strike on `target` deals for Wide Open: `BALANCE.
 * wideOpenDamageScalar` on a Wide Open body, 1 on any other. The damage
 * layer (`landedDamage`'s `wideOpenScalar`) applies it after the screens.
 */
export function wideOpenScalarFor(target: DungeonEntity): number {
    return isWideOpen(target) ? BALANCE.wideOpenDamageScalar : 1;
}

/** Lucky Chant (EoS): no critical hit lands on the holder. */
export function blocksIncomingCrits(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'luckyChant');
}

/**
 * Sure Shot (Lock-On, Mind Reader, EoS): the holder's moves skip the
 * accuracy and evasion check altogether, the way a sure-hit move does.
 */
export function hasSureShot(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'sureShot');
}

/**
 * Decoy (Follow Me, Rage Powder, EoS): enemies attack the holder first.
 * `EnemyAI.findTarget` ranks it with a Substitute's decoy body, above every
 * other target in sight.
 */
export function drawsAttacks(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'followMe');
}

/**
 * Set Damage (Future Sight, Doom Desire, EoS): what every attack the holder
 * lands deals while it holds, or `null` without it (`CombatResolver`).
 */
export function setDamageOf(entity: DungeonEntity): number | null {
    return hasStatus(entity, 'setDamage') ? BALANCE.setDamageAmount : null;
}

/** Wish (EoS): natural HP recovery runs at this many HP a turn while it holds. */
export function wishRegenPerTurn(entity: DungeonEntity): number {
    if (!hasStatus(entity, 'wish')) return 0;
    return Math.max(1, Math.round(entity.stats.maxHp * BALANCE.wishRegenFraction));
}

/**
 * PMD status condition engine (design doc 07). Pure logic — no Phaser.
 * All randomness flows through the injected rng so tests (and later the
 * M2 seeded-RNG determinism work) can pin outcomes.
 */
/** Held-item immunity (Pecha Scarf, Insomniscope… — doc 06 §3.5), through the Klutz gate. */
function isItemImmune(entity: DungeonEntity, type: StatusType): boolean {
    return heldBonuses(entity)?.immuneStatuses?.includes(type) ?? false;
}

/**
 * Explorers of Sky's one-slot statuses that this table models (doc 06
 * §3.12). Sky's `statuses` struct (pmdsky-debug) keeps each of these
 * families in ONE field, so a Pokémon holds at most one of a family, and a
 * new one written into the field replaces the one already there:
 *
 *  - `blinded_class_status`: Blinker, Cross-Eyed, Eyedrops, Dropeye, in
 *    that order. Cross-Eyed and Eyedrops are not modeled, so the row here
 *    is Blinker and Dropeye.
 *  - `invisible_class_status`: Invisible, Transformed, Mobile, Slip, in
 *    that order. Transformed and Mobile are not modeled, so the row here
 *    is Invisible and Slip.
 *
 * The same status again is still refused (`statusRefused`'s "already up"),
 * as Sky's inflict routines log "already" for the value the field holds.
 * A family member that IS refused (an immunity, a boss's block) leaves the
 * one already there alone. The replaced state comes off quietly: the new
 * state's own line is the news, as with Nightmare over a sleep.
 * (Y-Ray Specs blindness is derived from the hand, not a status, so it
 * sits outside the slot.)
 */
export const STATUS_SLOTS: readonly (readonly StatusType[])[] = [
    ['blinker', 'dropeye'],
    ['invisible', 'slip'],
];

/** The one-slot family `type` belongs to (`STATUS_SLOTS`), if any. */
export function statusSlotOf(type: StatusType): readonly StatusType[] | undefined {
    return STATUS_SLOTS.find(slot => slot.includes(type));
}

/**
 * The sleeps a new `type` would take off its holder rather than be refused
 * by. Nightmare is the one major that lands ON a sleeper: a bad dream is
 * something that happens to somebody already asleep, and both of its
 * producers (the move, and Bad Dreams' aura) aim at exactly that. It
 * REPLACES the sleep rather than stacking, so the sleeper is never carrying
 * two majors and `canAct` never has to choose between two "is asleep" lines.
 *
 * Sleepless is the second state that supersedes, for the same one-slot
 * reason read the other way round: it takes the sleep (or the drowsiness)
 * OFF, which is how Uproar wakes a room. Being minor, it can never be
 * refused by the one-major check, so only the refusals before it matter.
 *
 * The third case is a one-slot family (`STATUS_SLOTS`): Dropeye takes a
 * Blinker off and Blinker a Dropeye, Slip takes Invisible off and Invisible
 * Slip. The fourth is the laid type changes (`typeStatesReplacedBy`, doc 98):
 * a Soak takes a Magic Powder or an added type off. Nothing else in the
 * table supersedes anything.
 */
function supersededBy(entity: DungeonEntity, type: StatusType): StatusType[] {
    // Smack Down brings a Magnet Rise floater down (doc 83 §3.11), as the
    // main series' Smack Down ends Magnet Rise.
    if (type === 'grounded') return hasStatus(entity, 'magnetRise') ? ['magnetRise'] : [];
    if (type === 'nightmare') return SLEEP_STATUSES.filter(s => s !== 'nightmare' && hasStatus(entity, s));
    if (type === 'sleepless') return SLEEPLESS_BLOCKS.filter(s => hasStatus(entity, s));
    const replaced = typeStatesReplacedBy(type);
    if (replaced.length > 0) return replaced.filter(s => hasStatus(entity, s));
    const slot = statusSlotOf(type);
    if (slot) return slot.filter(s => s !== type && hasStatus(entity, s));
    return [];
}

/**
 * A boss whose own data lets a `bossBlocked` status through. Perish Song is
 * the one such status today: bosses resist it, and a boss the owner picks
 * hears it (`BossDef.hearsPerishSong` → `DungeonEntity.hearsPerishSong`).
 */
function bossAdmits(entity: DungeonEntity, type: StatusType): boolean {
    return type === 'perishSong' && entity.hearsPerishSong === true;
}

/** The abilities that ARE their holder's type: no Soak or Magic Powder changes it, as in the main series. */
const FIXED_TYPE_ABILITIES: readonly string[] = ['Multitype', 'RKS System'];

/**
 * Would `StatusEngine.apply` refuse `type` on `entity`? The whole of its
 * refusal rule, as a pure read: no RNG, no message, nothing written. `apply`
 * asks it first, and the partner AI asks it before it spends a turn on a
 * status move (enemy-ai, #5608), so the two can never disagree.
 *
 * Checks, in order: the states with a rule of their own (Attract's gender,
 * a seed with no seeder, a Disable naming no move, Foresight on a
 * non-Ghost, a type change that changes nothing, Smack Down on a body that
 * neither flies nor floats, Magnet Rise on a Grounded one), Sleepless, type immunity (which a Corrosion `source` passes
 * for poison), the boss block, held-item immunity, a cure berry's guard, ability
 * and IQ immunity, a team veil (Sweet Veil, Aroma Veil, Flower Veil, on the
 * body or a teammate near it), Safeguard (majors only: Yawn lands, its
 * eventual sleep does not; an Infiltrator `source` passes it), the same
 * state already up, and one major at a time.
 *
 * `source` is whoever would inflict it and `data` the state's own payload
 * (the Encore'd or Disabled move name), as `apply` takes them. `weather` is
 * the floor's sky, for an immunity that holds only under one (Leaf Guard in
 * sun); `apply` reads it off `StatusEngine.getWeather`. `floorBodies` is
 * everyone standing on the floor, where a veiling teammate is looked for;
 * `apply` reads it off `StatusEngine.getFloorBodies`, and without it only
 * the body's own veil holds.
 */
export function statusRefused(
    entity: DungeonEntity,
    type: StatusType,
    source?: DungeonEntity,
    data?: EntityStatus['data'],
    weather?: string | null,
    floorBodies: readonly DungeonEntity[] = [],
): boolean {
    const meta = STATUS_META[type];
    if (type === 'infatuation' && !(source && isOppositeGender(source, entity))) return true;
    // A seed with no seeder cannot drain anywhere.
    if (type === 'leechSeed' && !source) return true;
    // A Disable naming no move seals nothing — the caller is supposed to
    // have read the target's `lastMoveUsed` (combat-resolver
    // `applyVolatile`), and a nameless lock would sit there inert.
    if (type === 'disable' && !data?.moveName) return true;
    // Exposed only means something to a Ghost — the shipped Foresight
    // description says so in as many words, and on anyone else it would
    // be a badge, a log line and no rule. An immunity by TYPE would have
    // said the opposite of what it means (the immune list is a blocklist,
    // and this is the one state with an allow-list of exactly one type).
    if (type === 'exposed' && !hasLiveType(entity, 'Ghost')) return true;
    // A type change that would change nothing (doc 98): Soak on a pure Water
    // type, Forest's Curse on a Grass type. And the two species whose type is
    // their ability's cannot be made another pure type (Arceus, Silvally).
    if (typeStateChangesNothing(entity, type)) return true;
    if ((type === 'soaked' || type === 'magicPowdered') && heldAbilities(entity).some(a => FIXED_TYPE_ABILITIES.includes(a))) return true;
    // Grounded (Smack Down) holds a flier or a floater on the ground, so a
    // body already standing there has nothing to lose (doc 83 §3.11). And a
    // body held down cannot rise on Magnet Rise until it lets go.
    if (type === 'grounded' && !isAloft(entity)) return true;
    if (type === 'magnetRise' && isHeldDown(entity)) return true;
    // Wrap (EoS): refused while the body is wrapped, or wrapped around
    // somebody, already.
    if (WRAP_STATES.includes(type) && WRAP_STATES.some(state => hasStatus(entity, state))) return true;
    // Sleepless: the whole sleep slot is taken (see SLEEPLESS_BLOCKS).
    if (SLEEPLESS_BLOCKS.includes(type) && isSleepless(entity)) return true;
    // Just woke, or just shook off a paralysis (RECOVERY_GUARDS).
    if (isRecovering(entity, type)) return true;
    // Corrosion: the holder's poison lands whatever the target's type.
    if (liveTypes(entity).some(t => meta.immuneTypes.includes(t)) && !abilityPoisonsAnyType(source, type)) return true;
    if (entity.isBoss && meta.bossBlocked && !bossAdmits(entity, type)) return true;
    if (isItemImmune(entity, type)) return true;
    if (berryGuardBlocks(getStatuses(entity), type)) return true;
    if (abilityBlocksStatus(entity, type, weather)) return true;
    if (iqBlocksStatus(entity, type)) return true;
    if (abilityTeamVeilAgainstStatus(entity, type, source, floorBodies)) return true;
    // Safeguard blocks majors only: Yawn lands, its eventual sleep does not.
    // An Infiltrator source passes it.
    if (meta.major && hasStatus(entity, 'safeguard') && !abilityBypassesScreens(source, entity)) return true;
    if (hasStatus(entity, type)) return true;
    if (!meta.major) return false;
    const superseded = supersededBy(entity, type);
    return getStatuses(entity).some(s => STATUS_META[s.type].major && !superseded.includes(s.type));
}

/**
 * Do a body in one of Wrap's two states and its `partner` still hold each
 * other? Both stand, side by side, and the partner is in the other state. A
 * teammate player's mirror hears of its own states by presence, a tick
 * late, so only its body is asked.
 */
function wrapHolds(entity: DungeonEntity, partner: DungeonEntity): boolean {
    if (partner.stats.hp <= 0 || !isAdjacent(entity.position, partner.position)) return false;
    return !!partner.isRemotePeer ||
        getStatuses(partner).some(s => WRAP_STATES.includes(s.type) && s.data?.sourceId === entity.id);
}

export class StatusEngine {
    constructor(private readonly rng: () => number = gameplayRng) {}

    /**
     * Every status that comes off a body, whatever took it off: the counter
     * reaching zero, a wake on a hit, a cure, Hydration, Shed Skin, a cringe
     * spent. Fired after the removal. The co-op floor host listens, because
     * only its copy of an enemy runs these, and every other copy has to be
     * told (`TurnEngine.onEnemyStatusesEnded`).
     */
    onRemoved?: (entity: DungeonEntity, type: StatusType) => void;

    /**
     * Draws a body's status icons in its place. Unset, the body draws them
     * at once; the turn engine sets it so an area move's later target shows
     * its icon when that hit lands, not when it resolved (doc 07 §3.5).
     */
    showIndicator?: (entity: DungeonEntity, statuses: EntityStatus[]) => void;

    /**
     * The floor's sky where a status lands, for an immunity that holds only
     * under one (Leaf Guard in sun). The turn engine sets it; unset, such an
     * immunity never holds, as Hydration never fires without its `env`.
     */
    getWeather?: () => string | null | undefined;

    /**
     * Everyone standing on the floor where a status lands, for the team
     * veils (`statusRefused`'s `floorBodies`). The turn engine sets it;
     * unset, only a body's own veil holds.
     */
    getFloorBodies?: () => readonly DungeonEntity[];

    /**
     * The floor conditions, for a speed an ability holds only on a terrain
     * (Quark Drive on Electric Terrain). The turn engine sets it; unset, no
     * terrain is on the floor.
     */
    getFloorConditions?: () => readonly FloorConditionType[];

    private redrawIndicator(entity: DungeonEntity, statuses: EntityStatus[]): void {
        if (this.showIndicator) this.showIndicator(entity, statuses);
        else entity.updateStatusIndicator?.(statuses);
    }

    /**
     * Try to apply a status. Returns true when it stuck.
     * Whether it is refused is `statusRefused`'s answer, the one rule the
     * partner AI reads too. Bosses take timed statuses
     * at halved duration, further capped per status (doc 03 §1: sleep caps
     * at 1 turn), except a `bossFullDuration` row (Perish Song), which a
     * boss that takes it at all takes at full length.
     *
     * `source` is whoever inflicted it and `data` is the state's own payload
     * (the Encore'd move name). Both end up in `EntityStatus.data` for the
     * G4b states that remember their author — a Leech Seed with no seeder
     * has nowhere to send the HP, so it is refused rather than laid inert.
     *
     * `options.turns` is a move's own length for the state (a trapping
     * move's hold, `MoveTrap.turns`), drawn in place of the table's.
     */
    apply(
        entity: DungeonEntity,
        type: StatusType,
        addMessage?: AddMessage,
        source?: DungeonEntity,
        data?: EntityStatus['data'],
        options?: ApplyStatusOptions,
    ): boolean {
        const meta = STATUS_META[type];
        // All entry routes share this refusal, before any duration RNG draw.
        const refuse = (): false => {
            addMessage?.(statusUnaffectedMessage(entity));
            return false;
        };

        if (statusRefused(entity, type, source, data, this.getWeather?.(), this.getFloorBodies?.())) return refuse();

        entity.statuses ??= [];
        // Nightmare and Sleepless take the sleep they supersede OFF, and a
        // one-slot status the other member of its slot (see `supersededBy`),
        // only now that nothing refused them, so a refusal never costs the
        // holder the state it already had.
        const superseded = supersededBy(entity, type);
        for (const slept of superseded) this.remove(entity, slept);
        if (type === 'sleepless' && superseded.length > 0) {
            addMessage?.('dungeon.log.status.sleepless.woke', { name: who(entity) });
        }

        // Early Bird (sleep/yawn halved) and Natural Cure (nothing outlasts
        // five turns, including the untimed ones) act on the ROLLED number,
        // never on the draw: the roll above is consumed identically whether
        // or not the holder has one, so the seeded stream is unperturbed.
        // Beneficial states are the holder's own doing and are left alone —
        // a Natural Cure that expired its owner's Reflect early would be a
        // penalty wearing a cure's name.
        let turnsLeft = meta.duration ? this.rollDuration(options?.turns ?? meta.duration) : -1;
        if (isAffliction(type)) turnsLeft = abilityStatusDuration(entity, type, turnsLeft);
        if (entity.isBoss && turnsLeft > 0 && !meta.bossFullDuration) {
            // Boss caps (doc 03 §1): reduced (halved) durations, per-status cap
            turnsLeft = Math.max(1, Math.ceil(turnsLeft / 2));
            if (meta.bossMaxTurns !== undefined) {
                turnsLeft = Math.min(turnsLeft, meta.bossMaxTurns);
            }
        }
        const stored = { ...data, ...(source ? { sourceId: source.id } : {}) };
        entity.statuses.push({ type, turnsLeft, data: stored });
        addMessage?.(meta.applyMsg(who(entity), stored));
        this.redrawIndicator(entity, entity.statuses);

        // Steadfast: a cringe that lands on the holder leaves it faster than
        // it found it. Applied on the way IN rather than when the cringe is
        // consumed, so the speed is already up for the turn the flinch costs.
        if (type === 'cringe' && abilityBoostsSpeedOnCringe(entity)) {
            if (raiseTravelSpeedBase(entity.stats, BALANCE.abilities.speedLevelsPerBoost) !== 0) {
                addMessage?.('dungeon.log.ability.movement-speed-up', {
                    name: who(entity),
                    ability: abilityNamed(entity, 'cringeSpeedBoost'),
                });
            }
        }
        // Quick Feet: a harmful status on the holder moves it a level faster.
        this.syncHeldSpeed(entity, addMessage);
        return true;
    }

    /**
     * World-phase tick: damage-over-time, duration decrement, expiry.
     * Returns total HP damage to apply to the entity (caller owns HP/faint).
     *
     * `env` is what the three SOURCED states (Leech Seed, a Bind's
     * constriction, and Curse for its cadence) need to resolve who and
     * where: the board, in the two questions they ask of it. It is optional
     * so every existing caller — and every spec that only cares about a
     * poison tick — keeps working unchanged; without it those states simply
     * hold, which is also what a puppet client wants (doc 10 §2: enemy HP is
     * host-authoritative, and a local drain would fight the clamps).
     */
    tick(
        entity: DungeonEntity,
        addMessage?: AddMessage,
        env?: StatusTickEnv,
    ): { damage: number } {
        const result = this.tickStatuses(entity, addMessage, env);
        this.tickTravelSpeed(entity, addMessage);
        return result;
    }

    /**
     * The speed counters' half of a tick (`travel-speed.ts`): each timed
     * change counts down on the holder's own clock, and one ending says so
     * when it moved the level. No roll, so it is safe to run on a copy that
     * does not own the body's statuses (a puppet's enemies).
     */
    tickTravelSpeed(entity: DungeonEntity, addMessage?: AddMessage): void {
        // The held rises are checked again first: a status list written
        // whole (a party sync, a floor's clear) never passes `apply` or
        // `remove`, a Wonder Tile wipes a rise with every other change, and
        // the sky and the terrain change with no call here at all.
        this.syncHeldSpeed(entity, addMessage);
        const changed = tickTravelSpeedChanges(entity.stats);
        if (changed) addMessage?.(travelSpeedRestoredKey(changed), { name: who(entity) });
    }

    /**
     * The speed an ability HOLDS while its condition does, laid and lifted
     * here. Quick Feet (#6486, part 10): one level faster while the holder
     * has a harmful status. Protosynthesis and Quark Drive (#6486, part 15):
     * one level faster while the sun, or Electric Terrain, is on the floor
     * and the holder's highest stat is Speed. The bag's `weatherSpeed` items
     * (doc 88 §8 EX-3a, `exclusiveWeatherSpeeds`): one level faster for each
     * whose weather, Clear included, is on the floor. A rise is lifted when
     * its condition goes, when the ability is off (Gastro Acid), or when the
     * item has left the bag. It is a HELD travel-speed change tagged with
     * the ability or the item (`holdTravelSpeed`), so it sits beside the
     * timed ones and outlasts none of them. Called as a status lands
     * (`apply`), as one comes off (`remove`), and on every speed tick, which
     * is where a change of sky, terrain or bag is noticed. A
     * party member's mirror is left to its own client. No RNG.
     */
    syncHeldSpeed(entity: DungeonEntity, addMessage?: AddMessage): void {
        const stats = entity.stats;
        if (!stats || entity.isRemotePeer) return;
        const before = stats.travelSpeed ?? 1;
        const heldBefore = new Map((stats.travelSpeedChanges ?? [])
            .filter(change => change.held && change.ability)
            .map(change => [change.ability, change.stages]));
        const weather = this.getWeather?.();
        const rises = [
            abilityAfflictedSpeed(entity, hasAfflictingStatus(entity)),
            abilityHighestStatSpeed(entity, weather, activeTerrain(this.getFloorConditions?.() ?? [])),
            ...exclusiveWeatherSpeeds(stats, weather),
        ].filter((rise): rise is { ability: string; levels: number } => rise !== undefined);
        for (const change of stats.travelSpeedChanges ?? []) {
            if (change.held && change.ability && !rises.some(rise => rise.ability === change.ability)) {
                holdTravelSpeed(stats, change.ability, 0);
            }
        }
        for (const rise of rises) holdTravelSpeed(stats, rise.ability, rise.levels);
        const after = stats.travelSpeed ?? 1;
        const risen = rises.find(rise => rise.levels > (heldBefore.get(rise.ability) ?? 0));
        if (after > before && risen) {
            addMessage?.('dungeon.log.ability.movement-speed-up', { name: who(entity), ability: risen.ability });
        } else if (after < before) {
            addMessage?.(travelSpeedRestoredKey({ before, after }), { name: who(entity) });
        }
    }

    private tickStatuses(
        entity: DungeonEntity,
        addMessage: AddMessage | undefined,
        env: StatusTickEnv | undefined,
    ): { damage: number } {
        const statuses = entity.statuses;
        if (!statuses || statuses.length === 0) return { damage: 0 };

        // Hydration: while its weather holds, the holder's AFFLICTIONS wash
        // off every turn — no roll at all, so it draws nothing from the
        // seeded stream. Its own beneficial states are left standing, for
        // the same reason Natural Cure leaves them: a Reflect is not a
        // "status problem" to be cured of.
        if (abilityCuresInWeather(entity, env?.getWeather?.())) {
            const washed = statuses.filter(s => isAffliction(s.type));
            if (washed.length > 0) {
                for (const s of washed) this.remove(entity, s.type);
                this.redrawIndicator(entity, entity.statuses ?? []);
                addMessage?.('dungeon.log.ability.hydration', {
                    name: who(entity),
                    ability: abilityNamed(entity, 'weatherCure'),
                });
                return { damage: 0 };
            }
        }

        // Shed Skin ability: end-of-turn chance to clear ALL status conditions.
        // Owner-local roll on the seeded stream (this.rng) — netcode-safe: each
        // client ticks its own entities, host ticks enemies.
        // A cure berry's guard is no condition to shed (doc 07 §6).
        const cureChance = abilityEndTurnCureChance(entity);
        const shed = statuses.filter(s => !isBerryGuard(s.type));
        if (cureChance > 0 && shed.length > 0 && this.rng() < cureChance) {
            for (const s of shed) this.remove(entity, s.type);
            this.redrawIndicator(entity, entity.statuses ?? []);
            addMessage?.('dungeon.log.ability.shed-status', {
                name: who(entity),
                ability: abilityNamed(entity, 'endTurnCure'),
            });
            return { damage: 0 };
        }

        // Healer: a teammate near the body may cure its harmful status. The
        // draw is behind the ability's gate (a holder in reach and something
        // to cure), on the same owner-local stream as Shed Skin, so whoever
        // ticks this body rolls it: a party member's Healer cures the leader
        // on the leader's own client. Only the harmful statuses come off,
        // and the tick goes on with whatever is left.
        this.healerCure(entity, statuses, addMessage, env);

        let damage = 0;
        const expired: StatusType[] = [];
        let lethalSource: LogLine | undefined;
        // Asked once per tick, not per status: one body, one multiplier.
        const scale = env?.tickDamageScale?.(entity) ?? 1;

        for (const status of entity.statuses ?? []) {
            const dot = DOT_TABLE[status.type];
            if (dot) {
                status.data ??= {};
                status.data.tickCounter = (status.data.tickCounter ?? 0) + 1;
                if (dotBeatLands(dot, status.data.tickCounter)) {
                    // Poison Heal turns the beat into HP back; Heatproof
                    // halves a burn's; Magic Guard zeroes every one.
                    const bleed = abilityStatusBleed(entity, status.type);
                    if (bleed?.heal) this.healFromBleed(entity, scaleTickDamage(dot.damage, scale), addMessage);
                    const dealt = bleed?.heal ? 0 : scaleTickDamage(bledDamage(dot.damage, bleed?.scalar ?? 1), scale);
                    damage += dealt;
                    // A beat scaled to nothing stays silent — "the poison
                    // hurt X! (−0 HP)" would read as a bug, not as a knob.
                    if (dealt > 0) {
                        addMessage?.(
                            DOT_HURT_KEY[status.type] ?? 'dungeon.log.status.poison.hurt',
                            { name: who(entity), amount: dealt },
                        );
                    }
                }
            }

            // Ingrain's and Aqua Ring's regen (REGEN_TABLE). Heals rather
            // than reports, for the same reason Leech Seed heals its seeder
            // inline: `tick` answers in DAMAGE, and a negative one would be
            // silently dropped by every caller's `if (damage > 0)`.
            const regen = REGEN_TABLE[status.type];
            if (regen) this.tickRegen(entity, status, regen, addMessage);

            // The G4b sourced bleeds. Each answers with the damage it dealt
            // this tick and whether the state should end (the seeder gone,
            // the binder walked off) — the table above can't express either,
            // because both depend on where the two bodies are standing.
            const sourced = this.tickSourcedState(entity, status, addMessage, env, scale);
            damage += sourced.damage;
            if (!lethalSource && damage >= entity.stats.hp && entity.stats.hp > 0) {
                lethalSource = statusNameLine(status.type);
            }
            if (sourced.ended) {
                expired.push(status.type);
                continue;
            }

            // A state that costs exactly the holder's NEXT turn (cringe,
            // recharging: `'lostOnce'`) is spent by `canAct` on that turn and
            // never by this clock. The clock runs at the end of the turn that
            // laid it, so a Hyper Beam's recharge (or Truant's pause) laid
            // there was gone before the turn it was meant to cost (doc 83
            // §3.8). A cringe from a foe's hit is spent the same way.
            if (status.turnsLeft > 0 && STATUS_ACTIONS[status.type].turn !== 'lostOnce') {
                // Self-Curer IQ skill removes an extra turn per tick from a BAD
                // status (ends sooner). The holder's own beneficial states are
                // left alone, as Natural Cure leaves them in `apply`: a Self-Curer
                // that halved its owner's Aqua Ring cut 9-16 turns to 5-8, one
                // heal or two (Discord #bugs, 2026-12-09). Perish Song keeps its
                // full count too: its end is the faint, so a shorter one is no
                // cure, and in EoS no IQ skill changes it.
                const shortened = isAffliction(status.type) && status.type !== 'perishSong';
                const extra = shortened ? iqStatusDurationBonus(entity) : 0;
                status.turnsLeft = Math.max(0, status.turnsLeft - 1 - extra);
                if (status.turnsLeft === 0) {
                    expired.push(status.type);
                } else if (status.type === 'perishSong') {
                    // The countdown IS the move: say it out loud every turn,
                    // or the faint a few turns later reads as a bug.
                    addMessage?.('dungeon.log.status.perishSong.countdown', {
                        name: who(entity),
                        count: status.turnsLeft,
                    });
                }
            }
        }

        // Perish Song's zero is a faint, not an expiry. It is expressed as
        // damage rather than an HP write because the caller owns HP and the
        // faint pipeline behind it — the same contract poison already has,
        // so the leader's Reviver Seed and an enemy's death animation both
        // fire without this file knowing either exists.
        const perished = expired.includes('perishSong') && entity.stats.hp > 0;
        if (perished) {
            damage = Math.max(damage, entity.stats.hp);
            lethalSource ??= statusNameLine('perishSong');
        }

        // BEFORE the removals below: the defeat report reads the entity's
        // live `statuses` to say what it was suffering when it went down,
        // and a record taken after the expiry sweep would report a clean
        // sheet for the very state that killed it.
        if (lethalSource) env?.recordFatalDamage?.(entity, { source: lethalSource, damage });

        for (const type of expired) {
            this.remove(entity, type);
            const msg = STATUS_META[type].expireMsg(who(entity));
            if (msg) addMessage?.(msg);
            if (type === 'yawn' && !isAsleep(entity)) {
                this.apply(entity, 'sleep', addMessage);
            }
            // The nap's whole payout, and the only place it is ever paid:
            // reaching zero is what earns it, so a nap cut short by a hit, a
            // Wonder Tile or a Heal Seed leaves with nothing (those go
            // through `remove`, never through here).
            if (type === 'napping') this.wakeFromNap(entity, addMessage);
            if (type === 'perishSong') {
                addMessage?.('dungeon.log.status.perishSong.countdown', {
                    name: who(entity),
                    count: 0,
                });
            }
        }

        if (expired.length > 0) {
            this.redrawIndicator(entity, entity.statuses ?? []);
        }

        return { damage };
    }

    /**
     * Napping's payout (G4d), in the shipped Rest description's own words:
     * "later awakens with all HP restored and status problems healed."
     *
     * Both halves, and in that order. The cure is of the AFFLICTIONS only —
     * a Reflect the sleeper put up before lying down is not a "status
     * problem", the same reading Natural Cure and Hydration already use.
     *
     * HP is written here rather than returned as negative damage for the
     * same reason Ingrain's regen is: `tick` answers in damage, and every
     * caller drops a negative one on the floor.
     */
    private wakeFromNap(entity: DungeonEntity, addMessage: AddMessage | undefined): void {
        // Heal Block (dungeon moves 2/2) holds the HP back; the cure stands.
        const healed = isHealBlocked(entity) ? 0 : entity.stats.maxHp - entity.stats.hp;
        entity.stats.hp += healed;
        for (const status of [...(entity.statuses ?? [])]) {
            if (isAffliction(status.type)) this.remove(entity, status.type);
        }
        addMessage?.('dungeon.log.status.napping.expired', {
            name: who(entity),
            amount: healed,
        });
    }

    /**
     * One regen beat (REGEN_TABLE): `heal` back every `everyTurns` ticks,
     * clamped at full. Ingrain's root, which is the price of its regen, is
     * not here — it is two read-only gates in the engine (`isRooted`).
     */
    /** Poison Heal: a bleed's beat as HP back (none under Heal Block, none past full). */
    private healFromBleed(entity: DungeonEntity, amount: number, addMessage: AddMessage | undefined): void {
        const healed = Math.min(amount, entity.stats.maxHp - entity.stats.hp);
        if (healed <= 0 || isHealBlocked(entity)) return;
        entity.stats.hp += healed;
        addMessage?.('dungeon.log.ability.healed-by', {
            name: who(entity),
            ability: abilityNamed(entity, 'statusBleed'),
            amount: healed,
        });
    }

    private tickRegen(
        entity: DungeonEntity,
        status: EntityStatus,
        regen: RegenRule,
        addMessage: AddMessage | undefined,
    ): void {
        status.data ??= {};
        status.data.tickCounter = (status.data.tickCounter ?? 0) + 1;
        if (status.data.tickCounter % Math.max(1, regen.everyTurns) !== 0) return;
        const healed = Math.min(regen.heal, entity.stats.maxHp - entity.stats.hp);
        // Heal Block (dungeon moves 2/2): the beat passes and restores nothing.
        if (healed <= 0 || isHealBlocked(entity)) return;
        entity.stats.hp += healed;
        addMessage?.(regen.healedKey, {
            name: who(entity),
            amount: healed,
        });
    }

    /**
     * One tick of a state that only makes sense relative to ANOTHER body:
     * Leech Seed (drains to its seeder), a Bind/Wrap `immobilized` (the
     * binder squeezes), and Curse (a plain timed bleed, here because it
     * shares the cadence bookkeeping).
     *
     * Returns the damage dealt and whether the state has ENDED for a reason
     * the turn counter can't see — the seeder left the floor, the binder
     * stepped away. Nothing here moves HP onto the ticking entity; the
     * caller owns that (and its faint), exactly as it does for poison.
     *
     * `scale` is the body's tick multiplier (see `StatusTickEnv`), applied to
     * each beat BEFORE it is reported — a Leech Seed hands its seeder exactly
     * what it took, whatever the scale.
     */
    private tickSourcedState(
        entity: DungeonEntity,
        status: EntityStatus,
        addMessage: AddMessage | undefined,
        env: StatusTickEnv | undefined,
        scale = 1,
    ): { damage: number; ended: boolean } {
        if (status.type === 'curse') {
            return {
                damage: this.cadenceDamage(
                    status,
                    BALANCE.curseEveryTurns,
                    scaleTickDamage(curseBeatDamage(entity), scale),
                    d =>
                        addMessage?.('dungeon.log.status.curse.sapping', {
                            name: who(entity),
                            amount: d,
                        }),
                ),
                ended: false,
            };
        }

        // Both remaining states need the board. Without it they hold: no
        // drain, no free, no expiry-by-absence.
        if (!env) return { damage: 0, ended: false };
        const sourceId = status.data?.sourceId;

        if (status.type === 'leechSeed') {
            const seeder = sourceId ? env.getEntitiesById(sourceId) : undefined;
            // A seeder that fainted, was recruited away or left with the
            // floor takes its seed with it — better than a seed that sits
            // there draining into nothing for the rest of the run.
            if (!seeder || seeder.stats.hp <= 0) return { damage: 0, ended: true };
            // EoS only drains while the seeder is close enough to be pulling
            // on it: adjacent, or sharing the room. Across a floor it is
            // inert but still ON — walk back into the room and it resumes.
            if (!withinDrainRange(entity, seeder, env)) return { damage: 0, ended: false };
            const damage = this.cadenceDamage(
                status,
                BALANCE.leechSeedEveryTurns,
                scaleTickDamage(BALANCE.leechSeedDamage, scale),
                d => {
                    // A Heal-Blocked seeder still drains; the HP goes nowhere.
                    const healed = isHealBlocked(seeder) ? 0 : Math.min(d, seeder.stats.maxHp - seeder.stats.hp);
                    seeder.stats.hp += healed;
                    addMessage?.('dungeon.log.status.leechSeed.sapped', {
                        name: who(entity),
                        seeder: who(seeder),
                        amount: d,
                    });
                },
            );
            return { damage, ended: false };
        }

        if (status.type === 'immobilized') {
            // No sourceId = the ABILITY version (Arena Trap / Shadow Tag /
            // Magnet Pull, doc 16). Nobody is squeezing and nobody can walk
            // away, so it stays the plain timed hold it has always been.
            if (!sourceId) return { damage: 0, ended: false };
            const binder = env.getEntitiesById(sourceId);
            if (!binder || binder.stats.hp <= 0 || !isAdjacent(entity.position, binder.position)) {
                return { damage: 0, ended: true };
            }
            return {
                damage: this.cadenceDamage(
                    status,
                    BALANCE.bindEveryTurns,
                    scaleTickDamage(bindBeatDamage(entity), scale),
                    d =>
                        addMessage?.('dungeon.log.status.bind.squeezed', {
                            name: who(entity),
                            amount: d,
                        }),
                ),
                ended: false,
            };
        }

        // Wrap: the two let go together, and the one wrapped around the
        // other squeezes it as a Bind's binder does.
        if (status.type === 'wrapped' || status.type === 'wrapping') {
            if (!sourceId) return { damage: 0, ended: false };
            const partner = env.getEntitiesById(sourceId);
            if (!partner || !wrapHolds(entity, partner)) return { damage: 0, ended: true };
            if (status.type === 'wrapping') return { damage: 0, ended: false };
            return {
                damage: this.cadenceDamage(
                    status,
                    BALANCE.bindEveryTurns,
                    scaleTickDamage(bindBeatDamage(entity), scale),
                    d => addMessage?.('dungeon.log.status.bind.squeezed', { name: who(entity), amount: d }),
                ),
                ended: false,
            };
        }

        return { damage: 0, ended: false };
    }

    /**
     * Lay Wrap (EoS's `TryInflictWrappedStatus`): `target` is wrapped and
     * `user` is wrapped around it, for the same number of turns. All or
     * nothing: a user already in either state, or a target that refuses it,
     * leaves both as they were. `applyTo` is the caller's own way to lay a
     * state (the turn engine's, with its terrain and co-op hooks).
     */
    static layWrap(
        user: DungeonEntity,
        target: DungeonEntity,
        turns: readonly [number, number],
        applyTo: (body: DungeonEntity, type: StatusType, partner: DungeonEntity, turns: readonly [number, number]) => boolean,
    ): boolean {
        if (statusRefused(user, 'wrapping', target)) return false;
        if (!applyTo(target, 'wrapped', user, turns)) return false;
        const left = getStatuses(target).find(s => s.type === 'wrapped')?.turnsLeft ?? turns[1];
        applyTo(user, 'wrapping', target, [left, left]);
        return true;
    }

    /**
     * Let go of a wrap whose other half is gone: knocked out, moved off,
     * or already loose. Asked as the body's own turn starts, so a partner
     * that fell this round never costs it one more turn. A state with no
     * author (a co-op copy that heard it by name) ends by its own count.
     */
    private releaseWrap(entity: DungeonEntity, addMessage?: AddMessage): void {
        if (!this.getFloorBodies) return;
        for (const type of WRAP_STATES) {
            const sourceId = getStatuses(entity).find(s => s.type === type)?.data?.sourceId;
            if (sourceId === undefined) continue;
            const partner = this.getFloorBodies().find(body => body.id === sourceId);
            if (!partner || !wrapHolds(entity, partner)) this.cure(entity, type, addMessage);
        }
    }

    /**
     * Advance a state's own tick counter and return `damage` on the beats
     * where it fires. Separate from DOT_TABLE because these cadences are
     * BALANCE knobs rather than table rows, and because the Leech Seed beat
     * has to do something (heal the seeder) as well as report.
     */
    private cadenceDamage(
        status: EntityStatus,
        everyTurns: number,
        damage: number,
        onBeat: (damage: number) => void,
    ): number {
        status.data ??= {};
        status.data.tickCounter = (status.data.tickCounter ?? 0) + 1;
        if (status.data.tickCounter % Math.max(1, everyTurns) !== 0) return 0;
        // The counter advances either way — a beat scaled to nothing keeps
        // the cadence in phase, it just lands silently and drains nobody.
        if (damage <= 0) return 0;
        onBeat(damage);
        return damage;
    }

    /**
     * Whether the entity may act this turn. Emits the skip message itself.
     * Every rule is a `turn` row of `STATUS_ACTIONS`, walked in table order.
     * A one-turn state (cringe, recharging) is spent here.
     *
     * A hold (immobilized) is NOT here any more. It stops walking only, and
     * that is `walkBlocker`'s question, asked where a step is decided.
     */
    canAct(entity: DungeonEntity, addMessage?: AddMessage): boolean {
        // This is the body's own turn starting, which is what a recovery
        // guard waits for (RECOVERY_GUARDS). No draw.
        if (entity.stats.statusRecovery) entity.stats.statusRecovery = undefined;
        if (getStatuses(entity).length === 0) return true;
        this.releaseWrap(entity, addMessage);
        // A state that holds until this turn (Shell Trap's trap, Glaive
        // Rush's Wide Open) ends here, whether or not the turn is then
        // taken. No draw.
        for (const type of getStatuses(entity).map(s => s.type).filter(t => STATUS_META[t].endsAtOwnTurn)) {
            this.cure(entity, type, addMessage);
        }
        for (const [type, rule] of TURN_RULES) {
            if (!hasStatus(entity, type)) continue;
            const turn = rule.turn!;
            if (typeof turn === 'object') {
                const skips = this.rng() < turn.skipChance();
                if (turn.neverTwiceRunning) {
                    const held = getStatuses(entity).find(s => s.type === type);
                    const rested = held?.data?.skippedLastTurn === true;
                    if (held) held.data = { ...held.data, skippedLastTurn: skips && !rested };
                    if (rested) continue;
                }
                if (!skips) continue;
            } else if (turn === 'lostOnce') {
                this.remove(entity, type);
                this.redrawIndicator(entity, entity.statuses ?? []);
            }
            if (rule.refusedKey) addMessage?.(rule.refusedKey, { name: who(entity) });
            return false;
        }
        return true;
    }

    /** Confusion roll — true means the chosen action should be redirected randomly. */
    confusionRoll(entity: DungeonEntity): boolean {
        return hasStatus(entity, 'confusion') && this.rng() < BALANCE.confusionRedirectChance;
    }

    /**
     * Wake a wild Pokémon that was asleep when the team arrived
     * (`sleepsUntilRoused`), with the line any sleep ends on. False on every
     * other body, one a move put to sleep included.
     */
    rouse(entity: DungeonEntity, addMessage?: AddMessage): boolean {
        return sleepsUntilRoused(entity) && this.cure(entity, 'sleep', addMessage);
    }

    /**
     * Hook for when the entity takes a damaging hit:
     * sleepers may wake, fire thaws freeze, any hit breaks petrification.
     */
    onDamaged(entity: DungeonEntity, addMessage?: AddMessage, moveType?: string): void {
        // A wild Pokémon asleep since the floor began always wakes, as in
        // Explorers of Sky, and draws nothing.
        let changed = this.rouse(entity, addMessage);
        if (hasStatus(entity, 'sleep') && this.rng() < BALANCE.wakeOnHitChance) {
            this.remove(entity, 'sleep');
            addMessage?.('dungeon.log.status.sleep.expired', { name: who(entity) });
            changed = true;
        }
        // A nap is broken by a hit on the SAME roll an ordinary sleep is —
        // rolled separately so the two never both draw on one hit, since a
        // Pokémon can only ever be in one of them (both are major and
        // `napping` does not supersede). Waking this way pays nothing: the
        // full heal is `wakeFromNap`'s and only the clock reaching zero
        // reaches it. That is the whole risk in casting Rest.
        if (hasStatus(entity, 'napping') && this.rng() < BALANCE.wakeOnHitChance) {
            this.remove(entity, 'napping');
            addMessage?.('dungeon.log.status.napping.disturbed', { name: who(entity) });
            changed = true;
        }
        // Nightmare is deliberately NOT here. A nightmare is slept through —
        // that is what makes it worse than the sleep it replaces, and it is
        // what the shipped description's "incapable of action" means for the
        // four turns it runs.
        if (hasStatus(entity, 'freeze') && moveType === 'Fire') {
            this.remove(entity, 'freeze');
            addMessage?.('dungeon.log.status.freeze.expired', { name: who(entity) });
            changed = true;
        }
        if (hasStatus(entity, 'petrified')) {
            this.remove(entity, 'petrified');
            addMessage?.('dungeon.log.status.petrified.expired', { name: who(entity) });
            changed = true;
        }
        if (changed) {
            this.redrawIndicator(entity, entity.statuses ?? []);
        }
    }

    /**
     * The guard a cure berry leaves on its eater (doc 07 §6), at its full
     * count: one already up starts again, and never adds up. Nothing refuses
     * it and nothing is rolled, so a berry moves no seeded draw. `turnsLeft`
     * is a parked run's saved count, put back without a line.
     */
    layBerryGuard(entity: DungeonEntity, guard: BerryGuard, addMessage?: AddMessage, turnsLeft: number = BALANCE.berryGuardTurns): void {
        const others = getStatuses(entity).filter(s => s.type !== guard);
        entity.statuses = [...others, { type: guard, turnsLeft, data: {} }];
        addMessage?.(STATUS_META[guard].applyMsg(who(entity)));
        this.redrawIndicator(entity, entity.statuses);
    }

    /**
     * Cure a specific status (berries, Heal Seed — doc 06 hooks call this).
     * `redraw: false` leaves the status row to the caller: a replicated cure
     * shows when its hit lands, not when its event arrives.
     */
    cure(entity: DungeonEntity, type: StatusType, addMessage?: AddMessage, { redraw = true } = {}): boolean {
        if (!hasStatus(entity, type)) return false;
        this.remove(entity, type);
        const msg = STATUS_META[type].expireMsg(who(entity));
        if (msg) addMessage?.(msg);
        if (redraw) this.redrawIndicator(entity, entity.statuses ?? []);
        return true;
    }

    /**
     * Wonder Tile (doc 07 §5): shake off every status a TILE is allowed to
     * cure, and leave the ones that need an item — see
     * `curableByWonderTile` for the rule and the reason per entry.
     *
     * Returns what it actually removed (in table order, so the log lines
     * are stable across peers), so the caller can say "nothing happened"
     * honestly rather than announcing a cure that cured nothing.
     *
     * No RNG: the tile is not a roll, which is what keeps it outside the
     * seeded-stream ordering the combat golden pins (doc 10 §2).
     */
    clearWonderTileCurable(entity: DungeonEntity, addMessage?: AddMessage): StatusType[] {
        const cured = getStatuses(entity)
            .map(s => s.type)
            .filter(curableByWonderTile)
            .slice(0, Math.max(0, BALANCE.wonderTileMaxStatusesCured));
        if (cured.length === 0) return [];
        for (const type of cured) {
            this.remove(entity, type);
            const msg = STATUS_META[type].expireMsg(who(entity));
            if (msg) addMessage?.(msg);
        }
        this.redrawIndicator(entity, entity.statuses ?? []);
        return cured;
    }

    /**
     * The team cures (Heal Bell, Aromatherapy, Refresh, Take Heart, Healing
     * Wish …): every AFFLICTION comes off, and the holder's own beneficial
     * states stay — "heals all status problems" is the shipped wording, and
     * a Reflect is not a problem, the same reading Hydration, Natural Cure
     * and a nap's payout use. Returns what came off, in the holder's order.
     * No RNG.
     */
    cureAfflictions(entity: DungeonEntity, addMessage?: AddMessage): StatusType[] {
        const cured = getStatuses(entity)
            .map(s => s.type)
            .filter(isAffliction);
        if (cured.length === 0) return [];
        for (const type of cured) {
            this.remove(entity, type);
            const msg = STATUS_META[type].expireMsg(who(entity));
            if (msg) addMessage?.(msg);
        }
        this.redrawIndicator(entity, entity.statuses ?? []);
        return cured;
    }

    /** Floor transition: clear every status (PMD rule). Stat stages reset separately. */
    clearAll(entity: DungeonEntity): void {
        // A new floor starts clean: no state, and nothing to recover from.
        entity.stats.statusRecovery = undefined;
        const cleared = entity.statuses ?? [];
        if (cleared.length) {
            entity.statuses = [];
            this.redrawIndicator(entity, []);
            for (const status of cleared) this.onRemoved?.(entity, status.type);
            this.syncHeldSpeed(entity);
        }
    }

    /** Healer's roll for `entity` (see `tickStatuses`). True when it cured. */
    private healerCure(
        entity: DungeonEntity,
        statuses: readonly EntityStatus[],
        addMessage: AddMessage | undefined,
        env: StatusTickEnv | undefined,
    ): boolean {
        const harmful = statuses.filter(s => MAJOR_STATUSES_AND_DROWSY.includes(s.type));
        if (harmful.length === 0) return false;
        const curer = abilityTeamCurer(entity, env?.getFloorBodies?.() ?? []);
        if (!curer || this.rng() >= curer.chance) return false;
        for (const s of harmful) this.remove(entity, s.type);
        this.redrawIndicator(entity, entity.statuses ?? []);
        addMessage?.('dungeon.log.ability.cured-teammate', {
            name: who(entity),
            source: who(curer.holder),
            ability: curer.ability,
        });
        return true;
    }

    private remove(entity: DungeonEntity, type: StatusType): void {
        const held = entity.statuses ?? [];
        const wrapped = WRAP_STATES.includes(type) ? held.find(s => s.type === type)?.data?.sourceId : undefined;
        entity.statuses = held.filter(s => s.type !== type);
        if (entity.statuses.length === held.length) return;
        const guarded = RECOVERY_GUARDS[type];
        if (guarded) {
            const recovering = entity.stats.statusRecovery ?? [];
            entity.stats.statusRecovery = [...recovering, ...guarded.filter(g => !recovering.includes(g))];
        }
        this.onRemoved?.(entity, type);
        // Wrap: whatever took one half off (its count, a cure, a Rapid Spin)
        // takes the other. A teammate player's body lets go on its own game.
        const partner = wrapped !== undefined ? this.getFloorBodies?.().find(body => body.id === wrapped) : undefined;
        if (partner && !partner.isRemotePeer) {
            for (const half of WRAP_STATES) {
                if (!getStatuses(partner).some(s => s.type === half && s.data?.sourceId === entity.id)) continue;
                this.remove(partner, half);
                this.redrawIndicator(partner, partner.statuses ?? []);
            }
        }
        // Quick Feet: the last harmful status gone takes its rise with it.
        // Quietly: the cure's own line is the news.
        if (isAffliction(type)) this.syncHeldSpeed(entity);
    }

    private rollDuration([min, max]: readonly [number, number]): number {
        return min + Math.floor(this.rng() * (max - min + 1));
    }
}

// `mapDexStatus` lives with the move rules now (the mechanics profile names
// the status each dex secondary lays); every importer of it here keeps working.
export { mapDexStatus } from '../../../../shared/lib/pokemon-data/move-rules/dex-status';
