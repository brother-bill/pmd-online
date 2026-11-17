import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GardenService } from './garden.service';
import { HomeEditorStore } from './home-editor.store';
import { HomeVisitStore } from './home-visit.store';
import { SaveService } from '../../../core/services/save/save.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { DailyCycleService } from '../../../core/services/daily-cycle/daily-cycle.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { CROPS } from '../../../shared/config/crops.config';
import { resolveHomeInteract } from '../lib/home-interact';
import { WATERING_CAN_ID } from '../../../shared/config/item-registry';
import { emptyGardenRecord, rollGarden } from '../../../shared/lib/garden/garden';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import type { PmdGardenRecord } from '../../../shared/types/records/garden';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';

// Persist by value, like a real reload; no shared references can hide a lost write.
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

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
    let paid: number;
    let failAfterLayout: boolean;
    let garden: GardenService;
    let applyRooms: ReturnType<typeof vi.fn>;

    function configure(): void {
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
            { provide: ServerClock, useValue: { trusted: () => trusted } },
            { provide: SaveService, useValue: {
                getBag: async () => [
                    ...(hasCan ? [{ itemId: WATERING_CAN_ID, qty: 1 }] : []),
                    ...(revivers ? [{ itemId: 'reviver_seed', qty: revivers }] : []),
                ],
                getBagCap: async () => 16,
                getStorage: async () => [],
                getStorageCaps: async () => ({ kangaskhan: 64, home: 500 }),
                addToBag: async (_id: string, qty: number) => {
                    revivers += qty;
                    return true;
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
            { provide: HomeVisitStore, useValue: { readOnly: () => visiting } },
            { provide: HomeEditorStore, useValue: {
                rooms: () => rooms, tier: () => 4, blockedGround: () => new Set(), applyRooms,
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
        paid = 0;
        failAfterLayout = false;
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

    it('catches up before stamping the new daily-service day', async () => {
        rooms[0].placed[0].state = { genes: '111', stage: 'seed', wateredDay: day, birthDay: day };
        day = '2026-09-16';
        expect((await garden.water('yard', 'a')).ok).toBe(true);
        expect(rooms[0].placed[0].state?.stage).toBe('sprout');
        expect(rooms[0].placed[0].state?.wateredDay).toBe(day);
        expect(rec.rolledDay).toBe(day);
    });

    it('does not use sleep to bypass the daily watering limit', async () => {
        await garden.water('yard', 'a');
        expect((await garden.rollForSleep()).rolled).toBe(false);
        expect(await garden.water('yard', 'a')).toEqual({ ok: false, reason: 'already-watered' });
    });

    it('gives a three-day absence the same rooms and ledger as a live tab with frequent reloads', async () => {
        rooms[0].placed[0].state = { genes: '111', stage: 'bud', wateredDay: day, birthDay: day };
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
        rooms[0].placed[0].state = { genes: '111', stage: 'seed', wateredDay: day, birthDay: day };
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
        rooms[0].placed[0].state!.wateredDay = day;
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
            expect(rooms[0].placed[0].state).toEqual({ genes: '000', stage: 'seed', birthDay: day });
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
            expect(await garden.water('yard', 'a')).toEqual({ ok: true, dayKey: day, stage: 'seed' });
            expect(rooms[0].placed[0].state?.wateredDay).toBe(day);
        });
    });

    describe('only a trusted clock moves the garden (#1453)', () => {
        /** A watered bud of the hybrid `222` tulip: its next morning is a first bloom that pays. */
        function hybridBud(): void {
            rooms[0].placed[0].state = { genes: '222', stage: 'bud', wateredDay: day, birthDay: day };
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
            expect(await garden.water('yard', 'a')).toEqual({ ok: true, dayKey: '2026-09-15', stage: 'bloom' });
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
            expect(rooms[0].placed[0].state).toEqual({ genes: '121', stage: 'seed', birthDay: day });
            expect(await garden.debugResetGarden()).toBe(0);
        });

        it('grows an unwatered seed when the debug rain is on, and leaves it when rain is off', async () => {
            rooms[0].placed[0].state = { genes: '111', stage: 'seed', birthDay: day };
            garden.debugRain.set('dry');
            let report = await garden.debugAdvanceDay();
            expect(report.rained).toBe(false);
            expect(rooms[0].placed[0].state?.stage).toBe('seed');
            garden.debugRain.set('rain');
            report = await garden.debugAdvanceDay();
            expect(report.rained).toBe(true);
            expect(rooms[0].placed[0].state?.stage).toBe('sprout');
        });
    });
});
