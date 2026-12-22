import { BALANCE } from '../../../config/balance.config';
import type { StatusType } from '../../../types/status';
import { mapDexStatus } from './dex-status';
import {
    byId,
    resolveEffectChance,
    resolveLayers,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Status (doc 83 §3.11): a status move's own status or volatile (Thunder
 * Wave, Will-O-Wisp, Confuse Ray, Leech Seed), and a damaging move's
 * secondary status (Thunderbolt's paralysis, Scald's burn). Cringe is
 * `flinch.ts`'s and immobilize `trapping.ts`'s; every other status the
 * dungeon lays is here.
 *
 * Three Explorers of Sky tables live in this file, each the EoS layer of
 * doc 83 §2 for one field: a status move's accuracy
 * (`EOS_STATUS_MOVE_ACCURACY`), a damaging move's status chance
 * (`EOS_STATUS_PERCENT`) and the moves whose one secondary lays a status
 * drawn from a list (`RANDOM_STATUS_EFFECTS`). A move EoS never had is held
 * to `BALANCE.nonEosStatusChanceCap` instead (doc 83 §4.1).
 */

/** Statuses another rule file owns. */
const OWNED_ELSEWHERE: ReadonlySet<StatusType> = new Set<StatusType>(['cringe', 'immobilized']);

/** Whether `status` is this file's to roll. */
export function isStatusChanceStatus(status: StatusType | null): status is StatusType {
    return status !== null && !OWNED_ELSEWHERE.has(status);
}

/**
 * Explorers of Sky's accuracy for its status moves, in percent: the "Base
 * Accuracy" column of each move page's Mystery Dungeon table on Bulbapedia,
 * the Explorers of Time / Darkness / Sky row (read 2026-12-05). The
 * generated EoS data (`pmd-move-data.generated.ts`) only knows "Always Hit",
 * so before this table every one of these fell back to mainline's figure
 * (Thunder Wave 90 instead of 65, Swagger 85 instead of 100). The adapter
 * (`getPMDMove`) reads it under an override row and over the dex. The PP
 * column of the same rows agrees with the generated data for every move
 * here, which is the check that the right row was read.
 */
export const EOS_STATUS_MOVE_ACCURACY: Readonly<Record<string, number>> = {
    // Sleep
    spore: 88,
    sleeppowder: 80,
    hypnosis: 88,
    sing: 87,
    lovelykiss: 88,
    grasswhistle: 88,
    darkvoid: 88,
    // Paralysis
    thunderwave: 65,
    stunspore: 88,
    glare: 100,
    // Poison and burn
    toxic: 88,
    poisongas: 88,
    poisonpowder: 100,
    willowisp: 100,
    // Confusion and infatuation
    confuseray: 100,
    supersonic: 100,
    swagger: 100,
    attract: 75,
};

/** EoS's accuracy for a status move, in percent, or `undefined` when the table has no row. */
export function eosStatusMoveAccuracy(moveId: string): number | undefined {
    return byId(EOS_STATUS_MOVE_ACCURACY, moveId);
}

/**
 * Explorers of Sky's chance for a damaging move's status, in percent, keyed
 * by move id and the status it lays. Read from the ROM's constants as
 * pmdsky-debug names them (`symbols/overlay10.yml`, the `*_CHANCE` rows,
 * whose descriptions give each value), with the moves that share one from
 * `symbols/overlay29/move_effects.yml` (`DoMoveDamageParalyze15/20`,
 * `DoMoveDamageBurn10`, `DoMoveDamageFreeze15`, `DoMoveDamageConfuse10/30`,
 * `DoMoveDamagePoison18/40`). Mainline's are not EoS's: Thunderbolt
 * paralyzes 15% of the time, not 10%, and Body Slam 15%, not 30%.
 *
 * Every EoS move with a dex status secondary has a row, except the two whose
 * EoS handler names no chance constant (`EOS_STATUS_UNSOURCED`).
 * `status-moves.spec.ts` fails when a new one turns up without either.
 */
