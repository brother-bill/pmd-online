import { TestBed } from '@angular/core/testing';
import { PmdSaveBlobSchema, SAVE_SCHEMA_VERSION, type PmdSaveBlob } from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SAVE_SAMPLES } from '../database/save-samples.testing';
import { SaveService } from '../save/save.service';
import { RunsThere } from '../save/runs-over';
import { SyncService } from './sync.service';
import { recordShopSale, shopSalesRecordOf, soldThrough } from '../../../features/town/services/shop-sales';
import { ShopRefreshService } from '../../../features/town/services/shop-refresh.service';
import { craftingRecordOf, learnRecipes } from '../../../shared/lib/records/crafting-records';
import { writeSaveOwner } from './save-owner';
import { FakeCollection, FakeDatabaseService } from './restore-db.testing';

/**
 * The M-A regression suite (doc 21 §3.6). `buildSaveBlob()` ends with
 * `PmdSaveBlobSchema.parse()`, so anything the contract does not declare is
 * gone before the PUT and gone again when `importBlob()` reinserts the
 * stripped profile. Under save schema v1 that silently ate the whole story
 * record and the bank balance; these tests push a full profile through the
 * real build → parse → import path and demand it come back identical.
 */

type Row = Record<string, unknown>;

describe('cloud-save round trip (doc 21 §3.6 / M-A)', () => {
    let db: FakeDatabaseService;
    let save: SaveService;
    let sync: SyncService;

    beforeEach(() => {
        db = new FakeDatabaseService();
        TestBed.configureTestingModule({
            providers: [{ provide: DatabaseService, useValue: db }],
        });
        save = TestBed.inject(SaveService);
        sync = TestBed.inject(SyncService);
    });

    /** The state v1 threw away: beats, choices, cast anchors, banked Poké. */
    async function seedStoriedProfile() {
        await save.updateProfile({
            teamName: 'Team Wire',
            money: 400,
            bankMoney: 1200,
            rankPoints: 90,
            storyFlags: { 'act1-awakening': true },
            story: {
                beats: { 'spine.act1.awakening': true, 'spine.act1.bell': true },
                choices: { 'spine.bidoof-savings': 'lend' },
                witnessed: { 'spine.act1.storm': true },
            },
            heroRosterId: 'charmander-1',
            partnerRosterId: 'bulbasaur-2',
        });
    }

    describe('a Pit restock a closed tab left half done (doc 104 §6)', () => {
        const REF = { runSeed: 7, floor: 107 };
        const run = (restockFloor?: number) => ({
            id: 'the-pit', dungeonId: 'the-pit', runSeed: 7, floorNumber: 107, belly: 80, status: 'active', rescueJobId: null, mode: 'pit',
            updatedAt: '2026-12-25T00:00:00.000Z', inventory: [restockFloor ? { itemKey: 'oran_berry', count: 6 } : { itemKey: 'reviver_seed', count: 4 }],
            pitParty: [{ rosterId: 'a', species: 'Eevee', dexNo: 133, level: 60, xp: 1, moves: ['Tackle'], ...(restockFloor ? { restockFloor } : {}) }],
        });

        it.each([
            ['the run was never saved with it: the cloud has everything where it was', undefined, { oran_berry: 6 }, { reviver_seed: 4 }],
            ['the run was: the cloud has it done, both ways', REF.floor, { reviver_seed: 4 }, { oran_berry: 6 }],
        ])('%s', async (_, restockFloor, inStorage, inRun) => {
            await seedStoriedProfile();
            await db.store['pmdStorage'].insert({ itemId: 'oran_berry', qty: 6 });
            await db.store['pmdRunState'].insert(run());
            expect(await save.openPitRestock(REF, { take: [{ itemId: 'oran_berry', qty: 6 }], store: [{ itemId: 'reviver_seed', qty: 4 }] })).toBe(true);
            await db.store['pmdRunState'].upsert(run(restockFloor));

            const wire = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob())));
            expect(JSON.stringify(wire)).not.toContain('pit.restock');
            await save.importBlob(wire);

            const stored = Object.fromEntries((await save.getStorage()).map(({ itemId, qty }) => [itemId, qty]));
            const parked = (await db.store['pmdRunState'].findOne('the-pit').exec())?.toJSON() as { inventory: { itemKey: string; count: number }[] };
            expect([stored, Object.fromEntries(parked.inventory.map(({ itemKey, count }) => [itemKey, count]))]).toEqual([inStorage, inRun]);
        });
    });

    /** Parked holding nothing, the band in the bag. */
    const parkedEmptyHanded = (id: string, team: (hand: object) => object) => ({
        id, dungeonId: id, runSeed: 7, floorNumber: 2, belly: 80, status: 'active', rescueJobId: null,
        updatedAt: '2026-12-26T00:00:00.000Z', inventory: [{ itemKey: 'zinc_band', count: 1 }], ...team({ heldItem: null, handLive: true }),
    });
    const RUNS: readonly [string, string, (rosterId: string) => ReturnType<typeof parkedEmptyHanded>][] = [
        ['a Pit run', 'the-pit', rosterId => parkedEmptyHanded('the-pit', hand => ({
            mode: 'pit', pitParty: [{ rosterId, species: 'Munchlax', dexNo: 446, level: 9, xp: 1, moves: ['Tackle'], ...hand }],
        }))],
        ['an ordinary run', 'tiny-woods', rosterId => parkedEmptyHanded('tiny-woods', hand => ({
            party: [{ rosterId, hp: 20, maxHp: 20, pp: [], ...hand }],
        }))],
    ];
    describe.each(RUNS)('the hands of %s in a save (`parked-hands.ts`)', (_what, activity, parkedRun) => {
        const heldBy = async (id: string) => (await save.getRoster()).find(entry => entry.id === id)?.heldItem ?? null;
        const send = async () => PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob())));

        it('sent up mid-floor, comes back with the roster that goes with the parked bag', async () => {
            await seedStoriedProfile();
            const { id } = await save.addToRoster('Munchlax', 6, { origin: 'wild' });
            await db.store['pmdRunState'].insert(parkedRun(id));
            // Given to hold since the park
            await save.updateRosterEntry(id, { heldItem: 'zinc_band' });

            const wire = await send();
            // As it stands here: a server with roster rows has this one from the rows
            expect(wire.roster.find(entry => entry.id === id)?.heldItem).toBe('zinc_band');
            expect(await heldBy(id)).toBe('zinc_band');

            await save.importBlob(wire);
            expect(await heldBy(id)).toBeNull();
            // The roster's word from here on
            await save.updateRosterEntry(id, { heldItem: 'power_band' });
            await save.settleParkedHands();
            expect(await heldBy(id)).toBe('power_band');
        });

        it('a run kept over a restored roster does not write that roster\'s hands', async () => {
            await seedStoriedProfile();
            const { id } = await save.addToRoster('Munchlax', 6, { origin: 'wild' });
            await save.updateRosterEntry(id, { heldItem: 'power_band' });
            const wire = await send();
            await db.store['pmdRunState'].insert(parkedRun(id));

            await save.importBlob(wire, { keepSuspendedRuns: true });
            await save.settleParkedHands();
            expect(await db.store['pmdRunState'].findOne(activity).exec()).not.toBeNull();
            expect(await heldBy(id)).toBe('power_band');
        });

        it('nor does a cloud run written beside this device\'s roster', async () => {
            await seedStoriedProfile();
            const { id } = await save.addToRoster('Munchlax', 6, { origin: 'wild' });
            await save.updateRosterEntry(id, { heldItem: 'power_band' });

            await sync['adoptCloudRuns']([parkedRun(id)] as Parameters<SyncService['adoptCloudRuns']>[0], new Set(),
                new RunsThere([], await save.getProfile()));
            await save.settleParkedHands();
            expect(await db.store['pmdRunState'].findOne(activity).exec()).not.toBeNull();
            expect(await heldBy(id)).toBe('power_band');
        });
    });

    it('an item only a released member\'s Pit copy holds comes to another device with the run, and ends in its storage', async () => {
        await seedStoriedProfile();
        await db.store['pmdRunState'].insert({
            id: 'the-pit', dungeonId: 'the-pit', runSeed: 7, floorNumber: 8, belly: 80, status: 'active', rescueJobId: null, mode: 'pit',
            updatedAt: '2026-12-26T00:00:00.000Z', inventory: [],
            pitParty: [{
                rosterId: 'released', species: 'Munchlax', dexNo: 446, level: 9, xp: 1, moves: ['Tackle'],
                heldItem: 'zinc_band', handLive: true, handOwn: true,
            }],
        });
        await save.importBlob(PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob()))));
        await save.settleParkedHands();
        const parked = (await db.store['pmdRunState'].findOne('the-pit').exec())!.toJSON() as unknown as Parameters<SaveService['returnParkedItems']>[0];
        const stored = async () => (await save.getStorage()).find(row => row.itemId === 'zinc_band')?.qty ?? 0;
        const before = await stored();
        await save.returnParkedItems(parked, 'storage');
        expect(await stored()).toBe(before + 1);
    });

    it('round-trips positive collapse credits and monetary flags while keeping zero recovery rows and skip receipts local', async () => {
        await seedStoriedProfile();
        await save.setStoryFlag('collapse.penalty.frozen-a', true);
        await db.store['pmdStorage'].insert({ itemId: 'oran_berry', qty: 0, lockedQty: 0,
            collapseReceipts: { 'frozen-a': true }, tutorialSkipReceipts: { 'local-skip': true } });
        await db.store['pmdStorage'].insert({ itemId: 'reviver_seed', qty: 2, collapseReceipts: { 'frozen-b': true }, tutorialSkipReceipts: { 'local-skip': true } });
        await db.store['pmdBag'].insert({ itemId: 'joy_seed', qty: 0, tutorialSkipReceipts: { 'local-skip': true } });
        await db.store['pmdBag'].insert({ itemId: 'oran_berry', qty: 1, tutorialSkipReceipts: { 'local-skip': true } });
        await save.normalizeStorageOverflow();
        const pushed = await sync.buildSaveBlob();
        const wire = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(pushed)));
        expect(wire.storage).toEqual([{ itemId: 'reviver_seed', qty: 2, lockedQty: 0, collapseReceipts: { 'frozen-b': true } }]);
        expect('pmdRunState' in wire).toBe(false);
        expect(JSON.stringify(wire)).not.toContain('tutorialSkipReceipts');
        expect(wire.bag).toEqual([{ itemId: 'oran_berry', qty: 1 }]);
        // Projection does not delete the local zero-row recovery authority.
        expect((await db.store['pmdStorage'].findOne('oran_berry').exec())?.toJSON()).toMatchObject({ qty: 0, collapseReceipts: { 'frozen-a': true }, tutorialSkipReceipts: { 'local-skip': true } });
        await save.importBlob(wire);
        expect(await save.getStorage()).toEqual(wire.storage);
        expect(await save.getStoryFlag('collapse.penalty.frozen-a')).toBe(true);
        expect(await db.store['pmdStorage'].findOne('oran_berry').exec()).toBeNull();
    });

    /**
     * `SaveService.profileChanges` is what chat's own name and party presence
     * follow (owner, 2026-10-20: a save imported after boot left chat saying
     * "Rescue Team"). A restore inserts the profile BEFORE it replaces the
     * roster, so the stream waits for the restore to settle: a presence
     * re-announce on hearing the new name must not dress it as the old
     * save's leader.
     */
    it('profileChanges hears a restore, once the rest of the save is the restored one', async () => {
        await seedStoriedProfile();
        await save.addToRoster('Oddish', 6, { origin: 'wild', toStorage: true });
        const pushed = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob())));

        // The device moves on before the cloud save lands.
        await save.updateProfile({ teamName: 'Rescue Team' });
        await save.addToRoster('Pidgey', 5, { origin: 'wild', toStorage: true });

        const heard: { teamName: string; roster: number }[] = [];
        const subscription = save
            .profileChanges()
            // The roster as it stands at the moment of hearing, not after an await.
            .subscribe(profile => heard.push({ teamName: profile.teamName, roster: db.store['pmdRoster'].size }));
        try {
            await save.importBlob(pushed);
            for (let i = 0; i < 20 && heard.at(-1)?.teamName !== 'Team Wire'; i++) {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
            expect(heard.at(-1)).toEqual({ teamName: 'Team Wire', roster: 1 });
            // Never a wiped gap, and never the new name over the old roster.
            expect(heard.filter(h => h.teamName === 'Team Wire').every(h => h.roster === 1)).toBe(true);
        } finally {
            subscription.unsubscribe();
        }
    });

    it('stamps the v2 schema version on the blob', async () => {
        await seedStoriedProfile();
        const blob = await sync.buildSaveBlob();
        expect(blob.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
        expect(blob.schemaVersion).toBe(2);
    });

    it('carries the story record, cast anchors and bankMoney through the parse', async () => {
        await seedStoriedProfile();
        const blob = await sync.buildSaveBlob();

        expect(blob.profile.bankMoney).toBe(1200);
        expect(blob.profile.heroRosterId).toBe('charmander-1');
        expect(blob.profile.partnerRosterId).toBe('bulbasaur-2');
        expect(blob.profile.story?.beats).toEqual({
            'spine.act1.awakening': true,
            'spine.act1.bell': true,
        });
        expect(blob.profile.story?.choices).toEqual({ 'spine.bidoof-savings': 'lend' });
        expect(blob.profile.story?.witnessed).toEqual({ 'spine.act1.storm': true });
    });

    it('build → wire → import restores an identical profile', async () => {
        await seedStoriedProfile();
        const before = await save.getProfile();

        // Round-trip through exactly what the server sees and stores: JSON
        // over the wire, re-parsed with the same schema on the way back.
        const pushed = await sync.buildSaveBlob();
        const restored = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(pushed)));
        await save.importBlob(restored);

        const after = await save.getProfile();
        expect(after.story).toEqual(before.story);
        expect(after.bankMoney).toBe(before.bankMoney);
        expect(after.heroRosterId).toBe(before.heroRosterId);
        expect(after.partnerRosterId).toBe(before.partnerRosterId);
        expect(after.storyFlags).toEqual(before.storyFlags);
        expect(after.money).toBe(before.money);
        expect(after.rankPoints).toBe(before.rankPoints);
        expect(after.teamName).toBe(before.teamName);
    });

    it("keeps a granted recruit's acquisitionKey through build → wire → import, sealed or not (doc 28 §3.1.4)", async () => {
        await seedStoriedProfile();
        const waiting = '3f0b6a52-6c1e-4f43-9a51-0d6f1d0a2b7c';
        const sealed = '9a7c1e0d-2b4f-4c55-8e3a-6b1d2f4e5a60';
        await save.addToRoster('Oddish', 6, {
            id: waiting, acquisitionKey: waiting, origin: 'wild', gender: 'F', toStorage: true,
        });
        await save.addToRoster('Zubat', 7, {
            id: sealed, acquisitionKey: sealed, origin: 'wild', shiny: true, gender: 'M', toStorage: true,
        });
        await save.adoptRegisteredId(sealed, sealed, '2026-10-16T09:00:00.000Z');
        // A local recruit with no grant has no key, and gains none on the way.
        await save.addToRoster('Pidgey', 5, { origin: 'wild', toStorage: true });

        const pushed = await sync.buildSaveBlob();
        await save.importBlob(PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(pushed))));

        const roster = await save.getRoster();
        expect(roster.find(r => r.id === waiting)).toMatchObject({
            acquisitionKey: waiting, species: 'Oddish', gender: 'F',
        });
        expect(roster.find(r => r.id === waiting)?.registered).toBeUndefined();
        expect(roster.find(r => r.id === sealed)).toMatchObject({
            acquisitionKey: sealed, species: 'Zubat', shiny: true, gender: 'M',
            registered: true, registeredAt: '2026-10-16T09:00:00.000Z',
        });
        expect(roster.find(r => r.species === 'Pidgey')?.acquisitionKey).toBeUndefined();
    });

    it('restores a v1 snapshot without inventing a story record', async () => {
        await seedStoriedProfile();
        const pushed = await sync.buildSaveBlob();
        const legacy = PmdSaveBlobSchema.parse({
            ...pushed,
            profile: {
                id: pushed.profile.id,
                teamName: pushed.profile.teamName,
                money: 10,
                rankPoints: 0,
                storyFlags: {},
                updatedAt: pushed.profile.updatedAt,
            },
            schemaVersion: 1,
        });

        await save.importBlob(legacy);

        const after = await save.getProfile();
        expect(after.story).toBeUndefined();
        expect(after.bankMoney).toBeUndefined();
        expect(after.money).toBe(10);
    });

    it('omits home and townRecords while their collections do not exist', async () => {
        await seedStoriedProfile();
        const blob = await sync.buildSaveBlob();
        expect('home' in blob).toBe(false);
        expect('townRecords' in blob).toBe(false);

        // A blob that carries them is not an error for a build without them —
        // the keys are simply not applied (offline-safe, doc 21 §6).
        await expect(
            save.importBlob({ ...blob, home: [{ id: 'main' }], townRecords: [{ id: 'dojo' }] }),
        ).resolves.toEqual({ recipesKept: 0, playtimeRaised: false, runsKept: 0 });
    });

    it('round-trips home and townRecords once their collections exist', async () => {
        db.extras['pmdHome'] = new FakeCollection('id');
        db.extras['pmdTownRecords'] = new FakeCollection('id');
        // Documents the collections hold: one they refuse is no longer imported (`save-fit.ts`).
        const home = structuredClone(SAVE_SAMPLES['pmdHome']);
        const town = { id: 'main', yard: { tickets: 41 }, updatedAt: '2026-09-10T00:00:00.000Z' };
        await db.extras['pmdHome'].insert(home);
        await db.extras['pmdTownRecords'].insert(town);
        await seedStoriedProfile();

        const pushed = await sync.buildSaveBlob();
        expect(pushed.home).toEqual([home]);
        expect(pushed.townRecords).toEqual([town]);

        const restored = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(pushed)));
        await save.importBlob(restored);

        expect(await save.getSyncExtra('home')).toEqual([home]);
        expect(await save.getSyncExtra('townRecords')).toEqual([town]);
    });

    it('carries a placement field this build does not know through build, wire and import (#4859)', async () => {
        // A later build's looser placement rules (`rules`, `z`, and whatever
        // it names next) ride inside the opaque home docs: nothing between
        // the RxDB doc and the restored one may drop a placement key.
        const row = { rules: 2, instanceId: 'vase-7', furnitureId: 'vase', x: 3, y: 3, z: 0.5, rot: 0, layer: 'shelf', tilt: 12 };
        const home = { id: 'main', tier: 2, rooms: [{ id: 'main', w: 8, h: 6, placed: [row] }] };
        db.extras['pmdHome'] = new FakeCollection('id');
        await db.extras['pmdHome'].insert(structuredClone(home));
        await seedStoriedProfile();

        const pushed = await sync.buildSaveBlob();
        const wire = JSON.parse(JSON.stringify(pushed)) as unknown;
        expect(JSON.stringify((wire as { home: unknown }).home)).toBe(JSON.stringify([home]));
        await save.importBlob(PmdSaveBlobSchema.parse(wire));

        expect(JSON.stringify(await save.getSyncExtra('home'))).toBe(JSON.stringify([home]));
    });

    /**
     * The Kecleon sold ledger (owner playtest, 2026-09-27) lives in the town
     * records precisely so it rides the save: a restore onto another device
     * — or back onto this one — must not restock what the counter sold.
     */
    it("carries Kecleon's sold ledger and refresh count through a save/load round trip", async () => {
        const town = new FakeCollection('id');
        db.store['pmdTownRecords'] = town;
        db.extras['pmdTownRecords'] = town;
        const day = '2026-09-27';
        const refreshes = TestBed.inject(ShopRefreshService);
        await save.mutateTownRecords(current => ({
            patch: {
                shopRefreshes: refreshes.recordRefresh(current.shopRefreshes, 'items', day),
                shopSales: recordShopSale(
                    recordShopSale(undefined, day, 'items', 0, 'oran-berry'),
                    day,
                    'items',
                    1,
                    'oran-berry',
                ),
            },
            result: undefined,
        }));
        await seedStoriedProfile();

        const pushed = await sync.buildSaveBlob();
        // What a fresh device holds before the restore: nothing sold.
        await save.updateTownRecords({ shopSales: undefined, shopRefreshes: undefined });
        expect((await save.getTownRecords()).shopSales).toBeUndefined();

        await save.importBlob(PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(pushed))));

        const after = await save.getTownRecords();
        expect(refreshes.getRefreshCountToday(after.shopRefreshes, 'items', day)).toBe(1);
        expect(soldThrough(shopSalesRecordOf(after.shopSales), day, 'items', 1)).toEqual({
            'oran-berry': 2,
        });
    });

    /**
     * A roster entry's move links and its switched-off IQ skills. The
     * contract did not carry them until 2026-12-24, and every restore
     * unlinked the whole team (player report of that day).
     */
    describe('move links and switched-off IQ skills', () => {
        const linked = {
            id: 'axew', species: 'Axew', dexNo: 610, level: 20, xp: 0,
            moves: ['Scratch', 'Leer', 'Dragon Rage'], moveLinks: [true, false], iqSkillsOff: ['Item Catcher'],
            heldItem: null, partySlot: 0, isBossRecruit: false, recruitedAt: '2026-12-24T00:00:00.000Z',
        };
        type Entry = PmdSaveBlob['roster'][number];
        let push: ReturnType<typeof vi.spyOn>;

        /** The cloud's copy of this device's save, one level on, with `change` made to its Axew. */
        async function cloudCopy(change: (entry: Entry) => Entry = entry => entry) {
            await seedStoriedProfile();
            await db.store['pmdRoster'].insert(linked);
            push = vi.spyOn(sync, 'markDirty').mockImplementation(() => undefined);
            const blob = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob())));
            return { ...blob, roster: blob.roster.map(entry => change({ ...entry, level: 21 })) };
        }
        /** As a build from before the fields saved it. */
        const older = ({ moveLinks: _links, iqSkillsOff: _off, ...entry }: Entry): Entry => entry;

        it('come back with a restore onto an empty device', async () => {
            const cloud = await cloudCopy();
            await (await db.store['pmdRoster'].findOne('axew').exec())!.remove();
            await sync.restoreFromServer(cloud, 7);
            expect(await save.getRoster()).toEqual([{ ...linked, level: 21 }]);
            expect(push).not.toHaveBeenCalled();
        });

        it("arrive over this device's own, all links off and every skill on included", async () => {
            const cloud = await cloudCopy(entry => ({ ...entry, moveLinks: [false, true], iqSkillsOff: ['Gap Prober'] }));
            writeSaveOwner(7);
            await sync.restoreFromServer(cloud, 7);
            expect(await save.getRoster()).toEqual([expect.objectContaining({ level: 21, moveLinks: [false, true], iqSkillsOff: ['Gap Prober'] })]);

            await sync.restoreFromServer({ ...cloud, roster: [{ ...cloud.roster[0], moveLinks: [false, false], iqSkillsOff: [] }] }, 7);
            expect(await save.getRoster()).toEqual([expect.objectContaining({ moveLinks: [false, false], iqSkillsOff: [] })]);
            expect(push).not.toHaveBeenCalled();
        });

        it("stay as this device has them when the same account's save is from before them, and go up", async () => {
            const cloud = await cloudCopy(older);
            writeSaveOwner(7);
            await sync.restoreFromServer(cloud, 7);
            expect(await save.getRoster()).toEqual([{ ...linked, level: 21 }]);
            expect(push).toHaveBeenCalledTimes(1);
            expect((await sync.buildSaveBlob()).roster[0]).toMatchObject({ moveLinks: [true, false], iqSkillsOff: ['Item Catcher'] });
        });

        it("are not carried into another account's save from before them", async () => {
            const cloud = await cloudCopy(older);
            writeSaveOwner(8);
            await sync.restoreFromServer(cloud, 7);
            const [entry] = await save.getRoster();
            expect(entry.level).toBe(21);
            expect('moveLinks' in entry).toBe(false);
            expect('iqSkillsOff' in entry).toBe(false);
            expect(push).not.toHaveBeenCalled();
        });

        it('never hold the save back: links past the moves are left out of it', async () => {
            await cloudCopy();
            await (await db.store['pmdRoster'].findOne('axew').exec())!.incrementalPatch({ moveLinks: [true, false, true, true] });
            expect((await sync.buildSaveBlob()).roster[0].moveLinks).toEqual([true, false]);
        });
    });

    /**
     * Doc 53 §5: a recipe is never unlearned, so a restore of the same
     * account's snapshot unions `crafting.known` instead of replacing it.
     * Two devices, one account: A learned a scroll and pushed; B learned a
     * different one offline, then took A's snapshot.
     */
    describe('known recipes across two devices (doc 53 §5)', () => {
        const ACCOUNT = 7;

        function registerTownRecords() {
            const town = new FakeCollection('id');
            db.store['pmdTownRecords'] = town;
            db.extras['pmdTownRecords'] = town;
        }

        async function learn(...ids: string[]) {
            await save.mutateTownRecords(current => ({
                patch: { crafting: learnRecipes(craftingRecordOf(current.crafting), ids) },
                result: undefined,
            }));
        }

        async function known() {
            return craftingRecordOf((await save.getTownRecords()).crafting).known;
        }

        /** Device A's push: the starter recipe, a scroll, and a Kecleon refresh. */
        async function deviceAPush() {
            registerTownRecords();
            await seedStoriedProfile();
            await learn('starter-plank', 'scroll-from-a');
            await save.updateTownRecords({ shopRefreshes: { day: '2026-11-18', items: 2 } as never });
            const pushed = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob())));
            // Now the same database plays device B, which never saw A's
            // scroll and learned one of its own offline.
            await save.updateTownRecords({ crafting: undefined, shopRefreshes: undefined });
            await learn('starter-plank', 'scroll-from-b');
            return pushed;
        }

        it("keeps device B's recipe when B restores A's snapshot, and queues a push of the union", async () => {
            const fromA = await deviceAPush();
            writeSaveOwner(ACCOUNT);
            const push = vi.spyOn(sync, 'markDirty').mockImplementation(() => undefined);

            await sync.restoreFromServer(fromA, ACCOUNT);

            expect(await known()).toEqual(['scroll-from-a', 'scroll-from-b', 'starter-plank']);
            // Every other town record is the snapshot's.
            expect((await save.getTownRecords()).shopRefreshes).toEqual({ day: '2026-11-18', items: 2 });
            expect(push).toHaveBeenCalledTimes(1);
            // And the next push carries the union back up for device A.
            const next = await sync.buildSaveBlob();
            const town = (next.townRecords as Row[]).find(doc => doc['id'] === 'main');
            expect(craftingRecordOf(town?.['crafting']).known).toEqual([
                'scroll-from-a',
                'scroll-from-b',
                'starter-plank',
            ]);
        });

        it('queues no push when the snapshot already knew every local recipe', async () => {
            const fromA = await deviceAPush();
            await save.updateTownRecords({ crafting: undefined });
            await learn('scroll-from-a');
            writeSaveOwner(ACCOUNT);
            const push = vi.spyOn(sync, 'markDirty').mockImplementation(() => undefined);

            await sync.restoreFromServer(fromA, ACCOUNT);

            expect(await known()).toEqual(['scroll-from-a', 'starter-plank']);
            expect(push).not.toHaveBeenCalled();
        });

        it('keeps the recipes when the snapshot carries no town-records doc at all', async () => {
            registerTownRecords();
            await seedStoriedProfile();
            const bare = PmdSaveBlobSchema.parse({ ...(await sync.buildSaveBlob()), townRecords: [] });
            await learn('scroll-from-b');
            writeSaveOwner(ACCOUNT);
            vi.spyOn(sync, 'markDirty').mockImplementation(() => undefined);

            await sync.restoreFromServer(bare, ACCOUNT);

            expect(await known()).toEqual(['scroll-from-b']);
        });

        it("replaces them whole for another account's save", async () => {
            const fromA = await deviceAPush();
            // The local save is account 8's: account 7's cloud save must not
            // inherit 8's recipes.
            writeSaveOwner(8);
            const push = vi.spyOn(sync, 'markDirty').mockImplementation(() => undefined);

            await sync.restoreFromServer(fromA, ACCOUNT);

            expect(await known()).toEqual(['scroll-from-a', 'starter-plank']);
            expect(push).not.toHaveBeenCalled();
        });

        it("replaces them whole for a guest's save", async () => {
            const fromA = await deviceAPush();

            await sync.restoreFromServer(fromA, ACCOUNT);

            expect(await known()).toEqual(['scroll-from-a', 'starter-plank']);
        });

        it('replaces them whole on a plain importBlob (dev tools, a parked save coming back)', async () => {
            const fromA = await deviceAPush();

            await expect(save.importBlob(fromA)).resolves.toEqual({ recipesKept: 0, playtimeRaised: false, runsKept: 0 });

            expect(await known()).toEqual(['scroll-from-a', 'starter-plank']);
        });
    });

    it('keeps story fields the contract has not named yet (doc 20/21 standings)', async () => {
        await save.updateProfile({
            story: {
                beats: { 'spine.act1.awakening': true },
                choices: {},
                witnessed: {},
                // Written by a later client than this contract knows about.
                standing: { kecleon: 3 },
            } as never,
        });

        const pushed = await sync.buildSaveBlob();
        const restored = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(pushed)));
        await save.importBlob(restored);

        const after = await save.getProfile();
        expect((after.story as unknown as Row)['standing']).toEqual({ kecleon: 3 });
    });

    it('keeps the trade ledger out of the blob, and keeps it through a restore (doc 54 §4.1)', async () => {
        // An open escrow still owes the partner a `give` and this save a
        // settle or a refund, whichever bag the restore brought back. Dropping
        // the row would strand the partner's side if they already committed.
        const escrow = {
            id: 'AAAAAAAAAAAAAAAAAAAAAA',
            role: 'requester',
            phase: 'escrowed',
            h: 1,
            out: [['oran_berry', 1]],
            in: [],
            expectOut: { oran_berry: 0 },
            outTaken: true,
            peerKey: 'BBBBBBBBBBB',
            peerName: 'Teddiursa',
            peerSpecies: 'teddiursa',
            createdAt: 1,
            settledAt: null,
        };
        await db.store['pmdTrades'].insert(escrow);

        const pushed = await sync.buildSaveBlob();
        expect(JSON.stringify(pushed)).not.toContain(escrow.id);
        await save.importBlob(PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(pushed))));

        const kept = await db.store['pmdTrades'].findOne(escrow.id).exec();
        expect(kept?.toJSON()).toEqual(escrow);
    });
});
