import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../../testing/en-pack';
import { esInstant } from '../../../../../../testing/es-pack';
import { DojoResultsDialogComponent, type DojoResultsData } from './dojo-results-dialog.component';

/** The bout's results, against the real packs: the prize by name and picture, and the outcome. */

function render(over: Partial<DojoResultsData> = {}, instant: typeof enInstant = enInstant): HTMLElement {
    const data: DojoResultsData = {
        boutId: 'bout-1',
        belt: 'white',
        ruleset: 'standard',
        won: true,
        ticketsEarned: 0,
        ticketsCapped: 0,
        beltEarned: null,
        firstClear: false,
        ...over,
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DojoResultsDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close: () => undefined } },
            { provide: TranslationService, useValue: { instant } },
        ],
    });
    const fixture = TestBed.createComponent(DojoResultsDialogComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

const lines = (host: HTMLElement) =>
    [...host.querySelectorAll('.lines li')].map(li => li.textContent?.replace(/\s+/g, ' ').trim() ?? '');

describe('DojoResultsDialogComponent', () => {
    const prize: Partial<DojoResultsData> = { firstClear: true, firstClearItem: { itemId: 'oran_berry', qty: 2 } };

    it('names the first-clear prize, with one decorative icon beside it', () => {
        const host = render(prize);
        expect(lines(host)[0]).toBe('🎁 First-clear prize: Oran Berry ×2');
        const icons = [...host.querySelectorAll('app-item-icon img')];
        expect(icons).toHaveLength(1);
        expect(icons[0].getAttribute('alt')).toBe('');
    });

    it('names the prize in Spanish', () => {
        const name = esInstant('item_names.id.oran_berry');
        expect(name).not.toBe('Oran Berry');
        expect(lines(render(prize, esInstant))[0]).toBe(`🎁 Premio de primera victoria: ${name} ×2`);
    });

    it('prints the id of a prize it does not know, with no picture', () => {
        const host = render({ firstClearItem: { itemId: 'not_an_item', qty: 1 } });
        expect(lines(host)[0]).toBe('🎁 First-clear prize: not_an_item ×1');
        expect(host.querySelector('app-item-icon')).toBeNull();
    });

    it('draws no item when the bout paid none, and announces the outcome', () => {
        const host = render({ won: false });
        expect(host.querySelector('app-item-icon')).toBeNull();
        expect(lines(host)).toEqual([enInstant('story.dojo.results.no-writes')]);
        expect(host.querySelector('[role="status"]')?.textContent).toBe(enInstant('story.dojo.results.lost-body'));
    });
});
