import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { enText } from '../../../../../../testing/en-pack';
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

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [{ provide: TranslationService, useValue: { instant: lookup } }] });
        service = TestBed.inject(DialogService);
    });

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
});
