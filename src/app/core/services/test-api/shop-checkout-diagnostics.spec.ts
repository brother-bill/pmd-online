import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';
import { TurnEngine } from '../../../features/dungeon/lib/turn-system/turn-engine';
import { EntityGrid } from '../../../features/dungeon/lib/turn-system/entity-grid';
import { createEntityStats } from '../../../features/dungeon/lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../../../features/dungeon/lib/turn-system/entity-types';
import { setGameplayRng } from '../../../features/dungeon/lib/rng';
import { DungeonPlayer } from '../../../features/dungeon/lib/dungeon-player/dungeon-player';
import { KeyTapLatch } from '../../../shared/lib/input/key-tap-latch';

interface Hooks {
    shopCheckoutDiagnostics(target?: { x: number; y: number }): {
        engine: ReturnType<TurnEngine['shopCheckoutDiagnostics']> | null;
        scene: unknown;
    };
}
const testWindow = window as unknown as { __pmdTestApi?: Hooks };
afterEach(() => { delete testWindow.__pmdTestApi; });

function setup() {
    const store = {
        messages: signal([]), turnNumber: signal(4), phase: signal('player'),
        inventory: signal([{ itemKey: 'apple', count: 1 }]),
        unpaidItems: signal([{ itemKey: 'apple', count: 1, price: 20 }]),
        shopDebt: signal(20), syncEntities: vi.fn(), addMessage: vi.fn(),
    };
    const action = vi.fn();
    const player = {
        id: 'player', position: { x: 2, y: 2 }, stats: createEntityStats('Pikachu', 5),
        moves: ['Tackle'], statuses: [], isPlayer: true, isAlly: false, acceptsActions: true,
        submitAction: action, lockInput: vi.fn(),
    };
    const keeper = {
        id: 'keeper', position: { x: 3, y: 2 }, stats: createEntityStats('Kecleon', 50),
        moves: ['Tackle'], statuses: [], isPlayer: false, isAlly: false, isPassive: true,
    };
    const peer = {
        id: 'peer', position: { x: 2, y: 3 }, stats: createEntityStats('Eevee', 5),
        moves: ['Tackle'], statuses: [], isPlayer: false, isAlly: true, isRemotePeer: true, midStep: true,
    };
    const grid = new EntityGrid();
    for (const entity of [player, keeper, peer]) grid.add(entity as unknown as DungeonEntity);
    const makeEngine = () => {
        const engine = new TurnEngine(store as never, grid,
            { getTileAt: () => ({ type: 2 }) } as never, player as never, {} as never);
        engine.setEnemies([keeper as unknown as DungeonEntity]);
        return engine;
    };
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, {
        store, combatLabels: [], scenes: { getCurrentScene: () => null },
        installEventLogs: vi.fn(async () => {}),
    });
    service.install();
    const engine = makeEngine();
    service.registerTurnEngine(engine);
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    return { api, service, engine, makeEngine, store, player, keeper, peer, grid, action };
}

describe('shop checkout diagnostic snapshots', () => {
    it('reads live occupancy and subscription without changing ledger, entities, actions or RNG', () => {
        const { api, engine, store, player, keeper, peer, grid, action } = setup();
        const rng = vi.fn(() => 0.5);
        setGameplayRng(rng);
        const before = JSON.stringify({ player, keeper, peer, debt: store.shopDebt(),
            unpaid: store.unpaidItems(), inventory: store.inventory() });
        engine.recordShopCheckoutBoundary('movement-commit');
        for (let i = 0; i < 3; i++) {
            const snapshot = api.shopCheckoutDiagnostics({ x: 3, y: 2 }).engine!;
            expect(snapshot.acceptsActions).toBe(true);
            expect(snapshot.events).toHaveLength(1);
            expect(snapshot.events[0].sequence).toBe(1);
            expect(snapshot.target?.indexedOccupant?.calmShopkeeper).toBe(true);
            expect(snapshot.target?.scannedOccupant?.id).toBe('keeper');
            expect(snapshot.occupants.find(e => e?.id === 'peer')).toMatchObject({ isRemotePeer: true, midStep: true });
            snapshot.position.x = 99;
            snapshot.events[0].position.x = 99;
            snapshot.occupants[0]!.position.x = 99;
        }
        expect(api.shopCheckoutDiagnostics().engine!.position).toEqual({ x: 2, y: 2 });
        expect(JSON.stringify({ player, keeper, peer, debt: store.shopDebt(),
            unpaid: store.unpaidItems(), inventory: store.inventory() })).toBe(before);
        expect(grid.getAt({ x: 2, y: 2 })).toBe(player);
        expect(action).not.toHaveBeenCalled();
        expect(store.syncEntities).not.toHaveBeenCalled();
        expect(store.addMessage).not.toHaveBeenCalled();
        expect(rng).not.toHaveBeenCalled();
        grid.remove(keeper as unknown as DungeonEntity);
        const stale = api.shopCheckoutDiagnostics({ x: 3, y: 2 }).engine!;
        expect(stale.target?.indexedOccupant).toBeNull();
        expect(stale.target?.scannedOccupant?.id).toBe('keeper');
    });

    it('keeps a bounded record on the current engine and records nothing before opt-in', () => {
        const { api, service, engine, makeEngine } = setup();
        for (let i = 0; i < 70; i++) engine.recordShopCheckoutBoundary('tile-result', 'shop-checkout');
        expect(api.shopCheckoutDiagnostics().engine!.events).toHaveLength(64);
        expect(api.shopCheckoutDiagnostics().engine!.events[0].sequence).toBe(7);
        const next = makeEngine();
        next.recordShopCheckoutBoundary('ignored');
        expect(next.shopCheckoutDiagnostics().events).toEqual([]);
        service.registerTurnEngine(next);
        expect(api.shopCheckoutDiagnostics().engine!.events).toEqual([]);
        next.recordShopCheckoutBoundary('scene-dialog-opened');
        expect(api.shopCheckoutDiagnostics().engine!.events[0].sequence).toBe(1);
        expect(engine.shopCheckoutDiagnostics().events).toHaveLength(64);
        service.registerTurnEngine(undefined);
        expect(api.shopCheckoutDiagnostics().engine).toBeNull();
    });

    it('observes player locks and latched keys without consuming input', () => {
        const taps = new KeyTapLatch();
        const right = { isDown: false };
        taps.tapped(right);
        taps.beginFrame();
        const player = Object.create(DungeonPlayer.prototype) as DungeonPlayer;
        const rooted = vi.fn(() => true);
        const occupied = vi.fn(() => true);
        Object.assign(player, { currentGridPosition: { x: 2, y: 2 }, keyTaps: taps,
            cursors: { right }, isMoving: true, isAttacking: false, isDisplacing: true,
            isWarping: false, turnLocked: true, rotationLocked: false, asleep: false,
            dataManager: { getTileAt: () => ({ type: 2 }) }, movementRooted: rooted, tileOccupiedCheck: occupied, isUiCaptured: () => true });
        const first = player.shopCheckoutInputDiagnostics({ x: 3, y: 2 });
        expect(first).toMatchObject({ moving: true, displacing: true, turnLocked: true,
            uiCaptured: true, movementRooted: true, targetOccupied: true,
            arrows: { right: { held: false, latched: true, tapped: true } } });
        expect(player.shopCheckoutInputDiagnostics({ x: 3, y: 2 })).toEqual(first);
        expect(taps.wasTapped(right)).toBe(true);
        expect(player.currentGridPosition).toEqual({ x: 2, y: 2 });
    });
});
