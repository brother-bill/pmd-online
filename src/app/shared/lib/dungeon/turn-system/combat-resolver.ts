import { EventBus, AppEvents } from '../../../events';
import {
    calculatePMDDamage,
    getPMDMove,
    stageToMultiplier,
    pmdGenerations,
} from '../../pokemon-data';
import type { PMDDamageResult, PMDMove } from '../../pokemon-data';
import { applyEnemyDamageTuning } from '../../../config/balance.config';
import { getItemDef } from '../../../config/item-registry';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { hasStatus, mapDexStatus } from './status-engine';
import { gameplayRng } from '../rng';
import { RangeResolver } from './range-resolver';

const CRIT_RATE = 0.12;
/** Burned attackers deal −25% with physical moves (doc 07 §1). */
const BURN_PHYSICAL_SCALAR = 0.75;
/** Mainline ±1 stat stage maps to ±2 on the PMD 0–20 scale (doc 07 §3). */
const PMD_STAGES_PER_MAINLINE_STAGE = 2;

export interface CombatResult {
    hit: boolean;
    damage: number;
    messages: string[];
    targetDefeated: boolean;
    targetId?: string;
    particleKey?: string;
    animationType?: string;
    attackerPosition?: { x: number; y: number };
    targetPosition?: { x: number; y: number };
}

/**
 * Resolves attack actions into damage results.
 * Uses RangeResolver for targeting, supports multi-target moves.
 * Pure logic — no Phaser dependency.
 */
export class CombatResolver {
    /**
     * Resolve an attack action into combat results (one per target hit).
     */
    static resolve(
        attacker: DungeonEntity,
        action: EntityAction,
        context: TurnEngineContext,
    ): CombatResult[] {
        const moveName = action.moveName ?? attacker.moves[0] ?? 'Tackle';

        // Look up move data for logging & messages
        let moveData: PMDMove | null = null;
        try {
            moveData = getPMDMove(moveName);
        } catch {
            /* fallback */
        }

        const rangeStr = moveData?.range ?? 'front-1';

        // Self-targeting moves (Recover, Swords Dance…) never enter range
        // resolution — findTargetsInRange excludes the attacker itself.
        if (moveData && (moveData.range === 'self' || moveData.target === 'self')) {
            context.addMessage(
                `Lv${attacker.stats.level} ${attacker.speciesName} used ${moveName}!`,
            );
            return [this.resolveStatusEffect(attacker, attacker, moveName, moveData, context)];
        }

        // Find all valid targets using RangeResolver
        const targets = RangeResolver.findTargetsInRange(attacker, moveName, context);

        console.debug(
            `[Combat] ${attacker.speciesName} used ${moveName} (${
                moveData?.category ?? '?'
            }/${rangeStr}) → ${targets.length} target(s)`,
        );

        if (targets.length === 0) {
            context.addMessage(
                `Lv${attacker.stats.level} ${attacker.speciesName} used ${moveName}! But it hit nothing.`,
            );
            return [
                {
                    hit: false,
                    damage: 0,
                    messages: [],
                    targetDefeated: false,
                    particleKey: moveData?.particleKey,
                    animationType: moveData?.animationType,
                    attackerPosition: { ...attacker.position },
                },
            ];
        }

        // Announce the move, including range info for non-melee attacks
        for (const target of targets) {
            const dx = Math.abs(attacker.position.x - target.position.x);
            const dy = Math.abs(attacker.position.y - target.position.y);
            const dist = Math.max(dx, dy);
            if (dist > 1) {
                context.addMessage(
                    `Lv${attacker.stats.level} ${attacker.speciesName} used ${moveName} on Lv${target.stats.level} ${target.speciesName} from ${dist} tiles away!`,
                );
            } else {
                context.addMessage(
                    `Lv${attacker.stats.level} ${attacker.speciesName} used ${moveName} on Lv${target.stats.level} ${target.speciesName}!`,
                );
            }
        }

        const results: CombatResult[] = [];
        for (const target of targets) {
            results.push(this.resolveSingleTarget(attacker, target, moveName, context));
        }

        return results;
    }

