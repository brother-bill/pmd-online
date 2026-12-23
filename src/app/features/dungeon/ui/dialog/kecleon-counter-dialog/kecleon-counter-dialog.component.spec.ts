import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { packText } from '../../../../../../testing/switchable-pack';
import { KecleonCheckoutDialogComponent, KecleonSellDialogComponent } from './kecleon-counter-dialog.component';
import type { ShopCheckoutSheet } from '../../../lib/kecleon-shop';

/**
 * Kecleon's pay-up sheet (doc 30 §1.3), the dialog `DungeonScene` opens from
 * `TurnEngine.onShopCheckoutPrompt` when the leader steps off the carpet
 * holding a ware. What the engine does with each answer is
 * `kecleon-shop.spec.ts`; the browser walk that used to cover both halves was
 * `e2e/tests/kecleon-shop` (cut 2026-11-05).
 */

afterEach(() => TestBed.resetTestingModule());

type Instant = (key: string, params?: object) => string;
const es: Instant = (key, params) => packText('es', key, params);

async function render(sheet: ShopCheckoutSheet, instant: Instant = key => key) {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [KecleonCheckoutDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: DIALOG_DATA, useValue: sheet },
            { provide: TranslationService, useValue: { instant } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(KecleonCheckoutDialogComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('button:not([data-pmd-frame-close])')];
    return { root, buttons, close };
}

const SHEET: ShopCheckoutSheet = {
    lines: [{ itemKey: 'oran_berry', name: 'Oran Berry', count: 2, price: 240 }],
    total: 240,
    money: 300,
    canPay: true,
};

it('lists what is held and offers pay, put back and run, each closing with its choice', async () => {
    const { root, buttons, close } = await render(SHEET);
    expect(root.querySelector('.row')?.textContent).toContain('Oran Berry');
    expect(root.querySelector('.row')?.textContent).toContain('×2');
    expect(root.querySelector('[role="status"]')?.textContent).toContain('story.shop.checkout.total');
    expect(buttons.map(button => button.textContent?.trim())).toEqual([
        'story.shop.checkout.pay',
        'story.shop.checkout.put-back',
        'story.shop.checkout.steal',
    ]);
    expect(buttons.every(button => button.tabIndex === 0)).toBe(true);
    buttons[0].click();
    expect(close).toHaveBeenLastCalledWith('pay');
    buttons[1].click();
    expect(close).toHaveBeenLastCalledWith('put-back');
    buttons[2].click();
    expect(close).toHaveBeenLastCalledWith('steal');
});

it("names a held ware in the player's language, with its picture beside it", async () => {
    const { root } = await render(SHEET, es);
    expect(root.querySelector('.row .name')?.textContent?.trim()).toBe('Baya Aranja×2');
    const icon = root.querySelector('.row app-item-icon img');
    expect(icon?.getAttribute('src')).toContain('item/');
    expect(icon?.getAttribute('alt')).toBe('');
});

it("offers to buy an item by its name in the player's language", async () => {
    await TestBed.configureTestingModule({
        imports: [KecleonSellDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: DIALOG_DATA, useValue: { itemKey: 'oran_berry', name: 'Oran Berry', price: 25 } },
            { provide: TranslationService, useValue: { instant: es } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(KecleonSellDialogComponent);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.body')?.textContent).toBe(
        'Kecleon le da dos vueltas a Baya Aranja. «Te doy 25 Poké a cambio.»',
    );
});

it('says when the purse is short and will not take a payment', async () => {
    const { root, buttons } = await render({ ...SHEET, money: 100, canPay: false });
    expect(root.querySelector('.note')?.textContent).toContain('story.shop.checkout.short');
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(false);
});
