import { boostLimit } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { isSupportiveEffect } from './item-throw-path';
import { ItemUseHandler } from './item-use-handler';
import { STATUS_ACTIONS, StatusEngine, hasStatus, walkBlocker } from './status-engine';
import { ITEM_REGISTRY, isThrowOnlyItem } from '../../../../shared/config/item-registry';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { EventBus, AppEvents } from '../../../../shared/events';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { logText } from '../../../../../testing/log-text';
import { statLabel } from '../../../../shared/lib/log-line/stat-label';
import { BALANCE } from '../../../../shared/config/balance.config';
import { entityRef, toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';

import { resolvePartyItem } from './party-strike-resolver';
import { applyCombatSheet, RemotePeerEntity } from './remote-peer-entity';
import { gameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { mulberry32 } from '@singularity/pmd-contracts';
import { FloorHost } from '../../../multiplayer/lib/floor-host';
import { initialFloorState, upsertPeer } from '../../../multiplayer/lib/floor-state';
import { parseFloorEvent } from '../../../multiplayer/lib/parse';
import { DungeonScene } from '../../scenes/dungeon.scene';
import { specRooms } from '../../../../../testing/spec-rooms';

/**
 * Item-effect verification (doc 06 §4): every registry item is exercised
 * through the real ItemUseHandler + StatusEngine and asserted against its
 * declared effect. Regression net for "berry X behaves like berry Y"
 * reports — a cure-status berry must NEVER move HP, a heal-hp berry must
 * heal exactly its amount (capped), etc.
 */

function makeEntity(overrides: Partial<{ hp: number; maxHp: number }> = {}): DungeonEntity {
    return {
        id: 'e1',
        speciesName: 'Testmon',
        pokemonId: '0000',
        position: { x: 5, y: 5 },
        direction: 'down',
        stats: {
            hp: overrides.hp ?? 10,
            maxHp: overrides.maxHp ?? 30,
            atk: 10,
            def: 10,
            spAtk: 10,
            spDef: 10,
            speed: 10,
            level: 5,
            types: ['Normal'],
            statStages: {
                atk: 10,
                def: 10,
                spAtk: 10,
                spDef: 10,
                speed: 10,
                accuracy: 10,
                evasion: 10,
            },
            travelSpeed: 1,
        },
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        isBoss: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function makeStore(
    itemKeys: string[],
    /** Teammates lying down on this floor (doc 10 §5) — MP only, so empty. */
    downedTeammates: { peerId: string; name: string; x: number; y: number }[] = [],
): DungeonTurnStore {
    const inventory = itemKeys.map(itemKey => ({ itemKey, count: 1 }));
    return {
        inventory: () => inventory,
        downedTeammates: () => downedTeammates,
        removeFromInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count -= 1;
        },
        // Cleanse Orb (doc 30 §1.4). Nothing here is sticky, so the honest
        // stand-in returns 0 — the orb's "nothing was stuck" branch.
        cleanseStickyItems: () => 0,
        restoreBelly: () => undefined,
        raiseMaxBelly: () => 0,
        setEndReason: () => undefined,
        terrainData: () => null,
        markExplored: () => undefined,
    } as unknown as DungeonTurnStore;
}

/**
 * A context that collects the log as the store does — `{ key, params }`,
 * never prose (doc 30 §1.7). Callers assert on `logged` when they care WHICH
 * line it was, and on the rendered text when they care what it says.
 */
function makeContext(messages: string[], logged: LogLine[] = []): TurnEngineContext {
    return {
        getEntityAt: () => undefined,
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: (key: string | LogLine, params?: LogParams) => {
            logged.push(toLogLine(key, params));
            messages.push(logText(key, params));
        },
        removeEntity: () => undefined,
        canEntityUseMove: () => true,
        getWeather: () => null,
        getEntitiesById: () => undefined,
        isRunning: () => false,
        getRoomIndex: specRooms(0),
        getDungeonLevel: () => 1,
        getAllEnemies: () => [],
        warpEntity: () => false,
    } as unknown as TurnEngineContext;
}

function makeHandler(itemKeys: string[], entityStatuses: DungeonEntity) {
    const store = makeStore(itemKeys);
    const statusEngine = new StatusEngine(() => 0.5);
    const handler = new ItemUseHandler(store, undefined, statusEngine);
    const messages: string[] = [];
    const logged: LogLine[] = [];
    const context = makeContext(messages, logged);
    const keys = () => logged.map(line => line.key);
    return { handler, statusEngine, context, messages, logged, keys, store, entity: entityStatuses };
}

describe('ItemUseHandler — registry effect verification', () => {
    it('oran berry heals exactly its amount, capped at maxHp', async () => {
        const entity = makeEntity({ hp: 10, maxHp: 30 });
        const { handler, context } = makeHandler(['oran_berry'], entity);
        await handler.useItem('oran_berry', entity, context);
        // amount 100 but only 20 HP missing
        expect(entity.stats.hp).toBe(30);
    });

    it('rawst berry cures burn and does NOT change HP', async () => {
        const entity = makeEntity({ hp: 10, maxHp: 30 });
        const { handler, statusEngine, context } = makeHandler(['rawst_berry'], entity);
        statusEngine.apply(entity, 'burn');
        expect(entity.statuses?.some(s => s.type === 'burn')).toBe(true);

        const used = await handler.useItem('rawst_berry', entity, context);
        expect(used).toBe(true);
        expect(entity.statuses?.some(s => s.type === 'burn')).toBe(false);
        expect(entity.stats.hp).toBe(10);
    });

    it('rawst berry without a burn is consumed and leaves only its guard', async () => {
        const entity = makeEntity({ hp: 10, maxHp: 30 });
        const { handler, context, messages } = makeHandler(['rawst_berry'], entity);
        const used = await handler.useItem('rawst_berry', entity, context);
        expect(used).toBe(true);
        expect(entity.stats.hp).toBe(10);
        expect(entity.statuses?.map(s => s.type)).toEqual(['burnGuard']);
        expect(messages.some(m => m.includes('Nothing happened'))).toBe(false);
    });

    it('every cure-status item cures exactly its listed statuses', async () => {
        const cureItems = Object.values(ITEM_REGISTRY).filter(
            def => def.effect.kind === 'cure-status' && def.effect.statuses !== 'all',
        );
        expect(cureItems.length).toBeGreaterThan(0);

        for (const def of cureItems) {
            const statuses = (def.effect as { statuses: string[] }).statuses;
            for (const status of statuses) {
                const entity = makeEntity({ hp: 10 });
                const { handler, statusEngine, context } = makeHandler([def.id], entity);
                statusEngine.apply(entity, status as never);
                await handler.useItem(def.id, entity, context);
                expect(
                    entity.statuses?.some(s => s.type === status),
                    `${def.id} should cure ${status}`,
                ).toBe(false);
                expect(entity.stats.hp, `${def.id} must not change HP`).toBe(10);
            }
        }
    });

    it('no non-healing item ever changes the user HP when used', async () => {
        // Kinds excluded: heal-hp (heals by design), permanent-stat maxHp
        // (raises both), level-change (needs real species data), damage
        // (hits the tile in front, still not the user). The Oren Berry
        // (a lookalike's `hurt-eater`, doc 06 §3.12) hurts its eater by
        // design: `lookalike-effects.spec.ts` holds it to its 10.
        const sweep = Object.values(ITEM_REGISTRY).filter(
            def =>
                !['heal-hp', 'level-change', 'teach-move'].includes(def.effect.kind) &&
                !(def.effect.kind === 'permanent-stat' && def.effect.stat === 'maxHp') &&
                !(def.effect.kind === 'lookalike' && def.effect.variant === 'hurt-eater'),
        );
        expect(sweep.length).toBeGreaterThan(10);

        for (const def of sweep) {
            const entity = makeEntity({ hp: 10, maxHp: 30 });
            const { handler, context } = makeHandler([def.id], entity);
            await handler.useItem(def.id, entity, context);
            expect(
                entity.stats.hp,
                `${def.id} (${def.effect.kind}) must not change user HP`,
            ).toBe(10);
        }
    });

    it('vitamins raise their stat AND announce the boost for roster persistence', async () => {
        const { EventBus, AppEvents } = await import('../../../../shared/events');
        const vitamins = Object.values(ITEM_REGISTRY).filter(
            def => def.effect.kind === 'permanent-stat',
        );
        expect(vitamins.length).toBeGreaterThanOrEqual(4);

        for (const def of vitamins) {
            const effect = def.effect as { stat: string; amount: number };
            const entity = makeEntity();
            const before =
                effect.stat === 'maxHp'
                    ? entity.stats.maxHp
                    : entity.stats[effect.stat as 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed'];
            const { handler, context } = makeHandler([def.id], entity);
            const emit = vi.spyOn(EventBus, 'emit');
            await handler.useItem(def.id, entity, context);
            const after =
                effect.stat === 'maxHp'
                    ? entity.stats.maxHp
                    : entity.stats[effect.stat as 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed'];
            expect(after, `${def.id} must raise ${effect.stat}`).toBe(before + effect.amount);
            expect(emit, `${def.id} must announce its boost`).toHaveBeenCalledWith(
                AppEvents.ITEM_STAT_BOOST,
                { entityId: entity.id, stat: effect.stat, amount: effect.amount },
            );
            emit.mockRestore();
        }
    });

    it('the vitamin line names the stat it raised and by how much', async () => {
        const vitamins = Object.values(ITEM_REGISTRY).filter(
            def => def.effect.kind === 'permanent-stat',
        );
        for (const def of vitamins) {
            const effect = def.effect as { stat: string; amount: number };
            const entity = makeEntity();
            const { handler, context, logged } = makeHandler([def.id], entity);
            await handler.useItem(def.id, entity, context);
            const line = logged.find(l => l.key === 'dungeon.log.item.vitamin');
            expect(line, `${def.id} logs the vitamin line`).toBeDefined();
            // The stat is a NESTED line, so a language switch re-translates it.
            expect(line?.params?.['stat']).toEqual(statLabel(effect.stat));
            expect(line?.params?.['amount']).toBe(effect.amount);
        }

        const calcium = makeEntity();
        const sp = makeHandler(['calcium'], calcium);
        await sp.handler.useItem('calcium', calcium, sp.context);
        expect(sp.messages.at(-1)).toMatch(/Its Sp\. Atk rose by 1!$/);

        const seed = makeEntity();
        const hp = makeHandler(['life_seed'], seed);
        await hp.handler.useItem('life_seed', seed, hp.context);
        expect(hp.messages.at(-1)).toMatch(
            new RegExp(`Its Max HP rose by ${BALANCE.lifeSeedMaxHp}!$`),
        );
    });

    it('refuses a vitamin and a Life Seed for a stat at its limit, nothing spent and nothing said to the save', async () => {
        const { EventBus, AppEvents } = await import('../../../../shared/events');
        for (const [itemId, stat] of [['protein', 'atk'], ['zinc', 'spDef'], ['life_seed', 'maxHp']] as const) {
            const entity = makeEntity();
            entity.stats.permanentBoosts = { [stat]: boostLimit(entity.speciesName, stat) };
            const before = { ...entity.stats };
            const { handler, context, store, logged } = makeHandler([itemId], entity);
            const spent = vi.spyOn(store, 'removeFromInventory');
            const emit = vi.spyOn(EventBus, 'emit');
            expect(await handler.useItem(itemId, entity, context), itemId).toBe(false);
            expect(entity.stats).toEqual(before);
            expect(spent).not.toHaveBeenCalled();
            expect(emit).not.toHaveBeenCalledWith(AppEvents.ITEM_STAT_BOOST, expect.anything());
            expect(logged.map(line => line.key)).toEqual(['dungeon.log.item.boost-max']);
            emit.mockRestore();
        }
    });

    it('a Life Seed with less than its whole HP to add adds that much, and the save keeps the whole seed', async () => {
        const { EventBus, AppEvents } = await import('../../../../shared/events');
        const entity = makeEntity();
        entity.stats.permanentBoosts = { maxHp: boostLimit(entity.speciesName, 'maxHp') - 2 };
        const before = entity.stats.maxHp;
        const { handler, context } = makeHandler(['life_seed'], entity);
        const emit = vi.spyOn(EventBus, 'emit');
        expect(await handler.useItem('life_seed', entity, context)).toBe(true);
        expect(entity.stats.maxHp).toBe(before + 2);
        expect(emit).toHaveBeenCalledWith(AppEvents.ITEM_STAT_BOOST, { entityId: entity.id, stat: 'maxHp', amount: BALANCE.lifeSeedMaxHp });
        emit.mockRestore();
    });

    it('gummis restore belly and announce the IQ gain for roster persistence', async () => {
        const { EventBus, AppEvents } = await import('../../../../shared/events');
        const gummis = Object.values(ITEM_REGISTRY).filter(def => def.effect.kind === 'iq-gain');
        expect(gummis.length).toBeGreaterThanOrEqual(18);

        for (const def of gummis) {
            const entity = makeEntity();
            const { handler, context, store } = makeHandler([def.id], entity);
            const belly = vi.spyOn(store, 'restoreBelly');
            const emit = vi.spyOn(EventBus, 'emit');
            const used = await handler.useItem(def.id, entity, context);
            expect(used, `${def.id} must be consumable in-dungeon`).toBe(true);
            // 20 for every Gummi but the Rainbow Gummi, which keeps its 30.
            expect(belly, `${def.id} must fill the belly`).toHaveBeenCalledWith(def.id === 'rainbow_gummi' ? 30 : 20);
            expect(emit, `${def.id} must announce its IQ gain`).toHaveBeenCalledWith(
                AppEvents.ITEM_IQ_GAIN,
                { entityId: entity.id, itemKey: def.id },
            );
            emit.mockRestore();
        }
    });

    it('every type gummi wears its own color texture (no shared sprite)', () => {
        const typeGummis = Object.values(ITEM_REGISTRY).filter(
            def =>
                def.effect.kind === 'iq-gain' &&
                (def.effect as { gummiType?: string }).gummiType !== undefined,
        );
        expect(typeGummis.length).toBe(18);
        const textures = new Set(typeGummis.map(d => d.texture));
        expect(textures.size, 'all 18 type gummis must have distinct textures').toBe(18);
        for (const def of typeGummis) {
            expect(def.texture).toMatch(/^Gummi_[A-Za-z_]+\.None$/);
        }
    });

    it('apply-status seeds apply their status to the target', async () => {
        const applyItems = Object.values(ITEM_REGISTRY).filter(
            def => def.effect.kind === 'apply-status',
        );
        for (const def of applyItems) {
            const status = (def.effect as { status: string }).status;
            const entity = makeEntity();
            const { handler, context } = makeHandler([def.id], entity);
            await handler.useItem(def.id, entity, context);
            expect(
                entity.statuses?.some(s => s.type === status),
                `${def.id} should apply ${status}`,
            ).toBe(true);
        }
    });
});

describe('ItemUseHandler — missed throws land as floor items (doc 06 §3.6)', () => {
    function makeDungeonState(
        itemsAt: Record<string, boolean> = {},
        stairsAt: Record<string, boolean> = {},
    ) {
        const placed: { x: number; y: number; itemKey: string }[] = [];
        return {
            placed,
            getTileStateAt: (x: number, y: number) => {
                const key = `${x},${y}`;
                if (stairsAt[key]) return { hasStairs: { direction: 'down' } };
                return itemsAt[key] ? { hasItem: { pickedUp: false } } : undefined;
            },
            setItemAt: (x: number, y: number, itemKey: string) =>
                void placed.push({ x, y, itemKey }),
        };
    }

    function makeThrowHandler(
        itemKeys: string[],
        dungeonState: ReturnType<typeof makeDungeonState>,
        opts: { wallAtX?: number } = {},
    ) {
        const store = makeStore(itemKeys);
        const handler = new ItemUseHandler(store, undefined, undefined, dungeonState);
        const messages: string[] = [];
        const context = makeContext(messages);
        // Corridor heading right with a wall at x = wallAtX (if set)
        (context as { isWalkable: (p: { x: number; y: number }) => boolean }).isWalkable = p =>
            opts.wallAtX === undefined || p.x < opts.wallAtX;
        return { handler, context, messages };
    }

    for (const def of Object.values(ITEM_REGISTRY).filter(isThrowOnlyItem)) {
        it(`${def.name} cannot be used, but a missed throw animates before dropping one item`, async () => {
            const state = makeDungeonState();
            const store = makeStore([def.id]);
            const handler = new ItemUseHandler(store, undefined, undefined, state);
            const context = makeContext([]);
            const entity = makeEntity();
            entity.direction = 'right';
            expect(await handler.useItem(def.id, entity, context)).toBe(false);
            expect(store.inventory()[0].count).toBe(1);
            let land!: () => void;
            const flight = new Promise<void>(resolve => { land = resolve; });
            const animate = vi.fn((data: {
                to: { x: number; y: number }; animate?: (animation: Promise<void>) => void;
            }) => { data.animate?.(flight); });
            EventBus.on(AppEvents.ITEM_THROWN, animate);
            try {
                const thrown = handler.throwItem(def.id, entity, context);
                expect(animate).toHaveBeenCalledOnce();
                expect(state.placed).toEqual([]);
                land();
                expect(await thrown).toBe(true);
                expect(state.placed).toEqual([{ x: 5 + def.throwable!.range!, y: 5, itemKey: def.id }]);
                expect(store.inventory()[0].count).toBe(0);
                expect(animate.mock.calls[0][0].to).toEqual({ x: state.placed[0].x, y: 5 });
            } finally {
                land();
                EventBus.off(AppEvents.ITEM_THROWN, animate);
            }
        });
    }

    it('a confused thrower\'s item flies the way the roll sent it, not the way it faced', async () => {
        const state = makeDungeonState();
        const { handler, context, messages } = makeThrowHandler(['iron_thorn'], state);
        const confused = vi.fn(() => 'up' as const);
        context.confusedThrowDirection = confused;
        const entity = makeEntity();
        entity.direction = 'right';
        await handler.throwItem('iron_thorn', entity, context);
        expect(confused).toHaveBeenCalledWith(entity);
        expect(entity.direction).toBe('up');
        // Straight up from (5,5), not along the row it was facing.
        expect(state.placed).toHaveLength(1);
        expect(state.placed[0].x).toBe(5);
        expect(state.placed[0].y).toBeLessThan(5);
        expect(messages.join(' ')).toMatch(/Iron Thorn/);
    });

    it('a roll that spares the thrower leaves the throw straight', async () => {
        const state = makeDungeonState();
        const { handler, context } = makeThrowHandler(['iron_thorn'], state);
        context.confusedThrowDirection = () => null;
        const entity = makeEntity();
        entity.direction = 'right';
        await handler.throwItem('iron_thorn', entity, context);
        expect(state.placed[0].y).toBe(5);
        expect(state.placed[0].x).toBeGreaterThan(5);
    });

    it('a straight throw into a wall drops on the tile hugging the wall', async () => {
        const state = makeDungeonState();
        const { handler, context, messages } = makeThrowHandler(['iron_thorn'], state, {
            wallAtX: 4,
        });
        const entity = makeEntity();
        entity.position = { x: 1, y: 1 };
        entity.direction = 'right';
        await handler.throwItem('iron_thorn', entity, context);
        expect(state.placed).toEqual([{ x: 3, y: 1, itemKey: 'iron_thorn' }]);
        expect(messages.join('\n')).toContain('fell to the ground');
    });

    it('an occupied landing tile backtracks along the flight path', async () => {
        const state = makeDungeonState({ '3,1': true });
        const { handler, context } = makeThrowHandler(['iron_thorn'], state, { wallAtX: 4 });
        const entity = makeEntity();
        entity.position = { x: 1, y: 1 };
        entity.direction = 'right';
        await handler.throwItem('iron_thorn', entity, context);
        expect(state.placed).toEqual([{ x: 2, y: 1, itemKey: 'iron_thorn' }]);
    });

    it('a throw never comes to rest on the stairs: it backtracks off them (#5850)', async () => {
        const state = makeDungeonState({}, { '3,1': true });
        const { handler, context } = makeThrowHandler(['iron_thorn'], state, { wallAtX: 4 });
        const entity = makeEntity();
        entity.position = { x: 1, y: 1 };
        entity.direction = 'right';
        await handler.throwItem('iron_thorn', entity, context);
        expect(state.placed).toEqual([{ x: 2, y: 1, itemKey: 'iron_thorn' }]);
    });

    it('an arc item lands at max range, never on the wall it overflew', async () => {
        // Gravelerock: arc, range 5. Wall at x=3 only (isWalkable false there).
        const state = makeDungeonState();
        const store = makeStore(['gravelerock']);
        const handler = new ItemUseHandler(store, undefined, undefined, state);
        const messages: string[] = [];
        const context = makeContext(messages);
        (context as { isWalkable: (p: { x: number; y: number }) => boolean }).isWalkable = p => p.x !== 3;
        const entity = makeEntity();
        entity.position = { x: 1, y: 1 };
        entity.direction = 'right';
        await handler.throwItem('gravelerock', entity, context);
        // range 5 from x=1 → last walkable tile x=6
        expect(state.placed).toEqual([{ x: 6, y: 1, itemKey: 'gravelerock' }]);
    });

    it('without a dungeon state the old vanish behavior stands', async () => {
        const store = makeStore(['iron_thorn']);
        const handler = new ItemUseHandler(store);
        const messages: string[] = [];
        const context = makeContext(messages);
        const entity = makeEntity();
        entity.position = { x: 1, y: 1 };
        entity.direction = 'right';
        await handler.throwItem('iron_thorn', entity, context);
        expect(messages.join('\n')).toContain('vanished');
    });
});

describe('ItemUseHandler — thrown-item kills run the full defeat pipeline', () => {
    it('a lethal thrown Gravelerock calls context.defeatEntity (boss-hang fix)', async () => {
        const store = makeStore(['gravelerock']);
        const handler = new ItemUseHandler(store);
        const messages: string[] = [];
        const enemy = {
            id: 'boss-1',
            speciesName: 'Mew',
            pokemonId: '0151',
            position: { x: 5, y: 6 },
            direction: 'up',
            isPlayer: false,
            isAlly: false,
            isBoss: true,
            moves: ['Ancient Power'],
            stats: {
                hp: 5,
                maxHp: 50,
                level: 30,
                types: ['Psychic'],
                statStages: { atk: 10, def: 10, spAtk: 10, spDef: 10, speed: 10, accuracy: 10, evasion: 10 },
                travelSpeed: 1,
            },
            destroy: () => undefined,
            playFaint: () => Promise.resolve(),
        } as unknown as DungeonEntity;

        const defeated: string[] = [];
        const context = {
            ...makeContext(messages),
            getEntityAt: (p: { x: number; y: number }) =>
                p.x === enemy.position.x && p.y === enemy.position.y ? enemy : undefined,
            defeatEntity: (d: DungeonEntity) => {
                defeated.push(d.id);
                return Promise.resolve();
            },
        } as unknown as TurnEngineContext;

        const thrower = makeEntity();
        thrower.position = { x: 5, y: 5 };
        thrower.direction = 'down'; // throws toward the enemy at (5,6)

        await handler.throwItem('gravelerock', thrower, context);

        // The 10-damage rock kills the 5-HP boss → the defeat pipeline runs,
        // which removes it and fires the annihilation victory (was the hang).
        expect(defeated).toContain('boss-1');
        expect(enemy.stats.hp).toBe(0);
    });
});

describe('peer-thrown supportive items (doc 10 §2 owner authority)', () => {
    it('applyPeerThrownItem cures the burn on the receiving player', async () => {
        const entity = makeEntity();
        const { handler, statusEngine, context } = makeHandler([], entity);
        statusEngine.apply(entity, 'burn');
        expect(hasStatus(entity, 'burn')).toBe(true);

        const applied = await handler.applyPeerThrownItem('rawst_berry', entity, context);

        expect(applied).toBe(true);
        expect(hasStatus(entity, 'burn')).toBe(false);
    });

    it('rejects non-supportive items (no friendly-fire warp/damage)', async () => {
        const entity = makeEntity();
        const { handler, context } = makeHandler([], entity);
        expect(await handler.applyPeerThrownItem('gravelerock', entity, context)).toBe(false);
        expect(await handler.applyPeerThrownItem('warp_seed', entity, context)).toBe(false);
    });

    it('isSupportiveEffect gates exactly the heal/cure family', () => {
        expect(isSupportiveEffect('heal-hp')).toBe(true);
        expect(isSupportiveEffect('cure-status')).toBe(true);
        expect(isSupportiveEffect('restore-pp')).toBe(true);
        // Food is CAUGHT by a teammate, never eaten on hit (2026-09-25)
        expect(isSupportiveEffect('heal-belly')).toBe(false);
        expect(isSupportiveEffect('damage')).toBe(false);
        expect(isSupportiveEffect('warp')).toBe(false);
        expect(isSupportiveEffect('apply-status')).toBe(false);
    });
});


describe('room-targeted orbs', () => {
    const orbs = [
        { item: 'totter_orb', status: 'confusion' },
        { item: 'petrify_orb', status: 'petrified' },
        { item: 'foe_hold_orb', status: 'petrified' },
        { item: 'warp_orb', status: undefined },
    ] as const;

    function enemy(id: string, x: number, y: number): DungeonEntity {
        return { ...makeEntity(), id, isPlayer: false, position: { x, y } };
    }

    for (const hallway of [false, true]) {
        it.each(orbs)(`$item targets only ${hallway ? 'nearby hallway foes' : 'foes in the user room and its mouth'}`, async ({ item, status }) => {
            const user = makeEntity();
            user.position = { x: hallway ? 10 : 5, y: 3 };
            const first = hallway ? enemy('first', 12, 3) : enemy('first', 1, 1);
            const second = hallway ? enemy('second', 11, 3) : enemy('second', 4, 3);
            const outside = hallway ? enemy('outside', 13, 3) : enemy('outside', 7, 3);
            // From the hallway, a room tile 3 steps away: out (EoS reaches
            // room tiles inside the 2-tile pocket: the next test). From the
            // room, the corridor tile beside it: in. An orb is a move in
            // Explorers of Sky (MOVE_TOTTER, MOVE_PETRIFY, ...), and a room
            // move from a room takes the room grown by one tile on every
            // side (`IsPositionActuallyInSight`, range-resolver.ts).
            const boundary = hallway ? enemy('boundary', 7, 3) : enemy('boundary', 6, 3);
            const hit = hallway ? [first, second] : [first, boundary, second];
            const { handler, context, store } = makeHandler([item], user);
            context.isWalkable = ({ x, y }) =>
                (x >= 1 && x <= 18 && y === 3) ||
                (y >= 1 && y <= 5 && ((x >= 1 && x <= 5) || (x >= 7 && x <= 9)));
            context.getRoomIndex = ({ x }) => x <= 5 ? 0 : x >= 7 && x <= 9 ? 1 : 0xff;
            // Deliberately differ from flood-fill order: seeded effects must
            // still follow the engine's enemy order after filtering.
            context.getAllEnemies = () => [outside, first, boundary, second];
            context.reportEnemyItemEffect = vi.fn();
            context.warpEntity = vi.fn(target => {
                target.position = { x: 8, y: 3 };
                return true;
            });

            expect(await handler.useItem(item, user, context)).toBe(true);
            expect(store.inventory()[0].count).toBe(0);
            if (status) {
                for (const target of [first, second, outside, boundary]) {
                    expect(hasStatus(target, status)).toBe(hit.includes(target));
                }
                expect(context.reportEnemyItemEffect).toHaveBeenCalledTimes(hit.length);
                hit.forEach((target, i) =>
                    expect(context.reportEnemyItemEffect).toHaveBeenNthCalledWith(i + 1, target.id, [status]),
                );
                expect(context.warpEntity).not.toHaveBeenCalled();
            } else {
                expect(context.warpEntity).toHaveBeenCalledTimes(hit.length);
                hit.forEach((target, i) => expect(context.warpEntity).toHaveBeenNthCalledWith(i + 1, target));
                expect(context.reportEnemyItemEffect).not.toHaveBeenCalled();
            }
        });
    }

    it('from a hallway, reaches a foe just inside the room at its mouth (EoS: within 2 tiles)', async () => {
        const user = makeEntity();
        user.position = { x: 10, y: 3 };
        const mouth = enemy('mouth', 9, 3); // room 1, one step from the corridor
        const { handler, context } = makeHandler(['totter_orb'], user);
        context.isWalkable = ({ x, y }) => (x >= 1 && x <= 18 && y === 3) || (y >= 1 && y <= 5 && x >= 7 && x <= 9);
        context.getRoomIndex = ({ x }) => (x >= 7 && x <= 9 ? 1 : 0xff);
        context.getAllEnemies = () => [mouth];
        context.reportEnemyItemEffect = vi.fn();

        expect(await handler.useItem('totter_orb', user, context)).toBe(true);
        expect(hasStatus(mouth, 'confusion')).toBe(true);
    });

    it('spends a Totter Orb with no local foes and reports no effect', async () => {
        const user = makeEntity();
        // Two tiles into the next room: past the user room's 1-tile ring.
        const outside = enemy('outside', 7, 5);
        const { handler, context, store, keys } = makeHandler(['totter_orb'], user);
        context.getRoomIndex = specRooms(({ x }) => (x <= 5 ? 0 : 1));
        context.getAllEnemies = () => [outside];
        context.reportEnemyItemEffect = vi.fn();

        expect(await handler.useItem('totter_orb', user, context)).toBe(true);
        expect(hasStatus(outside, 'confusion')).toBe(false);
        expect(context.reportEnemyItemEffect).not.toHaveBeenCalled();
        expect(keys()).toContain('story.dungeon.item.orb-no-effect');
        expect(store.inventory()[0].count).toBe(0);
    });

    it('still speeds up allies in other rooms', async () => {
        const user = makeEntity();
        const ally = { ...makeEntity(), id: 'ally', isPlayer: false, isAlly: true, position: { x: 8, y: 5 } };
        const { handler, context } = makeHandler(['all_mach_orb'], user);
        context.getRoomIndex = specRooms(({ x }) => (x <= 5 ? 0 : 1));
        context.getAllAllies = () => [ally];

        await handler.useItem('all_mach_orb', user, context);

        expect(user.stats.travelSpeed).toBe(2);
        expect(ally.stats.travelSpeed).toBe(2);
    });
});

describe('orb and item refusal feedback', () => {
    function shopkeeper(): DungeonEntity {
        const target = { ...makeEntity(), id: 'kecleon-shopkeeper', speciesName: 'Kecleon' };
        target.isPlayer = false;
        target.isPassive = true;
        target.position = { x: 5, y: 6 };
        return target;
    }

    /** A plain foe where the shopkeeper would stand. */
    function foe(): DungeonEntity {
        return Object.assign(shopkeeper(), { id: 'enemy-1', isPassive: false });
    }

    it('a Petrify Orb does nothing to a calm Kecleon (owner 2026-12-29)', async () => {
        const user = makeEntity();
        const target = shopkeeper();
        const { handler, context, store, keys } = makeHandler(['petrify_orb'], user);
        context.getAllEnemies = () => [target];
        expect(await handler.useItem('petrify_orb', user, context)).toBe(true);
        expect(hasStatus(target, 'petrified')).toBe(false);
        expect(store.inventory()[0].count).toBe(0);
        expect(keys()).toContain('story.dungeon.item.orb-no-effect');
    });

    it('a throw that only he would stop is refused, and thrown anyway it lands at his feet', async () => {
        const user = makeEntity();
        const target = shopkeeper();
        const { handler, context } = makeHandler(['sleep_seed'], user);
        context.getEntityAt = pos => pos.x === 5 && pos.y === 6 ? target : undefined;
        expect(handler.throwStopsAtShopkeeper('sleep_seed', user, context)).toBe(true);
        expect(handler.throwStopsAtShopkeeper('oran_berry', user, context)).toBe(false); // not in the bag
        await handler.throwItem('sleep_seed', user, context);
        expect(hasStatus(target, 'sleep')).toBe(false);

        target.isPassive = false;
        expect(handler.throwStopsAtShopkeeper('sleep_seed', user, context)).toBe(false);
    });

    it('an Escape Orb works on a calm floor and does nothing after a theft', async () => {
        const user = makeEntity();
        const { handler, context, store, keys, logged } = makeHandler(['escape_orb'], user);
        const ends = vi.fn();
        Object.assign(store, { setEndReason: ends, shopHostile: () => true });
        expect(await handler.useItem('escape_orb', user, context)).toBe(false);
        expect(ends).not.toHaveBeenCalled();
        expect(store.inventory()[0].count).toBe(1);
        expect(logged.at(-1)).toEqual({ key: 'dungeon.log.shop.no-escape', params: { item: 'Escape Orb' } });

        Object.assign(store, { shopHostile: () => false });
        expect(await handler.useItem('escape_orb', user, context)).toBe(true);
        expect(ends).toHaveBeenCalledExactlyOnceWith('escape');
        expect(keys().filter(key => key === 'dungeon.log.shop.no-escape')).toHaveLength(1);
    });

    it('throwing a Petrify Orb explains the spent orb without claiming immunity', async () => {
        const user = makeEntity();
        const target = foe();
        const { handler, context, store, logged } = makeHandler(['petrify_orb'], user);
        context.getEntityAt = pos => pos.x === 5 && pos.y === 6 ? target : undefined;
        expect(await handler.throwItem('petrify_orb', user, context)).toBe(true);
        expect(hasStatus(target, 'petrified')).toBe(false);
        expect(store.inventory()[0].count).toBe(0);
        // The spent-orb line is a key + the target's name, resolved by the
        // HUD — not a sentence the handler built (doc 30 §1.7).
        expect(logged).toContainEqual({
            key: 'story.dungeon.item.orb-thrown',
            params: { name: entityRef('foe', 'Kecleon') },
        });
    });

    it.each(['petrify_orb', 'totter_orb'])('%s reports a wholly immune group and is consumed', async item => {
        const user = makeEntity();
        const target = foe();
        target.isBoss = true;
        target.stats.ability = 'Own Tempo';
        const { handler, context, store, keys } = makeHandler([item], user);
        context.getAllEnemies = () => [target];
        expect(await handler.useItem(item, user, context)).toBe(true);
        expect(target.statuses ?? []).toEqual([]);
        expect(keys().slice(-2)).toEqual([
            'story.dungeon.status.unaffected',
            'story.dungeon.item.orb-no-effect',
        ]);
        expect(store.inventory()[0].count).toBe(0);
    });

    it('reports no effect for an empty target list', async () => {
        const user = makeEntity();
        const { handler, context, store, keys } = makeHandler(['petrify_orb'], user);
        await handler.useItem('petrify_orb', user, context);
        expect(keys()).toContain('story.dungeon.item.orb-no-effect');
        expect(store.inventory()[0].count).toBe(0);
    });

    it('reports the immune target but no failure summary when another target is affected', async () => {
        const user = makeEntity();
        const boss = foe();
        boss.isBoss = true;
        const ordinary = foe();
        const { handler, context, keys } = makeHandler(['petrify_orb'], user);
        context.getAllEnemies = () => [boss, ordinary];
        await handler.useItem('petrify_orb', user, context);
        expect(hasStatus(boss, 'petrified')).toBe(false);
        expect(hasStatus(ordinary, 'petrified')).toBe(true);
        expect(keys()).toContain('story.dungeon.status.unaffected');
        expect(keys()).not.toContain('story.dungeon.item.orb-no-effect');
    });

    it('a thrown Sleep Seed announces a held-item refusal and is consumed', async () => {
        const user = makeEntity();
        const target = foe();
        target.heldItem = 'sleepless';
        const { handler, context, store, keys } = makeHandler(['sleep_seed'], user);
        context.getEntityAt = pos => pos.x === 5 && pos.y === 6 ? target : undefined;
        await handler.throwItem('sleep_seed', user, context);
        expect(hasStatus(target, 'sleep')).toBe(false);
        expect(keys()).toContain('story.dungeon.status.unaffected');
        expect(store.inventory()[0].count).toBe(0);
    });
});

/**
 * Co-op revive (doc 10 §5, owner 2026-09-21). Two of the three ways in live
 * here — the bag's picker and a throw onto the body — and both end the same
 * way: the seed leaves the bag and the SCENE is asked for the host-ordered
 * revive over PEER_REVIVE_REQUEST. A downed teammate is on nobody's grid, so
 * none of this can go through the entity paths.
 */
describe('ItemUseHandler — co-op revive (doc 10 §5)', () => {
    const BODY = { peerId: 'peer-b', name: 'Vulpix', x: 8, y: 5 };

    function captureRequests() {
        const seen: { peerId: string; itemKey: string; thrown?: boolean }[] = [];
        const listener = (data: { peerId: string; itemKey: string; thrown?: boolean }) =>
            void seen.push(data);
        EventBus.on(AppEvents.PEER_REVIVE_REQUEST, listener);
        return {
            seen,
            stop: () => EventBus.off(AppEvents.PEER_REVIVE_REQUEST, listener),
        };
    }

    it('spends the chosen seed on a fallen teammate and asks the scene for the revive', () => {
        const store = makeStore(['reviver_seed'], [BODY]);
        const handler = new ItemUseHandler(store);
        const logged: LogLine[] = [];
        const context = makeContext([], logged);
        const requests = captureRequests();
        try {
            expect(handler.useReviveOnTeammate('reviver_seed', 'peer-b', context)).toBe(true);
            expect(store.inventory()[0].count).toBe(0);
            expect(logged.map(l => l.key)).toEqual(['dungeon.log.party.peer-revive-sent']);
            expect(logText(logged[0])).toBe('You used a Reviver Seed on Vulpix!');
            expect(requests.seen).toEqual([
                { peerId: 'peer-b', itemKey: 'reviver_seed' },
            ]);
        } finally {
            requests.stop();
        }
    });

    it('spends nothing on a teammate who is not down, or for a non-reviving item', () => {
        const store = makeStore(['reviver_seed', 'oran_berry'], [BODY]);
        const handler = new ItemUseHandler(store);
        const logged: LogLine[] = [];
        const context = makeContext([], logged);
        const requests = captureRequests();
        try {
            // Nobody down under that id (they stood up while the menu was open)
            expect(handler.useReviveOnTeammate('reviver_seed', 'peer-z', context)).toBe(false);
            // An Oran Berry is not a revive, whoever it is aimed at
            expect(handler.useReviveOnTeammate('oran_berry', 'peer-b', context)).toBe(false);
            // …and neither is a seed that isn't in the bag (the handler's own
            // "you don't have one" line, the same as any other use)
            expect(
                handler.useReviveOnTeammate('max_reviver_seed', 'peer-b', context),
            ).toBe(false);
            expect(store.inventory().map(i => i.count)).toEqual([1, 1]);
            expect(logged.map(l => l.key)).toEqual(['dungeon.log.item.not-held']);
            expect(requests.seen).toEqual([]);
        } finally {
            requests.stop();
        }
    });

    it('a seed thrown onto the body revives instead of landing as loot', async () => {
        const placed: { x: number; y: number; itemKey: string }[] = [];
        const store = makeStore(['reviver_seed'], [BODY]);
        const handler = new ItemUseHandler(store, undefined, undefined, {
            getTileStateAt: () => undefined,
            setItemAt: (x, y, itemKey) => void placed.push({ x, y, itemKey }),
        });
        const logged: LogLine[] = [];
        const context = makeContext([], logged);
        const entity = makeEntity();
        entity.position = { x: 5, y: 5 };
        entity.direction = 'right';
        const requests = captureRequests();
        const throwTo: { x: number; y: number }[] = [];
        const animate = (data: { to: { x: number; y: number } }) => void throwTo.push(data.to);
        EventBus.on(AppEvents.ITEM_THROWN, animate);
        try {
            expect(await handler.throwItem('reviver_seed', entity, context)).toBe(true);
            // The seed breaks on the body: no floor item, and the flight
            // stops on the tile it is lying on rather than the far wall
            expect(placed).toEqual([]);
            expect(throwTo).toEqual([{ x: 8, y: 5 }]);
            expect(store.inventory()[0].count).toBe(0);
            expect(logged.map(l => l.key)).toEqual([
                'dungeon.log.item.threw',
                'dungeon.log.party.peer-revive-sent',
            ]);
            expect(requests.seen).toEqual([
                { peerId: 'peer-b', itemKey: 'reviver_seed', thrown: true },
            ]);
        } finally {
            EventBus.off(AppEvents.ITEM_THROWN, animate);
            requests.stop();
        }
    });

    it('a miss is an ordinary throw: the seed lands on the floor', async () => {
        const placed: { x: number; y: number; itemKey: string }[] = [];
        // Same throw, nobody down — and a body one tile OFF the line is
        // still a miss, which is what "behaves like any thrown seed" means
        const store = makeStore(['reviver_seed'], [{ ...BODY, y: 6 }]);
        const handler = new ItemUseHandler(store, undefined, undefined, {
            getTileStateAt: () => undefined,
            setItemAt: (x, y, itemKey) => void placed.push({ x, y, itemKey }),
        });
        const logged: LogLine[] = [];
        const context = makeContext([], logged);
        const entity = makeEntity();
        entity.position = { x: 5, y: 5 };
        entity.direction = 'right';
        const requests = captureRequests();
        try {
            expect(await handler.throwItem('reviver_seed', entity, context)).toBe(true);
            expect(placed.length).toBe(1);
            expect(logged.map(l => l.key)).toEqual([
                'dungeon.log.item.threw',
                'dungeon.log.item.throw-landed',
            ]);
            expect(requests.seen).toEqual([]);
        } finally {
            requests.stop();
        }
    });

    it('a standing body in the way catches the seed before the fallen one', async () => {
        const store = makeStore(['reviver_seed'], [BODY]);
        const handler = new ItemUseHandler(store);
        const logged: LogLine[] = [];
        const context = makeContext([], logged);
        const entity = makeEntity();
        entity.position = { x: 5, y: 5 };
        entity.direction = 'right';
        // An enemy standing between the thrower and the body at (8,5)
        const blocker: DungeonEntity = {
            ...makeEntity(),
            id: 'enemy-1',
            isPlayer: false,
            position: { x: 6, y: 5 },
        };
        context.getEntityAt = pos => (pos.x === 6 && pos.y === 5 ? blocker : undefined);
        const requests = captureRequests();
        try {
            await handler.throwItem('reviver_seed', entity, context);
            expect(requests.seen).toEqual([]);
            expect(logged.map(l => l.key)).not.toContain('dungeon.log.party.peer-revive-sent');
        } finally {
            requests.stop();
        }
    });
});


describe('host item outcomes', () => {
    function world(key: string) {
        const user = new RemotePeerEntity('user', 'Pikachu', 5, { x: 5, y: 5 });
        const enemy = { ...makeEntity(), id: 'enemy-1' };
        enemy.isPlayer = false;
        enemy.position = { x: 6, y: 5 };
        const store = makeStore([key]);
        const handler = new ItemUseHandler(store, undefined, new StatusEngine());
        const ctx = makeContext([]);
        ctx.getAllEnemies = () => [enemy];
        return { user, enemy, store, handler, ctx };
    }

    it('spends the orb at decision without applying its status on the sender', async () => {
        const { user, enemy, store, handler, ctx } = world('slumber_orb');
        const send = vi.fn(() => expect(store.inventory()[0].count).toBe(0));
        handler.partyItemsEnabled = () => true;
        handler.sendUse = send;
        expect(await handler.useItem('slumber_orb', user, ctx)).toBe(true);
        expect(send).toHaveBeenCalledWith('slumber_orb', user, true);
        expect(enemy.statuses ?? []).toEqual([]);
    });

    it('resolves a room status once on the action stream, without local reports', () => {
        const run = () => {
            const { user, enemy, handler, ctx } = world('slumber_orb');
            const report = vi.fn();
            ctx.reportEnemyItemEffect = report;
            const outcome = resolvePartyItem(handler, ctx, user, 'slumber_orb', { floorSeed: 37, seq: 9 });
            expect(enemy.statuses?.filter(status => status.type === 'sleep')).toHaveLength(1);
            expect(outcome.hits).toEqual([{ targetEnemyId: enemy.id, damage: 0, status: ['sleep'], hpAfter: enemy.stats.hp, support: true }]);
            expect(report).not.toHaveBeenCalled();
            return { outcome, statuses: enemy.statuses };
        };
        seedGameplayRng(777);
        expect(run()).toEqual(run());
        expect(gameplayRng()).toBe(mulberry32(777)());
    });

    it('broadcasts a parseable item outcome and refuses an absent actor before resolving', () => {
        const { user, handler, ctx } = world('oran_berry');
        user.stats.hp = 1;
        const outcome = resolvePartyItem(handler, ctx, user, 'oran_berry', { floorSeed: 37, seq: 2 });
        expect(user.stats.hp).toBe(1);
        expect(outcome.self.heal).toBe(user.stats.maxHp - 1);
        const host = new FloorHost(1);
        const state = upsertPeer(initialFloorState(1, 'host'), 'user', user.position, 0);
        const intent = { kind: 'useItem' as const, itemKey: 'oran_berry', sheet: {} };
        const resolve = vi.fn(() => outcome);
        const events = host.useItem(state, 'user', 2, intent, resolve);
        expect(events[0].body).toMatchObject({ kind: 'itemUsed', self: outcome.self, log: outcome.log });
        expect(parseFloorEvent(events[0])).not.toBeNull();
        const refused = host.useItem(state, 'missing', 3, intent, resolve);
        expect(refused[0].body).toMatchObject({ kind: 'strikeRefused', reason: 'sheet' });
        expect(resolve).toHaveBeenCalledTimes(1);
    });

    it('an immobilized teammate still eats: its sheet says held, and the host resolves the berry anyway', () => {
        // Owner playtest 2026-10-06: a Sand Tombed player could not eat an
        // Oran Berry. A hold stops walking only (`STATUS_ACTIONS`), so the
        // owner's engine opens the prompt, the berry goes out with a sheet
        // naming the hold, and the floor host neither refuses it nor
        // resolves it any differently from a free teammate's.
        const { user, handler, ctx } = world('oran_berry');
        applyCombatSheet(user, { hp: 1, statuses: ['immobilized'] });
        expect(hasStatus(user, 'immobilized')).toBe(true);
        expect(new StatusEngine(() => 0).canAct(user)).toBe(true);
        expect(STATUS_ACTIONS.immobilized.useItem).toBe(true);
        expect(walkBlocker(user)).toBe('immobilized');

        const outcome = resolvePartyItem(handler, ctx, user, 'oran_berry', { floorSeed: 37, seq: 4 });
        expect(outcome.self.heal).toBe(user.stats.maxHp - 1);

        const host = new FloorHost(1);
        const state = upsertPeer(initialFloorState(1, 'host'), 'user', user.position, 0);
        const events = host.useItem(state, 'user', 4, {
            kind: 'useItem', itemKey: 'oran_berry', sheet: { statuses: ['immobilized'] },
        }, () => outcome);
        expect(events[0].body).toMatchObject({ kind: 'itemUsed', peerId: 'user', self: outcome.self });
        expect(parseFloorEvent(events[0])).not.toBeNull();
    });

    it('plays an eating cue and its log on an observer', async () => {
        const { user, handler, ctx } = world('apple_red');
        const outcome = resolvePartyItem(handler, ctx, user, 'apple_red', { floorSeed: 37, seq: 2 }, false);
        const playNamed = vi.fn();
        const addMessage = vi.fn();
        const scene = {
            session: { selfId: 'observer' },
            partyPresence: { ghosts: new Map([['user', { driver: { playNamed }, direction: 'down' }]]) },
            dungeonTurnStore: { addMessage },
        } as unknown as DungeonScene;
        await DungeonScene.prototype['renderUsedItem'].call(scene, {
            kind: 'itemUsed', peerId: 'user', seq: 2, itemKey: 'apple_red', log: outcome.log,
        }, false);
        expect(playNamed).toHaveBeenCalledWith('Eat', 'down');
        expect(addMessage).toHaveBeenCalledWith(toLogLine('dungeon.log.item.ate', { name: entityRef('peer', 'Pikachu'), item: 'Apple' }));
    });

    it('keeps local resolution under an older host, even with the hook installed', async () => {
        const { user, enemy, handler, ctx, store } = world('slumber_orb');
        handler.partyItemsEnabled = () => false;
        handler.sendUse = vi.fn();
        await handler.useItem('slumber_orb', user, ctx);
        expect(hasStatus(enemy, 'sleep')).toBe(true);
        expect(store.inventory()[0].count).toBe(0);
        expect(handler.sendUse).not.toHaveBeenCalled();
    });
});
