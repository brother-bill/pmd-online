import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AssetService } from '../../../core/services/asset.service';
import { getItemDef } from '../../config/item-registry';
import { ItemIconComponent } from './item-icon.component';

@Component({
    standalone: true,
    imports: [ItemIconComponent],
    template: `<app-item-icon [itemId]="itemId()" (failed)="failures.set(failures() + 1)" />`,
})
class HostComponent {
    readonly itemId = signal('bookshelf');
    readonly failures = signal(0);
}

describe('ItemIconComponent', () => {
    async function render(itemId: string) {
        await TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [
                {
                    provide: AssetService,
                    useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
                },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.itemId.set(itemId);
        fixture.detectChanges();
        await fixture.whenStable();
        const root = fixture.nativeElement as HTMLElement;
        const img = () => root.querySelector('img');
        const fail = async () => {
            img()!.dispatchEvent(new Event('error'));
            fixture.detectChanges();
            await fixture.whenStable();
        };
        return { fixture, root, img, fail };
    }

    it("draws a furniture piece's own art, falls back to its item sprite, then gives up", async () => {
        const { fixture, img, fail } = await render('bookshelf');
        expect(img()!.getAttribute('src')).toBe('https://cdn.test/objects/Bookshelf_Small_Front.None.png');
        expect(img()!.classList.contains('still')).toBe(true);

        await fail();
        const texture = getItemDef('bookshelf')!.texture;
        expect(img()!.getAttribute('src')).toBe(`https://cdn.test/item/${texture}.png`);
        expect(fixture.componentInstance.failures()).toBe(0);

        // Never a broken-image mark: the host draws its own stand-in.
        await fail();
        expect(img()).toBeNull();
        expect(fixture.componentInstance.failures()).toBe(1);
    });

    it('windows an animated strip so only its first frame shows', async () => {
        const { root, img } = await render('flowers_town_1');
        expect(img()!.getAttribute('src')).toBe('https://cdn.test/objects/Flowers_Town_1.Flip.png');
        expect(img()!.classList.contains('strip')).toBe(true);
        expect(root.querySelector('.frame > img.strip')).not.toBeNull();
    });

    it('starts a new item from the top of its own chain', async () => {
        const { fixture, img, fail } = await render('bookshelf');
        await fail();
        expect(img()!.getAttribute('src')).toContain('item/');

        fixture.componentInstance.itemId.set('lantern_paper');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(img()!.getAttribute('src')).toBe('https://cdn.test/objects/Lantern_Paper.None.png');
    });
});
