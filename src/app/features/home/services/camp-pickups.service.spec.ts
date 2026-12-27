import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampPickupsService } from './camp-pickups.service';
import { GardenService } from './garden.service';
import { HomeTerrainService } from './home-terrain.service';
import { HomeVisitStore } from './home-visit.store';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import type { GrantRequest } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { campPickupsFor } from '../../../shared/config/camp/camp-pickups.config';
import type { TerrainId } from '../../../shared/config/terrain-registry';

// Persist by value, like a real reload; no shared reference can hide a lost write.
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('CampPickupsService', () => {
    let records: { home?: Record<string, unknown> };
    let writes: string[];
    let day: string;
    let visiting: ReturnType<typeof signal<boolean>>;
    let terrain: ReturnType<typeof signal<TerrainId>>;
    let grant: ReturnType<typeof vi.fn>;
    let rolls: number;
    let pickups: CampPickupsService;

    const forest = campPickupsFor('forest');
    const twigs = forest.find(node => node.itemId === 'twigs')!;

    beforeEach(() => {
        records = { home: { sleptDay: '2026-11-01', garden: { firstBloom: {}, wild: [], rolledDay: '2026-11-02' } } };
        writes = [];
        day = '2026-11-02';
        visiting = signal(false);
        terrain = signal<TerrainId>('forest');
        rolls = 0;
        grant = vi.fn(async (_request: GrantRequest) => {
            writes.push('grant');
            return 'storage' as const;
        });
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [
            CampPickupsService,
            TownRecordsService,
            { provide: ServerClock, useValue: { now: () => new Date(`${day}T12:00:00Z`) } },
            { provide: SaveService, useValue: {
                getTownRecords: async () => copy(records),
                mutateTownRecords: async <T>(fn: (current: typeof records) => {
                    patch: typeof records; result: T;
                }) => {
                    const next = fn(copy(records));
                    if (Object.keys(next.patch).length > 0) {
                        records = { ...records, ...copy(next.patch) };
                        writes.push('record');
                    }
                    return next.result;
                },
            } },
            { provide: GardenService, useValue: {
                today: async () => day,
                rollToToday: async () => {
                    rolls++;
                    writes.push('roll');
                    return { rolled: false, dayKey: day, events: [], firstBlooms: [], tickets: 0, completed: [], rained: false };
                },
            } },
            { provide: HomeTerrainService, useValue: { terrain } },
            { provide: HomeVisitStore, useValue: { readOnly: visiting } },
            { provide: ItemGrantService, useValue: { grant } },
        ] });
        pickups = TestBed.inject(CampPickupsService);
    });
    afterEach(() => TestBed.resetTestingModule());

    it('shows nothing before the first read, then every Forest node', async () => {
        expect(pickups.available()).toEqual([]);
        await expect(pickups.refresh()).resolves.toEqual(forest);
        expect(pickups.available()).toEqual(forest);
        // A read writes nothing and rolls nothing.
        expect(writes).toEqual([]);
    });

    it('rolls the garden, stamps the node, THEN pays under a node-and-day grant id', async () => {
        await pickups.refresh();
        const result = await pickups.take(twigs.id);

        expect(result).toEqual({
            ok: true, node: twigs, dayKey: day, regrowsOn: '2026-11-03', grant: 'storage',
        });
        expect(writes).toEqual(['roll', 'record', 'grant']);
        expect(grant).toHaveBeenCalledWith({
            id: `pickup:forest:${twigs.id}:${day}`,
            itemId: 'twigs',
            qty: twigs.qty,
            source: 'pickup',
        });
        // The stamp sits beside the garden and the sleep stamp, not over them.
        expect(records.home).toEqual({
            sleptDay: '2026-11-01',
            garden: { firstBloom: {}, wild: [], rolledDay: '2026-11-02' },
            pickups: { forest: { [twigs.id]: day } },
        });
        expect(pickups.available()).toEqual(forest.filter(node => node !== twigs));
    });

    it('a second take the same day is refused and pays nothing; it is back tomorrow', async () => {
        await pickups.take(twigs.id);
        await expect(pickups.take(twigs.id)).resolves.toEqual({
            ok: false, reason: 'regrowing', regrowsOn: '2026-11-03',
        });
        expect(grant).toHaveBeenCalledTimes(1);

        day = '2026-11-03';
        await pickups.refresh();
        expect(pickups.available()).toContain(twigs);
        const again = await pickups.take(twigs.id);
        expect(again.ok).toBe(true);
        expect(grant).toHaveBeenLastCalledWith(expect.objectContaining({ id: `pickup:forest:${twigs.id}:2026-11-03` }));
    });

    it('two presses together pay once', async () => {
        const [a, b] = await Promise.all([pickups.take(twigs.id), pickups.take(twigs.id)]);
        expect([a.ok, b.ok].sort()).toEqual([false, true]);
        expect(grant).toHaveBeenCalledTimes(1);
    });

    it('a garden day behind the stamp (a clock wound back) reopens nothing', async () => {
        records.home!['pickups'] = { forest: { [twigs.id]: '2026-11-05' } };
        await pickups.refresh();
        expect(pickups.available()).not.toContain(twigs);
        await expect(pickups.take(twigs.id)).resolves.toMatchObject({ ok: false, reason: 'regrowing', regrowsOn: '2026-11-06' });
        expect(grant).not.toHaveBeenCalled();
        expect((records.home!['pickups'] as Record<string, unknown>)['forest']).toEqual({ [twigs.id]: '2026-11-05' });
    });

    it('refuses a visitor before rolling or writing anything (MP-1), and shows them nothing', async () => {
        await pickups.refresh();
        visiting.set(true);
        expect(pickups.available()).toEqual([]);
        await expect(pickups.take(twigs.id)).resolves.toEqual({ ok: false, reason: 'visiting' });
        expect(rolls).toBe(0);
        expect(writes).toEqual([]);
        expect(grant).not.toHaveBeenCalled();
    });

    it('refuses a node the terrain does not have, and a terrain with none', async () => {
        await expect(pickups.take('no-such-node')).resolves.toEqual({ ok: false, reason: 'no-such-node' });
        // A stored ground no build draws (a friend area from before 2026-11-05).
        terrain.set('sacred-field' as TerrainId);
        await expect(pickups.take(twigs.id)).resolves.toEqual({ ok: false, reason: 'no-such-node' });
        await expect(pickups.refresh()).resolves.toEqual([]);
        expect(writes).toEqual([]);
    });

    it('keeps each terrain’s stamps apart, and drops a stale read when the base moves', async () => {
        await pickups.take(twigs.id);
        terrain.set('cavestop');
        // The last read was Forest's; the base stands on the Cave Stop now.
        expect(pickups.available()).toEqual([]);
        terrain.set('forest');
        expect(pickups.available()).not.toContain(twigs);
        records.home!['pickups'] = { ...(records.home!['pickups'] as object), cavestop: { [twigs.id]: '2026-10-01' } };
        await pickups.refresh();
        expect((records.home!['pickups'] as Record<string, unknown>)['forest']).toEqual({ [twigs.id]: day });
        expect(pickups.available()).not.toContain(twigs);
    });
});
