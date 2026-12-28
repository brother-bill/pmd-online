import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WARE_SHOWROOMS } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it, vi } from 'vitest';

import { convertFurniture, usePacks } from '../../../shared/config/pack-assets';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { CatalogPiece } from '../view-3d/rooms/pack-room-decor';
import { ROLLED_ROOMS } from '../view-3d/rooms/pack-room-wares';
import { WaresTodayService } from './wares-today.service';

/** A chair of every room there is. */
const CATALOG: readonly Pick<CatalogPiece, 'file' | 'picture'>[] = ROLLED_ROOMS.map(({ file }) => ({ file, picture: `R${file}_Chair_1` }));

describe('WaresTodayService', () => {
    it('answers for the server\'s day, and says why a piece cannot be bought', () => {
        const gameDay = signal('2026-12-21');
        const clock = { gameDay, now: () => new Date('2026-12-22T06:59:30Z'), ensureSynced: vi.fn(async () => undefined) };
        TestBed.configureTestingModule({
            providers: [
                { provide: ServerClock, useValue: clock },
                { provide: TranslationService, useValue: { instant: (key: string, params?: object) => key + (params ? JSON.stringify(params) : '') } },
            ],
        });
        const today = TestBed.inject(WaresTodayService);
        today.start();
        expect(clock.ensureSynced).toHaveBeenCalledOnce();
        const sold = CATALOG.filter(piece => today.isOnSaleToday(piece));
        // All of a room or none of it.
        expect(sold.map(({ file }) => file).sort()).toEqual([...today.rooms()].sort());
        expect(sold).toHaveLength(WARE_SHOWROOMS);
        // What only decorates the maps is never sold.
        expect(today.daysUntil({ file: 1001, picture: 'Tree' })).toBeNull();
        expect(today.whyNot(sold[0])).toBeNull();
        expect(today.whyNot(CATALOG.find(piece => !sold.includes(piece))!)).toMatch(/whyNot\.(tomorrow|later)/);
        // 02:00 New York is 07:00 UTC in winter.
        expect(today.secondsLeft()).toBe(30);
        // A prize is for sale on no day, once the prize walls have it.
        const prize = { file: 368, picture: 'R368_Robot_1' };
        expect(today.daysUntil(prize)).not.toBeNull();
        usePacks();
        convertFurniture();
        expect([today.isOnSaleToday(prize), today.daysUntil(prize), today.whyNot(prize)]).toEqual([false, null, 'packRooms.wares.whyNot.yardPrize']);
        // Nor is what is only made, whichever rooms stand in the shop.
        const planet = { file: 461, picture: 'R461_Planet_3' };
        expect([today.isOnSaleToday(planet), today.daysUntil(planet), today.whyNot(planet)]).toEqual([false, null, 'packRooms.wares.whyNot.crafted']);
        expect(today.neverSold('461/R461_Planet_3')).toBe('packRooms.wares.crafted');
        expect(today.neverSold('268/R268_Stool_1')).toBeNull();
        convertFurniture(false);
        usePacks(false);
        expect(today.neverSold('461/R461_Planet_3')).toBeNull();
        gameDay.set('2026-12-22');
        expect(CATALOG.filter(piece => today.isOnSaleToday(piece))).not.toEqual(sold);
    });
});
