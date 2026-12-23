import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import { StatusEngine } from './status-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { strikeHitChance, strikeIsSureHit, strikeMoveAccuracy } from './strike-inputs';
import { weatherAccuracyStages, weatherSureHit } from './weather-rules';
import { pushLog } from '../../../../../testing/log-text';
import { explainPMDDamage, getPMDMove, variableMoveType, weatherBallFor } from '../../../../shared/lib/pokemon-data';
import { DEFAULT_PMD_STAT_STAGES } from '../../../../shared/lib/pokemon-data/pmd-types';
import { setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Move effects players reported broken (Discord, 2026-12-08), each held to
 * Explorers of Sky's rule:
 *
 *   - Close Combat, Draco Meteor and Hammer Arm pay their own price on the
 *     user once the hit lands, a knockout included (`DoMoveCloseCombat` and
 *     siblings lower the user after `DealDamage`, whatever became of the
 *     target);
 *   - Power-Up Punch (and Metal Claw's chance) raise the user's Attack on a
 *     knockout too: only the half aimed at the fallen target is dropped;
 *   - Weather Ball takes the floor weather's type and doubles in most skies
 *     (`DoMoveWeatherBall`), so in sunshine it is a Fire move a Ghost cannot
 *     shrug off;
 *   - Thunder is a sure hit in rain and loses two accuracy stages in sun,
 *     Blizzard is a sure hit in hail (`MoveHitCheck`), and Hurricane, which
 *     EoS never had, takes Thunder's row.
 *
 * Shell Smash's +2 is `stat-moves.spec.ts`'s; Uproar, an EoS status move
 * that keeps the user's room team awake and deals no damage, is
 * `exotic-statuses.spec.ts`'s.
 *
 * The strikes are the real `CombatResolver.resolve` with the gameplay RNG
 * pinned at `r` (`stat-moves.spec.ts`'s pattern): the strike hits when `r`
 * is under its hit chance, is critical under 0.12, and a secondary lands
 * when `r` is under its chance.
 */

const NEUTRAL = DEFAULT_PMD_STAT_STAGES.atk;

function body(id: string, species: string, x: number, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 20);
    // No ability: Sheer Force, Contrary or Simple would move the numbers here.
    stats.ability = undefined;
    stats.maxHp = stats.hp = 999;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: 'right',
        stats,
        statuses: [],
        moves: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

interface Options {
    targetSpecies?: string;
    targetHp?: number;
    weather?: string | null;
    r?: number;
}

/** One use of `moveName` by a Meowth at a target to its right, every draw pinned at `r`. */
function use(moveName: string, { targetSpecies = 'Rattata', targetHp, weather = null, r = 0.5 }: Options = {}) {
    const attacker = body('attacker', 'Meowth', 1, { isPlayer: true });
    const target = body('target', targetSpecies, 2);
    if (targetHp !== undefined) target.stats.hp = targetHp;
    const entities = [attacker, target];
    const engine = new StatusEngine(() => 0.5);
    const messages: string[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        getWeather: () => weather,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (who, status, source, data) =>
            engine.apply(who, status, pushLog(messages), source, data),
    };
    setGameplayRng(() => r);
    const results = CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    return { attacker, target, results, result: results.find(res => res.targetId === target.id) ?? results[0] };
}

/** The stat stages away from neutral, as steps. Speed (a travel level) is not among them. */
function offNeutral(entity: DungeonEntity): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [stat, value] of Object.entries(entity.stats.statStages)) {
        if (stat === 'speed') continue;
        const delta = value - NEUTRAL;
        if (delta !== 0) out[stat] = delta;
    }
    return out;
}

describe('a damaging move’s price on its user', () => {
    it('Close Combat lowers its user’s Defense and Sp. Def one step each', () => {
        const { attacker, result } = use('Close Combat');
        expect(result?.hit).toBe(true);
        expect(result?.targetDefeated).toBe(false);
        expect(offNeutral(attacker)).toEqual({ def: -1, spDef: -1 });
    });

    it('Draco Meteor lowers its user’s Sp. Atk two steps', () => {
        const { attacker, result } = use('Draco Meteor');
        expect(result?.hit).toBe(true);
        expect(offNeutral(attacker)).toEqual({ spAtk: -2 });
    });

    it('Hammer Arm slows its user one travel level', () => {
        const { attacker, result } = use('Hammer Arm');
        expect(result?.hit).toBe(true);
        expect(attacker.stats.travelSpeed).toBeLessThan(1); // one level below normal speed (1)
        expect(offNeutral(attacker)).toEqual({});
    });

    it('is paid when the hit knocks its target out', () => {
        const closeCombat = use('Close Combat', { targetHp: 1 });
        expect(closeCombat.result?.targetDefeated).toBe(true);
        expect(offNeutral(closeCombat.attacker)).toEqual({ def: -1, spDef: -1 });
        const dracoMeteor = use('Draco Meteor', { targetHp: 1 });
        expect(dracoMeteor.result?.targetDefeated).toBe(true);
        expect(offNeutral(dracoMeteor.attacker)).toEqual({ spAtk: -2 });
    });

    it('is not paid on a miss', () => {
        const { attacker, result } = use('Draco Meteor', { r: 0.999 });
        expect(result?.hit).toBe(false);
        expect(offNeutral(attacker)).toEqual({});
    });
});

describe('a user’s own secondary on a knockout', () => {
    it('Power-Up Punch raises its user’s Attack when the hit faints the target', () => {
        const { attacker, result } = use('Power-Up Punch', { targetHp: 1 });
        expect(result?.targetDefeated).toBe(true);
        expect(offNeutral(attacker)).toEqual({ atk: 1 });
    });

    it('Metal Claw still rolls its 20% for the user on a knockout', () => {
        expect(offNeutral(use('Metal Claw', { targetHp: 1, r: 0.19 }).attacker)).toEqual({ atk: 1 });
        expect(offNeutral(use('Metal Claw', { targetHp: 1, r: 0.21 }).attacker)).toEqual({});
    });
});

describe('Weather Ball takes the floor weather’s type', () => {
    it('reads EoS’s table: each sky’s type, doubled in all but clear, cloudy and fog', () => {
        expect(weatherBallFor(null)).toEqual({ type: 'Normal', scalar: 1 });
        expect(weatherBallFor('sunny')).toEqual({ type: 'Fire', scalar: 2 });
        expect(weatherBallFor('rain')).toEqual({ type: 'Water', scalar: 2 });
        expect(weatherBallFor('sandstorm')).toEqual({ type: 'Rock', scalar: 2 });
        expect(weatherBallFor('hail')).toEqual({ type: 'Ice', scalar: 2 });
        expect(weatherBallFor('snow')).toEqual({ type: 'Ice', scalar: 2 });
        expect(weatherBallFor('cloudy')).toEqual({ type: 'Normal', scalar: 1 });
        expect(weatherBallFor('fog')).toEqual({ type: 'Normal', scalar: 1 });
        expect(weatherBallFor('a sky nobody named')).toEqual({ type: 'Normal', scalar: 1 });
        expect(variableMoveType('weatherball', { weather: 'rain' })).toBe('Water');
    });

    it('rolls as the weather’s type, at double damage, in the damage formula', () => {
        const clear = explainPMDDamage('Meowth', 'Rattata', 'Weather Ball', { attackerLevel: 20, defenderLevel: 20 });
        const sandstorm = explainPMDDamage('Meowth', 'Rattata', 'Weather Ball', {
            attackerLevel: 20,
            defenderLevel: 20,
            weather: 'sandstorm',
        });
        expect(clear.trace.moveType).toBe('Normal');
        expect(sandstorm.trace.moveType).toBe('Rock');
        expect(sandstorm.trace.modifiers).toContainEqual(expect.objectContaining({ id: 'move-rule', factor: 2 }));
    });

    it('hits a Ghost in sunshine as a Fire move', () => {
        const { result } = use('Weather Ball', { targetSpecies: 'Duskull', weather: 'sunny' });
        expect(result?.hit).toBe(true);
        expect(result?.damage).toBeGreaterThan(0);
        expect(result?.typeEffectiveness).toBe(1);
    });
});

describe('the weather’s accuracy rules', () => {
    const attacker = body('attacker', 'Meowth', 1);
    const target = body('target', 'Rattata', 2);
    const thunder = getPMDMove('Thunder');
    const blizzard = getPMDMove('Blizzard');
    const hurricane = getPMDMove('Hurricane');

    it('makes Thunder and Hurricane sure hits in rain, and Blizzard one in hail but not snow', () => {
        expect(weatherSureHit('thunder', 'rain')).toBe(true);
        expect(weatherSureHit('hurricane', 'rain')).toBe(true);
        expect(weatherSureHit('blizzard', 'hail')).toBe(true);
        expect(weatherSureHit('blizzard', 'snow')).toBe(false);
        expect(weatherSureHit('thunder', null)).toBe(false);
        expect(weatherSureHit('thunderbolt', 'rain')).toBe(false);
        for (const [move, weather] of [[thunder, 'rain'], [hurricane, 'rain'], [blizzard, 'hail']] as const) {
            const accuracy = strikeMoveAccuracy(move, attacker, target, weather);
            expect(accuracy, move.id).toBe(0);
            expect(strikeIsSureHit(accuracy!, attacker, target), move.id).toBe(true);
        }
        expect(strikeMoveAccuracy(thunder, attacker, target, null)).toBe(thunder.accuracy);
    });

    it('costs Thunder and Hurricane two accuracy stages in sun', () => {
        expect(weatherAccuracyStages('thunder', 'sunny')).toBe(-2);
        expect(weatherAccuracyStages('hurricane', 'sunny')).toBe(-2);
        expect(weatherAccuracyStages('blizzard', 'sunny')).toBe(0);
        const accuracy = strikeMoveAccuracy(thunder, attacker, target, 'sunny')!;
        const clear = strikeHitChance(accuracy, attacker, target, null, 'thunder');
        const sunny = strikeHitChance(accuracy, attacker, target, 'sunny', 'thunder');
        expect(sunny).toBeLessThan(clear);
        // Without the move named the weather moves no stage.
        expect(strikeHitChance(accuracy, attacker, target, 'sunny')).toBe(clear);
    });

    it('lands a Thunder in rain on a draw that misses it under a clear sky', () => {
        expect(use('Thunder', { r: 0.99 }).result?.hit).toBe(false);
        expect(use('Thunder', { r: 0.99, weather: 'rain' }).result?.hit).toBe(true);
        expect(use('Blizzard', { r: 0.99, weather: 'hail' }).result?.hit).toBe(true);
    });
});
