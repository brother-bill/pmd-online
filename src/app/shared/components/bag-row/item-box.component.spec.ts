import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../core/services/asset.service';
import { describeItem, tmItemId } from '../../config/item-registry';
import { moveDetails } from '../../lib/pokemon-data';
import { APP_ROOT } from '../../../../testing/ui-font-metrics';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { enInstant } from '../../../../testing/en-pack';
import { switchablePack } from '../../../../testing/switchable-pack';
import { TypeIconSheetService } from '../type-icon/type-icon-sheet.service';
import { ITEM_BOX_ART_PX, ITEM_BOX_LINES, ITEM_BOX_TM_ART_PX, ItemBoxComponent } from './item-box.component';

const WORDS: Record<string, string> = {
    'story.bag.category.berry': 'Berry',
    'story.bag.category.tm': 'TM',
    'story.bag.category.food': 'Food',
    'story.moveDetails.category.Special': 'Special',
    'story.moveDetails.category.Status': 'Status',
    'story.moveDetails.label.power': 'Power',
    'story.moveDetails.label.pp': 'PP',
    'story.moveDetails.label.accuracy': 'Accuracy',
    'story.moveDetails.power.none': 'None',
};

interface BoxInputs {
    itemId: string;
    name: string;
    description?: string;
    learners?: string;
    townHint?: string;
    helps?: string;
    notice?: string;
    inBag?: boolean;
}

describe('ItemBoxComponent (doc 85 §4)', () => {
    describe('with bag limits on (doc 104 §8)', () => {
        useBagLimits(true);
        const pack: Provider[] = [{ provide: TranslationService, useValue: { instant: enInstant } }];
        const seeds = (inBag?: boolean) => render({ itemId: 'reviver_seed', name: 'Reviver Seed', inBag }, pack);

        it('says how many go to a stack on the name’s line', () => {
            const { text, lines } = seeds(true);
            expect(text('.head .limit')).toBe('10 a stack');
            expect(lines()).toBe(ITEM_BOX_LINES);
        });

        it('says none for an item that does not stack, nor off the bag', () => {
            expect(render({ itemId: 'power_band', name: 'Power Band', inBag: true }, pack).text('.limit')).toBeNull();
            expect(seeds().text('.limit')).toBeNull();
        });
    });

    function render(inputs: BoxInputs, extra: Provider[] = []) {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string, params?: { value?: number }) => (key === 'story.moveDetails.accuracy.value' ? `${params?.value}%` : WORDS[key] ?? key) } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
                { provide: TypeIconSheetService, useValue: { ready: () => false, url: '' } },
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
        if (inputs.notice !== undefined) fixture.componentRef.setInput('notice', inputs.notice);
        if (inputs.inBag !== undefined) fixture.componentRef.setInput('inBag', inputs.inBag);
        fixture.detectChanges();
        const box = fixture.nativeElement as HTMLElement;
        const text = (selector: string) => box.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
        /** The lines the box spends: one each (a TM's move box has two), two for a notice, and the text's share. */
        const lines = () =>
            box.querySelectorAll('.line').length +
            2 * box.querySelectorAll('.notice').length +
            Number(
                box.querySelector<HTMLElement>('app-move-box .text')?.style.getPropertyValue('--move-box-text-lines') ??
                    box.querySelector<HTMLElement>('.desc')!.style.getPropertyValue('--item-box-desc-lines'),
            );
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

    it('shows what a TM’s move does in the shared move box, then who can learn it (owner 2026-12-29)', () => {
        const { box, text } = render({ itemId: TM, name: 'TM Flamethrower', learners: 'Can learn it: Charmander.' });
        const move = moveDetails('Flamethrower');
        expect(box.querySelector('app-move-box')!.getAttribute('data-move')).toBe('Flamethrower');
        expect(text('app-move-box app-type-chip')).toBe('Fire');
        expect(text('app-move-box .category')).toBe('Special');
        expect(text('[data-stat="power"]')).toBe(`Power ${move.basePower}`);
        expect(text('[data-stat="accuracy"]')).toBe('Accuracy 100%');
        expect(text('[data-stat="pp"]')).toBe(`PP ${move.maxPp}`);
        expect(move.description).not.toBe('');
        expect(text('app-move-box .desc')).toBe(move.description);
        expect(text('.learners')).toBe('Can learn it: Charmander.');
        expect(text('.category')).toBe('TM');
        // The move box stands in the item's own sentence's place.
        const order = [...box.querySelector('.body')!.children].map(child => ['head', 'move', 'learners'].find(part => child.classList.contains(part)));
        expect(order).toEqual(['head', 'move', 'learners']);
        expect(box.style.getPropertyValue('--item-box-art')).toBe(`${ITEM_BOX_TM_ART_PX}px`);
    });

    it('says a Status TM has no power', () => {
        const { text } = render({ itemId: tmItemId('Toxic'), name: 'TM Toxic' });
        expect(text('app-move-box .category')).toBe('Status');
        expect(text('[data-stat="power"]')).toBe('Power None');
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

    it('says who can use an exclusive item in one plain line, then only what it does (owner 2026-12-22)', () => {
        const pack = switchablePack('en');
        const { box, text } = render({ itemId: 'blaze_torc', name: 'Blaze Torc', helps: 'Helps nobody on this team.' }, pack.providers);
        expect(text('.who')).toBe('Torchic and its evolutions can use it.');
        const does = text('.desc')!;
        expect(does).toBe('Water damage heals instead.');
        // Words only: the item's own sprite is the one picture in the box.
        expect(box.querySelectorAll('img, app-type-icon, svg').length).toBe(box.querySelectorAll('.art img').length);
        // Any other item keeps its whole description and has no such line.
        const berry = render({ itemId: 'oran_berry', name: 'Oran Berry' });
        expect(berry.box.querySelector('.who')).toBeNull();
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
            { itemId: 'power_band', name: 'Power Band', notice: 'Took the Power Band back.' },
            { itemId: 'power_band', name: 'Power Band', notice: 'Took the Power Band back.', townHint: 'cue' },
            { itemId: TM, name: 'TM Flamethrower' },
            { itemId: TM, name: 'TM Flamethrower', learners: 'Can learn it: Charmander.' },
            { itemId: TM, name: 'TM Flamethrower', learners: 'Can learn it: Charmander.', townHint: 'cue' },
            { itemId: TM, name: 'TM Flamethrower', learners: 'Can learn it: Charmander.', notice: 'Take it back?' },
        ];
        // An exclusive item's lines depend on its sentence: exclusive-item-box.fit.spec.ts.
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
        expect(styles).toMatch(/\.notice\s*\{[^}]*-webkit-line-clamp:\s*2/);
        expect(styles).toMatch(/\.desc\s*\{[^}]*-webkit-line-clamp:\s*var\(--item-box-clamp, var\(--item-box-desc-lines, 1\)\)/);
    });
});
