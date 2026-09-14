import type { TypeName } from '@pkmn/data';
import { getItemDef } from '../../../config/item-registry';
import { gameplayRng } from '../rng';
import { BALANCE } from '../../../config/balance.config';
import { abilityBlocksStatus, abilityEndTurnCureChance } from './ability-engine';
import { iqBlocksStatus, iqStatusDurationBonus } from './iq-skills';
import type { DungeonEntity, EntityStatus, StatusType } from './entity-types';

type AddMessage = (msg: string) => void;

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
    /** Major statuses are mutually exclusive (PMD rule); volatiles stack. */
    major: boolean;
    /**
     * A state the holder put on ITSELF (the G4a defensive half). Everything
     * that asks "is this Pokémon statused?" — the enemy AI's status-move
     * heuristic, any future debuff read — means the afflictions, so it asks
     * `hasAfflictingStatus` rather than `statuses.length`.
     */
    beneficial?: boolean;
    /** [min, max] turns rolled on application; null = until cured / floor end. */
    duration: [number, number] | null;
    /** Types that can never receive this status. */
    immuneTypes: TypeName[];
    /** Bosses never receive this status at all (doc 03 §1: "no petrify"). */
    bossBlocked?: boolean;
    /** Hard turn cap on bosses, applied after the halved-duration rule. */
    bossMaxTurns?: number;
    applyMsg: (name: string) => string;
    expireMsg: (name: string) => string;
}

export const STATUS_META: Record<StatusType, StatusMeta> = {
    sleep: {
        label: 'Sleep',
        glyph: '💤',
        icon: 'Sleep.None',
        major: true,
        duration: [3, 6],
        immuneTypes: [],
        bossMaxTurns: 1,
        applyMsg: n => `${n} fell asleep!`,
        expireMsg: n => `${n} woke up!`,
    },
    poison: {
        label: 'Poison',
        glyph: '🟣',
        icon: 'Skull_Green.None',
        major: true,
        duration: null,
        immuneTypes: ['Poison', 'Steel'],
        applyMsg: n => `${n} was poisoned!`,
        expireMsg: n => `${n} recovered from the poison!`,
    },
    badPoison: {
        label: 'Bad Poison',
        glyph: '☠️',
        icon: 'Skull_Purple.None',
        major: true,
        duration: null,
        immuneTypes: ['Poison', 'Steel'],
        applyMsg: n => `${n} was badly poisoned!`,
        expireMsg: n => `${n} recovered from the poison!`,
    },
    burn: {
        label: 'Burn',
        glyph: '🔥',
        icon: 'Burn.None',
        major: true,
        duration: null,
        immuneTypes: ['Fire'],
        applyMsg: n => `${n} was burned!`,
        expireMsg: n => `${n}'s burn healed!`,
    },
    paralysis: {
        label: 'Paralysis',
        glyph: '⚡',
        icon: 'Cycle_Yellow.None',
        major: true,
        duration: [4, 7],
        immuneTypes: ['Electric'],
        applyMsg: n => `${n} is paralyzed! It may be unable to act!`,
        expireMsg: n => `${n}'s paralysis wore off!`,
    },
    freeze: {
        label: 'Freeze',
        glyph: '❄️',
        icon: 'Freeze.None',
        major: true,
        duration: [3, 5],
        immuneTypes: ['Ice'],
        bossMaxTurns: 1,
        applyMsg: n => `${n} was frozen solid!`,
        expireMsg: n => `${n} thawed out!`,
    },
    confusion: {
        label: 'Confusion',
        glyph: '💫',
        icon: 'Confuse.None',
        major: false,
        duration: [4, 7],
        immuneTypes: [],
        applyMsg: n => `${n} became confused!`,
        expireMsg: n => `${n} snapped out of confusion!`,
    },
    yawn: {
        label: 'Yawn',
        glyph: '🥱',
        icon: 'Yawn.None',
        major: false,
        duration: [3, 3],
        immuneTypes: [],
        bossMaxTurns: 2,
        applyMsg: n => `${n} was made drowsy!`,
        expireMsg: n => `${n} is no longer drowsy.`,
    },
    cringe: {
        label: 'Cringe',
        glyph: '😖',
        icon: 'X_Gray.None',
        major: false,
        duration: [1, 1],
        immuneTypes: [],
        applyMsg: n => `${n} cringed!`,
        expireMsg: () => '',
    },
    recharging: {
        label: 'Recharging',
        glyph: '😮‍💨',
        icon: 'Cycle_White.None',
        major: false,
        duration: [1, 1],
        immuneTypes: [],
        applyMsg: n => `${n} must recharge!`,
        expireMsg: () => '',
    },
    petrified: {
        label: 'Petrified',
        glyph: '🗿',
        icon: 'Shield_Tan.None',
        major: true,
        duration: [10, 10],
        immuneTypes: [],
        bossBlocked: true,
        applyMsg: n => `${n} was petrified!`,
        expireMsg: n => `${n} is no longer petrified.`,
    },
    immobilized: {
        label: 'Immobilized',
        glyph: '🕸️',
        icon: 'X_Green.None',
        major: false,
        duration: [2, 4],
        immuneTypes: [],
        bossBlocked: true,
        applyMsg: n => `${n} was immobilized!`,
        expireMsg: n => `${n} broke free!`,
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
        applyMsg: n => `${n} protected itself!`,
        expireMsg: n => `${n}'s protection wore off!`,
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
        applyMsg: n => `${n} is shielded against physical moves!`,
        expireMsg: n => `${n}'s Reflect faded.`,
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
        applyMsg: n => `${n} is shielded against special moves!`,
        expireMsg: n => `${n}'s Light Screen faded.`,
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
        applyMsg: n => `${n} is covered by a veil!`,
        expireMsg: n => `${n}'s Safeguard wore off!`,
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
        applyMsg: n => `${n} became shrouded in mist!`,
        expireMsg: n => `${n}'s Mist lifted.`,
    },
};

