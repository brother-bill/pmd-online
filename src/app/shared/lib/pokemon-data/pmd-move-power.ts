import { isDevMode } from '@angular/core';

import { weightedIndex } from '../dungeon/rng';
import { PMD_MOVE_OVERRIDES, PMD_VARIABLE_DAMAGE } from './pmd-move-overrides';
import type { PMDDamageContext, PMDMove } from './pmd-types';

export type MoveDamageRule =
    | 'user-hp' | 'target-hp' | 'target-weight' | 'half-speed' | 'pp'
    | 'stockpile' | 'magnitude' | 'iq' | 'punishment' | 'mainline' | 'resolver';

/** Call ONCE per use on the floor host, before iterating targets (doc 55).
 * Reuse the returned level for every target. Calculation and peer replay never roll.
 */
export function rollMagnitude(): number {
    return PMD_VARIABLE_DAMAGE.magnitude[weightedIndex(PMD_VARIABLE_DAMAGE.magnitude.map(row => row.weight))].level;
}

/** A damaging move reached the formula without its rule or its context. */
export class MovePowerError extends Error {
    override readonly name = 'MovePowerError';
}

export function movePowerError(move: string, detail: string): never {
    const message = `[Combat] ${move}: ${detail}`;
    if (isDevMode()) console.error(message);
    throw new MovePowerError(message);
}

/** The override's damage rule for a move id, if it has one. */
export function moveDamageRule(moveId: string): MoveDamageRule | undefined {
    return PMD_MOVE_OVERRIDES[moveId]?.damageRule;
}

/** Zero is a sentinel for an explicit special rule, never ordinary power. */
export function assertMovePower(move: Pick<PMDMove, 'id' | 'category' | 'basePower'>): void {
    if (move.category === 'Status') return;
    if (!Number.isFinite(move.basePower) || move.basePower < 0 ||
        (move.basePower === 0 && !PMD_MOVE_OVERRIDES[move.id]?.damageRule)) {
        movePowerError(move.id, 'damaging move has no positive power or damage rule');
    }
}

export interface ResolvedMovePower {
    /** Undefined only for an explicitly delegated mainline or fixed-damage rule. */
    power?: number;
    scalar: number;
    attackStageBonus?: number;
    ignoreDefenseBoosts?: boolean;
    fixedDamage?: number;
    /** Magnitude's fixed damage alone is modified by STAB and type matchup. */
    fixedTypeModifiers?: boolean;
}

function required(value: number | undefined, move: string, field: string): number {
    if (value === undefined || !Number.isFinite(value) || value < 0) {
        return movePowerError(move, `requires ${field} from the combat resolver`);
    }
    return value;
}

function tier(value: number, rows: readonly (readonly [number, number])[]): number {
    return rows.find(([ceiling]) => value <= ceiling)![1];
}

/** Pure target calculation. State-changing effects belong to the turn resolver. */
export function resolveMovePower(
    move: PMDMove,
    context: Partial<PMDDamageContext>,
    targetWeightKg: number,
): ResolvedMovePower {
    assertMovePower(move);
    const rule = PMD_MOVE_OVERRIDES[move.id]?.damageRule;
    const config = PMD_VARIABLE_DAMAGE;
    let scalar = 1;
    switch (rule) {
        case 'resolver':
            return movePowerError(move.name, 'requires a turn-system effect; cannot use the power formula');
        case 'punishment': {
            // EoS adds positive target stages to the user's Attack stage,
            // including accuracy/evasion but excluding travel speed.
            // https://gamefaqs.gamespot.com/ds/938931-pokemon-mystery-dungeon-explorers-of-time/faqs/75112/damage-mechanics-guide
            const stats = ['atk', 'def', 'spAtk', 'spDef', 'accuracy', 'evasion'] as const;
            const boost = stats.reduce((sum, stat) => sum + Math.max(0,
                (context.defenderStatStages?.[stat] ?? config.neutralStatStage) - config.neutralStatStage), 0);
            return { power: move.basePower, scalar,
                attackStageBonus: Math.min(config.punishmentMaxBoost, boost), ignoreDefenseBoosts: true };
        }
        case 'mainline':
            return { scalar };
        case 'magnitude': {
            const level = required(context.magnitudeLevel, move.name, 'magnitudeLevel (rolled once per use)');
            const row = config.magnitude.find(row => row.level === level);
            if (!row) return movePowerError(move.name, 'invalid magnitude level');
            return {
                fixedDamage: row.damage * (context.defenderDigging ? config.diggingScalar : 1),
                fixedTypeModifiers: true,
                scalar,
            };
        }
        case 'iq': {
            const iq = required(context.attackerIq, move.name, 'attackerIq');
            const damage = tier(iq, move.id === 'return' ? config.returnDamage : config.frustrationDamage);
            return { fixedDamage: damage, scalar };
        }
        case 'user-hp':
            scalar = tier(context.attackerHpFraction ?? 1, config.userHpScalars);
            break;
        case 'target-hp':
            scalar = tier(context.defenderHpFraction ?? 1, config.targetHpScalars);
            break;
        case 'target-weight':
            scalar = config.weightScalars.find(([ceiling]) => targetWeightKg < ceiling)![1];
            break;
        case 'half-speed':
            scalar = context.attackerHalfSpeed ? config.halfSpeedScalar : 1;
            break;
        case 'pp':
            scalar = tier(required(context.movePpFraction, move.name, 'movePpFraction'), config.ppScalars);
            break;
        case 'stockpile': {
            const stocks = required(context.stockpileCount, move.name, 'stockpileCount');
            if (!Number.isInteger(stocks) || stocks < 1 || stocks > config.maxStockpile) {
                return movePowerError(move.name, 'Spit Up requires 1–3 stocks; resolve failure before damage');
            }
            return { power: move.basePower * stocks, scalar };
        }
    }
    if (move.category !== 'Status' && move.basePower <= 0) {
        return movePowerError(move.name, 'unresolved zero power');
    }
    return { power: move.basePower, scalar };
}
