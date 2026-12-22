import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ReceivedGoods } from '../../../shared/lib/records/received-goods';
import { ServerClock } from '../clock/server-clock.service';
import { SaveService } from '../save/save.service';
import type { PmdTownRecords } from '../database/database.service';
import { PartyGoodsService } from './party-goods.service';

/** The day's room for goods from other players, over the real town records facade. */

const { itemsPerDay } = BALANCE.partyGoods;
const some = (count: number): ReceivedGoods[] => [{ how: 'floor', item: 'oran_berry', count, from: 'Ann' }];

describe('PartyGoodsService', () => {
    let records: PmdTownRecords;
    let now: Date;
    const gameDay = signal('2026-12-22');
    /** Holds every write until released, as a slow IndexedDB does. */
    let gate: Promise<void>;

    function setup(): PartyGoodsService {
        records = { id: 'main', daily: { digDay: '2026-12-22' } } as unknown as PmdTownRecords;
        now = new Date('2026-12-22T17:00:00Z');
        gate = Promise.resolve();
        TestBed.configureTestingModule({
            providers: [
                { provide: ServerClock, useValue: { now: () => now, gameDay } },
                {
                    provide: SaveService,
                    useValue: {
                        getTownRecords: async () => records,
                        mutateTownRecords: async (mutate: (r: PmdTownRecords) => { patch: Partial<PmdTownRecords>; result: unknown }) => {
                            await gate;
                            const { patch, result } = mutate(records);
                            records = { ...records, ...patch };
                            return result;
                        },
                    },
                },
            ],
        });
        return TestBed.inject(PartyGoodsService);
    }

    it('records into townRecords.daily beside what is already there, so no new field needs a schema bump', async () => {
        const goods = setup();
        await goods.record(some(3));
        expect(records.daily).toEqual({
            digDay: '2026-12-22',
            received: {
                day: '2026-12-22',
                count: 3,
                list: [{ how: 'floor', item: 'oran_berry', count: 3, from: 'Ann', at: now.toISOString() }],
            },
        });
        expect(goods.room()).toBe(itemsPerDay - 3);
    });

    it('shrinks the room at once, before the write lands, and counts it once when it does', async () => {
        const goods = setup();
        let release = (): void => undefined;
        gate = new Promise(resolve => { release = resolve; });
        const written = goods.record(some(5));
        expect(goods.room()).toBe(itemsPerDay - 5);
        release();
        await written;
        expect(goods.room()).toBe(itemsPerDay - 5);
    });

    it('reads what the save already holds, and opens again at the rollover', async () => {
        const goods = setup();
        await goods.record(some(itemsPerDay));
        TestBed.resetTestingModule();
        const kept = records;
        const reloaded = setup();
        records = kept;
        expect(await reloaded.refresh()).toBe(0);
        now = new Date('2026-12-23T17:00:00Z');
        gameDay.set('2026-12-23');
        expect(reloaded.room()).toBe(itemsPerDay);
    });
});
