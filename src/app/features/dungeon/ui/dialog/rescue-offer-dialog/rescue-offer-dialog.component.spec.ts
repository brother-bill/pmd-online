import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { enText } from '../../../../../../testing/en-pack';
import { esInstant } from '../../../../../../testing/es-pack';
import {
    RescueOfferDialogComponent,
    type RescueOfferData,
    type RescueOfferResult,
} from './rescue-offer-dialog.component';

function lookup(key: string, params?: Record<string, unknown>): string {
    return enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`));
}

/** "Offer a thank-you?", opened through the real DialogService against the real en.json. */
describe('RescueOfferDialogComponent', () => {
    let service: DialogService;
    let closed: RescueOfferResult | undefined | 'pending';
    const tick = () => TestBed.inject(ApplicationRef).tick();
    const pane = () => document.querySelector<HTMLElement>('cdk-dialog-container')!;
    const cards = () => [...pane().querySelectorAll<HTMLButtonElement>('button.card')];

    function open(data: RescueOfferData): void {
        closed = 'pending';
        const ref = service.open<RescueOfferDialogComponent, RescueOfferData, RescueOfferResult>(RescueOfferDialogComponent, {
            data,
            disableClose: true,
        });
        ref.closed.subscribe(value => { closed = value; });
        tick();
    }

    function setUp(instant: typeof lookup): void {
        TestBed.configureTestingModule({ providers: [{ provide: TranslationService, useValue: { instant } }] });
        service = TestBed.inject(DialogService);
    }

    beforeEach(() => setUp(lookup));

    afterEach(() => {
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    const options: RescueOfferData['options'] = [
        { itemId: 'oran_berry', from: 'bag', count: 3 },
        { itemId: 'oran_berry', from: 'storage', count: 5 },
    ];

    it('lists "No item" first, then each pile by where it is', () => {
        open({ options });
        expect(pane().textContent).toContain(lookup('story.rescue.offer.intro'));
        expect(cards().map(card => card.getAttribute('aria-label'))).toEqual([
            `${lookup('story.rescue.offer.none')}, ${lookup('story.rescue.offer.none-detail')}`,
            `Oran Berry, ${lookup('story.rescue.offer.from-bag', { count: 3 })}`,
            `Oran Berry, ${lookup('story.rescue.offer.from-storage', { count: 5 })}`,
        ]);
    });

    it('says why nothing can be offered while the account is restricted, and posts without an offer', () => {
        open({ options: [], restricted: true });
        expect(pane().textContent).toContain(lookup('story.rescue.offer.restricted'));
        expect(pane().textContent).not.toContain(lookup('story.rescue.offer.intro'));
        expect(cards()).toHaveLength(1);
        cards()[0].click();
        expect(closed).toBeNull();
    });

    it('answers with the pile picked', () => {
        open({ options });
        cards()[2].click();
        expect(closed).toEqual({ itemId: 'oran_berry', from: 'storage' });
    });

    it('answers null for "No item"', () => {
        open({ options });
        cards()[0].click();
        expect(closed).toBeNull();
    });

    it('draws one decorative icon per item, and none for "No item"', () => {
        open({ options });
        const icons = cards().map(card => [...card.querySelectorAll('app-item-icon img')]);
        expect(icons.map(found => found.length)).toEqual([0, 1, 1]);
        expect(icons.flat().every(img => img.getAttribute('alt') === '')).toBe(true);
        // The slot is there on every row, so the names line up.
        expect(cards().every(card => card.querySelector('.card-art') !== null)).toBe(true);
    });

    it('names the items in Spanish, shown and announced, and still answers with the id', () => {
        TestBed.resetTestingModule();
        setUp(esInstant);
        open({ options });
        const name = esInstant('item_names.id.oran_berry');
        expect(name).not.toBe('Oran Berry');
        expect(cards()[1].querySelector('.card-name')?.textContent).toBe(name);
        expect(cards()[1].getAttribute('aria-label')).toBe(`${name}, ${esInstant('story.rescue.offer.from-bag', { count: 3 })}`);
        cards()[1].click();
        expect(closed).toEqual({ itemId: 'oran_berry', from: 'bag' });
    });

    it('prints the id of an item it does not know, with no picture', () => {
        open({ options: [{ itemId: 'not_an_item', from: 'bag', count: 1 }] });
        expect(cards()[1].querySelector('.card-name')?.textContent).toBe('not_an_item');
        expect(cards()[1].querySelector('app-item-icon')).toBeNull();
    });
});
