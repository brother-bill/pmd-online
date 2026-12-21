import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AssetService } from '../../../core/services/asset.service';
import { getItemDef } from '../../config/item-registry';
import { BagRowComponent } from './bag-row.component';

@Component({
    standalone: true,
    imports: [BagRowComponent],
    template: `
        <button type="button" aria-label="Oran Berry, 3">
            <app-bag-row [itemId]="itemId()" [artPx]="artPx()">
                <span class="item-name">{{ itemId() }}</span>
                <span class="item-count" bagRowEnd>x3</span>
            </app-bag-row>
        </button>
    `,
})
class HostComponent {
    readonly itemId = signal('oran_berry');
    readonly artPx = signal<number | null>(null);
}

describe('BagRowComponent (doc 85 BM-4)', () => {
    async function render(itemId: string) {
        await TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [{ provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } }],
        }).compileComponents();
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.itemId.set(itemId);
        fixture.detectChanges();
        await fixture.whenStable();
        const root = fixture.nativeElement as HTMLElement;
        const settle = async () => {
            fixture.detectChanges();
            await fixture.whenStable();
        };
        return { fixture, root, settle };
    }

    it("draws the item's own sprite in the art box, before the host's words", async () => {
        const { root } = await render('oran_berry');
        const row = root.querySelector('app-bag-row')!;
        const img = row.querySelector('.art img');
        expect(img?.getAttribute('src')).toBe(`https://cdn.test/item/${getItemDef('oran_berry')!.texture}.png`);
        // Art, then the name, then the count at the row's end.
        const order = [...row.children].map(el => el.className.split(' ')[0] || el.tagName.toLowerCase());
        expect(order).toEqual(['art', 'words', 'item-count']);
        expect(row.querySelector('.words > .item-name')?.textContent).toBe('oran_berry');
    });

    it('is decoration: the art is hidden, so the button keeps its own label', async () => {
        const { root } = await render('oran_berry');
        expect(root.querySelector('.art')?.getAttribute('aria-hidden')).toBe('true');
        expect(root.querySelector('.art img')?.getAttribute('alt')).toBe('');
        expect(root.querySelector('button')?.getAttribute('aria-label')).toBe('Oran Berry, 3');
        expect(root.querySelector('app-bag-row [tabindex], app-bag-row button')).toBeNull();
    });

    it("sizes the box to the text by default, and to a host's fixed px when it gives one", async () => {
        const { fixture, root, settle } = await render('oran_berry');
        const row = () => root.querySelector<HTMLElement>('app-bag-row')!;
        // No inline size: the stylesheet's 1em stands (the town Bag)
        expect(row().style.getPropertyValue('--bag-row-art-size')).toBe('');

        fixture.componentInstance.artPx.set(16);
        await settle();
        expect(row().style.getPropertyValue('--bag-row-art-size')).toBe('16px');
    });

    it('keeps an empty box for an id with no art, so every row is one height', async () => {
        const { root } = await render('no_such_item');
        expect(root.querySelector('.art')).not.toBeNull();
        expect(root.querySelector('.art app-item-icon')).toBeNull();
    });

    it('keeps the box and drops the sprite when every link fails, and tries again for the next id', async () => {
        const { fixture, root, settle } = await render('oran_berry');
        root.querySelector('.art img')!.dispatchEvent(new Event('error'));
        await settle();
        expect(root.querySelector('.art')).not.toBeNull();
        expect(root.querySelector('.art app-item-icon')).toBeNull();

        fixture.componentInstance.itemId.set('pecha_berry');
        await settle();
        expect(root.querySelector('.art img')?.getAttribute('src')).toBe(
            `https://cdn.test/item/${getItemDef('pecha_berry')!.texture}.png`,
        );
    });
});