/** Damage-over-time cadence: deal `damage` every `everyTurns` world ticks. */
const DOT_TABLE: Partial<Record<StatusType, { damage: number; everyTurns: number }>> = {
    poison: { damage: 1, everyTurns: 2 },
    badPoison: { damage: 2, everyTurns: 2 },
    burn: { damage: 2, everyTurns: 3 },
};


export function getStatuses(entity: DungeonEntity): EntityStatus[] {
    return entity.statuses ?? [];
}

export function hasStatus(entity: DungeonEntity, type: StatusType): boolean {
    return getStatuses(entity).some(s => s.type === type);
}

export function hasAnyStatus(entity: DungeonEntity): boolean {
    return getStatuses(entity).length > 0;
}

/**
 * Is anything actually WRONG with this entity? The defensive half (Protect,
 * the screens, Safeguard, Mist) lives in the same array, so a plain
 * `statuses.length` reads a Reflect as an affliction — which is how a
 * screened-up foe would have gone from "worth a Thunder Wave" to "already
 * statused, don't bother" for the AI.
 */
export function hasAfflictingStatus(entity: DungeonEntity): boolean {
    return getStatuses(entity).some(s => !STATUS_META[s.type].beneficial);
}

/**
 * Protect family (Protect / Detect / King's Shield / Spiky Shield / Baneful
 * Bunker): the holder takes no damage and no status FROM MOVES. Traps, items,
 * weather and the belly clock all still reach it — PMD only ever guarded
 * against moves.
 */
export function isMoveProof(entity: DungeonEntity): boolean {
    return hasStatus(entity, 'protect');
}

/**
 * Damage multiplier the target's screens let through for a move of this
 * category. Reflect covers Physical (the regular attack included — it is
 * cast with Tackle's Physical category), Light Screen covers Special.
 */
export function screenScalarFor(entity: DungeonEntity, category?: string): number {
    if (category === 'Physical' && hasStatus(entity, 'reflect')) return BALANCE.screenDamageScalar;
    if (category === 'Special' && hasStatus(entity, 'lightScreen')) {
        return BALANCE.screenDamageScalar;
    }
    return 1;
}

/**
 * Mist: a FOE cannot lower the holder's stat stages. Self-inflicted drops
 * (Overheat's own Sp. Atk fall) still land, same rule as Clear Body.
 */
export function mistBlocksStatDrop(target: DungeonEntity, source?: DungeonEntity): boolean {
    return !!source && source.id !== target.id && hasStatus(target, 'mist');
}

/**
 * PMD status condition engine (design doc 07). Pure logic — no Phaser.
 * All randomness flows through the injected rng so tests (and later the
 * M2 seeded-RNG determinism work) can pin outcomes.
 */
export class StatusEngine {
    constructor(private readonly rng: () => number = gameplayRng) {}

