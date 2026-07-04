import { EventBus, AppEvents } from '../../../events';
import {
    calculatePMDDamage,
    getPMDMove,
    stageToMultiplier,
    pmdGenerations,
} from '../../pokemon-data';
import type { PMDDamageResult, PMDMove } from '../../pokemon-data';
import { applyEnemyDamageTuning } from '../../../config/balance.config';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { RangeResolver } from './range-resolver';

const CRIT_RATE = 0.12;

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
        const isCritical = Math.random() < CRIT_RATE;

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
        const rollIndex = Math.floor(Math.random() * damageResult.damageRolls.length);
        const rawDamage = Math.max(1, damageResult.damageRolls[rollIndex]);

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

        // Check for defeat
        let targetDefeated = false;
        if (target.stats.hp <= 0) {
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
     * Resolve a Status move's effect (stat changes) against a single target.
     * Status moves don't deal damage — they modify stat stages.
     */
    private static resolveStatusEffect(
        attacker: DungeonEntity,
        target: DungeonEntity,
        moveName: string,
        move: PMDMove,
        context: TurnEngineContext,
    ): CombatResult {
        const messages: string[] = [];

        // Look up boosts from @pkmn/data
        const gen = pmdGenerations.get(9);
        const moveData = gen.moves.get(moveName);
        const boosts = moveData?.boosts;

        const STAT_NAMES: Record<string, string> = {
            atk: 'Attack',
            def: 'Defense',
            spa: 'Sp. Atk',
            spd: 'Sp. Def',
            spe: 'Speed',
            accuracy: 'accuracy',
            evasion: 'evasion',
        };
        const STAGE_KEY_MAP: Record<string, keyof typeof target.stats.statStages> = {
            atk: 'atk',
            def: 'def',
            spa: 'spAtk',
            spd: 'spDef',
            spe: 'speed',
            accuracy: 'accuracy',
            evasion: 'evasion',
        };

        if (boosts) {
            for (const [stat, change] of Object.entries(boosts)) {
                const stageKey = STAGE_KEY_MAP[stat];
                if (!stageKey || !change) continue;

                const oldStage = target.stats.statStages[stageKey];
                const newStage = Math.max(0, Math.min(20, oldStage + change));
                target.stats.statStages[stageKey] = newStage;

                const statName = STAT_NAMES[stat] ?? stat;
                if (newStage !== oldStage) {
                    if (change > 0) {
                        messages.push(`${target.speciesName}'s ${statName} rose!`);
                    } else {
                        messages.push(`${target.speciesName}'s ${statName} fell!`);
                    }
                } else {
                    if (change > 0) {
                        messages.push(`${target.speciesName}'s ${statName} won't go higher!`);
                    } else {
                        messages.push(`${target.speciesName}'s ${statName} won't go lower!`);
                    }
                }
            }
        } else {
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
        return Math.random() < hitChance;
    }
}
