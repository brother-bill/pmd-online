import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { FakeNet, dungeonPresence } from '../../../../../testing/floor-sync-net.harness';
import { POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import type { FloorSyncService } from '../../../multiplayer/services/floor-sync.service';
import { DungeonStateManager } from '../dungeon-state';
import type { UnpaidItem } from './dungeon-turn.store';
import { createRosterStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { TileInteractionHandler } from './tile-interaction-handler';

/**
 * Item Gatherer (owner 2026-12-26), one tile at a time: what an ally that
 * ended its step on a floor item takes, and what it leaves for the leader.
 * The step itself is `buried-pickup.spec.ts`, the run's rules
 * `ally-pickup.spec.ts`.
 */
type Picked = EventMap[typeof AppEvents.ITEM_PICKED_UP];

const AT = { x: 4, y: 4 };
const ORAN = 'oran_berry';

function ally(over: Partial<DungeonEntity> = {}, iqSkillsOff?: string[]): DungeonEntity {
    return {
        id: 'ally-1', speciesName: 'Pikachu', position: AT, isPlayer: false, isAlly: true, statuses: [], moves: [],
        // A roster entry from before IQ was ever raised: no `iq` at all.
        stats: createRosterStats({ species: 'Pikachu', dexNo: 25, level: 10, xp: 0, ...(iqSkillsOff ? { iqSkillsOff } : {}) }),
        ...over,
    } as unknown as DungeonEntity;
}


function floor(options: { room?: boolean; unpaid?: UnpaidItem[] } = {}) {
    const state = new DungeonStateManager();
    const bag: { itemKey: string; count: number }[] = [];
    let money = 0;
    const store = {
        addToInventory: (itemKey: string, count: number) => options.room !== false && bag.push({ itemKey, count }) > 0,
        earnRunMoney: (amount: number) => void (money += amount),
        unpaidItems: () => options.unpaid ?? [],
        looseCount: () => 0,
        shopHostile: () => true,
    };
    const log: string[] = [];
    const context = { addMessage: (key: string) => void log.push(key) } as unknown as TurnEngineContext;
    const handler = new TileInteractionHandler(state, store as never);
    const step = (body: DungeonEntity = ally(), over: Partial<TurnEngineContext> = {}): Picked[] => {
        const picked: Picked[] = [];
        const hear = (data: Picked) => void picked.push(data);
        EventBus.on(AppEvents.ITEM_PICKED_UP, hear);
        handler.checkTile(body, AT, { ...context, ...over });
        EventBus.off(AppEvents.ITEM_PICKED_UP, hear);
        return picked;
    };
    return { state, bag, log, step, money: () => money, lies: () => state.getItemLocations().length === 1 };
}

describe('what an ally picks up', () => {
    it('a whole stack, into the team bag', () => {
        const f = floor();
        f.state.setItemAt(AT.x, AT.y, 'gravelerock', 4);
        expect(f.step()).toEqual([{ ...AT, itemKey: 'gravelerock', count: 4 }]);
        expect(f.bag).toEqual([{ itemKey: 'gravelerock', count: 4 }]);
        expect(f.log).toEqual(['dungeon.log.tile.ally-floor-picked-up']);
        expect(f.lies()).toBe(false);
        // Nothing left for the next one.
        expect(f.step()).toEqual([]);
    });

    it('a Poké pile, into the run’s money, bag full or not', () => {
        const f = floor({ room: false });
        f.state.setItemAt(AT.x, AT.y, POKE_MONEY_ITEM_ID, 120);
        expect(f.step()).toEqual([{ ...AT, itemKey: POKE_MONEY_ITEM_ID, count: 120 }]);
        expect(f.money()).toBe(120);
        expect(f.log).toEqual(['dungeon.log.tile.ally-floor-poke-picked-up']);
    });
});

describe('what an ally leaves where it lies, without a word', () => {
    const leaves = (f: ReturnType<typeof floor>, body?: DungeonEntity, over?: Partial<TurnEngineContext>) => {
        expect(f.step(body, over)).toEqual([]);
        expect(f.bag).toEqual([]);
        expect(f.money()).toBe(0);
        expect(f.log).toEqual([]);
        expect(f.lies()).toBe(true);
    };
    const withOran = (options?: Parameters<typeof floor>[0]) => {
        const f = floor(options);
        f.state.setItemAt(AT.x, AT.y, ORAN);
        return f;
    };

    it('everything, with the skill switched off', () => {
        leaves(withOran(), ally({}, ['Item Gatherer']));
    });

    it('everything, when it is a teammate player’s body, a decoy or a body with no IQ', () => {
        leaves(withOran(), ally({ isRemotePeer: true }));
        leaves(withOran(), ally({ isDecoy: true }));
        const escort = ally();
        delete escort.stats.iq;
        leaves(withOran(), escort);
    });

    it('an item the bag has no room for', () => leaves(withOran({ room: false })));

    it('a ware, hostile shop or not, and one still owed for off the carpet', () => {
        const f = floor();
        f.state.setShopItemAt(AT.x, AT.y, ORAN, 1, 50);
        leaves(f);
        leaves(withOran({ unpaid: [{ itemKey: ORAN, count: 1, price: 50, from: { x: 1, y: 1 } }] }));
    });

    it('a job’s item, tagged or not', () => {
        const tagged = floor();
        tagged.state.setItemAt(AT.x, AT.y, ORAN, 1, 'job-1');
        leaves(tagged);
        const request = withOran();
        request.state.markRequestItem(AT.x, AT.y);
        leaves(request);
    });

    it('what the leader put down, until something else lies there', () => {
        const f = withOran();
        f.state.markPutDown(AT.x, AT.y);
        leaves(f);
        f.state.setItemAt(AT.x, AT.y, 'apple_red');
        expect(f.step()).toHaveLength(1);
    });

    it('what lies on this player’s floor alone, and what the leader may not take', () => {
        const own = withOran();
        own.state.markOwnItem(AT.x, AT.y);
        leaves(own);
        leaves(withOran(), undefined, { floorItemRefusal: () => ({ key: 'dungeon.log.mp.goods-limit' }) });
        leaves(withOran(), undefined, { allyLeavesFloorItem: () => true });
    });
});

describe('two players’ allies on one item', () => {
    const IDS = ['aaa-host', 'bbb-peer'];
    let syncs: FloorSyncService[] = [];
    afterEach(() => {
        syncs.forEach(sync => sync.stopFloor());
        syncs = [];
        vi.useRealTimers();
    });

    it.each([[0, 1], [1, 0]])('one bag ends with it, whichever steps first (%i, then %i)', (first, second) => {
        vi.useFakeTimers();
        const net = new FakeNet();
        const made = IDS.map(id => net.client(id));
        syncs = made.map(({ sync }) => sync);
        made.forEach(({ session, sync }, i) => {
            session.presence = [dungeonPresence(IDS[1 - i], 1)];
            sync.startFloor(1);
            sync.seedExpectedPeers(IDS.map((peerId, at) => ({ peerId, pos: { x: 3 + at, y: 3 }, roomIndex: 0 })));
        });
        net.flush();
        // Each game has its own floor and bag, wired as the scene wires them.
        const games = syncs.map(sync => {
            const f = floor();
            f.state.setItemAt(AT.x, AT.y, ORAN);
            sync.onClaimRejected = () => void f.bag.pop();
            sync.onPeerClaimedItem = at => void f.state.pickUpItem(at.x, at.y);
            return f;
        });
        // Both step before either has heard of the other.
        for (const i of [first, second]) {
            for (const data of games[i].step()) {
                syncs[i].claimItem({ x: data.x, y: data.y }, data.itemKey, data.count, undefined, { kept: true });
            }
        }
        expect(games.map(f => f.bag.length)).toEqual([1, 1]);
        net.flush();
        expect(games.reduce((sum, f) => sum + f.bag.length, 0)).toBe(1);
        expect(games.map(f => f.lies())).toEqual([false, false]);
    });
});
