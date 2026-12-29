import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { PIT_ID, pitEnemyLevel, pitShinyJoinLevel } from '../../../shared/config/pit-config';
import { DatabaseService } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { FakeCollection, FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { getDefaultMoveset } from '../lib/turn-system';
import { DungeonScene } from './dungeon.scene';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A wild shiny of the Pit that said yes (owner, 2026-12-25; doc 03 §3): into
 * storage, never onto the team of level-5 copies, at the level of the
 * dungeon its floor wears, with that level's moves. The save is real.
 */

const FLOOR = 98;
const BEATEN = {
    species: 'Rattata', level: pitEnemyLevel(FLOOR), moves: ['Double-Edge'], position: { x: 5, y: 3 }, shiny: true,
    coat: { floor: FLOOR, draw: 9 },
};

let save: SaveService;
let prompts: Record<string, unknown>[];
let spawned: unknown[];

/** `now`: the floor the player stands on when the question is put. */
function offer({ pit = true, yes = true, now = FLOOR } = {}): Promise<string | null> {
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run: {
            isPit: () => pit, isActive: () => true, runInstanceId: () => 'run', runSeed: () => 7, coatSalt: () => 3,
            raidWeekKey: () => null, dungeon: () => ({ id: 'tiny-woods' }), closeRecruitAsk: vi.fn(),
        },
        parkedRowId: () => (pit ? PIT_ID : 'tiny-woods'),
        db: { closeRunRecruitAsk: async () => undefined },
        saveService: save,
        dungeonTurnStore: { floorNumber: () => now, addMessage: vi.fn() },
        trans: { instant: (key: string, params: Record<string, unknown>) => {
            prompts.push(params);
            return key;
        } },
        // Yes or no to joining, and no nickname
        dialogService: { confirm: async ({ title }: { title: string }) => yes && !title.includes('nickname') },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        battleSfx: { play: async () => undefined },
        session: { isActive: () => false, peers: () => [] },
        entityGrid: { getAt: () => undefined },
        mayFieldLocalAllies: () => true,
        spawnAllyEntity: async (entry: unknown) => {
            spawned.push(entry);
            return true;
        },
    });
    return (DungeonScene.prototype as unknown as { offerWildRecruit(recruit: typeof BEATEN): Promise<string | null> })
        .offerWildRecruit.call(scene, BEATEN);
}
const recruits = async () => (await save.getRoster()).filter(entry => entry.id !== 'hero');

beforeEach(async () => {
    prompts = [];
    spawned = [];
    const db = new FakeDatabaseService();
    db.extras['pmdTownRecords'] = new FakeCollection('id');
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    save = TestBed.inject(SaveService);
    await db.store['pmdRoster'].insert({
        id: 'hero', species: 'Pikachu', dexNo: 25, level: 8, xp: 0, moves: [], heldItem: null, partySlot: 0,
        isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z',
    });
    await save.updateProfile({ heroRosterId: 'hero' });
});

describe('a wild shiny of the Pit asks to join', () => {
    it('goes to storage at its dungeon\'s level, which the question names', async () => {
        const level = pitShinyJoinLevel(FLOOR, BEATEN.level);
        expect(level).toBeLessThan(BEATEN.level);
        const add = vi.spyOn(save, 'addToRoster');
        expect(await offer()).toBe('storage');
        const [entry, ...more] = await recruits();
        expect(more).toEqual([]);
        expect(entry).toMatchObject({
            species: 'Rattata', level, shiny: true, origin: 'wild', partySlot: -1, moves: await getDefaultMoveset('Rattata', level),
        });
        expect(prompts[0]).toMatchObject({ level });
        // Asked for, not only where a recruit with no camp ends up.
        expect(add.mock.calls[0][2]).toMatchObject({ toStorage: true });
        expect(spawned).toEqual([]);
    });

    it('is told by the floor it fell on, however deep the question is put, and joins once', async () => {
        await offer({ now: FLOOR + 200 });
        await offer({ now: FLOOR + 200 });
        expect((await recruits()).map(entry => entry.level)).toEqual([pitShinyJoinLevel(FLOOR, BEATEN.level)]);
    });

    it('turned away, it is not on the roster', async () => {
        expect(await offer({ yes: false })).toBeNull();
        expect(await recruits()).toEqual([]);
    });

    it('outside the Pit it still joins as it was met, with a party place open to it', async () => {
        const add = vi.spyOn(save, 'addToRoster');
        await offer({ pit: false });
        expect(add.mock.calls[0][2]).not.toHaveProperty('toStorage');
        expect((await recruits())[0]).toMatchObject({ level: BEATEN.level, moves: BEATEN.moves });
    });
});
