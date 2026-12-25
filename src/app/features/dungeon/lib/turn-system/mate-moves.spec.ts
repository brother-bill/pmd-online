import { vi } from 'vitest';

// A real TurnEngine, whose EventBus wraps a Phaser emitter the real bundle
// can't boot under jsdom: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { CombatResolver } from './combat-resolver';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { TurnEngine } from './turn-engine';
import { BALANCE } from '../../../../shared/config/balance.config';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Moves for the one teammate in front: Decorate and Purify (owner
 * 2026-12-24, `CHOSEN_MOVE_RANGES`), and Coaching beside them. What each
 * does when used, and that a partner and a wild Pokémon turn to a teammate
 * who gains from it and never spend the turn on a foe.
 *
 * One open 8x5 room. The user at (2,2) with a foe beside it on the right and
 * a teammate below it, so the foe and the teammate are different ways.
 */
const TURNS = 80;
const inRoom = (p: GridPosition) => p.x >= 0 && p.x < 8 && p.y >= 0 && p.y < 5;

function body(id: string, position: GridPosition, side: 'leader' | 'ally' | 'enemy', moves: string[] = ['Tackle']): DungeonEntity {
    return {
        id,
        speciesName: 'Eevee',
        pokemonId: '0133',
        position,
        direction: 'right',
        stats: createEntityStats('Eevee', 30),
        moves,
        isPlayer: side === 'leader',
        isAlly: side === 'ally',
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

/** `side` is the user's: a partner beside its leader, or a wild Pokémon beside another. */
function world(side: 'partner' | 'wild', moves: string[], mateAt: GridPosition = { x: 2, y: 3 }) {
    TestBed.resetTestingModule();
    const store = TestBed.configureTestingModule({}).inject(DungeonTurnStore);
    store.startDungeon();
    const partner = side === 'partner';
    const user = body(partner ? 'roster-user' : 'enemy-user', { x: 2, y: 2 }, partner ? 'ally' : 'enemy', moves);
    const leader = body('player', partner ? mateAt : { x: 3, y: 2 }, 'leader');
    const wild = body('enemy-1', partner ? { x: 3, y: 2 } : mateAt, 'enemy');
    const [mate, foe] = partner ? [leader, wild] : [wild, leader];

    const grid = new EntityGrid();
    for (const entity of [leader, user, wild]) grid.add(entity);
    const engine = new TurnEngine(
        store,
        grid,
        { getTileAt: (x: number, y: number) => (inRoom({ x, y }) ? { type: 2, roomIndex: 0 } : null) } as never,
        leader as never,
        { getTileStateAt: () => undefined, isShopTileAt: () => false, isMonsterHouseAt: () => false } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(inRoom);
    (engine as never as { enemies: DungeonEntity[] }).enemies.push(...(partner ? [wild] : [wild, user]));
    return { engine, user, mate, foe };
}

/** The user's casts of `move` over many turns. */
function casts(w: ReturnType<typeof world>, move: string): EntityAction[] {
    return Array.from({ length: TURNS }, () => EnemyAI.decide(w.user, w.engine)).filter(
        a => a.type === 'attack' && a.moveName === move,
    );
}

function use(w: ReturnType<typeof world>, moveName: string, direction: 'right' | 'down') {
    w.user.direction = direction;
    return CombatResolver.resolve(w.user, { type: 'attack', moveName, direction }, w.engine);
}

beforeEach(() => seedGameplayRng(20261224));

describe('used', () => {
    it('Decorate raises the Attack and Special Attack of the teammate in front', () => {
        const w = world('partner', ['Decorate']);
        const { atk, spAtk } = w.mate.stats.statStages;
        expect(use(w, 'Decorate', 'down').map(r => r.targetId)).toEqual([w.mate.id]);
        expect(w.mate.stats.statStages.atk).toBeGreaterThan(atk);
        expect(w.mate.stats.statStages.spAtk).toBeGreaterThan(spAtk);
    });

    it('Purify cures the teammate in front and heals its user', () => {
        const w = world('partner', ['Purify']);
        w.engine.applyStatusToEntity(w.mate, 'burn');
        w.user.stats.hp = 1;
        expect(use(w, 'Purify', 'down').map(r => r.targetId)).toEqual([w.mate.id]);
        expect(w.mate.statuses).toEqual([]);
        expect(w.user.stats.hp).toBeGreaterThan(1);
    });

    it.each(['Decorate', 'Purify'])('%s does nothing for a foe in front', move => {
        const w = world('partner', [move]);
        w.engine.applyStatusToEntity(w.foe, 'burn');
        const { atk, spAtk } = w.foe.stats.statStages;
        expect(use(w, move, 'right').filter(r => r.targetId === w.foe.id)).toEqual([]);
        expect(w.foe.stats.statStages).toMatchObject({ atk, spAtk });
        expect(w.foe.statuses?.map(s => s.type)).toEqual(['burn']);
    });
});

describe.each(['partner', 'wild'] as const)('chosen by a %s', side => {
    it.each(['Decorate', 'Coaching'])('%s turns to the teammate, with the foe another way', move => {
        const picked = casts(world(side, [move, 'Tackle']), move);
        expect(picked.length).toBeGreaterThan(0);
        expect(picked.every(a => a.direction === 'down')).toBe(true);
    });

    it.each(['Decorate', 'Coaching'])('%s stays unused once the teammate is raised enough, or is out of reach', move => {
        const raised = world(side, [move, 'Tackle']);
        for (const key of ['atk', 'def', 'spAtk'] as const) raised.mate.stats.statStages[key] = BALANCE.allyBuffMaxStage;
        expect(casts(raised, move)).toEqual([]);
        expect(casts(world(side, [move, 'Tackle'], { x: 2, y: 4 }), move)).toEqual([]);
    });

    it('Purify turns to an afflicted teammate, and is unused for a healthy one or an afflicted foe', () => {
        const w = world(side, ['Purify', 'Tackle']);
        w.engine.applyStatusToEntity(w.foe, 'burn');
        expect(casts(w, 'Purify')).toEqual([]);
        w.engine.applyStatusToEntity(w.mate, 'burn');
        const picked = casts(w, 'Purify');
        expect(picked.length).toBeGreaterThan(0);
        expect(picked.every(a => a.direction === 'down')).toBe(true);
    });
});
