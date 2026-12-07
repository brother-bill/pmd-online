import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { PP_SAVER_CHANCE } from './iq-skills';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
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

function harness(partnerMoves = ['Tackle', 'Vine Whip']) {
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
        isAllyMoveOff: () => false,
    };
    const grid = new EntityGrid();
    const leader = body('Pikachu', { x: 0, y: 1 }, { isPlayer: true });
    const partner = body('Bulbasaur', { x: 1, y: 1 }, { isAlly: true, moves: partnerMoves });
    const enemy = body('Rattata', { x: 2, y: 1 }, { direction: 'left' });
    enemy.stats = { ...createEntityStats('Rattata', 50) };
    grid.add(leader);
    grid.add(partner);
    grid.add(enemy);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        leader as never,
        {} as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(
        pos => pos.x >= 0 && pos.x < 5 && pos.y >= 0 && pos.y < 5,
    );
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
    return { engine, internal, partner, enemy, pp };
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