export const EOS_STATUS_PERCENT: Readonly<Record<string, Partial<Record<StatusType, number>>>> = {
    // FLAMETHROWER_BURN_CHANCE (DoMoveDamageBurn10)
    flamethrower: { burn: 10 },
    fireblast: { burn: 10 },
    heatwave: { burn: 10 },
    ember: { burn: 10 },
    firepunch: { burn: 10 },
    // FLAME_WHEEL_BURN_CHANCE (DoMoveDamageBurn10FlameWheel)
    flamewheel: { burn: 10 },
    lavaplume: { burn: 10 },
    blazekick: { burn: 10 }, // BLAZE_KICK_BURN_CHANCE
    flareblitz: { burn: 25 }, // FLARE_BLITZ_BURN_CHANCE
    firefang: { burn: 25 }, // FLARE_BLITZ_BURN_CHANCE, which Fire Fang shares
    sacredfire: { burn: 50 }, // SACRED_FIRE_BURN_CHANCE
    // POWDER_SNOW_FREEZE_CHANCE (DoMoveDamageFreeze15)
    powdersnow: { freeze: 15 },
    blizzard: { freeze: 15 },
    icepunch: { freeze: 15 },
    icebeam: { freeze: 15 },
    icefang: { freeze: 15 }, // ICE_FANG_FREEZE_CHANCE
    thunderbolt: { paralysis: 15 }, // THUNDERBOLT_PARALYZE_CHANCE
    thundershock: { paralysis: 10 }, // THUNDERSHOCK_PARALYZE_CHANCE
    thunderfang: { paralysis: 10 }, // THUNDER_FANG_PARALYZE_CHANCE
    // THUNDER_PARALYZE_CHANCE (DoMoveDamageParalyze20)
    thunder: { paralysis: 20 },
    thunderpunch: { paralysis: 20 },
    forcepalm: { paralysis: 20 },
    discharge: { paralysis: 20 },
    // LICK_PARALYZE_CHANCE (DoMoveDamageParalyze15)
    lick: { paralysis: 15 },
    spark: { paralysis: 15 },
    bodyslam: { paralysis: 15 },
    dragonbreath: { paralysis: 15 },
    bounce: { paralysis: 30 }, // BOUNCE_PARALYZE_CHANCE
    secretpower: { paralysis: 30 }, // SECRET_POWER_EFFECT_CHANCE
    // EoS's Volt Tackle is DoMoveDamageWithRecoil (with Take Down and Brave
    // Bird): recoil, and no paralysis at all.
    volttackle: { paralysis: 0 },
    // PSYBEAM_CONFUSE_CHANCE (DoMoveDamageConfuse10)
    psybeam: { confusion: 10 },
    signalbeam: { confusion: 10 },
    confusion: { confusion: 10 },
    chatter: { confusion: 10 },
    rockclimb: { confusion: 10 },
    // DIZZY_PUNCH_CONFUSE_CHANCE (DoMoveDamageConfuse30)
    dizzypunch: { confusion: 30 },
    waterpulse: { confusion: 30 },
    // SMOG_POISON_CHANCE (DoMoveDamagePoison40)
    smog: { poison: 40 },
    crosspoison: { poison: 40 },
    gunkshot: { poison: 40 },
    poisonjab: { poison: 40 },
    // POISON_STING_POISON_CHANCE (DoMoveDamagePoison18)
    poisonsting: { poison: 18 },
    sludge: { poison: 18 },
    sludgebomb: { poison: 18 },
    twineedle: { poison: 20 }, // TWINEEDLE_POISON_CHANCE
    poisontail: { poison: 10 }, // POISON_TAIL_POISON_CHANCE
    // POISON_FANG_POISON_CHANCE (DoMovePoisonFang). The constant gives the
    // chance only; the status is the dex's bad poison.
    poisonfang: { badPoison: 30 },
};

/**
 * EoS moves with a status secondary whose EoS handler has its own function
 * and pmdsky-debug names no chance constant for it (`DoMoveZapCannon`,
 * `DoMoveDynamicPunch`). No EoS figure was found to replace the dex's 100%,
 * so it stands until one is transcribed.
 */
export const EOS_STATUS_UNSOURCED: readonly string[] = ['zapcannon', 'dynamicpunch'];

/**
 * The turn-costing statuses of doc 83 §4.1 and §5.1 that this file lays:
 * the ones a non-EoS move's chance is capped for. Burn and poison cost no
 * turn, so a non-EoS move keeps its dex chance for them (Barb Barrage's 50%
 * poison, Mortal Spin's 100%).
 */
