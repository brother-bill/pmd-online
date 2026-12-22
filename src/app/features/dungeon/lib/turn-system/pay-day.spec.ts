import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { isPayDay, payDayPile } from './pay-day';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';
import { POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { EventBus, AppEvents } from '../../../../shared/events';
import type { EventMap } from '../../../../shared/events/event-types';
import { pushLog, pushLogKeys } from '../../../../../testing/log-text';
import type { DungeonEntity } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Pay Day (in-game report #7339): a foe it knocks out drops a Poké pile
 * where it fell. The pure helpers, then the faint handler
 * (`TurnEngine.defeatEntity`) end to end: who counts, what drops, where.
 */

describe('the Pay Day helpers', () => {
    it('knows the move by dex id, from a display name or an id alike', () => {
        expect(isPayDay('Pay Day')).toBe(true);
        expect(isPayDay('payday')).toBe(true);
        expect(isPayDay('PAY-DAY')).toBe(true);
        expect(isPayDay('Payback')).toBe(false);
        expect(isPayDay('Tackle')).toBe(false);
        expect(isPayDay(undefined)).toBe(false);
        expect(isPayDay('')).toBe(false);
    });

    it('a pile is the roll, held to the item stack cap a party drop is parsed under', () => {
        expect(payDayPile(() => 37)).toBe(37);
        expect(payDayPile(() => BALANCE.itemStackCap)).toBe(BALANCE.itemStackCap);
        expect(payDayPile(() => 412)).toBe(BALANCE.itemStackCap);
        expect(BALANCE.itemStackCap).toBe(99);
    });

    it('rolls exactly once', () => {
        const roll = vi.fn(() => 12);
        payDayPile(roll);
        expect(roll).toHaveBeenCalledTimes(1);
    });
});

type Side = 'player' | 'ally' | 'foe';

function body(id: string, at: GridPosition, side: Side, overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: 'Meowth',
        pokemonId: '0052',
        position: { ...at },
        direction: side === 'foe' ? 'left' : 'right',
        stats: createEntityStats('Meowth', 20),
        moves: ['Pay Day', 'Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as DungeonEntity;
}

const FALLEN_AT: GridPosition = { x: 4, y: 4 };

/**
 * A bare engine on one open floor: the leader, a grid, a floor whose
 * `setItemAt` records each pile (and its count) and whose money pile rolls
 * `pile`. `blocked` tiles refuse a floor item, as a live item does.
 */
function makeEngine(opts: { pile?: number; blocked?: GridPosition[] } = {}) {
    const keys: string[] = [];
    const messages: string[] = [];
    const logKey = pushLogKeys(keys);
    const log = pushLog(messages);
    const store = {
        inventory: () => [],
        addMessage: (key: string, params?: Record<string, unknown>) => {
            logKey(key, params as never);
            log(key, params as never);
        },
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: () => undefined,
        allyTacticFor: () => 'normal' as const,
        dungeonActive: () => true,
        isMpPuppet: () => false,
        currentWeather: () => null,
        turnNumber: () => 1,
    };
    const placed: { x: number; y: number; itemKey: string; count: number }[] = [];
    const rollMoneyPile = vi.fn(() => opts.pile ?? 37);
    const blocked = opts.blocked ?? [];
    const floor = {
        getTileStateAt: (x: number, y: number) =>
            blocked.some(b => b.x === x && b.y === y) ? { hasItem: { pickedUp: false } } : undefined,
        setItemAt: (x: number, y: number, itemKey: string, count: number) => void placed.push({ x, y, itemKey, count }),
        rollMoneyPile,
    };
    const grid = new EntityGrid();
    const leader = body('player', { x: 3, y: 4 }, 'player');
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        leader as never,
        floor as never,
    );
    engine.isXpDisabled = () => true;
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    grid.add(leader);
    const internals = engine as unknown as { enemies: DungeonEntity[] };
    const addEnemy = (enemy: DungeonEntity): DungeonEntity => {
        grid.add(enemy);
        internals.enemies = [...internals.enemies, enemy];
        return enemy;
    };
    const drops: EventMap[typeof AppEvents.ITEM_DROPPED][] = [];
    /** Run `defeatEntity` and collect the `ITEM_DROPPED` events it sends. */
    const defeat = async (...args: Parameters<TurnEngine['defeatEntity']>): Promise<void> => {
        const onDrop = (d: EventMap[typeof AppEvents.ITEM_DROPPED]) => void drops.push(d);
        EventBus.on(AppEvents.ITEM_DROPPED, onDrop);
        try {
            await engine.defeatEntity(...args);
        } finally {
            EventBus.off(AppEvents.ITEM_DROPPED, onDrop);
        }
    };
    return { engine, grid, leader, keys, messages, placed, drops, rollMoneyPile, addEnemy, defeat };
}

function wild(id = 'enemy-0', overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    const foe = body(id, FALLEN_AT, 'foe', { speciesName: 'Rattata', ...overrides });
    foe.stats.hp = 0;
    return foe;
}

describe('Pay Day in the faint handler (TurnEngine.defeatEntity)', () => {
    it('the leader’s Pay Day KO on a wild drops one Poké pile of the rolled count where it fell, and says so', async () => {
        const h = makeEngine({ pile: 37 });
        const foe = h.addEnemy(wild());
        await h.defeat(foe, h.leader, 'Pay Day', true);
        expect(h.placed).toEqual([{ ...FALLEN_AT, itemKey: POKE_MONEY_ITEM_ID, count: 37 }]);
        expect(h.rollMoneyPile).toHaveBeenCalledTimes(1);
        // The party hears the amount; the pile was never in our bag, and the
        // floor made it, so every teammate's game lays it (doc 100 §4.8).
        expect(h.drops).toEqual([{ ...FALLEN_AT, itemKey: POKE_MONEY_ITEM_ID, count: 37, spawned: true }]);
        expect(h.keys.filter(k => k === 'dungeon.log.item.pay-day-dropped')).toHaveLength(1);
        expect(h.messages).toContain('Rattata dropped 37 Poké!');
    });

    it('lands on the nearest free tile when the fallen tile already holds an item', async () => {
        const h = makeEngine({ blocked: [FALLEN_AT] });
        const foe = h.addEnemy(wild());
        await h.defeat(foe, h.leader, 'Pay Day', true);
        expect(h.placed).toHaveLength(1);
        expect(h.placed[0]).not.toMatchObject(FALLEN_AT);
        expect(Math.max(Math.abs(h.placed[0].x - FALLEN_AT.x), Math.abs(h.placed[0].y - FALLEN_AT.y))).toBe(1);
        expect(h.placed[0]).toMatchObject({ itemKey: POKE_MONEY_ITEM_ID });
    });

    it('a partner’s Pay Day KO drops a pile too', async () => {
        const h = makeEngine({ pile: 20 });
        const partner = body('ally-1', { x: 5, y: 4 }, 'ally');
        h.grid.add(partner);
        const foe = h.addEnemy(wild());
        await h.defeat(foe, partner, 'Pay Day', true);
        expect(h.placed).toEqual([{ ...FALLEN_AT, itemKey: POKE_MONEY_ITEM_ID, count: 20 }]);
    });

    it('the pile is held to 99 Poké, in the floor and in the party’s event', async () => {
        const h = makeEngine({ pile: 412 });
        const foe = h.addEnemy(wild());
        await h.defeat(foe, h.leader, 'Pay Day', true);
        expect(h.placed).toEqual([{ ...FALLEN_AT, itemKey: POKE_MONEY_ITEM_ID, count: 99 }]);
        expect(h.drops[0]?.count).toBe(99);
        expect(h.messages).toContain('Rattata dropped 99 Poké!');
    });

    it('Tackle and the regular attack drop nothing, and draw nothing', async () => {
        const h = makeEngine();
        await h.defeat(h.addEnemy(wild('enemy-0')), h.leader, 'Tackle', true);
        await h.defeat(h.addEnemy(wild('enemy-1')), h.leader, undefined, true);
        expect(h.placed).toEqual([]);
        expect(h.rollMoneyPile).not.toHaveBeenCalled();
        expect(h.keys).not.toContain('dungeon.log.item.pay-day-dropped');
    });

    it('a knockout that was not the strike (a thrown item, a trap) drops nothing', async () => {
        const h = makeEngine();
        await h.defeat(h.addEnemy(wild()), h.leader, 'Pay Day', false);
        expect(h.placed).toEqual([]);
    });

    it('a boss pays at the clear, not here', async () => {
        const h = makeEngine();
        await h.defeat(h.addEnemy(wild('enemy-0', { isBoss: true })), h.leader, 'Pay Day', true);
        expect(h.placed).toEqual([]);
        expect(h.rollMoneyPile).not.toHaveBeenCalled();
    });

    it('a foe’s Pay Day that knocks out one of our team drops nothing', async () => {
        const h = makeEngine();
        const foe = h.addEnemy(body('enemy-0', { x: 6, y: 4 }, 'foe'));
        const partner = body('ally-1', FALLEN_AT, 'ally');
        h.grid.add(partner);
        partner.stats.hp = 0;
        await h.defeat(partner, foe, 'Pay Day', true);
        expect(h.placed).toEqual([]);
        expect(h.rollMoneyPile).not.toHaveBeenCalled();
    });

    it('a teammate’s mirror leaves its KO to its own screen', async () => {
        const h = makeEngine();
        const mirror = body('peer-a', { x: 5, y: 4 }, 'ally', { isRemotePeer: true });
        h.grid.add(mirror);
        await h.defeat(h.addEnemy(wild()), mirror, 'Pay Day', true);
        expect(h.placed).toEqual([]);
    });

    it('a puppet engine drops nothing: the floor is the floor host’s', async () => {
        const h = makeEngine();
        h.engine.puppetEnemyPhase = () => true;
        await h.defeat(h.addEnemy(wild()), h.leader, 'Pay Day', true);
        expect(h.placed).toEqual([]);
        expect(h.rollMoneyPile).not.toHaveBeenCalled();
    });
});
