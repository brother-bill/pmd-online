import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GardenService } from './garden.service';
import { HomeEditorStore } from './home-editor.store';
import { HomeVisitStore } from './home-visit.store';
import { HomeResidentsService } from './home-residents.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { DailyCycleService } from '../../../core/services/daily-cycle/daily-cycle.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { PendingGrantStore } from '../../../core/services/grant/pending-grant.store';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { CROPS } from '../../../shared/config/crops.config';
import { resolveHomeInteract } from '../lib/home-interact';
import { WATERING_CAN_ID } from '../../../shared/config/item-registry';
import { emptyGardenRecord, rollGarden } from '../../../shared/lib/garden/garden';
import { HOUR_MS } from '../../../shared/lib/garden/garden-growth';
import { gameDayStart } from '@singularity/pmd-contracts';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import type { PmdGardenRecord } from '../../../shared/types/records/garden';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';

// Persist by value, like a real reload; no shared references can hide a lost write.
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** `hours` after game day `dayKey` began, in epoch ms: where the specs put the server clock. */
const at = (dayKey: string, hours: number): number => gameDayStart(dayKey)!.getTime() + hours * HOUR_MS;

describe('GardenService daily watering and save recovery', () => {
    let home: Record<string, unknown>;
    let revivers: number;
    let database: ReturnType<typeof fakeDatabaseService>;
    let grants: ItemGrantService;
    let grant: ReturnType<typeof vi.spyOn>;
    let writes: string[];
    let day: string;
    let rec: PmdGardenRecord;
    let rooms: RoomLayout[];
    let visiting: boolean;
    let hasCan: boolean;
    let trusted: boolean;
    /** The server clock's instant; null is 10 AM on the daily service's `day`. */
    let clockMs: number | null;
    let paid: number;
    let failAfterLayout: boolean;
    let garden: GardenService;
    let applyRooms: ReturnType<typeof vi.fn>;
    let residents: { species: string }[];
    let extraBag: string[];
    /** What the service handed the visit store for a friend's `gardenWater` request. */
    let visitorWater: ((roomId: string, instanceId: string, visitorId: string) => void) | undefined;

    function configure(): void {
        visitorWater = undefined;
        TestBed.resetTestingModule();
        applyRooms = vi.fn(async (next: RoomLayout[]) => {
            writes.push('layout');
            rooms = copy(next);
            if (failAfterLayout) {
                failAfterLayout = false;
                throw new Error('closed after layout write');
            }
        });
        TestBed.configureTestingModule({ providers: [
            GardenService,
            { provide: DatabaseService, useValue: database.service },
            { provide: DialogService, useValue: { open: vi.fn() } },
            { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: day }) } },
            { provide: ServerClock, useValue: { trusted: () => trusted, now: () => new Date(clockMs ?? at(day, 10)) } },
            { provide: SaveService, useValue: {
                getBag: async () => [
                    ...(hasCan ? [{ itemId: WATERING_CAN_ID, qty: 1 }] : []),
                    ...extraBag.map(itemId => ({ itemId, qty: 1 })),
                    ...(revivers ? [{ itemId: 'reviver_seed', qty: revivers }] : []),
                ],
                getBagCap: async () => 16,
                getStorage: async () => [],
                getStorageCaps: async () => ({ kangaskhan: 64, home: 500, materials: 500, exclusive: 500 }),
                addToBag: async (_id: string, qty: number) => {
                    revivers += qty;
                    return true;
                },
                // The save places a grant and settles its row (doc 104 §7)
                deliverGrant: async (id: string) => {
                    const store = TestBed.inject(PendingGrantStore);
                    const row = await store.get(id);
                    if (row?.status !== 'queued') return null;
                    revivers += row.qty;
                    await store.settle(id, 'bag');
                    return { toBag: row.qty, toStorage: 0, owed: 0 };
                },
                mutateTownRecords: async <T>(fn: (current: {
                    home: Record<string, unknown>; yard: { tickets: number };
                }) => { patch: { home?: Record<string, unknown>; yard?: { tickets: number } }; result: T }) => {
                    const next = fn({ home: copy(home), yard: { tickets: 0 } });
                    if (next.patch.home) {
                        home = copy(next.patch.home);
                        writes.push('record');
                    }
                    paid += next.patch.yard?.tickets ?? 0;
                    return next.result;
                },
            } },
            { provide: TownRecordsService, useValue: {
                garden: async () => copy(rec),
                mutateGarden: async (fn: (value: PmdGardenRecord) => { rec: PmdGardenRecord; result: unknown }) => {
                    const next = fn(copy(rec));
                    rec = copy(next.rec);
                    return next.result;
                },
            } },
            { provide: HomeVisitStore, useValue: {
                readOnly: () => visiting,
                setVisitorWaterHandler: (handler: typeof visitorWater) => { visitorWater = handler; },
            } },
            { provide: HomeResidentsService, useValue: { residents: async () => residents } },
            { provide: HomeEditorStore, useValue: {
                rooms: () => rooms, tier: () => 4, blockedGround: () => new Set(), coveredSpots: () => [], closedGround: () => new Set(), applyRooms,
                setFlowerState: async (roomId: string, id: string, state: FlowerState) => {
                    rooms = rooms.map(room => room.id !== roomId ? room : {
                        ...room, placed: room.placed.map(item => item.instanceId !== id ? item : { ...item, state: copy(state) }),
                    });
                    return true;
                },
            } },
        ] });
        garden = TestBed.inject(GardenService);
        grants = TestBed.inject(ItemGrantService);
        const deliver = grants.grant.bind(grants);
        grant = vi.spyOn(grants, 'grant').mockImplementation(request => {
            writes.push('grant');
            return deliver(request);
        });
    }

    beforeEach(() => {
        home = { sleptDay: '2026-09-14' };
        revivers = 0;
        writes = [];
        database = fakeDatabaseService({ pendingGrants: [] });
        day = '2026-09-15';
        rec = { ...emptyGardenRecord(), seed: 99, rolledDay: day };
        rooms = [{ id: 'yard', w: 8, h: 4, placed: [{
            instanceId: 'a', furnitureId: 'flowers_town_3', x: 2, y: 1, rot: 0, layer: 'floor',
            state: { genes: '111', stage: 'bloom', birthDay: day },
        }] }];
        visiting = false;
        hasCan = true;
        trusted = true;
        clockMs = null;
        paid = 0;
        failAfterLayout = false;
        residents = [];
        extraBag = [];
        configure();
    });
    afterEach(() => TestBed.resetTestingModule());

    it('accepts only one concurrent watering and remembers it after reload', async () => {
        const results = await Promise.all([garden.water('yard', 'a'), garden.water('yard', 'a')]);
        expect(results.map(result => result.ok)).toEqual([true, false]);
        expect(results[1]).toEqual({ ok: false, reason: 'already-watered' });
        configure();
        expect(await garden.water('yard', 'a')).toEqual({ ok: false, reason: 'already-watered' });
    });

    it('catches up and settles growth before stamping the new daily-service day', async () => {
        // Planted at 10 AM yesterday: 24 server hours on, it has bloomed (#4607).
        rooms[0].placed[0].state = { genes: '111', stage: 'seed', wateredDay: day, birthDay: day, plantedAt: at(day, 10) };
        day = '2026-09-16';
        expect((await garden.water('yard', 'a')).ok).toBe(true);
        expect(rooms[0].placed[0].state?.stage).toBe('bloom');
        expect(rooms[0].placed[0].state?.wateredDay).toBe(day);
        expect(rec.rolledDay).toBe(day);
    });

    it('does not use sleep to bypass the daily watering limit', async () => {
        await garden.water('yard', 'a');
        expect((await garden.rollForSleep()).rolled).toBe(false);
        expect(await garden.water('yard', 'a')).toEqual({ ok: false, reason: 'already-watered' });
    });

    it('gives a three-day absence the same rooms and ledger as a live tab with frequent reloads', async () => {
        // A bud 16 h along at 10 AM, so it opens at 6 PM the same day (#4607).
        rooms[0].placed[0].state = { genes: '111', stage: 'bud', wateredDay: day, birthDay: day, plantedAt: at(day, 10 - 16) };
        const initialRooms = copy(rooms);
        const initialRec = copy(rec);
        for (const next of ['2026-09-16', '2026-09-17', '2026-09-18']) {
            day = next;
            await garden.rollToToday();
            configure();
            expect((await garden.rollToToday()).rolled).toBe(false);
        }
        const liveRooms = copy(rooms);
        const liveRec = copy(rec);
        rooms = initialRooms;
        rec = initialRec;
        configure();
        await garden.rollToToday();
        expect(rooms).toEqual(liveRooms);
        expect(rec).toEqual(liveRec);
        expect(rec.firstBloom['tulip:yellow']).toBe('2026-09-16');
    });

    it('replays a journalled result after closing between save writes without growing twice', async () => {
        // Planted as the day began, so the boundary's settle opens it (#4607).
        rooms[0].placed[0].state = { genes: '111', stage: 'seed', wateredDay: day, birthDay: day, plantedAt: at(day, 0) };
        day = '2026-09-16';
        const expected = rollGarden({ room: rooms[0], tier: 4, plotSeed: 99, from: rec.rolledDay!, to: day }).room;
        failAfterLayout = true;
        await expect(garden.rollToToday()).rejects.toThrow('closed after layout write');
        expect(rec.pendingRoll).toBeDefined();
        configure();
        await garden.rollToToday();
        expect(rooms).toEqual([expected]);
        expect(rec.pendingRoll).toBeUndefined();
        expect((await garden.rollToToday()).rolled).toBe(false);
    });

    it('serializes simultaneous roll requests into one persisted result', async () => {
        rooms[0].placed[0].state = { genes: '111', stage: 'seed', wateredDay: day, birthDay: day, plantedAt: at(day, 0) };
        day = '2026-09-16';
        const reports = await Promise.all([garden.rollToToday(), garden.rollToToday()]);
        expect(reports.map(report => report.rolled)).toEqual([true, false]);
        expect(applyRooms).toHaveBeenCalledTimes(1);
    });

    it('refuses visits and a missing can without altering flowers', async () => {
        const initial = copy(rooms);
        visiting = true;
        day = '2026-09-18';
        expect((await garden.rollToToday()).rolled).toBe(false);
        expect(await garden.water('yard', 'a')).toEqual({ ok: false, reason: 'visiting' });
        visiting = false;
        hasCan = false;
        expect(await garden.water('yard', 'a')).toEqual({ ok: false, reason: 'no-can' });
        expect(rooms).toEqual(initial);
    });

    describe('Reviver harvest (doc 58 §4.2)', () => {
        function beds(): void {
            rooms[0].placed = ['a', 'b'].map((instanceId, x) => ({
                instanceId, furnitureId: CROPS.reviver.bedId, x, y: 1, rot: 0, layer: 'floor',
                state: { genes: '000', stage: 'bloom', birthDay: day, wateredDay: day },
            }));
        }

        it('caps concurrent harvests across two beds and writes record, layout, then grant', async () => {
            beds();
            hasCan = false; // Harvesting a ripe bed does not pour water.
            const results = await Promise.all([garden.harvest('yard', 'a'), garden.harvest('yard', 'b')]);
            expect(results).toEqual([
                { ok: true, dayKey: day, qty: BALANCE.homeCrops.reviverYield },
                { ok: false, reason: 'daily-cap' },
            ]);
            expect(home).toEqual({ sleptDay: '2026-09-14', harvest: { day, count: 1 } });
            expect(writes).toEqual(['record', 'layout', 'grant']);
            // Replanted as a mound at the trusted instant (#4607).
            expect(rooms[0].placed[0].state).toEqual({ genes: '000', stage: 'seed', birthDay: day, plantedAt: at(day, 10) });
            expect(rooms[0].placed[1].state?.stage).toBe('bloom');
            expect(grant).toHaveBeenCalledWith({
                id: `harvest:a:${day}`, itemId: 'reviver_seed', qty: BALANCE.homeCrops.reviverYield, source: 'harvest',
            });
            configure();
            expect(await garden.harvest('yard', 'b')).toEqual({ ok: false, reason: 'daily-cap' });
            expect(revivers).toBe(BALANCE.homeCrops.reviverYield);
        });

        it('allows the second bed on the next trusted game day', async () => {
            beds();
            await garden.harvest('yard', 'a');
            day = '2026-09-16';
            expect(await garden.harvest('yard', 'b')).toEqual({ ok: true, dayKey: day, qty: BALANCE.homeCrops.reviverYield });
            expect(home['harvest']).toEqual({ day, count: 1 });
            expect(revivers).toBe(2 * BALANCE.homeCrops.reviverYield);
        });

        it('does not advance the cap on an untrusted device clock after reload', async () => {
            beds();
            await garden.harvest('yard', 'a');
            trusted = false;
            day = '2026-10-15';
            configure();
            expect(await garden.harvest('yard', 'b')).toEqual({ ok: false, reason: 'daily-cap' });
            expect(rec.rolledDay).toBe('2026-09-15');
            expect(home['harvest']).toEqual({ day: '2026-09-15', count: 1 });
            expect(grant).not.toHaveBeenCalled();
        });

        it('refuses a visitor without writing or granting', async () => {
            beds();
            const initial = copy(rooms);
            visiting = true;
            expect(await garden.harvest('yard', 'a')).toEqual({ ok: false, reason: 'visiting' });
            expect(rooms).toEqual(initial);
            expect(writes).toEqual([]);
            expect(grant).not.toHaveBeenCalled();
        });

        it('replays the same grant id after reload without delivering twice', async () => {
            beds();
            await garden.harvest('yard', 'a');
            const request = grant.mock.calls[0][0];
            configure();
            // Replay the owed event against the REAL grant ledger in a fresh service.
            expect(await grants.grant(request)).toBe('already-granted');
            expect(request.id).toBe('harvest:a:2026-09-15');
            expect(revivers).toBe(BALANCE.homeCrops.reviverYield);
        });

        it('labels a ripe bed Harvest and a growing bed Water, using the watering can', async () => {
            beds();
            expect(resolveHomeInteract(rooms[0], { x: 0, y: 1 }, { readOnly: false })?.target.verb.nameKey)
                .toBe('story.home.interact.verb.harvest');
            rooms[0].placed[0].state = { genes: '000', stage: 'seed', birthDay: day };
            expect(resolveHomeInteract(rooms[0], { x: 0, y: 1 }, { readOnly: false })?.target.verb.nameKey)
                .toBe('story.home.interact.verb.water');
            hasCan = false;
            expect(await garden.water('yard', 'a')).toEqual({ ok: false, reason: 'no-can' });
            hasCan = true;
            expect(await garden.water('yard', 'a')).toEqual({ ok: true, dayKey: day, stage: 'seed', watered: 1 });
            expect(rooms[0].placed[0].state?.wateredDay).toBe(day);
        });
    });

    describe('only a trusted clock moves the garden (#1453)', () => {
        /** A watered bud of the hybrid `222` tulip: its next morning is a first bloom that pays. */
        /** A hybrid bud 16 h along at 10 AM on `day`: on a trusted clock it opens at 6 PM. */
        function hybridBud(): void {
            rooms[0].placed[0].state = { genes: '222', stage: 'bud', wateredDay: day, birthDay: day, plantedAt: at(day, 10 - 16) };
        }

        it('rolls nothing past the pointer and pays no tickets while the clock is untrusted', async () => {
            hybridBud();
            const initialRooms = copy(rooms);
            const initialRec = copy(rec);
            trusted = false;
            day = '2026-09-16';
            const report = await garden.rollToToday();
            expect(report.rolled).toBe(false);
            expect(report.dayKey).toBe('2026-09-15');
            expect((await garden.rollForSleep()).rolled).toBe(false);
            expect(await garden.today()).toBe('2026-09-15');
            expect(rooms).toEqual(initialRooms);
            expect(rec).toEqual(initialRec);
            expect(paid).toBe(0);
            expect(applyRooms).not.toHaveBeenCalled();
        });

        it('still waters, on the pointer day, while the clock is untrusted', async () => {
            trusted = false;
            day = '2026-09-16';
            expect(await garden.water('yard', 'a')).toEqual({ ok: true, dayKey: '2026-09-15', stage: 'bloom', watered: 1 });
            expect(rooms[0].placed[0].state?.wateredDay).toBe('2026-09-15');
            expect(await garden.water('yard', 'a')).toEqual({ ok: false, reason: 'already-watered' });
            expect(rec.rolledDay).toBe('2026-09-15');
        });

        it('lets a garden with no pointer set one on the device day, growing nothing', async () => {
            rec = { ...emptyGardenRecord(), seed: 99 };
            hybridBud();
            const initialRooms = copy(rooms);
            trusted = false;
            const report = await garden.rollToToday();
            expect(report.dayKey).toBe(day);
            expect(rec.rolledDay).toBe(day);
            expect(rooms).toEqual(initialRooms);
            expect(paid).toBe(0);
        });

        it('catches up across two missed days, tickets and all, once a sync makes the clock trusted', async () => {
            hybridBud();
            const initialRooms = copy(rooms);
            const initialRec = copy(rec);
            trusted = false;
            day = '2026-09-17';
            expect((await garden.rollToToday()).rolled).toBe(false);
            expect(paid).toBe(0);

            trusted = true;
            const report = await garden.rollToToday();
            expect(report.rolled).toBe(true);
            expect(report.dayKey).toBe('2026-09-17');
            expect(rec.rolledDay).toBe('2026-09-17');
            expect(report.tickets).toBeGreaterThan(0);
            expect(paid).toBe(report.tickets);

            // The same two days as a device that was never offline.
            const caughtUp = { rooms: copy(rooms), rec: copy(rec), paid };
            rooms = initialRooms;
            rec = initialRec;
            paid = 0;
            configure();
            for (const next of ['2026-09-16', '2026-09-17']) {
                day = next;
                await garden.rollToToday();
            }
            expect({ rooms, rec, paid }).toEqual(caughtUp);
        });

        it('grants nothing for a device clock wound forward while untrusted', async () => {
            hybridBud();
            trusted = false;
            day = '2026-10-15';
            expect((await garden.rollToToday()).rolled).toBe(false);
            expect((await garden.rollForSleep()).rolled).toBe(false);
            // Watered on the pointer day already, and the wound clock is no new day.
            expect(await garden.water('yard', 'a')).toEqual({ ok: false, reason: 'already-watered' });
            expect(rec.rolledDay).toBe('2026-09-15');
            expect(rooms[0].placed[0].state?.stage).toBe('bud');
            expect(rec.firstBloom).toEqual({});
            expect(paid).toBe(0);
        });

        it('leaves debugAdvanceDay exempt: one morning past the pointer, untrusted or not', async () => {
            hybridBud();
            trusted = false;
            day = '2026-10-15';
            const report = await garden.debugAdvanceDay();
            expect(report.rolled).toBe(true);
            expect(report.dayKey).toBe('2026-09-16');
            expect(rooms[0].placed[0].state?.stage).toBe('bloom');
        });
    });

    describe('the F3 Garden panel (owner request 2026-11-04)', () => {
        const seed = (id: string, x: number): RoomLayout['placed'][number] => ({
            instanceId: id, furnitureId: 'flowers_town_3', x, y: 2, rot: 0, layer: 'floor',
            state: { genes: '111', stage: 'seed', birthDay: day },
        });

        it('waters every bed through water(), counting each refusal by its reason', async () => {
            rooms[0].placed.push(seed('b', 4));
            expect(await garden.water('yard', 'a')).toMatchObject({ ok: true });
            expect(await garden.debugWaterAll()).toEqual({ watered: 1, refused: { 'already-watered': 1 } });
            expect(rooms[0].placed.map(item => item.state?.wateredDay)).toEqual([day, day]);
        });

        it('refuses every bed without a can, and every bed on a visit', async () => {
            rooms[0].placed.push(seed('b', 4));
            hasCan = false;
            expect(await garden.debugWaterAll()).toEqual({ watered: 0, refused: { 'no-can': 2 } });
            hasCan = true;
            visiting = true;
            expect(await garden.debugWaterAll()).toEqual({ watered: 0, refused: { visiting: 2 } });
        });

        it('resets every bed to an unwatered seed of today, genes kept, and refuses on a visit', async () => {
            rooms[0].placed[0].state = { genes: '121', stage: 'bloom', wateredDay: day, birthDay: '2026-09-01' };
            visiting = true;
            expect(await garden.debugResetGarden()).toBe(0);
            visiting = false;
            expect(await garden.debugResetGarden()).toBe(1);
            // A mound planted now on the server clock (#4607).
            expect(rooms[0].placed[0].state).toEqual({ genes: '121', stage: 'seed', birthDay: day, plantedAt: at(day, 10) });
            expect(await garden.debugResetGarden()).toBe(0);
        });

        it('waters and boosts an unwatered seed when the debug rain is on, and leaves it when rain is off', async () => {
            // Planted ten hours before the second boundary (#4607).
            rooms[0].placed[0].state = { genes: '111', stage: 'seed', birthDay: day, plantedAt: at('2026-09-17', -10) };
            garden.debugRain.set('dry');
            let report = await garden.debugAdvanceDay();
            expect(report.rained).toBe(false);
            expect(rooms[0].placed[0].state).toMatchObject({ stage: 'seed' });
            expect(rooms[0].placed[0].state?.wateredDay).toBeUndefined();
            expect(rooms[0].placed[0].state?.boostMs).toBeUndefined();
            garden.debugRain.set('rain');
            report = await garden.debugAdvanceDay();
            expect(report.rained).toBe(true);
            // 10 h grown + the rain's 6 h is past the bud's 16 h.
            expect(rooms[0].placed[0].state).toMatchObject({
                stage: 'bud',
                wateredDay: '2026-09-16',
                boostMs: BALANCE.gardenGrowth.wateredBoostHours * HOUR_MS,
            });
        });
    });
    describe('garden v2 (doc 31 §2.4)', () => {
        const tulipAt = (instanceId: string, x: number, y: number, state: Partial<FlowerState> = {}) => ({
            instanceId, furnitureId: 'flowers_town_3', x, y, rot: 0 as const, layer: 'floor' as const,
            state: { genes: '111', stage: 'bloom' as const, birthDay: day, ...state },
        });

        it('waters the whole patch with a can that reaches, and marks it for tonight', async () => {
            hasCan = false;
            extraBag = [BALANCE.gardenV2.wateringCans[2].itemId];
            rooms[0].placed.push(tulipAt('b', 3, 2), tulipAt('far', 7, 3));
            expect(await garden.water('yard', 'a')).toEqual({ ok: true, dayKey: day, stage: 'bloom', watered: 2 });
            expect(rooms[0].placed.map(p => p.state?.wateredDay)).toEqual([day, day, undefined]);
            expect(rec.tended).toEqual({ a: { day, can: 2 }, b: { day, can: 2 } });
        });

        it('leaves no mark for the plain can, which only waters', async () => {
            expect(await garden.water('yard', 'a')).toMatchObject({ ok: true, watered: 1 });
            expect(rec.tended).toBeUndefined();
        });

        it('counts a friend\'s water once per friend, and refuses on a visit', async () => {
            expect(await garden.waterForVisitor('yard', 'a', 'friend-1')).toEqual({ ok: true, dayKey: day, visitors: 1 });
            expect(await garden.waterForVisitor('yard', 'a', 'friend-1')).toEqual({ ok: true, dayKey: day, visitors: 1 });
            expect(await garden.waterForVisitor('yard', 'a', 'friend-2')).toEqual({ ok: true, dayKey: day, visitors: 2 });
            expect(rooms[0].placed[0].state?.wateredDay).toBe(day);
            expect(await garden.waterForVisitor('yard', 'a', '')).toEqual({ ok: false, reason: 'no-visitor' });
            visiting = true;
            expect(await garden.waterForVisitor('yard', 'a', 'friend-3')).toEqual({ ok: false, reason: 'visiting' });
        });

        it('takes a friend\'s water from the visit store\'s party message, as the owner, once started', async () => {
            // Constructing the service hands nothing over: AppComponent starts it at boot.
            expect(visitorWater).toBeUndefined();
            garden.startVisitorWater();
            expect(visitorWater).toBeTypeOf('function');
            visitorWater!('yard', 'a', 'friend-1');
            await vi.waitFor(() => expect(rec.tended?.['a']?.visitors).toEqual(['friend-1']));
            expect(rooms[0].placed[0].state?.wateredDay).toBe(day);
        });

        it('drops tend marks once their night has rolled', async () => {
            await garden.waterForVisitor('yard', 'a', 'friend-1');
            day = '2026-09-16';
            await garden.rollToToday();
            expect(rec.tended).toEqual({});
        });

        it('moves a flower whole with a Shovel, and only with one', async () => {
            rooms[0].placed[0].state = { genes: '222', stage: 'bud', birthDay: '2026-09-01', wateredDay: day };
            expect(await garden.transplant('yard', 'a', 'yard', { x: 5, y: 2 })).toEqual({ ok: false, reason: 'no-shovel' });
            extraBag = ['shovel'];
            expect(await garden.transplant('yard', 'a', 'yard', { x: 5, y: 2 })).toEqual({ ok: true, dayKey: day });
            expect(rooms[0].placed[0]).toMatchObject({ instanceId: 'a', x: 5, y: 2 });
            // Whole, with the `plantedAt` its first trusted settle gave it (#4607).
            expect(rooms[0].placed[0].state).toEqual({
                genes: '222', stage: 'bud', birthDay: '2026-09-01', wateredDay: day, plantedAt: at(day, 10 - 16),
            });
        });

        it('picks a bloom into its colour\'s item and drops the plant back to a bud', async () => {
            // Materials go to storage, which this stand-in save does not model.
            grant.mockImplementation(async () => {
                writes.push('grant');
                return 'storage';
            });
            // The tulip's `111` blooms yellow.
            expect(await garden.pick('yard', 'a')).toEqual({ ok: true, dayKey: day, itemId: 'bloom_yellow' });
            expect(rooms[0].placed[0].state?.stage).toBe(BALANCE.gardenV2.pickRegrowStage);
            expect(grant).toHaveBeenCalledWith({ id: `pick:a:${day}`, itemId: 'bloom_yellow', qty: 1, source: 'harvest' });
            expect(await garden.pick('yard', 'a')).toEqual({ ok: false, reason: 'not-in-bloom' });
        });

        it('pulls weeds for Plant Fiber, layout first', async () => {
            rooms[0].placed.push({ instanceId: 'w', furnitureId: 'weeds', x: 5, y: 1, rot: 0, layer: 'floor' });
            // Materials go to storage, which this stand-in save does not model.
            grant.mockImplementation(async () => {
                writes.push('grant');
                return 'storage';
            });
            const pulled = await garden.pullWeeds('yard', 'w');
            expect(pulled).toMatchObject({ ok: true, dayKey: day });
            expect(rooms[0].placed.map(p => p.instanceId)).toEqual(['a']);
            expect(grant).toHaveBeenCalledWith({
                id: 'weeds:w:plant_fiber', itemId: 'plant_fiber', qty: BALANCE.gardenV2.weeds.fiberYield, source: 'harvest',
            });
            expect(writes.indexOf('layout')).toBeLessThan(writes.indexOf('grant'));
            expect(await garden.pullWeeds('yard', 'a')).toEqual({ ok: false, reason: 'not-weeds' });
        });

        it('pays a Lucky Clover from a clover patch', async () => {
            rooms[0].placed.push({ instanceId: 'c', furnitureId: 'weeds_clover', x: 5, y: 1, rot: 0, layer: 'floor' });
            grant.mockImplementation(async () => 'storage');
            expect(await garden.pullWeeds('yard', 'c')).toMatchObject({
                ok: true, items: [{ itemId: 'plant_fiber' }, { itemId: 'lucky_clover', qty: 1 }],
            });
            expect(grant).toHaveBeenCalledWith({ id: 'weeds:c:lucky_clover', itemId: 'lucky_clover', qty: 1, source: 'harvest' });
        });

        it('refuses Compost the bag does not hold', async () => {
            expect(await garden.compost('yard', 'a')).toEqual({ ok: false, reason: 'no-compost' });
        });

        it('bags a seed with the Shovel, plants it again, and gifts it as a token', async () => {
            rooms[0].placed[0].state = { genes: '222+', stage: 'seed', birthDay: day };
            expect(await garden.bagSeed('yard', 'a')).toEqual({ ok: false, reason: 'no-shovel' });
            extraBag = ['shovel'];
            expect(await garden.bagSeed('yard', 'a')).toEqual({ ok: true, dayKey: day, bag: { species: 'tulip', genes: '222+' } });
            expect(rooms[0].placed).toEqual([]);
            expect(await garden.seedBags()).toEqual([{ species: 'tulip', genes: '222+' }]);

            expect(await garden.plantSeedBag(0, 'yard', { x: 4, y: 2 })).toEqual({ ok: true, dayKey: day });
            expect(rooms[0].placed).toHaveLength(1);
            expect(rooms[0].placed[0]).toMatchObject({ furnitureId: 'flowers_town_3', x: 4, y: 2 });
            expect(rooms[0].placed[0].state).toEqual({ genes: '222+', stage: 'seed', birthDay: day, plantedAt: at(day, 10) });
            expect(await garden.seedBags()).toEqual([]);
            expect(await garden.plantSeedBag(0, 'yard', { x: 1, y: 1 })).toEqual({ ok: false, reason: 'no-seed-bag' });

            expect(await garden.receiveSeedBag('pansy:222')).toMatchObject({ ok: true, bag: { species: 'pansy', genes: '222' } });
            expect(await garden.receiveSeedBag('bramble:111')).toEqual({ ok: false, reason: 'no-seed-bag' });
            expect(await garden.giveSeedBag(0)).toMatchObject({ ok: true, token: 'pansy:222' });
            expect(await garden.seedBags()).toEqual([]);
        });

        it('refuses to plant a seed bag where the editor would', async () => {
            await garden.receiveSeedBag('daisy:111');
            expect(await garden.plantSeedBag(0, 'yard', { x: 2, y: 1 })).toEqual({ ok: false, reason: 'occupied' });
            expect(await garden.seedBags()).toHaveLength(1);
        });

        it('sends a Grass-type resident to water a thirsty bed overnight', async () => {
            residents = [{ species: 'Oddish' }];
            // 20 h along at the boundary: the resident's water takes the last 4 (#4607).
            rooms[0].placed[0].state = {
                genes: '111', stage: 'bud', birthDay: '2026-09-10', wateredDay: '2026-09-12', plantedAt: at('2026-09-16', -20),
            };
            day = '2026-09-16';
            clockMs = at(day, 0) + 60_000;
            const report = await garden.rollToToday();
            expect(report.events.find(e => e.kind === 'helped')).toMatchObject({ instanceId: 'a', by: 'Oddish' });
            expect(rooms[0].placed.find(p => p.instanceId === 'a')?.state).toMatchObject({
                stage: 'bloom', wateredDay: '2026-09-15', boostMs: 4 * HOUR_MS,
            });
        });

        it('reads a save through the v2 clamp', async () => {
            rec = { ...rec, seedBags: [{ species: 'pansy', genes: '999' }, { species: 'daisy', genes: '012' }] } as typeof rec;
            expect(await garden.seedBags()).toEqual([{ species: 'daisy', genes: '012' }]);
        });
    });

    describe('growth on the server clock (#4607)', () => {
        const seedAt = (plantedAt?: number, extra: Partial<FlowerState> = {}): void => {
            rooms[0].placed[0].state = {
                genes: '111', stage: 'seed', birthDay: day, ...(plantedAt === undefined ? {} : { plantedAt }), ...extra,
            };
        };

        it('grows a planted mound to bloom on a trusted clock, from every entry point', async () => {
            seedAt(at(day, 10));
            clockMs = at(day, 18);
            await garden.rollToToday();
            expect(rooms[0].placed[0].state?.stage).toBe('sprout');
            clockMs = at(day, 34);
            const report = await garden.rollToToday();
            expect(rooms[0].placed[0].state?.stage).toBe('bloom');
            // A first bloom is the Ledger's and is said, as on the morning roll.
            expect(report.rolled).toBe(true);
            expect(report.events.map(event => event.kind)).toEqual(['bloomed']);
            expect(rec.firstBloom['tulip:yellow']).toBe(day);
        });

        it('grows nothing on an untrusted clock, however far it is wound', async () => {
            seedAt(at(day, 10));
            const before = copy(rooms);
            trusted = false;
            clockMs = at(day, 1000);
            expect((await garden.rollToToday()).rolled).toBe(false);
            expect(rooms).toEqual(before);
            expect(applyRooms).not.toHaveBeenCalled();
        });

        it('gives a bed planted offline, or growing in an old save, a plantedAt at the first trusted settle, on its stage', async () => {
            rooms[0].placed[0].state = { genes: '111', stage: 'sprout', birthDay: '2026-09-10', wateredDay: '2026-09-14' };
            trusted = false;
            await garden.rollToToday();
            expect(rooms[0].placed[0].state?.plantedAt).toBeUndefined();
            trusted = true;
            clockMs = at(day, 10);
            await garden.rollToToday();
            expect(rooms[0].placed[0].state).toMatchObject({ stage: 'sprout', plantedAt: at(day, 10) - 8 * HOUR_MS });
        });

        it('leaves a bloom from an old save a bloom, with nothing written', async () => {
            clockMs = at(day, 500);
            await garden.rollToToday();
            expect(rooms[0].placed[0].state).toEqual({ genes: '111', stage: 'bloom', birthDay: day });
            expect(applyRooms).not.toHaveBeenCalled();
        });

        it('boosts a growing bed it waters, once a game day, and reports where it stands', async () => {
            seedAt(at(day, 9));
            clockMs = at(day, 10);
            expect(await garden.water('yard', 'a')).toMatchObject({ ok: true });
            expect(rooms[0].placed[0].state).toMatchObject({ wateredDay: day, boostMs: BALANCE.gardenGrowth.wateredBoostHours * HOUR_MS });
            expect(garden.growthStatus(rooms[0].placed[0])).toEqual({
                stage: 'seed', nextStage: 'sprout', nextAtMs: at(day, 9 + 8 - 6), watered: true,
            });
            expect(garden.growthStatus({ instanceId: 'x', furnitureId: 'chest', x: 0, y: 0, rot: 0, layer: 'floor' })).toBeNull();
        });

        it('grows every planted bed by the F3 panel\'s hours, and refuses on a visit', async () => {
            seedAt(at(day, 10));
            clockMs = at(day, 10);
            const grown = await garden.debugGrowHours(BALANCE.gardenGrowth.debugGrowHours * 2);
            expect(grown.shifted).toBe(1);
            expect(rooms[0].placed[0].state).toMatchObject({ stage: 'sprout', plantedAt: at(day, 10) - 12 * HOUR_MS });
            visiting = true;
            expect((await garden.debugGrowHours(6)).shifted).toBe(0);
        });

        it('settles the next threshold on a timer once started, on a trusted clock only', async () => {
            vi.useFakeTimers();
            try {
                clockMs = at(day, 10);
                seedAt(clockMs);
                garden.start();
                TestBed.tick();
                clockMs += 8 * HOUR_MS;
                await vi.advanceTimersByTimeAsync(BALANCE.gardenGrowth.settleMaxDelayMs + 1000);
                expect(rooms[0].placed[0].state?.stage).toBe('sprout');
                trusted = false;
                clockMs += 8 * HOUR_MS;
                await vi.advanceTimersByTimeAsync(BALANCE.gardenGrowth.settleMaxDelayMs + 1000);
                expect(rooms[0].placed[0].state?.stage).toBe('sprout');
            } finally {
                vi.useRealTimers();
            }
        });
    });
});
