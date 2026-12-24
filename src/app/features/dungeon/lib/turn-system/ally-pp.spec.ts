import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { STRUGGLE_POWER, TurnEngine } from './turn-engine';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { PP_SAVER_CHANCE } from './iq-skills';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Partners spend real PP, as in EoS (#5821, Discord pass dec7: "partners
 * use no PP, Drain Punch forever"). The tracker set every ally's PP up and
 * the AI already left a dry move alone, but the ally's strike path
 * (`processEntity` → `performEntityAttack`) never paid for the cast. These
 * drive that real path: a partner east of the leader swings at a Rattata.
 */

function body(
    id: string,
    at: { x: number; y: number },
    overrides: Partial<DungeonEntity> = {},
): DungeonEntity {
    return {
        id,
        speciesName: id,
        pokemonId: '0001',
        position: at,
        direction: 'right',
        stats: createEntityStats('Bulbasaur', 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
        ...overrides,
    } as DungeonEntity;
}

function harness(
    partnerMoves = ['Tackle', 'Vine Whip'],
    movesOff: readonly string[] = [],
    partnerOverrides: Partial<DungeonEntity> = {},
) {
    const store = {
        inventory: () => [],
        currentWeather: () => null,
        turnNumber: () => 1,
        phase: () => 'ally',
        addMessage: vi.fn(),
        addDamageTrace: vi.fn(),
        syncEntities: vi.fn(),
        dungeonActive: () => true,
        isMpPuppet: () => false,
        isAllyMoveOff: (_id: string, moveName: string) => movesOff.includes(moveName),
        allyTacticFor: () => 'together',
    };
    const grid = new EntityGrid();
    const leader = body('Pikachu', { x: 0, y: 1 }, { isPlayer: true });
    const partner = body('Bulbasaur', { x: 1, y: 1 }, { isAlly: true, moves: partnerMoves, ...partnerOverrides });
    const enemy = body('Rattata', { x: 2, y: 1 }, { direction: 'left' });
    enemy.stats = { ...createEntityStats('Rattata', 50) };
    grid.add(leader);
    grid.add(partner);
    grid.add(enemy);
    const onFloor = (pos: GridPosition) => pos.x >= 0 && pos.x < 5 && pos.y >= 0 && pos.y < 5;
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: (x: number, y: number) => (onFloor({ x, y }) ? { type: 1, roomIndex: 0 } : null) } as never,
        leader as never,
        {} as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(onFloor);
    engine.setEnemies([enemy]);
    (engine as never as { running: boolean }).running = true;
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        performEntityAttack(attacker: DungeonEntity, action: EntityAction): Promise<void>;
    };
    internal.ppTracker.initEntity(partner.id, partner.moves);
    internal.ppTracker.initEntity(enemy.id, enemy.moves);
    const pp = (moveName: string) =>
        internal.ppTracker.getMoveSlotsForEntity(partner.id)!.find(s => s.name === moveName)!.currentPp;
    const drainAll = () => {
        for (const moveName of partner.moves) internal.ppTracker.drainPP(partner.id, moveName);
    };
    const logged = () => store.addMessage.mock.calls.map(([key]) => key as string);
    return { engine, internal, partner, enemy, pp, drainAll, logged };
}

afterEach(() => resetGameplayRng());

describe('a partner spends PP on the moves it uses', () => {
    it('a move costs one PP per cast, and only that move', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        const tackle = h.pp('Tackle');
        const vineWhip = h.pp('Vine Whip');

        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right', moveName: 'Tackle' });
        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right', moveName: 'Tackle' });

        expect(h.pp('Tackle')).toBe(tackle - 2);
        expect(h.pp('Vine Whip')).toBe(vineWhip);
    });

    it('the regular attack and a two-turn release cost nothing', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        const tackle = h.pp('Tackle');

        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right' });
        await h.internal.performEntityAttack(h.partner, {
            type: 'attack',
            direction: 'right',
            moveName: 'Tackle',
            chargedRelease: true,
        });

        expect(h.pp('Tackle')).toBe(tackle);
    });

    it('PP Saver is the partner\'s own chance at a free cast', async () => {
        const h = harness();
        h.partner.stats.iqSkills = ['PP Saver'];
        const tackle = h.pp('Tackle');

        // Under the chance: free. At or over it: paid, as for the leader.
        setGameplayRng(() => PP_SAVER_CHANCE / 2);
        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right', moveName: 'Tackle' });
        expect(h.pp('Tackle')).toBe(tackle);

        setGameplayRng(() => PP_SAVER_CHANCE);
        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right', moveName: 'Tackle' });
        expect(h.pp('Tackle')).toBe(tackle - 1);
    });

    it('a move gone dry before the swing becomes the regular attack, not a free cast', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        h.internal.ppTracker.drainPP(h.partner.id, 'Tackle');

        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right', moveName: 'Tackle' });

        expect(h.pp('Tackle')).toBe(0);
        const played = vi.mocked(h.partner.executeAction).mock.calls.map(([action]) => action);
        expect(played).toEqual([{ type: 'attack', direction: 'right', moveName: undefined }]);
    });

    it('a partner out of PP on a move is not offered it, so its AI swings the regular attack', () => {
        const h = harness(['Tackle']);
        h.internal.ppTracker.drainPP(h.partner.id, 'Tackle');

        expect(h.engine.canEntityUseMove(h.partner.id, 'Tackle')).toBe(false);
    });
});

