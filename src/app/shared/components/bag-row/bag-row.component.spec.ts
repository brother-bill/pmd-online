import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, signal, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { enInstant } from '../../../../testing/en-pack';
import { switchablePack } from '../../../../testing/switchable-pack';
import { AssetService } from '../../../core/services/asset.service';
import { getItemDef, tmItemId } from '../../config/item-registry';
import { BAG_ROW_ART_PX } from '../../config/list-rows.config';
import { APP_ROOT } from '../../../../testing/ui-font-metrics';
import { TypeIconSheetService } from '../type-icon/type-icon-sheet.service';
import { PortraitLoaderService } from '../../lib/portraits/portrait-loader.service';
import { portraitOf } from '../../lib/portraits/species-portrait';
import type { BagHolder } from './bag-holder.component';
import { BagRowComponent } from './bag-row.component';

/** The row in a host button, as the bag lists draw it: a quick-slot chip projected in. */
@Component({
    standalone: true,
    imports: [BagRowComponent],
    template: `
        <button type="button" [attr.aria-disabled]="sticky() ? 'true' : null">
            <app-bag-row [itemId]="itemId()" [name]="name()" [count]="count()" [sticky]="sticky()" [townUse]="townUse()" [artPx]="artPx()" [holder]="holder()" [inBag]="inBag()">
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
    readonly holder = signal<BagHolder | null>(null);
    readonly inBag = signal<number | null>(null);
}

const WORDS: Record<string, string> = {
    'story.bag.sticky.marker': 'Stuck',
    'story.bag.row.town': 'Usable',
    'story.bag.exclusive.marker': 'Works from bag',
};

describe('BagRowComponent (doc 85 §4)', () => {
    function render(set: (host: HostComponent) => void = () => undefined, extra: Provider[] = []) {
        TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => WORDS[key] ?? key } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
                { provide: TypeIconSheetService, useValue: { ready: () => false, url: '' } },
                ...extra,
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

    describe('with bag limits on (doc 104 §8)', () => {
        useBagLimits(true);
        const pack: Provider[] = [{ provide: TranslationService, useValue: { instant: enInstant } }];
        const limitOf = (inBag: number | null, itemId = 'oran_berry') =>
            render(host => { host.itemId.set(itemId); host.inBag.set(inBag); }, pack).row.querySelector('.limit');

        it('says the limit with the name', () => {
            const { parts } = render(host => { host.inBag.set(3); host.townUse.set(true); }, pack);
            expect(parts()).toEqual(['art', 'named', 'mark', 'marks', 'count']);
            TestBed.resetTestingModule();
            expect(limitOf(20)?.textContent).toBe('20 at most');
        });

        it('a pile over it says so in words, not color alone', () => {
            const over = limitOf(21)!;
            expect(over.textContent).toBe('Over the limit of 20');
            expect(over.classList).toContain('over');
        });

        it('says nothing on a row that is not a pile in the bag, or of an item with no limit', () => {
            expect(limitOf(null)).toBeNull();
            TestBed.resetTestingModule();
            expect(limitOf(3, 'power_band')).toBeNull();
        });
    });

    it('draws, left to right: the sprite, the name, the host’s marks, the count', () => {
        const { row, parts } = render();
        expect(parts()).toEqual(['art', 'name', 'marks', 'count']);
        expect(row.querySelector('.art app-item-icon')).not.toBeNull();
        expect(row.querySelector('.art')!.getAttribute('aria-hidden')).toBe('true');
        expect(row.querySelector('.name')!.textContent!.trim()).toBe('Oran Berry');
        // English on an English page: the page's own language, so no `lang`.
        expect(row.querySelector('.name')!.hasAttribute('lang')).toBe(false);
        expect(row.querySelector('.count')!.textContent!.trim()).toBe('×3');
        expect(row.querySelector('.marks .host-mark')!.textContent).toBe('Slot 2');
    });

    it('says its name is English only where it is, and follows a language switch (WCAG 3.1.2)', () => {
        const pack = switchablePack('es');
        const { fixture, row } = render(host => {
            host.name.set('Baya Aranja');
            host.sticky.set(true);
        }, pack.providers);
        const name = row.querySelector('.name')!;
        const sticky = () => row.querySelector('.mark.sticky')!.textContent!.trim();
        expect(name.textContent!.trim()).toBe('Baya Aranja');
        expect(name.hasAttribute('lang')).toBe(false);
        expect(sticky()).toBe(pack.instant('story.bag.sticky.marker'));

        // Japanese has no item names: the English one, said as English.
        const spanish = sticky();
        pack.language.set('ja');
        fixture.detectChanges();
        expect(name.getAttribute('lang')).toBe('en');
        expect(sticky()).toBe(pack.instant('story.bag.sticky.marker'));
        expect(sticky()).not.toBe(spanish);

        // An exclusive item has a Spanish name like any other (doc 88 §2.6).
        pack.language.set('es');
        fixture.componentInstance.itemId.set('grass_silk');
        fixture.detectChanges();
        expect(name.hasAttribute('lang')).toBe(false);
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

    it('marks an exclusive item (doc 88 §6) with its glyph AND its word, the glyph hidden', () => {
        const { row, parts } = render(host => {
            host.itemId.set('grass_silk');
            host.name.set('Grass Silk');
            host.count.set(1);
        });
        expect(parts()).toEqual(['art', 'name', 'mark', 'marks', 'count']);
        const mark = row.querySelector<HTMLElement>('.mark.exclusive')!;
        const glyph = mark.querySelector<HTMLElement>('.glyph')!;
        expect(glyph.textContent).toBe('🎒');
        expect(glyph.getAttribute('aria-hidden')).toBe('true');
        expect(mark.textContent!.replace('🎒', '').trim()).toBe('Works from bag');
    });

    it('stands every "Works from bag" and "Usable" in one column of one width, on one edge (owner 2026-12-22)', () => {
        const mark = (itemId: string, townUse: boolean) => {
            TestBed.resetTestingModule();
            const { row } = render(host => {
                host.itemId.set(itemId);
                host.townUse.set(townUse);
            });
            return row.querySelector<HTMLElement>('.mark.column')!;
        };
        // Each is as wide as the widest word, which it carries hidden.
        const exclusive = mark('grass_silk', false);
        const town = mark('grass_gummi', true);
        expect(exclusive.dataset['column']).toContain('Works from bag');
        expect(town.dataset['column']).toBe(exclusive.dataset['column']);
        const styles = readFileSync(join(APP_ROOT, 'src/app/shared/components/bag-row/bag-row.component.ts'), 'utf8');
        expect(styles).toMatch(/\.mark\.column\s*\{[^}]*margin-left:\s*auto/);
        // What follows it is one width too: the host's marks close up, the count has the host's floor.
        expect(styles).toMatch(/\.mark\.column ~ \.marks\s*\{[^}]*flex-grow:\s*0/);
        expect(styles).toMatch(/\n\s*\.count\s*\{[^}]*min-width:\s*var\(--bag-row-count-min, 0\)/);
        expect(styles).toMatch(/:host\s*\{[^}]*align-items:\s*center/);
    });

    it('carries no exclusive marker on an item that is not exclusive', () => {
        const { row } = render();
        expect(row.querySelector('.mark.exclusive')).toBeNull();
    });

    it('keeps the quick slot chip and the other host marks after the markers, before the count', () => {
        const { row, parts } = render(host => {
            host.itemId.set('grass_silk');
            host.sticky.set(true);
        });
        // Sticky, then works from the bag, then what the host projects.
        expect(parts()).toEqual(['art', 'name', 'mark', 'mark', 'marks', 'count']);
        expect([...row.querySelectorAll('.mark')].map(mark => mark.classList[1])).toEqual(['sticky', 'exclusive']);
        expect(row.querySelector('.marks .host-mark')!.textContent).toBe('Slot 2');
    });

    it('draws the item’s own sprite, hidden, in the art box', () => {
        const { row } = render();
        expect(row.querySelector('.art img')?.getAttribute('src')).toBe(`https://cdn.test/item/${getItemDef('oran_berry')!.texture}.png`);
        expect(row.querySelector('.art img')?.getAttribute('alt')).toBe('');
    });

    it('keeps an empty box for an id with no art, so every row is one height', () => {
        const { row } = render(host => host.itemId.set('no_such_item'));
        expect(row.querySelector('.art')).not.toBeNull();
        expect(row.querySelector('.art app-item-icon')).toBeNull();
    });

    it('keeps the box and drops the sprite when every link fails, and tries again for the next id', () => {
        const { fixture, row } = render();
        row.querySelector('.art img')!.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(row.querySelector('.art')).not.toBeNull();
        expect(row.querySelector('.art app-item-icon')).toBeNull();

        fixture.componentInstance.itemId.set('pecha_berry');
        fixture.detectChanges();
        expect(row.querySelector('.art img')?.getAttribute('src')).toBe(`https://cdn.test/item/${getItemDef('pecha_berry')!.texture}.png`);
    });

    describe('an item a team member holds (owner 2026-12-24)', () => {
        const holder = (name: string, shiny = false): BagHolder => ({ name, portrait: portraitOf({ species: 'Charmander', shiny }) });
        const portraits = () => ({
            getManifest: vi.fn(async () => null),
            preloadTraits: vi.fn(async () => undefined),
            buildImageUrl: () => '',
        });

        it('says who holds it, in words beside the face, where the count would be', () => {
            const instant = (key: string, params?: Record<string, unknown>) =>
                key === 'story.bag.row.held_by' ? `Held by ${String(params?.['name'])}` : (WORDS[key] ?? key);
            const { row } = render(host => host.holder.set(holder('Ember')), [
                { provide: TranslationService, useValue: { instant } },
                { provide: PortraitLoaderService, useValue: portraits() },
            ]);
            expect(row.querySelector('app-bag-holder .words')!.textContent).toBe('Held by Ember');
            expect(row.querySelector('app-bag-holder .face')!.getAttribute('aria-hidden')).toBe('true');
            expect(row.querySelector('.count')).toBeNull();
        });

        it('asks for the face again only when it is another face', async () => {
            const loader = portraits();
            const { fixture } = render(host => host.holder.set(holder('Ember')), [
                { provide: PortraitLoaderService, useValue: loader },
            ]);
            await vi.waitFor(() => expect(loader.getManifest).toHaveBeenCalledTimes(1));
            fixture.componentInstance.holder.set(holder('Ember'));
            fixture.detectChanges();
            await fixture.whenStable();
            expect(loader.getManifest).toHaveBeenCalledTimes(1);
            fixture.componentInstance.holder.set(holder('Ember', true));
            fixture.detectChanges();
            await vi.waitFor(() => expect(loader.getManifest).toHaveBeenCalledTimes(2));
        });
    });
});
