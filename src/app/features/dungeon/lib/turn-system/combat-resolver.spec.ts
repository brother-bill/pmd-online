import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import { xpForLevel } from '../../../../shared/lib/xp-engine/xp-engine';
import { createEntityStats, createKecleonStats } from './entity-stats-factory';
import type { DamageTrace, DungeonEntity, TurnEngineContext } from './entity-types';
import { calculatePMDDamage } from '../../../../shared/lib/pokemon-data';
import { BALANCE, applyEnemyDamageTuning } from '../../../../shared/config/balance.config';
import { pushLog } from '../../../../../testing/log-text';

/** Math.random pinned to 0.5: hit (acc 100), no crit (0.12 rate), damage roll index 8. */
const PINNED_RANDOM = 0.5;
const PINNED_ROLL_INDEX = 8;

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const traces: DamageTrace[] = [];
    const appliedStatuses: { targetId: string; status: string }[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos =>
            entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        addDamageTrace: trace => void traces.push(trace),
        applyStatusToEntity: (target, status) => {
            appliedStatuses.push({ targetId: target.id, status });
            return true;
        },
    };
    return { context, messages, traces, appliedStatuses };
}

describe('CombatResolver enemy damage tuning', () => {
    beforeEach(() => {
        setGameplayRng(() => PINNED_RANDOM);
    });

    function expectedRawDamage(attackerName: string, defenderName: string, isTeamMember: boolean) {
        const result = calculatePMDDamage(attackerName, defenderName, 'Tackle', {
            attackerLevel: 5,
            defenderLevel: 5,
            isCritical: false,
            isTeamMember,
        });
        return Math.max(1, result.damageRolls[PINNED_ROLL_INDEX]);
    }

    it('scales enemy → player damage through the tuning layer', () => {
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 1, y: 1 },
        });
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 2, y: 1 },
            isPlayer: true,
        });
        const { context, traces } = makeContext([enemy, player]);

        const results = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Tackle' }, context);

        const raw = expectedRawDamage('Rattata', 'Pikachu', false);
        const tuned = applyEnemyDamageTuning(raw, { range: 'front-1' });

        expect(results).toHaveLength(1);
        expect(results[0].hit).toBe(true);
        expect(results[0].damage).toBe(tuned);
        expect(traces).toHaveLength(1);
        expect(traces[0].rawDamage).toBe(raw);
        expect(traces[0].tunedDamage).toBe(tuned);
    });

    it('leaves player → enemy damage untouched', () => {
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
        });
        const { context, traces } = makeContext([player, enemy]);

        const results = CombatResolver.resolve(player, { type: 'attack', moveName: 'Tackle' }, context);

        const raw = expectedRawDamage('Pikachu', 'Rattata', true);

        expect(results).toHaveLength(1);
        expect(results[0].damage).toBe(raw);
        expect(traces[0].rawDamage).toBe(traces[0].tunedDamage);
    });

    it('reduces a burned attacker’s physical damage by 25%', () => {
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 1, y: 1 },
            isPlayer: true,
            statuses: [{ type: 'burn', turnsLeft: -1 }],
        });
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
        });
        const { context } = makeContext([player, enemy]);

        const results = CombatResolver.resolve(player, { type: 'attack', moveName: 'Tackle' }, context);

        const raw = expectedRawDamage('Pikachu', 'Rattata', true);
        expect(results[0].damage).toBe(Math.max(1, Math.floor(raw * 0.75)));
    });

    it("procs a secondary effect at the move's dungeon chance (Nuzzle, held to the non-EoS cap)", () => {
        // Nuzzle's dex paralysis is 100%; doc 83 §4.1 holds a move EoS never
        // had to `nonEosStatusChanceCap` (30%). A roll of 0.2 lands under it.
        setGameplayRng(() => 0.2);
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
        });
        const { context, appliedStatuses } = makeContext([player, enemy]);

        CombatResolver.resolve(player, { type: 'attack', moveName: 'Nuzzle' }, context);

        expect(appliedStatuses).toContainEqual({ targetId: 'enemy-1', status: 'paralysis' });
    });

    it("lays a pure status stat drop at EoS's own count, one step (Growl)", () => {
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
        });
        const { context } = makeContext([player, enemy]);

        CombatResolver.resolve(player, { type: 'attack', moveName: 'Growl' }, context);

        expect(enemy.stats.statStages.atk).toBe(9);
    });

    it('executes pure status infliction moves (Thunder Wave)', () => {
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
        });
        const { context, appliedStatuses } = makeContext([player, enemy]);

        CombatResolver.resolve(player, { type: 'attack', moveName: 'Thunder Wave' }, context);

        expect(appliedStatuses).toContainEqual({ targetId: 'enemy-1', status: 'paralysis' });
    });

    it('resolves self-targeting heal moves on the user (Recover)', () => {
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        player.stats.hp = 4;
        const { context } = makeContext([player]);

        const results = CombatResolver.resolve(player, { type: 'attack', moveName: 'Recover' }, context);

        expect(results).toHaveLength(1);
        expect(player.stats.hp).toBe(4 + Math.floor(player.stats.maxHp / 2));
    });

    it('scales enemy → ally damage as well', () => {
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 1, y: 1 },
        });
        const ally = makeEntity({
            id: 'ally-1',
            speciesName: 'Pikachu',
            position: { x: 2, y: 1 },
            isAlly: true,
        });
        const { context } = makeContext([enemy, ally]);

        const results = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Tackle' }, context);

        const raw = expectedRawDamage('Rattata', 'Pikachu', false);
        expect(results[0].damage).toBe(applyEnemyDamageTuning(raw, { range: 'front-1' }));
    });
});

