import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { PlayerAliasService } from '../alias/player-alias.service';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { WardrobeOwnershipService } from './wardrobe-ownership.service';
import { emptyWardrobeRecord, grantWardrobe, wardrobeRecordOf } from './wardrobe-records';

describe('wardrobe records (doc 45 §16.7)', () => {
    it('reads a stored record defensively: unknown, free and duplicate ids drop out', () => {
        for (const raw of [undefined, null, 42, 'owned', [], { owned: 'golden-toque' }]) {
            expect(wardrobeRecordOf(raw)).toEqual(emptyWardrobeRecord());
        }
        expect(wardrobeRecordOf({ v: 1, owned: ['golden-toque', 'straw-hat', 'alien', 7, 'golden-toque', 'bow-tie'] }))
            .toEqual({ v: 1, owned: ['golden-toque', 'bow-tie'] });
    });

    it('grants only earned ids, once, and hands back the same record when nothing is new', () => {
        const first = grantWardrobe(emptyWardrobeRecord(), ['golden-toque', 'chef-toque', 'golden-toque']);
        expect(first.owned).toEqual(['golden-toque']);
        expect(grantWardrobe(first, ['golden-toque'])).toBe(first);
        expect(grantWardrobe(first, ['top-hat']).owned).toEqual(['golden-toque', 'top-hat']);
    });

    it('never holds a piece the player card owns: a save that lists it is not believed, and a grant of it is nothing', () => {
        expect(wardrobeRecordOf({ v: 1, owned: ['trial-laurel', 'top-hat'] }).owned).toEqual(['top-hat']);
        const record = emptyWardrobeRecord();
        expect(grantWardrobe(record, ['trial-laurel'])).toBe(record);
    });

    it('owns a piece bought at the Wares counter like any earned one, and keeps it on reload', () => {
        const bought = grantWardrobe(emptyWardrobeRecord(), ['crown', 'feather-pin']);
        expect(bought.owned).toEqual(['crown', 'feather-pin']);
        expect(wardrobeRecordOf(JSON.parse(JSON.stringify(bought)))).toEqual(bought);
    });
});

describe('WardrobeOwnershipService', () => {
    afterEach(() => TestBed.resetTestingModule());

    function setup() {
        const db = fakeDatabaseService();
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db.service }] });
        return { ownership: TestBed.inject(WardrobeOwnershipService), town: db.collections.pmdTownRecords };
    }

    it('grants a milestone once, persists it on town records, and survives a new instance', async () => {
        const { ownership, town } = setup();
        expect((await ownership.load()).size).toBe(0);
        expect(await ownership.grantMilestone('cafe-day-10')).toEqual(['golden-toque']);
        expect(ownership.owned().has('golden-toque')).toBe(true);
        const upsert = vi.spyOn(town, 'upsert');
        expect(await ownership.grantMilestone('cafe-day-10')).toEqual([]);
        // An already-owned grant writes nothing at all.
        expect(upsert).not.toHaveBeenCalled();
        expect(town.rows[0]['wardrobe']).toEqual({ v: 1, owned: ['golden-toque'] });
        const reloaded = TestBed.runInInjectionContext(() => new WardrobeOwnershipService());
        expect([...(await reloaded.load())]).toEqual(['golden-toque']);
    });

    it('keeps sibling facilities\' town-records keys when it writes', async () => {
        const { ownership, town } = setup();
        await ownership.load();
        town.rows[0]['restaurant'] = { v: 1, xp: 4 };
        await ownership.grant(['bow-tie']);
        expect(town.rows[0]['restaurant']).toEqual({ v: 1, xp: 4 });
    });
});

describe('WardrobeOwnershipService: the piece the player card owns (doc 87 §10.2)', () => {
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    /** The card as this device last knew it, and what asking the server for it does. */
    function setup(known: string[], ask: (known: string[]) => Promise<unknown> = async () => null) {
        const db = fakeDatabaseService();
        const load = vi.fn(() => ask(known));
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: db.service },
                { provide: PlayerAliasService, useValue: { lastKnownBadgeIds: () => known, load } },
            ],
        });
        return { ownership: TestBed.inject(WardrobeOwnershipService), town: db.collections.pmdTownRecords, load };
    }

    it('is owned while the card carries Trial Master, with nothing written to the save', async () => {
        const { ownership, town, load } = setup(['trial-master']);
        const upsert = vi.spyOn(town, 'upsert');
        expect([...(await ownership.load())]).toEqual(['trial-laurel']);
        expect(ownership.owned().has('trial-laurel')).toBe(true);
        expect(upsert).not.toHaveBeenCalled();
        expect(load).not.toHaveBeenCalled();
    });

    it('is not owned by another trial badge, or by a flag in the save', async () => {
        const { ownership, town } = setup(['trial-expert', 'trial-veteran']);
        await ownership.grant(['bow-tie']);
        town.rows[0]['wardrobe'] = { v: 1, owned: ['bow-tie', 'trial-laurel'] };
        expect([...(await ownership.load())]).toEqual(['bow-tie']);
        expect(await ownership.grantMilestone('weekly-trial-clear')).toEqual([]);
        expect(ownership.owned().has('trial-laurel')).toBe(false);
    });

    it('stays owned through a grant of another piece, and out of the save', async () => {
        const { ownership, town } = setup(['trial-master']);
        expect(await ownership.grant(['bow-tie'])).toEqual(['bow-tie']);
        expect([...ownership.owned()].sort()).toEqual(['bow-tie', 'trial-laurel']);
        expect(town.rows[0]['wardrobe']).toEqual({ v: 1, owned: ['bow-tie'] });
    });

    it('asks for the card when a surface lists the wardrobe, so a clear since the last read counts', async () => {
        const { ownership, load } = setup([], async known => known.push('trial-master'));
        expect((await ownership.load()).size).toBe(0);
        expect(load).not.toHaveBeenCalled();
        expect([...(await ownership.load({ askCard: true }))]).toEqual(['trial-laurel']);
        // Known now: the next opening has nothing to ask.
        await ownership.load({ askCard: true });
        expect(load).toHaveBeenCalledOnce();
    });

    it('opens on the last known card when the server does not answer in time, or fails', async () => {
        const failing = setup([], () => Promise.reject(new Error('offline')));
        expect((await failing.ownership.load({ askCard: true })).size).toBe(0);
        TestBed.resetTestingModule();

        const { ownership } = setup([], () => new Promise(() => undefined));
        vi.useFakeTimers();
        let owned: ReadonlySet<string> | undefined;
        void ownership.load({ askCard: true }).then(set => (owned = set));
        await vi.advanceTimersByTimeAsync(BALANCE.wardrobeCardWaitMs - 1);
        expect(owned).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1_000);
        expect(owned?.size).toBe(0);
    });
});