export const CAPPED_STATUSES: readonly StatusType[] = ['sleep', 'paralysis', 'freeze', 'confusion'];

/**
 * A secondary that lays one status drawn from a list, which the dex writes
 * as a chance with no status (its `onHit` picks). Tri Attack is EoS's
 * (`DoMoveTriAttack`, `TRI_ATTACK_STATUS_CHANCE` 20%); Dire Claw is a gen-8
 * move and takes the cap, because two of its three are turn-costing.
 */
export const RANDOM_STATUS_EFFECTS: Readonly<Record<string, readonly StatusType[]>> = {
    triattack: ['paralysis', 'burn', 'freeze'],
    direclaw: ['poison', 'paralysis', 'sleep'],
};

/** EoS's chance for a `RANDOM_STATUS_EFFECTS` move, in percent. */
export const EOS_RANDOM_STATUS_PERCENT: Readonly<Record<string, number>> = {
    triattack: 20, // TRI_ATTACK_STATUS_CHANCE
};

/** The statuses a move's random-status secondary picks from, or `null`. */
export function randomStatusChoices(moveId: string): readonly StatusType[] | null {
    return byId(RANDOM_STATUS_EFFECTS, moveId) ?? null;
}

/**
 * A secondary that lays ONE named state, which the dex writes as a chance
 * with no status because its `onHit` adds the volatile (Throat Chop's
 * `throatchop`). Unlike `RANDOM_STATUS_EFFECTS` there is nothing to pick, so
 * no draw beyond the chance's own: the profile's `lays` carries the state.
 */
export const FIXED_STATUS_EFFECTS: Readonly<Record<string, StatusType>> = {
    throatchop: 'throatChop', // doc 83 §3.11, #7114
};

/** The state a move's chance-only secondary lays (`FIXED_STATUS_EFFECTS`), or `null`. */
export function fixedStatusEffect(moveId: string): StatusType | null {
    return byId(FIXED_STATUS_EFFECTS, moveId) ?? null;
}

/**
 * A secondary the dex writes as a bare chance whose `onHit` lays a status
 * only on a target whose stats rose earlier that turn (doc 83 §3.11, #7114):
 * the status in the dex's own ids, as a secondary that laid it would name
 * it. The mechanics read such a secondary as that status's, marked
 * `whenStatsRose`, so its chance is this file's (Alluring Voice's confusion
 * held to the §4.1 cap, Burning Jealousy's burn at the dex's 100%), and
 * combat lays it only on a target the turn engine saw raised
 * (`TurnEngineContext.statsRoseThisTurn`).
 */
export const STATS_ROSE_STATUS_EFFECTS: Readonly<Record<string, { readonly status?: string; readonly volatileStatus?: string }>> = {
    alluringvoice: { volatileStatus: 'confusion' },
    burningjealousy: { status: 'brn' },
};

/** The status a move's bare secondary lays on a raised target, or `null`. */
export function statsRoseStatus(moveId: string): { readonly status?: string; readonly volatileStatus?: string } | null {
    return byId(STATS_ROSE_STATUS_EFFECTS, moveId) ?? null;
}

/** The dex's top-level major status, as combat reads it for a status move. */
export function resolveStatus(input: MoveRuleInput): Resolved<string | null> {
    return resolveLayers({ dex: input.dex?.status ?? null });
}

/**
 * The dex's top-level volatile: a status move's (Confuse Ray), or the trap a
 * damaging move lays on every landed hit (Wrap's `partiallytrapped`).
 */
export function resolveVolatileStatus(input: MoveRuleInput): Resolved<string | null> {
    const volatile = input.dex?.volatileStatus;
    return resolveLayers({ dex: volatile ? String(volatile) : null });
}

/**
 * The dex's `self.volatileStatus` ids this game lays on the move's user, and
 * the state each one is. A whitelist, as `mapDexStatus` is: `mustrecharge`
 * is `resolveRecharge`'s, and the rest (Outrage's `lockedmove`, Rage, Uproar)
 * are not states here.
 */
