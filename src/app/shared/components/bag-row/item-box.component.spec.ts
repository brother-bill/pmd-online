import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../core/services/asset.service';
import { describeItem, tmItemId } from '../../config/item-registry';
import { APP_ROOT } from '../../../../testing/ui-font-metrics';
import { switchablePack } from '../../../../testing/switchable-pack';
import { PortraitLoaderService } from '../../lib/portraits/portrait-loader.service';
import { TypeIconSheetService } from '../type-icon/type-icon-sheet.service';
import { ITEM_BOX_ART_PX, ITEM_BOX_LINES, ItemBoxComponent } from './item-box.component';

const WORDS: Record<string, string> = {
    'story.bag.category.berry': 'Berry',
    'story.bag.category.tm': 'TM',
    'story.bag.category.food': 'Food',
    'story.moveDetails.category.Special': 'Special',
    'story.moveDetails.category.Status': 'Status',
    'story.moveDetails.label.power': 'Power',
    'story.moveDetails.power.none': 'None',
};

interface BoxInputs {
    itemId: string;
    name: string;
    description?: string;
    learners?: string;
    townHint?: string;
    helps?: string;
}

describe('ItemBoxComponent (doc 85 §4)', () => {
    function render(inputs: BoxInputs, extra: Provider[] = []) {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => WORDS[key] ?? key } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
                { provide: TypeIconSheetService, useValue: { ready: () => false, url: '' } },
                { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
                ...extra,
            ],
        });
        const fixture = TestBed.createComponent(ItemBoxComponent);
        fixture.componentRef.setInput('itemId', inputs.itemId);
        fixture.componentRef.setInput('name', inputs.name);
        fixture.componentRef.setInput('description', inputs.description ?? describeItem(inputs.itemId));
        if (inputs.learners !== undefined) fixture.componentRef.setInput('learners', inputs.learners);
        if (inputs.townHint !== undefined) fixture.componentRef.setInput('townHint', inputs.townHint);
        if (inputs.helps !== undefined) fixture.componentRef.setInput('helps', inputs.helps);
        fixture.detectChanges();
        const box = fixture.nativeElement as HTMLElement;
        const text = (selector: string) => box.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
        /** The lines the box spends: one each, and the description's share. */
        const lines = () =>
            box.querySelectorAll('.line').length +
            Number(box.querySelector<HTMLElement>('.desc')!.style.getPropertyValue('--item-box-desc-lines'));
        return { fixture, box, text, lines };
    }

    const TM = tmItemId('Flamethrower');

    it('shows, in order: the sprite, the name, the category word, then what the item does', () => {
        const { box, text } = render({ itemId: 'oran_berry', name: 'Oran Berry' });
        expect([...box.children].map(child => child.classList[0])).toEqual(['art', 'body']);
        expect(box.querySelector('.art app-item-icon')).not.toBeNull();
        expect(box.querySelector('.art')!.getAttribute('aria-hidden')).toBe('true');
        const body = [...box.querySelector('.body')!.children].map(child => child.classList[1] ?? child.classList[0]);
        expect(body).toEqual(['head', 'desc']);
        expect(text('.name')).toBe('Oran Berry');
        expect(text('.category')).toBe('Berry');
        expect(text('.desc')).toBe(describeItem('oran_berry'));
        // The name is in the page's language; the description is always registry English.
        expect(box.querySelector('.name')!.hasAttribute('lang')).toBe(false);
        expect(box.querySelector('.desc')!.getAttribute('lang')).toBe('en');
        // No TM facts, no town cue.
        expect(box.querySelector('.tm')).toBeNull();
        expect(box.querySelector('.town')).toBeNull();
    });

    it('says its name is English only where it is; the description always is (WCAG 3.1.2)', () => {
        const pack = switchablePack('es');
        const { fixture, box, text } = render({ itemId: 'oran_berry', name: 'Baya Aranja' }, pack.providers);
        const lang = (selector: string) => box.querySelector(selector)!.getAttribute('lang');
        expect(text('.name')).toBe('Baya Aranja');
        expect(lang('.name')).toBeNull();
        expect(lang('.desc')).toBe('en');
        expect(text('.category')).toBe(pack.instant('story.bag.category.berry'));

        pack.language.set('ja');
        fixture.detectChanges();
        expect(lang('.name')).toBe('en');
        expect(lang('.desc')).toBe('en');
        expect(text('.category')).toBe(pack.instant('story.bag.category.berry'));
    });

    it('draws its sprite at ITEM_BOX_ART_PX (48 design px)', () => {
        const { box } = render({ itemId: 'oran_berry', name: 'Oran Berry' });
        expect(ITEM_BOX_ART_PX).toBe(48);
        expect(box.style.getPropertyValue('--item-box-art')).toBe('48px');
    });

    it('shows a TM’s move: its type chip, category and power, then who can learn it', () => {
        const { box, text } = render({ itemId: TM, name: 'TM Flamethrower', learners: 'Can learn it: Charmander.' });
        expect(box.querySelector('.tm app-type-chip')!.textContent!.trim()).toBe('Fire');
        expect(text('.tm-category')).toBe('Special');
        expect(text('.tm-power')).toBe('Power 90');
        expect(text('.learners')).toBe('Can learn it: Charmander.');
        expect(text('.category')).toBe('TM');
    });

    it('says a Status TM has no power', () => {
        const { text } = render({ itemId: tmItemId('Toxic'), name: 'TM Toxic' });
        expect(text('.tm-category')).toBe('Status');
        expect(text('.tm-power')).toBe('Power None');
    });

    it('says who an exclusive item helps on its own line, right under the name (doc 88 §6)', () => {
        const { box, text } = render({ itemId: 'grass_silk', name: 'Grass Silk', helps: 'Helps: Bulbasaur.' });
        expect(text('.helps')).toBe('Helps: Bulbasaur.');
        // Before the description, so a long one never pushes it out of the box.
        const order = [...box.querySelector('.body')!.children].map(child => child.classList[1] ?? child.classList[0]);
        expect(order.slice(0, 3)).toEqual(['head', 'helps', 'who']);
        // Any other item has no such line.
        expect(render({ itemId: 'oran_berry', name: 'Oran Berry' }).box.querySelector('.helps')).toBeNull();
    });

    it('lists who can use an exclusive item, then only what it does: the list already says whom (owner 2026-12-22)', () => {
        const { box, text } = render({ itemId: 'cruel_ring', name: 'Cruel Ring', helps: 'Helps nobody on this team.' });
        const names = [...box.querySelectorAll('app-exclusive-who [role="listitem"]')].map(item => item.textContent!.trim());
        expect(names).toEqual(['Sneasel', 'Weavile']);
        const does = text('.desc')!;
        expect(does).toMatch(/^[A-Z].*\.$/);
        expect(does).not.toContain('Sneasel');
        expect(describeItem('cruel_ring').toLowerCase()).toContain(does.slice(0, -1).toLowerCase());
        expect(box.classList).not.toContain('wide-who');
        // No mark on the sprite and none by the name.
        expect(box.querySelector('.art')!.children.length).toBe(1);
        expect(text('.head')).toBe('Cruel Ringstory.bag.category.exclusive');
        // Eevee's eight take the sprite's column too.
        expect(render({ itemId: 'eevee_card', name: 'Eevee Card' }).box.classList).toContain('wide-who');
        // Any other item keeps its whole description and has no list.
        const berry = render({ itemId: 'oran_berry', name: 'Oran Berry' });
        expect(berry.box.querySelector('app-exclusive-who')).toBeNull();
        expect(berry.text('.desc')).toBe(describeItem('oran_berry'));
    });

    it('says the town cue on its own line, last', () => {
        const { box, text } = render({ itemId: 'grass_gummi', name: 'Grass Gummi', townHint: 'Tap, Enter or Ⓐ to use it.' });
        expect(text('.town')).toBe('Tap, Enter or Ⓐ to use it.');
        expect(box.querySelector('.body')!.lastElementChild!.classList).toContain('town');
    });

    it('is the same fixed height for every item: the lines it spends always add up to ITEM_BOX_LINES', () => {
        const cases: BoxInputs[] = [
            { itemId: 'oran_berry', name: 'Oran Berry' },
            { itemId: 'grass_gummi', name: 'Grass Gummi', townHint: 'cue' },
            { itemId: TM, name: 'TM Flamethrower' },
            { itemId: TM, name: 'TM Flamethrower', learners: 'Can learn it: Charmander.' },
            { itemId: TM, name: 'TM Flamethrower', learners: 'Can learn it: Charmander.', townHint: 'cue' },
        ];
        // An exclusive item's lines depend on its list: exclusive-who.fit.spec.ts.
        for (const inputs of cases) {
            const { box, lines } = render(inputs);
            expect(lines(), JSON.stringify(inputs)).toBe(ITEM_BOX_LINES);
            // Nothing in the box sets a height of its own: the panel's
            // .item-box rule is the box's one height.
            expect(box.style.height).toBe('');
        }
        const styles = readFileSync(join(APP_ROOT, 'src/app/shared/components/bag-row/item-box.component.ts'), 'utf8');
        expect(styles).not.toMatch(/:host\s*\{[^}]*\bheight:/);
        expect(styles).toMatch(/:host\s*\{[^}]*overflow:\s*hidden/);
    });

    it('keeps every one-line part to one line, so the box never wraps past its height', () => {
        const styles = readFileSync(join(APP_ROOT, 'src/app/shared/components/bag-row/item-box.component.ts'), 'utf8');
        expect(styles).toMatch(/\n\s*\.line\s*\{[^}]*white-space:\s*nowrap/);
        expect(styles).toMatch(/\.desc\s*\{[^}]*-webkit-line-clamp:\s*var\(--item-box-desc-lines, 1\)/);
    });
});