describe('CombatResolver Joy Ribbon (doc 06 §2)', () => {
    beforeEach(() => {
        setGameplayRng(() => PINNED_RANDOM);
    });

    it('turns the damage into that much EXP and says how much (#chat 2026-12-04)', () => {
        const enemy = makeEntity({ id: 'enemy-1', speciesName: 'Rattata', position: { x: 1, y: 1 } });
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 2, y: 1 },
            isPlayer: true,
            heldItem: 'joy_ribbon',
        });
        player.stats.xp = 200;
        const { context, messages } = makeContext([enemy, player]);

        const [result] = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Tackle' }, context);

        expect(result.damage).toBeGreaterThan(0);
        expect(player.stats.xp).toBe(200 + result.damage);
        expect(messages).toContain(`Pikachu's Joy Ribbon turned the pain into ${result.damage} EXP!`);
    });

    it('adds to the start of the level for a recruit that has earned nothing yet (player report 2026-12-22)', () => {
        const enemy = makeEntity({ id: 'enemy-1', speciesName: 'Rattata', position: { x: 1, y: 1 } });
        const noibat = makeEntity({
            id: 'noibat',
            speciesName: 'Noibat',
            position: { x: 2, y: 1 },
            isAlly: true,
            heldItem: 'joy_ribbon',
            stats: createEntityStats('Noibat', 30),
        });
        expect(noibat.stats.xp).toBeUndefined();
        const { context } = makeContext([enemy, noibat]);

        const [result] = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Tackle' }, context);

        expect(result.damage).toBeGreaterThan(0);
        expect(noibat.stats.xp).toBe(xpForLevel(30) + result.damage);
    });
});

