import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { DungeonStateManager } from '../lib/dungeon-state';
import { ALLY_PICKUP_GENERATOR } from '../lib/ally-pickup';
import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';

/**
 * Item Gatherer's scene half: what the scene tells the engine the run keeps
 * for the leader (`keepsForLeader`), and the mark on what the leader put
 * down. The rules themselves are `ally-pickup.spec.ts`.
 */
const AT = { x: 9, y: 2 };
const ORAN = 'oran_berry';

function scene(over: object = {}) {
    const board = new DungeonStateManager();
    const stand = Object.assign(Object.create(DungeonScene.prototype), {
        run: { isSeeded: () => false },
        activeMissions: [],
        sharedMissionsDone: new Set<string>(),
        session: { isActive: () => false, throwReach: () => 5 },
        floorSync: { isHosting: () => false, isSelfDowned: () => false },
        playerAdapter: { position: { x: 2, y: 2 } },
        dungeonState: board,
        redrawFloorItems: () => undefined,
        ...over,
    }) as { keepsForLeader(at: object, itemKey: string): boolean; onItemDropped(data: object): void };
    return { board, keeps: (at = AT, itemKey = ORAN) => stand.keepsForLeader(at, itemKey), drop: (data: object) => stand.onItemDropped(data) };
}

describe('what the scene keeps for the leader', () => {
    it('nothing on an ordinary run, however far the ally walked', () => {
        expect(scene().keeps()).toBe(false);
    });

    it('a seeded run’s items, on a generator from before ally pickup', () => {
        expect(scene({ run: { isSeeded: () => true } }).keeps()).toBe(GENERATOR_VERSION < ALLY_PICKUP_GENERATOR);
    });

    it('a find-item job’s item until it is found', () => {
        const job = { mission: { id: 'job', type: 'find-item', target: ORAN } };
        expect(scene({ activeMissions: [job] }).keeps()).toBe(true);
        expect(scene({ activeMissions: [job] }).keeps(AT, 'apple_red')).toBe(false);
        expect(scene({ activeMissions: [job], foundMissionItems: new Set(['job']) }).keeps()).toBe(false);
    });

    it('in a party, a follower’s far item and a downed leader’s, but not the host’s far one', () => {
        const session = { isActive: () => true, throwReach: () => 5 };
        const sync = (hosting: boolean, down: boolean) => ({ isHosting: () => hosting, isSelfDowned: () => down });
        expect(scene({ session }).keeps()).toBe(true);
        expect(scene({ session }).keeps({ x: 7, y: 2 })).toBe(false);
        expect(scene({ session, floorSync: sync(true, false) }).keeps()).toBe(false);
        expect(scene({ session, floorSync: sync(true, true) }).keeps()).toBe(true);
    });
});

describe('a drop on the floor', () => {
    it('is marked as the leader’s only when it left the bag', () => {
        const { board, drop } = scene();
        board.setItemAt(AT.x, AT.y, ORAN);
        drop({ ...AT, itemKey: ORAN });
        expect(board.getTileStateAt(AT.x, AT.y)?.hasItem?.putDown).toBeUndefined();
        drop({ ...AT, itemKey: ORAN, fromBag: true });
        expect(board.getTileStateAt(AT.x, AT.y)?.hasItem?.putDown).toBe(true);
    });
});
