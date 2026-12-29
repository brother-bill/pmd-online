import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { ItemSwapDialogComponent } from './item-swap-dialog.component';
import type { ItemSwapData } from './item-swap-dialog.component';
import { packText, type PackLanguage } from '../../../../../../testing/switchable-pack';
import { indefiniteItem } from '../../../../../shared/lib/items/indefinite-item';
import { tmItemId } from '../../../../../shared/config/item-registry';
import { itemIconChain } from '../../../../../shared/lib/items/item-icon';

/**
 * The full-bag step-over prompt (doc 06 §3.1). It used to be hard-coded
 * English and never said how full the bag was; it is now keyed under
 * `dungeon.swap.*` and carries the same `capacity.bag` counter the menus
 * show (ticket #1580), so these assertions read the text a player sees.
 */

/** ngx-translate stand-in: the real pack's copy, with {{param}} filled in. */
const transStub = (lang: PackLanguage) => ({
    instant: (key: string, params?: Record<string, string | number>) => packText(lang, key, params),
});

function data(overrides: Partial<ItemSwapData> = {}): ItemSwapData {
    return {
        newItemKey: 'pecha_berry',
        newItem: indefiniteItem('pecha_berry'),
        bag: [
            { index: 0, itemKey: 'apple_red', count: 1 },
            { index: 2, itemKey: 'stick', count: 7 },
        ],
        used: 16,
        max: 16,
        ...overrides,
    };
}

async function render(d: ItemSwapData, lang: PackLanguage = 'en') {
    const close = vi.fn();
    // What the frame names: a CDK container in the app (`applyDialogName`)
    const container = document.createElement('div');
    await TestBed.configureTestingModule({
        imports: [ItemSwapDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close, nameTarget: () => container } },
            { provide: TranslationService, useValue: transStub(lang) },
            { provide: DIALOG_DATA, useValue: d },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ItemSwapDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const text = (selector: string) => el.querySelector(selector)?.textContent?.trim() ?? '';
    const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('button')];
    return { el, close, text, buttons, container };
}

describe('ItemSwapDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('reads its title, body and frame label from dungeon.swap.*', async () => {
        const { container, text } = await render(data());
        expect(text('h2.title')).toBe('Bag full!');
        expect(text('.body')).toBe(
            'You stepped on a Pecha Berry but your bag has no room. Swap something for it?',
        );
        expect(container.getAttribute('aria-label')).toBe('Bag is full');
    });

    it('says "kept", not "stepped on", for the item kept from a Trawl (doc 95 §4)', async () => {
        const { text } = await render(data({ trawled: true }));
        expect(text('.body')).toBe('You kept a Pecha Berry but your bag has no room. Swap something for it?');
    });

    it('names a vowel-initial item with "an" (playtest 2026-10-17)', async () => {
        const { text } = await render(
            data({ newItemKey: 'apple_red', newItem: indefiniteItem('apple_red') }),
        );
        expect(text('.body')).toBe(
            'You stepped on an Apple but your bag has no room. Swap something for it?',
        );
    });

    it('shows the bag counter, with a spoken sentence behind the glyphs', async () => {
        const { el } = await render(data({ used: 15, max: 24 }));
        const counter = el.querySelector('.capacity')!;
        const glyphs = counter.querySelector('[aria-hidden="true"]');
        expect(glyphs?.textContent?.trim()).toBe('Bag 15/24');
        expect(counter.querySelector('.sr-only')?.textContent?.trim()).toBe(
            '15 of 24 bag slots used',
        );
    });

    it('labels each swap row and the leave button from the keys', async () => {
        const { buttons } = await render(data());
        const [apple, stick, leave] = buttons();
        expect(apple.textContent?.trim()).toBe('Swap Apple');
        expect(apple.getAttribute('aria-label')).toBe('Swap Apple for Pecha Berry');
        // A stack shows its count beside the keyed label
        expect(stick.textContent?.replace(/\s+/g, ' ').trim()).toBe('Swap Stick ×7');
        expect(stick.getAttribute('aria-label')).toBe('Swap Stick for Pecha Berry');
        expect(leave.textContent?.trim()).toBe('Leave the Pecha Berry');
    });

    it("names every item in the player's language", async () => {
        const { text, buttons } = await render(data({ newItemKey: 'oran_berry', newItem: indefiniteItem('oran_berry') }), 'es');
        expect(text('.body')).toBe(
            'Has pisado Baya Aranja, pero tu bolsa no tiene espacio. ¿Quieres dejar otra cosa en su lugar?',
        );
        const [apple, , leave] = buttons();
        const manzana = packText('es', 'item_names.id.apple_red');
        expect(manzana).not.toBe('Apple');
        expect(apple.textContent?.trim()).toBe(`Cambiar ${manzana}`);
        expect(apple.getAttribute('aria-label')).toBe(`Cambiar ${manzana} por Baya Aranja`);
        expect(leave.textContent?.trim()).toBe('Dejar Baya Aranja');
    });

    it('draws the picture of the new item and of every row, silent beside the name', async () => {
        const { el, buttons } = await render(data());
        const icons = (root: Element) => [...root.querySelectorAll<HTMLImageElement>('app-item-icon img')];
        const src = (itemId: string) => itemIconChain(itemId)[0].path;
        const [apple, stick] = buttons();
        for (const [root, itemId] of [[el.querySelector('.body')!, 'pecha_berry'], [apple, 'apple_red'], [stick, 'stick']] as const) {
            expect(icons(root)).toHaveLength(1);
            expect(icons(root)[0].getAttribute('src')).toContain(src(itemId));
            expect(icons(root)[0].getAttribute('alt')).toBe('');
        }
    });

    it('says what the move of a TM on the floor does, and nothing more for any other item (owner 2026-12-29)', async () => {
        const tm = tmItemId('Flamethrower');
        const { el } = await render(data({ newItemKey: tm, newItem: indefiniteItem(tm) }));
        expect(el.querySelector('app-move-box')!.getAttribute('data-move')).toBe('Flamethrower');
        // Over the bag's rows; the way out stays in the footer.
        expect(el.querySelector('app-move-box')!.nextElementSibling!.classList).toContain('items');
        TestBed.resetTestingModule();
        expect((await render(data())).el.querySelector('app-move-box')).toBeNull();
    });

    it('closes with the clicked row’s SLOT index, or null to leave it', async () => {
        const { buttons, close } = await render(data());
        const [, stick, leave] = buttons();
        stick.click();
        expect(close).toHaveBeenLastCalledWith(2);
        leave.click();
        expect(close).toHaveBeenLastCalledWith(null);
    });

    it('leaves no raw key or unfilled placeholder on screen', async () => {
        const { el } = await render(data());
        const all = el.textContent ?? '';
        expect(all).not.toMatch(/dungeon\.swap|capacity\.|\{\{/);
    });
});