    /**
     * Try to apply a status. Returns true when it stuck.
     * Checks, in order: type immunity, boss block (petrify), held-item
     * immunity, duplicate, one-major-at-a-time. Bosses take timed statuses
     * at halved duration, further capped per status (doc 03 §1: sleep caps
     * at 1 turn).
     */
    apply(entity: DungeonEntity, type: StatusType, addMessage?: AddMessage): boolean {
        const meta = STATUS_META[type];

        if (entity.stats.types.some(t => meta.immuneTypes.includes(t))) {
            addMessage?.(`It doesn't affect ${entity.speciesName}...`);
            return false;
        }
        if (entity.isBoss && meta.bossBlocked) {
            addMessage?.(`${entity.speciesName} shrugged it off!`);
            return false;
        }
        if (this.isItemImmune(entity, type)) {
            return false;
        }
        // Ability status immunity (Limber, Immunity, Insomnia, Own Tempo,
        // Inner Focus, Water Veil, Magma Armor, Vital Spirit) — one chokepoint
        // covers moves, secondaries, contact abilities, traps, and orbs.
        if (abilityBlocksStatus(entity, type)) {
            addMessage?.(`${entity.speciesName} is protected by its ${entity.stats.ability}!`);
            return false;
        }
        // IQ-skill status immunity (Nonsleeper → sleep/yawn).
        if (iqBlocksStatus(entity, type)) {
            addMessage?.(`${entity.speciesName}'s IQ shrugged off the ${STATUS_META[type].label}!`);
            return false;
        }
        // Safeguard (doc 30 §1.1): no NEW major status while the veil is up.
        // Deliberately major-only — Yawn still lands, and the sleep it turns
        // into is what Safeguard actually refuses, exactly as in EoS.
        if (meta.major && hasStatus(entity, 'safeguard')) {
            addMessage?.(`${entity.speciesName} is protected by Safeguard!`);
            return false;
        }

        entity.statuses ??= [];
        if (hasStatus(entity, type)) return false;
        if (meta.major && entity.statuses.some(s => STATUS_META[s.type].major)) {
            // One major status at a time (PMD rule)
            return false;
        }

        let turnsLeft = meta.duration ? this.rollDuration(meta.duration) : -1;
        if (entity.isBoss && turnsLeft > 0) {
            // Boss caps (doc 03 §1): reduced (halved) durations, per-status cap
            turnsLeft = Math.max(1, Math.ceil(turnsLeft / 2));
            if (meta.bossMaxTurns !== undefined) {
                turnsLeft = Math.min(turnsLeft, meta.bossMaxTurns);
            }
        }
        entity.statuses.push({ type, turnsLeft, data: {} });
        addMessage?.(meta.applyMsg(entity.speciesName));
        entity.updateStatusIndicator?.(entity.statuses);
        return true;
    }

    /**
     * World-phase tick: damage-over-time, duration decrement, expiry.
     * Returns total HP damage to apply to the entity (caller owns HP/faint).
     */
    tick(entity: DungeonEntity, addMessage?: AddMessage): { damage: number } {
        const statuses = entity.statuses;
        if (!statuses || statuses.length === 0) return { damage: 0 };

        // Shed Skin ability: end-of-turn chance to clear ALL status conditions.
        // Owner-local roll on the seeded stream (this.rng) — netcode-safe: each
        // client ticks its own entities, host ticks enemies.
        const cureChance = abilityEndTurnCureChance(entity);
        if (cureChance > 0 && this.rng() < cureChance) {
            for (const s of [...statuses]) this.remove(entity, s.type);
            entity.updateStatusIndicator?.(entity.statuses ?? []);
            addMessage?.(`${entity.speciesName} shed its status with ${entity.stats.ability}!`);
            return { damage: 0 };
        }

        let damage = 0;
        const expired: StatusType[] = [];

        for (const status of statuses) {
            const dot = DOT_TABLE[status.type];
            if (dot) {
                status.data ??= {};
                status.data.tickCounter = (status.data.tickCounter ?? 0) + 1;
                if (status.data.tickCounter % dot.everyTurns === 0) {
                    damage += dot.damage;
                    const label = status.type === 'burn' ? 'burn' : 'poison';
                    addMessage?.(
                        `The ${label} hurt ${entity.speciesName}! (−${dot.damage} HP)`,
                    );
                }
            }

            if (status.turnsLeft > 0) {
                // Self-Curer IQ skill removes an extra turn per tick (ends sooner).
                status.turnsLeft = Math.max(0, status.turnsLeft - 1 - iqStatusDurationBonus(entity));
                if (status.turnsLeft === 0) {
                    expired.push(status.type);
                }
            }
        }

        for (const type of expired) {
            this.remove(entity, type);
            const msg = STATUS_META[type].expireMsg(entity.speciesName);
            if (msg) addMessage?.(msg);
            if (type === 'yawn' && !hasStatus(entity, 'sleep')) {
                this.apply(entity, 'sleep', addMessage);
            }
        }

        if (expired.length > 0) {
            entity.updateStatusIndicator?.(entity.statuses ?? []);
        }

        return { damage };
    }

