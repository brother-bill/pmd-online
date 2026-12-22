import { DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { esInstant } from '../../../../../testing/es-pack';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { MILESTONES } from '../../config/restaurant-quests.config';
import { dailyQuests } from '../../lib/economy/restaurant-quests';
import { emptyRestaurantRecord } from '../../lib/economy/restaurant-records';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { SpindaShopComponent } from './spinda-shop.component';

/** Spinda's board: item rewards named in the player's language, each with its picture. */

/** A day whose board holds both the Apple quest and one that pays Poké. */
const DAY = Array.from({ length: 28 }, (_, i) => `2026-02-${String(i + 1).padStart(2, '0')}`).find(day => {
    const quests = dailyQuests(day);
    return quests.some(q => q.id === 'chop_40') && quests.some(q => q.reward.kind === 'poke');
})!;

function open() {
    TestBed.configureTestingModule({
        imports: [SpindaShopComponent],
        providers: [
            { provide: TranslationService, useValue: { instant: esInstant } },
            { provide: TranslateService, useValue: { instant: esInstant } },
            { provide: RestaurantRecordsService, useValue: { record: signal(emptyRestaurantRecord()), load: async () => undefined } },
            { provide: SaveService, useValue: { getProfile: async () => null } },
            { provide: ServerClock, useValue: { gameDay: () => DAY } },
            { provide: DialogRef, useValue: { close: vi.fn() } },
        ],
    });
    const fixture = TestBed.createComponent(SpindaShopComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, notes: () => [...el.querySelectorAll('.row .note')] };
}

describe('SpindaShopComponent item rewards', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('a quest that pays an item names it in Spanish beside its picture; one that pays Poké has none', () => {
        const { notes } = open();
        const apple = notes().find(note => note.textContent?.includes('Manzana ×3'));
        expect(apple?.querySelectorAll('app-item-icon')).toHaveLength(1);
        const poke = notes().find(note => note.textContent?.includes('Poké'));
        expect(poke).toBeDefined();
        expect(poke?.querySelector('app-item-icon')).toBeNull();
    });

    it('a milestone draws one picture per piece it gives', () => {
        const { fixture, el, notes } = open();
        el.querySelectorAll<HTMLElement>('[role="tab"]')[1].click();
        fixture.detectChanges();
        expect(notes().map(note => note.querySelectorAll('app-item-icon').length)).toEqual(MILESTONES.map(m => m.furniture.length));
    });
});
