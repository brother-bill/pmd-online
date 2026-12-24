import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene and the turn engine both reach Phaser.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { BALANCE } from '../../../shared/config/balance.config';
import { KECLEON_SHOPKEEPER_ID } from '../../../shared/config/shops/kecleon-shop.config';
import { TrapType } from '../../../shared/config/trap-table';
import { AppEvents, EventBus, type EventMap } from '../../../shared/events';
import { TerrainType, Tile } from '../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import type { GridPosition } from '../../../shared/types/grid';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { TurnEngine } from '../lib/turn-system/turn-engine';

/**
 * A trap blast that catches Kecleon behind his counter (owner 2026-12-24): one
 * from a trap nobody could see never turns the shop, one from a trap the
 * player could see still does.
 *
 * The real engine springs the trap on a real floor state, over the real
 * EventBus, into the scene's own `ENTITY_DAMAGED` handler. `thefts` is what
 * that handler raises, which is what turns the shop (`KECLEON_THEFT`).
 */

const SIZE = 9;
const TRAP: GridPosition = { x: 4, y: 4 };
const HP = 100;

function body(id: string, at: GridPosition, over: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats('Rattata', 20);
    stats.hp = stats.maxHp = HP;
    stats.ability = '';
    stats.secondAbility = undefined;
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { ...at },
        direction: 'down',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        lockInput: () => undefined,
        setConfusionRedirect: () => undefined,
        tickIdleWait: () => false,
        destroy: () => undefined,
        ...over,
    } as unknown as DungeonEntity;
}

function shopFloor(trap: { type?: TrapType; revealed?: boolean } = {}) {
    // A test may stand up more than one floor: only the latest one listens.
    EventBus.removeAllListeners();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();

    const tiles = Array.from({ length: SIZE }, () =>
        Array.from({ length: SIZE }, () => {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
            return tile;
        }),
    );
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    state.setTrapAt(TRAP.x, TRAP.y, trap.type ?? TrapType.Explosion, trap.revealed);

    const leader = body('player', { x: 0, y: 0 }, { isPlayer: true });
    const partner = body('ally-1', { x: 0, y: 1 }, { isAlly: true });
    const keeper = body(KECLEON_SHOPKEEPER_ID, { x: 5, y: 4 }, { speciesName: 'Kecleon', isPassive: true });
    const grid = new EntityGrid();
    for (const entity of [leader, partner, keeper]) grid.add(entity);
    const engine = new TurnEngine(
        store,
        grid,
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        leader as never,
        state,
    );
    engine.setEnemies([keeper]);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    const inside = engine as unknown as {
        running: boolean;
        checkEntityTrap(entity: DungeonEntity, pos: GridPosition): Promise<void>;
    };
    inside.running = true;

    const thefts: EventMap[typeof AppEvents.KECLEON_THEFT][] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        input: { keyboard: undefined },
        session: { isActive: () => false },
        dungeonTurnStore: store,
        shopkeeper: keeper,
        showDamageNumber: vi.fn(),
        onBus: (event: string, handler: (data: never) => void) => {
            if (event === AppEvents.ENTITY_DAMAGED) EventBus.on(AppEvents.ENTITY_DAMAGED, handler as never);
        },
    });
    (scene as unknown as { setupEventHandlers(): void }).setupEventHandlers();
    EventBus.on(AppEvents.KECLEON_THEFT, data => void thefts.push(data));

    return {
        leader,
        partner,
        keeper,
        thefts,
        /** `who` finishes a step on the trap's tile: the leader's through the run loop, a partner's as the round drains it. */
        async stepOnTrap(who: DungeonEntity): Promise<void> {
            if (who !== leader) {
                grid.moveEntity(who, { ...who.position }, TRAP);
                await inside.checkEntityTrap(who, TRAP);
                return;
            }
            grid.moveEntity(leader, { ...leader.position }, { x: TRAP.x - 1, y: TRAP.y });
            let asked = 0;
            leader.waitForAction = () => {
                if (asked++ === 0) {
                    return Promise.resolve({ type: 'move', direction: 'right', targetPosition: { ...TRAP } });
                }
                engine.stop();
                return Promise.resolve({ type: 'wait' });
            };
            await engine.run();
            expect(leader.position).toEqual(TRAP);
        },
    };
}

describe('a trap blast that catches the calm shopkeeper (owner 2026-12-24)', () => {
    afterEach(() => vi.restoreAllMocks());

    for (const type of [TrapType.Explosion, TrapType.SelfDestruct]) {
        it(`${type}: hurts him from a hidden trap and leaves him calm, whoever stepped on it`, async () => {
            for (const who of ['leader', 'partner'] as const) {
                const f = shopFloor({ type });
                await f.stepOnTrap(f[who]);
                expect(f.keeper.stats.hp, who).toBeLessThan(HP);
                expect(f.thefts, who).toEqual([]);
            }
        });

        it(`${type}: turns him from a trap that could be seen, whoever stepped on it`, async () => {
            for (const who of ['leader', 'partner'] as const) {
                const f = shopFloor({ type, revealed: true });
                await f.stepOnTrap(f[who]);
                expect(f.keeper.stats.hp, who).toBeLessThan(HP);
                expect(f.thefts, who).toEqual([{ value: 0 }]);
            }
        });
    }

    it('the second step on the same trap is on one that can be seen, so it turns him', async () => {
        const f = shopFloor({ type: TrapType.SelfDestruct });
        await f.stepOnTrap(f.partner);
        expect(f.thefts).toEqual([]);
        await f.stepOnTrap(f.partner);
        expect(f.thefts).toEqual([{ value: 0 }]);
    });

    it('an Aftermath the blast sets off goes the way of the trap', async () => {
        for (const revealed of [false, true]) {
            const f = shopFloor({ revealed });
            // The first hit is the trap's, the second the partner's Aftermath.
            const hits = vi.fn();
            EventBus.on(AppEvents.ENTITY_DAMAGED, data => {
                if (data.entityId === KECLEON_SHOPKEEPER_ID) hits(data.hiddenTrap ?? false);
            });
            f.partner.stats.hp = 1;
            f.partner.stats.ability = 'Aftermath';
            await f.stepOnTrap(f.partner);
            expect(hits.mock.calls).toEqual([[!revealed], [!revealed]]);
            expect(f.thefts.length > 0).toBe(revealed);
        }
    });

    it('a hit that is no trap’s still turns him', () => {
        expect(BALANCE.kecleonAggro.onDamage).toBe(true);
        const f = shopFloor();
        EventBus.emit(AppEvents.ENTITY_DAMAGED, { entityId: f.keeper.id, damage: 5, remainingHp: HP - 5 });
        expect(f.thefts).toEqual([{ value: 0 }]);
    });
});
