import { vi } from 'vitest';

// The resolver's module graph reaches EventBus, which wraps a Phaser
// emitter; the package comes from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';
import { CONCENTRATOR_ACC_MULT } from './iq-skills';
import { strikeDamageContext, strikeHitChance, strikeIsSureHit, strikeMoveType } from './strike-inputs';
import { explainPMDDamage, getPMDMove, stageToMultiplier, variableMoveType } from '../../../../shared/lib/pokemon-data';
import { setGameplayRng } from '../../../../shared/lib/util/rng';

function body(
    id: string,
    speciesName: string,
    tweak: (stats: DungeonEntity['stats']) => void = () => undefined,
    extra: Partial<DungeonEntity> = {},
): DungeonEntity {
    const stats = createEntityStats(speciesName, 10);
    tweak(stats);
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { x: 1, y: 1 },
        direction: 'right',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...extra,
    };
}

function withStatus(entity: DungeonEntity, type: EntityStatus['type']): DungeonEntity {
    entity.statuses = [...(entity.statuses ?? []), { type, turnsLeft: 5 }];
    return entity;
}

function harness(
    entities: DungeonEntity[],
    floor: { weather?: string; conditions?: FloorConditionType[]; dungeonId?: string } = {},
): TurnEngineContext {
    return {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: () => undefined,
        removeEntity: () => undefined,
        getWeather: () => floor.weather ?? null,
        getFloorConditions: () => floor.conditions ?? [],
        getDungeonId: () => floor.dungeonId,
    };
}

/** The resolver's own accuracy roll, with every draw it takes counted. */
function rollAccuracy(
    roll: number,
    moveAccuracy: number,
    attacker: DungeonEntity,
    target: DungeonEntity,
    weather?: string | null,
): { hit: boolean; draws: number } {
    let draws = 0;
    setGameplayRng(() => {
        draws++;
        return roll;
    });
    const hit = CombatResolver['checkAccuracy'](moveAccuracy, attacker, target, weather, undefined, harness([attacker, target]));
    return { hit, draws };
}

describe('strikeHitChance — sure hits', () => {
    const foe = () => body('foe', 'Rattata');

    it('is 1 for a PMD sure-hit move (accuracy 0), Sure-Hit Attacker and Sure Shot', () => {
        const plain = body('a', 'Pikachu');
        const sureHitIq = body('a', 'Pikachu', s => (s.iqSkills = ['Sure-Hit Attacker']));
        const lockedOn = withStatus(body('a', 'Pikachu'), 'sureShot');
        // Even against the most evasive target on the board.
        const blur = body('foe', 'Rattata', s => (s.statStages = { ...s.statStages, evasion: 20 }));

        expect(strikeHitChance(0, plain, blur)).toBe(1);
        expect(strikeHitChance(70, sureHitIq, blur)).toBe(1);
        expect(strikeHitChance(70, lockedOn, blur)).toBe(1);
        expect(strikeIsSureHit(0, plain, blur)).toBe(true);
        expect(strikeIsSureHit(70, sureHitIq, blur)).toBe(true);
        expect(strikeIsSureHit(70, lockedOn, blur)).toBe(true);
        expect(strikeIsSureHit(70, plain, blur)).toBe(false);
    });

    it('is 1 against a Wide Open target (Glaive Rush), and only against it', () => {
        const plain = body('a', 'Pikachu');
        const open = withStatus(body('foe', 'Rattata', s => (s.statStages = { ...s.statStages, evasion: 20 })), 'wideOpen');
        const blur = body('foe', 'Rattata', s => (s.statStages = { ...s.statStages, evasion: 20 }));

        expect(strikeIsSureHit(70, plain, open)).toBe(true);
        expect(strikeHitChance(70, plain, open)).toBe(1);
        expect(strikeIsSureHit(70, plain, blur)).toBe(false);
        // The holder's own strikes are not sure: the state is about strikes ON it.
        expect(strikeIsSureHit(70, open, blur)).toBe(false);
    });

    it('a sure hit draws no accuracy roll; a chance pushed to 1 still draws one', () => {
        const plain = body('a', 'Pikachu');
        expect(rollAccuracy(0.99, 0, plain, foe())).toEqual({ hit: true, draws: 0 });
        expect(rollAccuracy(0.99, 70, withStatus(body('a', 'Pikachu'), 'sureShot'), foe())).toEqual({
            hit: true,
            draws: 0,
        });

        const sharp = body('a', 'Pikachu', s => (s.statStages = { ...s.statStages, accuracy: 20 }));
        expect(strikeHitChance(100, sharp, foe())).toBe(1);
        expect(rollAccuracy(0.99, 100, sharp, foe())).toEqual({ hit: true, draws: 1 });
    });
});