const DEX_SELF_STATUS: Readonly<Record<string, StatusType>> = {
    // Glaive Rush (doc 83 §3.11): until its next turn the user is hit by
    // every strike, for double damage.
    glaiverush: 'wideOpen',
    // Roost (doc 98): a Flying user is no Flying type until its next turn.
    // Explorers of Sky does the same (pmdsky-debug's `statuses.roost`, which
    // keeps the original types to put back).
    roost: 'roosting',
};

/**
 * The state a move lays on its own user once it worked, a damaging move by
 * landing a hit and Roost by healing (doc 83 §3.11): override, then the dex's `self.volatileStatus` through
 * `DEX_SELF_STATUS`.
 */
export function resolveSelfStatus(input: MoveRuleInput): Resolved<StatusType | null> {
    const volatile = input.dex?.self?.volatileStatus;
    return resolveLayers({
        override: input.mechanics?.selfStatus,
        dex: volatile ? byId(DEX_SELF_STATUS, String(volatile)) ?? null : null,
    });
}

/**
 * The moves whose landed hit lays a state only on a target that has already
 * used a move this turn, and the state (doc 83 §3.11). The dex carries this
 * as code (Core Enforcer's `onHit` asks `queue.willMove`), not as a field,
 * so it is this game's rule layer. Core Enforcer: the main series' Gastro
 * Acid, which is this game's `gastroAcid`.
 */
const MOVED_TARGET_STATUS: Readonly<Record<string, StatusType>> = {
    coreenforcer: 'gastroAcid',
};

/**
 * The state a damaging move's landed hit lays on a target that has already
 * used a move this turn (doc 83 §3.11): override, then `MOVED_TARGET_STATUS`.
 * What "already moved" means in a dungeon round is the turn engine's
 * (`TurnEngineContext.hasActedThisTurn`).
 */
export function resolveMovedTargetStatus(input: MoveRuleInput): Resolved<StatusType | null> {
    return resolveLayers({
        override: input.mechanics?.movedTargetStatus,
        rule: byId(MOVED_TARGET_STATUS, input.id),
        dex: null,
    });
}

/**
 * Doc 83 §4.1's cap for a move EoS never had, 0 to 1:
 * `BALANCE.nonEosStatusChanceCap` when one of `statuses` costs turns and
 * the dex chance is above the cap, nothing (the dex stands) otherwise.
 */
export function statusRuleChance(statuses: readonly StatusType[], dexPercent: number): number | undefined {
    if (!statuses.some(status => CAPPED_STATUSES.includes(status))) return undefined;
    const dex = dexPercent / 100;
    return dex > BALANCE.nonEosStatusChanceCap ? BALANCE.nonEosStatusChanceCap : undefined;
}

/**
 * The dungeon's chance for a dex secondary laying `status`, 0 to 1, before
 * Serene Grace: the override row's `pmdEffectChance`, then EoS's own
 * (`EOS_STATUS_PERCENT`), then, for a move EoS never had, the cap, then the
 * dex.
 */
export function statusEffectChance(input: MoveRuleInput, status: StatusType, dexPercent: number): Resolved<number> {
    return resolveEffectChance(
        input,
        status,
        dexPercent,
        byId(EOS_STATUS_PERCENT, input.id)?.[status],
        input.isEos ? undefined : statusRuleChance([status], dexPercent),
    );
}

/**
 * The chance for a `RANDOM_STATUS_EFFECTS` secondary, 0 to 1: EoS's own,
 * then the cap for a move EoS never had, then the dex. There is no override
 * key for it (`pmdEffectChance` is keyed by one status).
 */
export function randomStatusEffectChance(input: MoveRuleInput, choices: readonly StatusType[], dexPercent: number): Resolved<number> {
    return resolveEffectChance(
        input,
        null,
        dexPercent,
        byId(EOS_RANDOM_STATUS_PERCENT, input.id),
        input.isEos ? undefined : statusRuleChance(choices, dexPercent),
    );
}

export const statusChanceRule: MoveCategoryRule = {
    category: 'status-chance',
    matches: (_input, fields) =>
        isStatusChanceStatus(fields.status ? mapDexStatus(fields.status) : null) ||
        isStatusChanceStatus(fields.volatileStatus ? mapDexStatus(fields.volatileStatus) : null) ||
        fields.selfStatus !== null ||
        fields.movedTargetStatus !== null ||
        fields.effects.some(effect => isStatusChanceStatus(effect.lays) || effect.laysOneOf !== null),
};
