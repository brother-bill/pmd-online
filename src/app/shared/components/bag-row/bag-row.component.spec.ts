import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../core/services/asset.service';
import { tmItemId } from '../../config/item-registry';
import { BAG_ROW_ART_PX } from '../../config/list-rows.config';
import { TypeIconSheetService } from '../type-icon/type-icon-sheet.service';
import { BagRowComponent } from './bag-row.component';

/** The row in a host button, as the bag lists draw it: a quick-slot chip projected in. */
@Component({
    standalone: true,
    imports: [BagRowComponent],
    template: `
        <button type="button" [attr.aria-disabled]="sticky() ? 'true' : null">
            <app-bag-row [itemId]="itemId()" [name]="name()" [count]="count()" [sticky]="sticky()" [townUse]="townUse()" [artPx]="artPx()">
                <span class="host-mark">Slot 2</span>
            </app-bag-row>
        </button>
    `,
})
class HostComponent {
    readonly itemId = signal('oran_berry');
    readonly name = signal('Oran Berry');
    readonly count = signal(3);
    readonly sticky = signal(false);
    readonly townUse = signal(false);
    readonly artPx = signal<number | null>(null);
}

const WORDS: Record<string, string> = {
    'story.bag.sticky.marker': 'Stuck',
    'story.bag.row.town': 'Usable',
};

describe('BagRowComponent (doc 85 §4)', () => {
    function render(set: (host: HostComponent) => void = () => undefined) {
        TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => WORDS[key] ?? key } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
                { provide: TypeIconSheetService, useValue: { ready: () => false, url: '' } },
            ],
        });
        const fixture = TestBed.createComponent(HostComponent);
        set(fixture.componentInstance);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const row = root.querySelector<HTMLElement>('app-bag-row')!;
        const parts = () => [...row.children].map(child => child.classList[0] ?? child.tagName.toLowerCase());
        return { fixture, root, row, parts };
    }

    it('draws, left to right: the sprite, the name, the host’s marks, the count', () => {
        const { row, parts } = render();
        expect(parts()).toEqual(['art', 'name', 'marks', 'count']);
        expect(row.querySelector('.art app-item-icon')).not.toBeNull();
        expect(row.querySelector('.art')!.getAttribute('aria-hidden')).toBe('true');
        expect(row.querySelector('.name')!.textContent!.trim()).toBe('Oran Berry');
        // Item names stay registry English until #5348.
        expect(row.querySelector('.name')!.getAttribute('lang')).toBe('en');
        expect(row.querySelector('.count')!.textContent!.trim()).toBe('×3');
        expect(row.querySelector('.marks .host-mark')!.textContent).toBe('Slot 2');
    });

    it('sizes the sprite to the text by default (the town Bag), with no inline size', () => {
        const { row } = render();
        expect(row.style.getPropertyValue('--bag-row-art')).toBe('');
        expect(row.dataset['item']).toBe('oran_berry');
    });

    it('sizes the sprite to a host’s fixed px: the dungeon bag’s 16 (owner question Q2)', () => {
        const { row } = render(host => host.artPx.set(BAG_ROW_ART_PX));
        expect(row.style.getPropertyValue('--bag-row-art')).toBe('16px');
    });

    it('marks a Sticky pile with the lock glyph AND its word, inside a row the host leaves aria-disabled', () => {
        const { root, row, parts } = render(host => host.sticky.set(true));
        expect(parts()).toEqual(['art', 'name', 'mark', 'marks', 'count']);
        const mark = row.querySelector<HTMLElement>('.mark.sticky')!;
        expect(mark.querySelector('app-bag-mark-icon')!.getAttribute('data-mark')).toBe('sticky');
        expect(mark.querySelector('app-bag-mark-icon')!.getAttribute('aria-hidden')).toBe('true');
        expect(mark.textContent!.trim()).toBe('Stuck');
        // The emoji it replaces is gone.
        expect(row.textContent).not.toContain('🔒');
        expect(root.querySelector('button')!.getAttribute('aria-disabled')).toBe('true');
    });

    it('shows the town Use marker only where the host says town can use the item', () => {
        const plain = render();
        expect(plain.row.querySelector('.mark.town')).toBeNull();
        TestBed.resetTestingModule();
        const town = render(host => {
            host.itemId.set('grass_gummi');
            host.name.set('Grass Gummi');
            host.townUse.set(true);
        });
        const mark = town.row.querySelector<HTMLElement>('.mark.town')!;
        expect(mark.querySelector('app-bag-mark-icon')!.getAttribute('data-mark')).toBe('town');
        expect(mark.textContent!.trim()).toBe('Usable');
    });

    it('carries a TM’s move type badge after its name', () => {
        const { row, parts } = render(host => {
            host.itemId.set(tmItemId('Flamethrower'));
            host.name.set('TM Flamethrower');
            host.count.set(1);
        });
        expect(parts()).toEqual(['art', 'name', 'type-icon', 'marks', 'count']);
        const badge = row.querySelector<HTMLElement>('app-type-icon')!;
        expect(badge.dataset['type']).toBe('Fire');
        expect(badge.getAttribute('aria-hidden')).toBe('true');
    });

    it('carries no type badge on an item that is not a TM', () => {
        const { row } = render();
        expect(row.querySelector('app-type-icon')).toBeNull();
    });
});