describe('a partner with no PP left Struggles (#6037)', () => {
    it('every slot drained: Struggle\'s line, fixed damage and recoil, and no PP change', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        h.drainAll();
        const foeHp = h.enemy.stats.hp;
        const partnerHp = h.partner.stats.hp;

        // Whatever the AI decided, the regular attack included.
        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right' });
        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right', moveName: 'Tackle' });

        expect(h.logged().filter(key => key === 'dungeon.log.move.struggle')).toHaveLength(2);
        expect(h.logged()).toContain('dungeon.log.move.struggle-hit');
        expect(h.logged()).toContain('dungeon.log.combat.recoil');
        expect(h.enemy.stats.hp).toBe(foeHp - 2 * STRUGGLE_POWER);
        expect(h.partner.stats.hp).toBe(partnerHp - 2 * STRUGGLE_POWER);
        expect(h.pp('Tackle')).toBe(0);
        expect(h.pp('Vine Whip')).toBe(0);
        // The swing is the regular attack's: no dry move is played.
        const played = vi.mocked(h.partner.executeAction).mock.calls.map(([action]) => action.moveName);
        expect(played).toEqual([undefined, undefined]);
    });

    it('one dry move with another still usable is no Struggle', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        h.internal.ppTracker.drainPP(h.partner.id, 'Tackle');
        const partnerHp = h.partner.stats.hp;
        const vineWhip = h.pp('Vine Whip');

        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right', moveName: 'Vine Whip' });
        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right', moveName: 'Tackle' });

        expect(h.logged()).not.toContain('dungeon.log.move.struggle');
        expect(h.partner.stats.hp).toBe(partnerHp);
        expect(h.pp('Vine Whip')).toBe(vineWhip - 1);
    });

    it('every move switched off makes the regular attack, not Struggle, even with no PP', async () => {
        setGameplayRng(() => 0.5);
        const h = harness(['Tackle', 'Vine Whip'], ['Tackle', 'Vine Whip']);
        h.drainAll();
        const partnerHp = h.partner.stats.hp;

        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right' });

        expect(h.logged()).not.toContain('dungeon.log.move.struggle');
        expect(h.partner.stats.hp).toBe(partnerHp);
        const played = vi.mocked(h.partner.executeAction).mock.calls.map(([action]) => action);
        expect(played).toEqual([{ type: 'attack', direction: 'right' }]);
    });

    it('a body with no tracked slots never Struggles', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        h.internal.ppTracker.removeEntity(h.partner.id);
        const partnerHp = h.partner.stats.hp;

        await h.internal.performEntityAttack(h.partner, { type: 'attack', direction: 'right' });

        expect(h.logged()).not.toContain('dungeon.log.move.struggle');
        expect(h.partner.stats.hp).toBe(partnerHp);
    });

    it('a two-turn release stays free, never Struggle', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        h.drainAll();
        const partnerHp = h.partner.stats.hp;

        await h.internal.performEntityAttack(h.partner, {
            type: 'attack',
            direction: 'right',
            moveName: 'Tackle',
            chargedRelease: true,
        });

        expect(h.logged()).not.toContain('dungeon.log.move.struggle');
        expect(h.partner.stats.hp).toBe(partnerHp);
    });

    it('the AI never picks a drained Draco Meteor (the Discord Salamence report)', () => {
        const h = harness(['Draco Meteor', 'Bite'], [], {
            speciesName: 'Salamence',
            stats: createEntityStats('Salamence', 50),
        });
        const picks = () =>
            Array.from({ length: 40 }, (_, seed) => {
                setGameplayRng(() => (seed + 0.5) / 40);
                return EnemyAI.decide(h.partner, h.engine);
            });

        // The control: with PP, Draco Meteor is what it reaches for.
        expect(picks().some(action => action.moveName === 'Draco Meteor')).toBe(true);

        h.internal.ppTracker.drainPP(h.partner.id, 'Draco Meteor');
        expect(h.engine.canEntityUseMove(h.partner.id, 'Draco Meteor')).toBe(false);
        for (const action of picks()) {
            expect(action.type).toBe('attack');
            expect(action.moveName).not.toBe('Draco Meteor');
        }
    });
});
