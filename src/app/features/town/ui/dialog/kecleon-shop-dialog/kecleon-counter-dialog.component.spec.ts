import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { KecleonCheckoutDialogComponent } from './kecleon-counter-dialog.component';
import type { ShopCheckoutSheet } from '../../../../../shared/lib/dungeon/kecleon-shop';

/**
 * Kecleon's pay-up sheet (doc 30 §1.3), the dialog `DungeonScene` opens from
 * `TurnEngine.onShopCheckoutPrompt` when the leader steps off the carpet
 * holding a ware. What the engine does with each answer is
 * `kecleon-shop.spec.ts`; the browser walk that used to cover both halves was
 * `e2e/tests/kecleon-shop` (cut 2026-11-05).
 */

afterEach(() => TestBed.resetTestingModule());

async function render(sheet: ShopCheckoutSheet) {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [KecleonCheckoutDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: DIALOG_DATA, useValue: sheet },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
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

it('says when the purse is short and will not take a payment', async () => {
    const { root, buttons } = await render({ ...SHEET, money: 100, canPay: false });
    expect(root.querySelector('.note')?.textContent).toContain('story.shop.checkout.short');
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(false);
});