    /**
     * Resolve damage against a single target.
     */
    private static resolveSingleTarget(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
    ): CombatResult {
        const messages: string[] = [];

        // Roll for accuracy
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            move = null;
        }

        const moveAccuracy = move?.accuracy ?? 100;
        if (!this.checkAccuracy(moveAccuracy, attacker, target)) {
            const missMsg = `${attacker.speciesName}'s ${moveName} missed ${target.speciesName}!`;
            context.addMessage(missMsg);
            return {
                hit: false,
                damage: 0,
                messages: [missMsg],
                targetDefeated: false,
                particleKey: move?.particleKey,
                animationType: move?.animationType,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        // Status moves: apply stat changes instead of damage
        if (move?.category === 'Status') {
            return this.resolveStatusEffect(attacker, target, moveName, move, context);
        }

        // Roll for crit
        const isCritical = gameplayRng() < CRIT_RATE;

        // Calculate damage using the pokemon-data layer
        let damageResult: PMDDamageResult;
        try {
            damageResult = calculatePMDDamage(attacker.speciesName, target.speciesName, moveName, {
                attackerLevel: attacker.stats.level,
                defenderLevel: target.stats.level,
                attackerStatStages: attacker.stats.statStages,
                defenderStatStages: target.stats.statStages,
                attackerAbility: attacker.stats.ability,
                defenderAbility: target.stats.ability,
                isCritical,
                isTeamMember: attacker.isPlayer || attacker.isAlly,
                weather: context.getWeather?.() ?? undefined,
            });
        } catch {
            damageResult = {
                damage: [3, 5],
                damageRolls: Array.from({ length: 16 }, (_, i) => 3 + Math.floor((i * 2) / 15)),
                typeEffectiveness: 1.0,
                isCritical: false,
                isSTAB: false,
                description: `${attacker.speciesName} used ${moveName}`,
            };
        }

        // Pick a random roll from the 16 damage rolls
        const rollIndex = Math.floor(gameplayRng() * damageResult.damageRolls.length);
        let rawDamage = Math.max(1, damageResult.damageRolls[rollIndex]);

        // Burned attackers deal reduced physical damage (any side)
        if (move?.category === 'Physical' && hasStatus(attacker, 'burn')) {
            rawDamage = Math.max(1, Math.floor(rawDamage * BURN_PHYSICAL_SCALAR));
        }

        // Enemy tuning layer (balance.config.ts): enemy → player/ally hits only
        const attackerIsEnemy = !attacker.isPlayer && !attacker.isAlly;
        const targetIsPlayerSide = target.isPlayer || target.isAlly;
        const damage =
            attackerIsEnemy && targetIsPlayerSide
                ? applyEnemyDamageTuning(rawDamage, {
                      range: move?.range ?? 'front-1',
                      isBoss: attacker.isBoss,
                  })
                : rawDamage;

        console.debug(
            `[Combat]   ${moveName} → ${target.speciesName}: raw=${rawDamage} tuned=${damage} (range ${damageResult.damage[0]}-${damageResult.damage[1]}) eff=${damageResult.typeEffectiveness} crit=${damageResult.isCritical} STAB=${damageResult.isSTAB}`,
        );

        // Generate effectiveness messages
        if (damageResult.typeEffectiveness > 1) {
            messages.push(`It's super effective against ${target.speciesName}!`);
        } else if (damageResult.typeEffectiveness > 0 && damageResult.typeEffectiveness < 1) {
            messages.push(`It's not very effective against ${target.speciesName}...`);
        } else if (damageResult.typeEffectiveness === 0) {
            messages.push(`It doesn't affect ${target.speciesName}...`);
            for (const msg of messages) context.addMessage(msg);
            return {
                hit: true,
                damage: 0,
                messages,
                targetDefeated: false,
                particleKey: move?.particleKey,
                animationType: move?.animationType,
                attackerPosition: { ...attacker.position },
                targetPosition: { ...target.position },
            };
        }

        if (damageResult.isCritical) {
            messages.push('A critical hit!');
        }

        // Apply damage
        target.stats.hp -= damage;
        messages.push(
            `${target.speciesName} took ${damage} damage! (${target.stats.hp}/${target.stats.maxHp} HP)`,
        );

        context.addDamageTrace?.({
            attacker: attacker.speciesName,
            target: target.speciesName,
            moveName,
            rawDamage,
            tunedDamage: damage,
            targetHpAfter: Math.max(0, target.stats.hp),
            targetMaxHp: target.stats.maxHp,
            turn: context.getTurnNumber(),
        });

        // Emit damage event
        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
            entityId: target.id,
            damage,
            remainingHp: Math.max(0, target.stats.hp),
        });

