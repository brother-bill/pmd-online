import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PersianBankDialogComponent } from './persian-bank-dialog.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { HomeDeedsService } from '../../../../features/home/services/home-deeds.service';
import type { DeedOffer } from '../../../../features/home/services/home-deeds.service';
import { HomeService } from '../../../../features/home/services/home.service';
import { HomeTerrainService } from '../../../../features/home/services/home-terrain.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { HOME_TIERS } from '../../../../features/home/config/home.config';

/**
 * The west-road deeds (owner, 2026-11-04): "The prices aren't aligned with
 * the buy button. The text is hard to read. Too much info, can hide behind
 * an info tooltip icon [...] Prices should be gold or easier to read."
 */

const tier = (n: number) => HOME_TIERS.find(def => def.tier === n)!;

const OFFERS: DeedOffer[] = [
    // Unlocked but the vault is short: Buy stays live, Persian says why.
    { def: tier(1), price: tier(1).loanPoke, unlocked: true, affordable: false },
    { def: tier(2), price: tier(2).loanPoke, unlocked: false, affordable: false },
];

/** Keys come back as themselves, params appended so a test can see them. */
const instant = (key: string, params?: Record<string, string>) =>
    params ? `${key}(${Object.values(params).join(',')})` : key;

/** `refresh()` chains two awaits off the constructor; let them land. */
async function settle(fixture: { detectChanges(): void }): Promise<void> {
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
}

describe('PersianBankDialogComponent — the deeds', () => {
    const buy = vi.fn(async () => ({ ok: false as const, reason: 'not-enough-banked' as const }));

    afterEach(() => {
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
        buy.mockClear();
    });

    async function setup() {
        TestBed.configureTestingModule({
            imports: [PersianBankDialogComponent],
            providers: [
                {
                    provide: SaveService,
                    useValue: { getProfile: async () => ({ money: 10, bankMoney: 100 }) },
                },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                {
                    provide: HomeDeedsService,
                    useValue: { offers: async () => OFFERS, buy, purchaseLineKey: () => 'line' },
                },
                { provide: HomeService, useValue: { markDirty: () => undefined } },
                { provide: HomeTerrainService, useValue: {} },
                { provide: DialogService, useValue: {} },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
                { provide: TranslationService, useValue: { instant } },
            ],
        });
        const fixture = TestBed.createComponent(PersianBankDialogComponent);
        await settle(fixture);
        return { fixture, root: fixture.nativeElement as HTMLElement };
    }

    it('lays every deed out as name | price | action rows of one grid', async () => {
        const { root } = await setup();
        const rows = [...root.querySelectorAll('.deed-list > li.deed')];
        expect(rows).toHaveLength(2);
        for (const row of rows) {
            const [name, price, action] = [...row.children];
            expect(row.children).toHaveLength(3);
            expect(name.classList.contains('deed-name')).toBe(true);
            expect(price.classList.contains('price')).toBe(true);
            expect(action.classList.contains(row === rows[0] ? 'buy' : 'deed-locked')).toBe(true);
        }
    });

    it('prints the price grouped, with the P', async () => {
        const { root } = await setup();
        const price = root.querySelector('.deed .price')?.textContent.trim();
        expect(price).toBe(`${tier(1).loanPoke.toLocaleString('en')} P`);
    });

    it('puts what a deed builds behind a named "i", not on the row', async () => {
        const { root } = await setup();
        const first = root.querySelector('.deed')!;
        const trigger = first.querySelector<HTMLButtonElement>('lib-info-tip button')!;
        expect(trigger.getAttribute('aria-label')).toBe('story.home.deed.info-label(story.home.tier1.name)');
        const panel = document.getElementById(trigger.getAttribute('aria-describedby') ?? '');
        expect(panel?.textContent).toContain('story.home.deed.benefit1');
        expect(panel?.textContent).toContain(tier(1).hintKey ?? '');
        // Nothing of it on the row itself.
        expect(first.querySelector('.deed-name > .deed-label')?.textContent.trim()).toBe('story.home.tier1.name');
    });

    it('says a locked rung is locked in a word, with the sentence in its tip', async () => {
        const { root } = await setup();
        const locked = root.querySelectorAll('.deed')[1];
        expect(locked.querySelector('.deed-locked')?.textContent.trim()).toBe('story.home.deed.locked-short');
        expect(locked.querySelector('button.buy')).toBeNull();
        const trigger = locked.querySelector<HTMLButtonElement>('lib-info-tip button')!;
        const panel = document.getElementById(trigger.getAttribute('aria-describedby') ?? '');
        expect(panel?.textContent).toContain('story.home.deed.locked');
    });

    it('keeps Buy live when the vault is short, and Persian says why', async () => {
        const { root, fixture } = await setup();
        const button = root.querySelector<HTMLButtonElement>('button.buy')!;
        expect(button.disabled).toBe(false);
        button.click();
        await settle(fixture);
        expect(buy).toHaveBeenCalledWith(1);
        expect(root.querySelector('.notice')?.textContent).toContain('story.home.deed.refused.not-enough-banked');
    });
});
