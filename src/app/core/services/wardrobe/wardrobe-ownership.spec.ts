import { TestBed } from '@angular/core/testing';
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
