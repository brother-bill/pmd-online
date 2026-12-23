import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WARE_SHOWROOMS } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it, vi } from 'vitest';

import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { CatalogPiece } from '../view-3d/rooms/pack-room-decor';
import { ROLLED_ROOMS } from '../view-3d/rooms/pack-room-wares';
import { WaresTodayService } from './wares-today.service';

/** A chair of every room there is. */
const CATALOG: readonly Pick<CatalogPiece, 'file'>[] = ROLLED_ROOMS;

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
        expect(today.daysUntil({ file: 1001 })).toBeNull();
        expect(today.whyNot(sold[0])).toBeNull();
        expect(today.whyNot(CATALOG.find(piece => !sold.includes(piece))!)).toMatch(/whyNot\.(tomorrow|later)/);
        // 02:00 New York is 07:00 UTC in winter.
        expect(today.secondsLeft()).toBe(30);
        gameDay.set('2026-12-22');
        expect(CATALOG.filter(piece => today.isOnSaleToday(piece))).not.toEqual(sold);
    });
});