describe('strikeHitChance — the numbers the old roll used', () => {
    const attacker = (tweak?: (s: DungeonEntity['stats']) => void) => body('a', 'Pikachu', tweak);
    const target = (tweak?: (s: DungeonEntity['stats']) => void) => body('t', 'Rattata', tweak);
    const at = (stage: number) => stageToMultiplier(stage);

    const cases: { name: string; acc: number; a: DungeonEntity; t: DungeonEntity; weather?: string; expected: number }[] = [
        { name: 'neutral stages', acc: 70, a: attacker(), t: target(), expected: 0.7 },
        {
            name: 'accuracy stage −2',
            acc: 90,
            a: attacker(s => (s.statStages = { ...s.statStages, accuracy: 8 })),
            t: target(),
            expected: 0.9 * at(8),
        },
        {
            name: 'evasion stage +2',
            acc: 90,
            a: attacker(),
            t: target(s => (s.statStages = { ...s.statStages, evasion: 12 })),
            expected: 0.9 / at(12),
        },
        {
            name: 'Compound Eyes (+2 accuracy stages)',
            acc: 70,
            a: attacker(s => (s.ability = 'Compound Eyes')),
            t: target(),
            expected: 0.7 * at(12),
        },
        {
            name: 'Whiffer, held at stage 0',
            acc: 90,
            a: withStatus(attacker(s => (s.statStages = { ...s.statStages, accuracy: 8 })), 'whiffer'),
            t: target(),
            expected: 0.9 * at(0),
        },
        {
            name: 'Sand Veil in a sandstorm',
            acc: 90,
            a: attacker(),
            t: target(s => (s.ability = 'Sand Veil')),
            weather: 'sandstorm',
            expected: 0.9 / at(12),
        },
        {
            name: 'Sand Veil out of one',
            acc: 90,
            a: attacker(),
            t: target(s => (s.ability = 'Sand Veil')),
            weather: 'rain',
            expected: 0.9,
        },
        {
            name: 'Tangled Feet while confused',
            acc: 90,
            a: attacker(),
            t: withStatus(target(s => (s.ability = 'Tangled Feet')), 'confusion'),
            expected: 0.9 / at(12),
        },
        {
            name: 'Concentrator on the attacker',
            acc: 70,
            a: attacker(s => (s.iqSkills = ['Concentrator'])),
            t: target(),
            expected: 0.7 * CONCENTRATOR_ACC_MULT,
        },
        {
            name: 'Quick Dodger on the target',
            acc: 90,
            a: attacker(),
            t: target(s => (s.iqSkills = ['Quick Dodger'])),
            expected: 0.9 * 0.9,
        },
    ];

    for (const c of cases) {
        it(`${c.name}: the chance is the formula's, and the roll lands exactly below it`, () => {
            const p = strikeHitChance(c.acc, c.a, c.t, c.weather);
            expect(p).toBeCloseTo(c.expected, 10);
            // One draw either way, and the verdict is `draw < p`.
            expect(rollAccuracy(p - 1e-9, c.acc, c.a, c.t, c.weather)).toEqual({ hit: true, draws: 1 });
            expect(rollAccuracy(p, c.acc, c.a, c.t, c.weather)).toEqual({ hit: false, draws: 1 });
        });
    }
});