        // Joy Ribbon (doc 06 §2): the holder turns damage taken into XP
        const xpPerDamage = getItemDef(target.heldItem ?? '')?.held?.xpFromDamage ?? 0;
        if (xpPerDamage > 0 && target.stats.hp > 0 && (target.isPlayer || target.isAlly)) {
            target.stats.xp = (target.stats.xp ?? 0) + damage * xpPerDamage;
            messages.push(`${target.speciesName}'s Joy Ribbon turned the pain into experience!`);
        }

        // Check for defeat — Reviver Seed intercepts player-side faints first
        let targetDefeated = false;
        if (
            target.stats.hp <= 0 &&
            (target.isPlayer || target.isAlly) &&
            context.tryReviverIntercept?.(target)
        ) {
            targetDefeated = false;
        } else if (target.stats.hp <= 0) {
            target.stats.hp = 0;
            targetDefeated = true;
            messages.push(`${target.speciesName} fainted!`);

            EventBus.emit(AppEvents.ENTITY_DEFEATED, {
                entityId: target.id,
                defeatedBy: attacker.id,
            });
            // Don't remove here — let turn engine handle faint animation + removal
        }

        for (const msg of messages) {
            context.addMessage(msg);
        }

        if (!targetDefeated) {
            // Wake/thaw/petrify-break rolls for the hit target
            context.notifyEntityDamaged?.(target, move?.type);
            // Secondary effects straight from dex data (Thunderbolt's 10% par, etc.)
            this.applySecondaryEffects(attacker, target, moveName, context);
        }

