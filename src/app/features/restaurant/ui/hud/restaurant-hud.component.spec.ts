import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { initKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { RestaurantHudComponent } from './restaurant-hud.component';
import { RestaurantHudStore } from './restaurant-hud.store';

/** The order rail on a computer: every open order is there, whole or as one line (`wholeSlips`). */
describe('RestaurantHudComponent: the order rail', () => {
    afterEach(() => TestBed.resetTestingModule());

    function rail(orders: number, patience = 90): HTMLElement[] {
        const s = initKitchen({ seed: 1, blueprintId: 'diner', menu: ['oran_stew'], chefs: [{ peer: 'me', species: '0004' }] });
        s.phase = 'service';
        const ids = Array.from({ length: orders }, (_, i) => i + 1);
        s.customers = ids.map(id => ({ id, table: id, phase: 'waiting', patience, patienceMax: 100 }) as KitchenState['customers'][number]);
        s.orders = ids.map(id => ({ id, group: id, table: id, dish: 'oran_stew', placed: 0, served: false, pay: 0, tip: 0 }));
        TestBed.configureTestingModule({
            imports: [RestaurantHudComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string, p?: { table?: number }) => (p?.table ? `${key} ${p.table}` : key) } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
                { provide: RestaurantRecordsService, useValue: { cafeName: signal<string | null>(null) } },
            ],
        });
        TestBed.inject(RestaurantHudStore).publish({ state: s, self: 0, tables: ids, names: {}, host: 0, pausable: true });
        const fixture = TestBed.createComponent(RestaurantHudComponent);
        fixture.detectChanges();
        return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.rail > .ticket')];
    }

    it('keeps all five of five, the oldest whole and the rest one line with table, dish and seconds', () => {
        const slips = rail(5);
        expect(slips.map(slip => slip.classList.contains('short'))).toEqual([false, true, true, true, true]);
        slips.forEach((slip, i) => {
            expect(slip.querySelector('.table')?.textContent).toContain(String(i + 1));
            expect(slip.querySelector('.dish-icon')).not.toBeNull();
            expect(slip.querySelector('.secs')?.textContent).toMatch(/\d+s/);
            expect(slip.querySelector('.fill')).not.toBeNull();
            expect(slip.getAttribute('aria-label')).toContain('ticketLabel');
        });
        expect(slips[0].querySelector('.chain')).not.toBeNull();
        expect(slips[1].querySelector('.chain')).toBeNull();
    });

    it('says a customer is losing patience on a one-line slip with a face, not only a color', () => {
        expect(rail(5)[4].querySelector('.marks')).toBeNull();
        TestBed.resetTestingModule();
        expect(rail(5, 10)[4].querySelector('.marks img')).not.toBeNull();
    });
});
