import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it, vi } from 'vitest';

import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { CatalogPiece } from '../view-3d/rooms/pack-room-decor';
import { WaresTodayService } from './wares-today.service';

const CATALOG: readonly CatalogPiece[] = Array.from({ length: 600 }, (_, i) => ({
    name: `R${i % 30}_Chair_${i}`, file: i % 30, label: 'Chair', kind: 'chair', size: [1, 1, 1], picture: `R${i % 30}_Chair_${i}`, repeat: false,
}));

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
        expect(CATALOG.some(piece => today.isOnSaleToday(piece))).toBe(false);
        today.stock(CATALOG);
        expect(clock.ensureSynced).toHaveBeenCalledOnce();
        const sold = CATALOG.filter(piece => today.isOnSaleToday(piece));
        expect(sold.length).toBeGreaterThan(0);
        expect(sold.length).toBeLessThan(CATALOG.length / 5);
        expect(CATALOG.filter(({ file }) => file === today.featured()).every(piece => sold.includes(piece))).toBe(true);
        expect(today.whyNot(sold[0])).toBe('packRooms.wares.whyNot.preview');
        expect(today.whyNot(CATALOG.find(piece => !sold.includes(piece))!)).toMatch(/whyNot\.(tomorrow|later)/);
        // 02:00 New York is 07:00 UTC in winter.
        expect(today.secondsLeft()).toBe(30);
        gameDay.set('2026-12-22');
        expect(CATALOG.filter(piece => today.isOnSaleToday(piece))).not.toEqual(sold);
    });
});