    /**
     * Whether the entity may act this turn. Emits the skip message itself.
     * Cringe is consumed here (it only ever skips one turn).
     */
    canAct(entity: DungeonEntity, addMessage?: AddMessage): boolean {
        if (hasStatus(entity, 'cringe')) {
            this.remove(entity, 'cringe');
            entity.updateStatusIndicator?.(entity.statuses ?? []);
            addMessage?.(`${entity.speciesName} flinched and couldn't act!`);
            return false;
        }
        // Hyper Beam / Giga Impact aftermath — consumed like cringe (one
        // skipped turn), applied by the resolver on a successful hit
        if (hasStatus(entity, 'recharging')) {
            this.remove(entity, 'recharging');
            entity.updateStatusIndicator?.(entity.statuses ?? []);
            addMessage?.(`${entity.speciesName} must recharge!`);
            return false;
        }
        if (hasStatus(entity, 'sleep')) {
            addMessage?.(`${entity.speciesName} is fast asleep.`);
            return false;
        }
        if (hasStatus(entity, 'freeze')) {
            addMessage?.(`${entity.speciesName} is frozen solid!`);
            return false;
        }
        if (hasStatus(entity, 'immobilized')) {
            addMessage?.(`${entity.speciesName} is immobilized and can't move!`);
            return false;
        }
        if (hasStatus(entity, 'petrified')) {
            addMessage?.(`${entity.speciesName} is petrified and can't act!`);
            return false;
        }
        if (hasStatus(entity, 'paralysis') && this.rng() < BALANCE.paralysisSkipChance) {
            addMessage?.(`${entity.speciesName} is paralyzed! It can't act!`);
            return false;
        }
        return true;
    }

    /** Confusion roll — true means the chosen action should be redirected randomly. */
    confusionRoll(entity: DungeonEntity): boolean {
        return hasStatus(entity, 'confusion') && this.rng() < BALANCE.confusionRedirectChance;
    }

    /**
     * Hook for when the entity takes a damaging hit:
     * sleepers may wake, fire thaws freeze, any hit breaks petrification.
     */
    onDamaged(entity: DungeonEntity, addMessage?: AddMessage, moveType?: string): void {
        let changed = false;
        if (hasStatus(entity, 'sleep') && this.rng() < BALANCE.wakeOnHitChance) {
            this.remove(entity, 'sleep');
            addMessage?.(`${entity.speciesName} woke up!`);
            changed = true;
        }
        if (hasStatus(entity, 'freeze') && moveType === 'Fire') {
            this.remove(entity, 'freeze');
            addMessage?.(`${entity.speciesName} thawed out!`);
            changed = true;
        }
        if (hasStatus(entity, 'petrified')) {
            this.remove(entity, 'petrified');
            addMessage?.(`${entity.speciesName} is no longer petrified.`);
            changed = true;
        }
        if (changed) {
            entity.updateStatusIndicator?.(entity.statuses ?? []);
        }
    }

    /** Cure a specific status (berries, Heal Seed — doc 06 hooks call this). */
    cure(entity: DungeonEntity, type: StatusType, addMessage?: AddMessage): boolean {
        if (!hasStatus(entity, type)) return false;
        this.remove(entity, type);
        const msg = STATUS_META[type].expireMsg(entity.speciesName);
        if (msg) addMessage?.(msg);
        entity.updateStatusIndicator?.(entity.statuses ?? []);
        return true;
    }

    /** Floor transition: clear every status (PMD rule). Stat stages reset separately. */
    clearAll(entity: DungeonEntity): void {
        if (entity.statuses?.length) {
            entity.statuses = [];
            entity.updateStatusIndicator?.([]);
        }
    }

    /** Held-item immunity (Pecha Scarf, Insomniscope… — doc 06 §3.5). */
    private isItemImmune(entity: DungeonEntity, type: StatusType): boolean {
        if (!entity.heldItem) return false;
        const held = getItemDef(entity.heldItem)?.held;
        return held?.immuneStatuses?.includes(type) ?? false;
    }

    private remove(entity: DungeonEntity, type: StatusType): void {
        entity.statuses = (entity.statuses ?? []).filter(s => s.type !== type);
    }

    private rollDuration([min, max]: [number, number]): number {
        return min + Math.floor(this.rng() * (max - min + 1));
    }
}

/** Map mainline dex status/volatile ids to PMD status types. */
export function mapDexStatus(id: string): StatusType | null {
    switch (id) {
        case 'slp':
            return 'sleep';
        case 'psn':
            return 'poison';
        case 'tox':
            return 'badPoison';
        case 'brn':
            return 'burn';
        case 'par':
            return 'paralysis';
        case 'frz':
            return 'freeze';
        case 'confusion':
            return 'confusion';
        case 'flinch':
            return 'cringe';
        case 'partiallytrapped':
            return 'immobilized';
        case 'yawn':
            return 'yawn';
        default:
            return null;
    }
}