        return {
            hit: true,
            damage,
            messages,
            targetDefeated,
            targetId: target.id,
            particleKey: move?.particleKey,
            animationType: move?.animationType,
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
        };
    }

    /**
     * Check if a move hits based on PMD accuracy formula.
     * accuracy === 0 or true in @pkmn/data means "sure hit" (never misses).
     */
    /**
     * Resolve a Status (non-damaging) move against a single target:
     * stat stages, status infliction, and healing — all from dex data.
     */
    private static resolveStatusEffect(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        move: PMDMove,
        context: TurnEngineContext,
    ): CombatResult {
        const messages: string[] = [];

        const gen = pmdGenerations.get(9);
        const moveData = gen.moves.get(moveName);
        let attempted = false;

        if (moveData?.boosts) {
            attempted = true;
            this.applyStatStages(target, moveData.boosts, messages);
        }

        if (moveData?.status) {
            attempted = true;
            const status = mapDexStatus(moveData.status);
            if (status) {
                context.applyStatusToEntity?.(target, status);
            }
        }

        if (moveData?.volatileStatus) {
            attempted = true;
            const status = mapDexStatus(String(moveData.volatileStatus));
            if (status) {
                context.applyStatusToEntity?.(target, status);
            }
        }

        if (moveData?.heal) {
            attempted = true;
            const [num, den] = moveData.heal;
            const missing = target.stats.maxHp - target.stats.hp;
            const healAmount = Math.min(
                missing,
                Math.max(1, Math.floor((target.stats.maxHp * num) / den)),
            );
            if (healAmount > 0) {
                target.stats.hp += healAmount;
                messages.push(`${target.speciesName} recovered ${healAmount} HP!`);
            } else {
                messages.push(`${target.speciesName}'s HP is already full!`);
            }
        }

        if (!attempted) {
            messages.push(`${moveName} doesn't have an effect yet.`);
        }

        for (const msg of messages) {
            context.addMessage(msg);
        }

        return {
            hit: true,
            damage: 0,
            messages,
            targetDefeated: false,
            targetId: target.id,
            particleKey: move.particleKey,
            animationType: move.animationType,
            attackerPosition: { ...attacker.position },
            targetPosition: { ...target.position },
        };
    }

    /**
     * Roll dex secondary effects for a damaging hit (status procs, stat drops,
     * self boosts). Thunderbolt gets its 10% paralysis for free from dex data.
     */
    private static applySecondaryEffects(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        context: TurnEngineContext,
    ): void {
        const gen = pmdGenerations.get(9);
        const moveData = gen.moves.get(moveName);
        const secondaries = moveData?.secondaries ?? [];
        if (secondaries.length === 0) return;

        const messages: string[] = [];
        for (const secondary of secondaries) {
            const chance = (secondary.chance ?? 100) / 100;
            if (gameplayRng() >= chance) continue;

            if (secondary.status) {
                const status = mapDexStatus(secondary.status);
                if (status) context.applyStatusToEntity?.(target, status);
            }
            if (secondary.volatileStatus) {
                const status = mapDexStatus(String(secondary.volatileStatus));
                if (status) context.applyStatusToEntity?.(target, status);
            }
            if (secondary.boosts) {
                this.applyStatStages(target, secondary.boosts, messages);
            }
            if (secondary.self?.boosts) {
                this.applyStatStages(attacker, secondary.self.boosts, messages);
            }
        }

        for (const msg of messages) {
            context.addMessage(msg);
        }
    }

    /**
     * Apply mainline boost data onto the PMD 0–20 stat-stage scale
     * (±2 PMD stages per mainline stage — doc 07 §3).
     */
    private static applyStatStages(
        target: DungeonEntity,
        boosts: Partial<Record<string, number | undefined>>,
        messages: string[],
    ): void {
        const STAT_NAMES: Record<string, string> = {
            atk: 'Attack',
            def: 'Defense',
            spa: 'Sp. Atk',
            spd: 'Sp. Def',
            spe: 'Speed',
            accuracy: 'accuracy',
            evasion: 'evasion',
        };
        const STAGE_KEY_MAP: Record<string, keyof DungeonEntity['stats']['statStages']> = {
            atk: 'atk',
            def: 'def',
            spa: 'spAtk',
            spd: 'spDef',
            spe: 'speed',
            accuracy: 'accuracy',
            evasion: 'evasion',
        };

        for (const [stat, change] of Object.entries(boosts)) {
            const stageKey = STAGE_KEY_MAP[stat];
            if (!stageKey || !change) continue;

            const pmdChange = change * PMD_STAGES_PER_MAINLINE_STAGE;
            const oldStage = target.stats.statStages[stageKey];
            const newStage = Math.max(0, Math.min(20, oldStage + pmdChange));
            target.stats.statStages[stageKey] = newStage;

            const statName = STAT_NAMES[stat] ?? stat;
            if (newStage !== oldStage) {
                messages.push(
                    change > 0
                        ? `${target.speciesName}'s ${statName} rose!`
                        : `${target.speciesName}'s ${statName} fell!`,
                );
            } else {
                messages.push(
                    change > 0
                        ? `${target.speciesName}'s ${statName} won't go higher!`
                        : `${target.speciesName}'s ${statName} won't go lower!`,
                );
            }
        }
    }

    private static checkAccuracy(
        moveAccuracy: number,
        attacker: DungeonEntity,
        target: DungeonEntity,
    ): boolean {
        // "Sure hit" moves (accuracy === 0 means always hits in PMD)
        if (moveAccuracy === 0) return true;

        const accStage = attacker.stats.statStages?.accuracy ?? 10;
        const evaStage = target.stats.statStages?.evasion ?? 10;
        const accMultiplier = stageToMultiplier(accStage);
        const evaMultiplier = stageToMultiplier(evaStage);

        // PMD accuracy: moveAcc * (accMultiplier / evaMultiplier) / 100
        const hitChance = (moveAccuracy * accMultiplier) / evaMultiplier / 100;
        return gameplayRng() < hitChance;
    }
}
