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

@Component({
    standalone: true,
    imports: [ItemIconComponent],
    template: `
        <app-item-icon standIn class="first" [itemId]="itemId()"><span class="glyph">?</span></app-item-icon>
        <app-item-icon standIn class="second" [itemId]="itemId()" />
    `,
})
class StandInHostComponent {
    readonly itemId = signal('oran_berry');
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

    describe('with a stand-in', () => {
        async function pair(itemId: string) {
            TestBed.configureTestingModule({
                providers: [{ provide: AssetService, useValue: { getAssetUrl: (path: string) => path } }],
            });
            const fixture = TestBed.createComponent(StandInHostComponent);
            fixture.componentInstance.itemId.set(itemId);
            await fixture.whenStable();
            const icon = (name: string) => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(`.${name}`)!;
            return { fixture, first: icon('first'), second: icon('second') };
        }

        it('draws the picture alone, in the box its host gave it', async () => {
            const { first } = await pair('oran_berry');
            expect(first.querySelector('img')).not.toBeNull();
            expect(first.querySelector('.glyph')).toBeNull();
            expect(first.style.display).toBe('');
        });

        it('draws the stand-in, with no box of its own, once the picture fails: on every icon of that item', async () => {
            const { fixture, first, second } = await pair('oran_berry');
            first.querySelector('img')!.dispatchEvent(new Event('error'));
            await fixture.whenStable();
            expect(first.querySelector('.glyph')!.textContent).toBe('?');
            for (const icon of [first, second]) {
                expect(icon.querySelector('img')).toBeNull();
                expect(icon.style.display).toBe('contents');
            }
            expect(second.textContent).toBe('');
        });

        it('draws it for an id with no picture to ask for, and the picture again for the next item', async () => {
            const { fixture, first } = await pair('no_such_item');
            expect(first.querySelector('.glyph')).not.toBeNull();
            fixture.componentInstance.itemId.set('oran_berry');
            await fixture.whenStable();
            expect(first.querySelector('.glyph')).toBeNull();
            expect(first.querySelector('img')).not.toBeNull();
        });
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