describe('strikeDamageContext', () => {
    it('carries the real bodies: HP, levels, stages, abilities, statuses and the floor weather', () => {
        const attacker = body(
            'a',
            'Pikachu',
            s => {
                s.hp = 12;
                s.maxHp = 48;
                s.ability = 'Static';
                s.statStages = { ...s.statStages, atk: 13 };
            },
            { isPlayer: true },
        );
        const target = withStatus(
            body('t', 'Rattata', s => {
                s.hp = 30;
                s.maxHp = 30;
                s.ability = 'Guts';
                s.statStages = { ...s.statStages, def: 7 };
                s.level = 14;
            }),
            'burn',
        );
        target.position = { x: 2, y: 1 };
        const context = harness([attacker, target], { weather: 'rain' });

        const ctx = strikeDamageContext(attacker, target, 'Thunderbolt', {}, context, true);

        expect(ctx).toMatchObject({
            attackerHp: 12,
            defenderHp: 30,
            attackerHpFraction: 0.25,
            defenderHpFraction: 1,
            attackerLevel: 10,
            defenderLevel: 14,
            attackerAbility: 'Static',
            defenderAbility: 'Guts',
            attackerHasStatus: false,
            defenderHasStatus: true,
            isCritical: true,
            isTeamMember: true,
            weather: 'rain',
            typeless: false,
        });
        expect(ctx.attackerStatStages?.atk).toBe(13);
        expect(ctx.defenderStatStages?.def).toBe(7);
        expect(ctx.moveType).toBeUndefined();
    });

    it('passes the use settled for all targets through to the variable-power moves', () => {
        const attacker = body('a', 'Dugtrio');
        const target = body('t', 'Rattata');
        const ctx = strikeDamageContext(
            attacker,
            target,
            'Magnitude',
            { magnitudeLevel: 7, stockpileCount: 2, psywaveRatio: 300 },
            harness([attacker, target]),
            false,
        );
        expect(ctx).toMatchObject({ magnitudeLevel: 7, stockpileCount: 2, psywaveRatio: 300, isCritical: false });
    });

    it('Acrobatics hits at base power for a holder and doubled for an empty hand', () => {
        const target = body('t', 'Rattata');
        target.position = { x: 2, y: 1 };
        const strike = (heldItem: string | null) => {
            const attacker = body('a', 'Fletchling', undefined, { heldItem });
            const ctx = strikeDamageContext(attacker, target, 'Acrobatics', {}, harness([attacker, target]), false);
            return explainPMDDamage('Fletchling', 'Rattata', 'Acrobatics', ctx);
        };
        const holder = strike('power_band');
        const empty = strike(null);

        expect(holder.trace.power).toBe(55);
        expect(holder.trace.modifiers.find(m => m.id === 'move-rule')).toBeUndefined();
        expect(empty.trace.power).toBe(55);
        expect(empty.trace.modifiers.find(m => m.id === 'move-rule')?.factor).toBe(2);
        holder.result.damageRolls.forEach((roll, i) =>
            expect(Math.abs(empty.result.damageRolls[i] - 2 * roll)).toBeLessThanOrEqual(1));
    });

    it('Cheerleader on an adjacent same-side ally raises the stages the calc sees', () => {
        const attacker = body('a', 'Pikachu', undefined, { isAlly: true });
        const cheer = body('c', 'Togepi', s => (s.iqSkills = ['Cheerleader']), { isAlly: true });
        cheer.position = { x: 2, y: 2 };
        const target = body('t', 'Rattata');
        target.position = { x: 3, y: 3 };

        const ctx = strikeDamageContext(attacker, target, 'Tackle', {}, harness([attacker, cheer, target]), false);
        expect(ctx.attackerStatStages?.atk).toBeGreaterThan(attacker.stats.statStages.atk);
        // The body itself is never written.
        expect(attacker.stats.statStages.atk).toBe(10);
    });

    it('Ion Deluge retypes a Normal move, but never the typeless regular attack', () => {
        const attacker = body('a', 'Pikachu');
        const target = body('t', 'Rattata');
        const context = harness([attacker, target], { conditions: ['ionDeluge', 'gravity'] });

        const tackle = strikeDamageContext(attacker, target, 'Tackle', {}, context, false);
        expect(tackle).toMatchObject({ moveType: 'Electric', gravity: true, typeless: false });

        const swing = strikeDamageContext(attacker, target, 'Tackle', {}, context, false, true);
        expect(swing.typeless).toBe(true);
        expect(swing.moveType).toBeUndefined();
        expect(swing.gravity).toBe(true);
    });

    it('Hidden Power takes its type from the dungeon, the same type the reactions read', () => {
        const attacker = body('a', 'Unown');
        const target = body('t', 'Rattata');
        const context = harness([attacker, target], { dungeonId: 'tiny-woods' });

        const ctx = strikeDamageContext(attacker, target, 'Hidden Power', {}, context, false);
        expect(ctx.dungeonId).toBe('tiny-woods');

        const hiddenPower = getPMDMove('Hidden Power');
        const typed = strikeMoveType(attacker, hiddenPower, context);
        expect(typed.variableType).toBe(variableMoveType(hiddenPower.id, { dungeonId: 'tiny-woods' }));
        expect(typed.variableType).toBeDefined();
        expect(typed.effectType).toBe(typed.variableType);
        expect(strikeMoveType(attacker, hiddenPower, context, true).effectType).toBeUndefined();
    });
});