describe('CombatResolver mercy rule (BALANCE.minPlayerHpAfterFullHit)', () => {
    const tunable = BALANCE as { minPlayerHpAfterFullHit: number };
    // The shipped value, put back after every case — not a literal, which
    // would hand every later spec in the worker a knob nobody shipped.
    const shipped = BALANCE.minPlayerHpAfterFullHit;

    beforeEach(() => {
        setGameplayRng(() => PINNED_RANDOM);
        tunable.minPlayerHpAfterFullHit = 1;
    });

    afterEach(() => {
        tunable.minPlayerHpAfterFullHit = shipped;
    });

    function lethalSetup() {
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 1, y: 1 },
        });
        const player = makeEntity({
            id: 'player',
            speciesName: 'Pikachu',
            position: { x: 2, y: 1 },
            isPlayer: true,
        });
        player.stats.hp = 2; // any Tackle roll is lethal from here
        return { enemy, player };
    }

    it('the leader endures the first lethal hit of the floor at 1 HP', () => {
        const { enemy, player } = lethalSetup();
        const { context, messages } = makeContext([enemy, player]);
        let mercySpent = false;
        context.tryMercyEndure = () => {
            if (mercySpent) return false;
            mercySpent = true;
            return true;
        };

        const results = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Tackle' }, context);

        expect(results[0].targetDefeated).toBe(false);
        expect(player.stats.hp).toBe(1);
        expect(messages.some(m => m.includes('held on with sheer grit'))).toBe(true);

        // Second lethal hit the same floor: the once-flag is spent → faint
        const second = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Tackle' }, context);
        expect(second[0].targetDefeated).toBe(true);
        expect(player.stats.hp).toBe(0);
    });

    it('does nothing while the knob is 0 (default)', () => {
        tunable.minPlayerHpAfterFullHit = 0;
        const { enemy, player } = lethalSetup();
        const { context } = makeContext([enemy, player]);
        context.tryMercyEndure = () => true;

        const results = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Tackle' }, context);
        expect(results[0].targetDefeated).toBe(true);
        expect(player.stats.hp).toBe(0);
    });

    it('never applies to allies or enemies', () => {
        const { enemy } = lethalSetup();
        const ally = makeEntity({
            id: 'ally-1',
            speciesName: 'Pikachu',
            position: { x: 2, y: 1 },
            isAlly: true,
        });
        ally.stats.hp = 2;
        const { context } = makeContext([enemy, ally]);
        context.tryMercyEndure = () => true;

        const results = CombatResolver.resolve(enemy, { type: 'attack', moveName: 'Tackle' }, context);
        expect(results[0].targetDefeated).toBe(true);
    });
});

describe('CombatResolver weather-setting moves', () => {
    beforeEach(() => setGameplayRng(() => PINNED_RANDOM));

    it('resolves without targets and without the honesty fallback message', () => {
        const caster = makeEntity({
            id: 'caster',
            speciesName: 'Pikachu',
            position: { x: 1, y: 1 },
            isPlayer: true,
            moves: ['Rain Dance'],
        });
        // No other entity anywhere — a floor-wide move needs none
        const { context, messages } = makeContext([caster]);

        const results = CombatResolver.resolve(
            caster,
            { type: 'attack', moveName: 'Rain Dance' },
            context,
        );

        expect(results).toHaveLength(1);
        expect(results[0].hit).toBe(true);
        expect(results[0].damage).toBe(0);
        expect(messages.some(m => m.includes('used Rain Dance'))).toBe(true);
        expect(messages.some(m => m.includes("doesn't have an effect yet"))).toBe(false);
        expect(messages.some(m => m.includes('hit nothing'))).toBe(false);
    });
});


describe('Kecleon shopkeeper threat', () => {
    beforeEach(() => setGameplayRng(() => PINNED_RANDOM));

    it('seriously wounds a mid-game leader, while surviving its retaliation', () => {
        const keeper = makeEntity({
            id: 'kecleon-shopkeeper', speciesName: 'Kecleon',
            stats: createKecleonStats(), position: { x: 1, y: 1 }, direction: 'right',
        });
        const player = makeEntity({
            id: 'player', speciesName: 'Pikachu', isPlayer: true,
            stats: createEntityStats('Pikachu', 30), position: { x: 2, y: 1 }, direction: 'left',
        });
        const { context } = makeContext([keeper, player]);
        CombatResolver.resolve(player, { type: 'attack', moveName: 'Thunderbolt' }, context);
        const damageTaken = keeper.stats.maxHp - keeper.stats.hp;
        expect(damageTaken).toBeGreaterThan(0);
        expect(damageTaken).toBeLessThan(keeper.stats.maxHp / 4);
        CombatResolver.resolve(keeper, { type: 'attack', moveName: 'Slash' }, context);
        expect(player.stats.maxHp - player.stats.hp).toBeGreaterThanOrEqual(player.stats.maxHp / 2);
    });
});
