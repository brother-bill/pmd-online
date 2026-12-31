import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PersianBankDialogComponent } from './persian-bank-dialog.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { HomeDeedsService } from '../../../../home/services/home-deeds.service';
import type { DeedOffer } from '../../../../home/services/home-deeds.service';
import { HomeService } from '../../../../home/services/home.service';
import { HomeTerrainService } from '../../../../home/services/home-terrain.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { HOME_TIERS } from '../../../../../shared/config/home.config';
import { HomeYardPlotsService } from '../../../../home/services/home-yard-plots.service';
import type { YardPlotResult, YardPlotStanding } from '../../../../home/services/home-yard-plots.service';
import { YARD_PLOTS } from '../../../../../shared/config/home/yard-plots.config';
import { pressActivationKey } from '@singularity/ngx-ui';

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

    async function setup(yard: { standing?: YardPlotStanding | null; buy?: () => Promise<YardPlotResult> } = {}) {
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
                {
                    provide: HomeYardPlotsService,
                    useValue: {
                        standing: async () => yard.standing ?? null,
                        buy: yard.buy ?? (async () => ({ ok: false, reason: 'no-next-plot' })),
                    },
                },
                { provide: HomeTerrainService, useValue: {} },
                { provide: DialogService, useValue: { ignoreHeldConfirm: vi.fn() } },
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

const RING = YARD_PLOTS[0];

describe('PersianBankDialogComponent — the yard (#4606)', () => {
    afterEach(() => {
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    async function setup(
        standing: YardPlotStanding | null,
        buy: (id: string) => Promise<YardPlotResult> = async () => ({ ok: true, plot: RING }),
    ) {
        const buySpy = vi.fn(buy);
        let current = standing;
        TestBed.configureTestingModule({
            imports: [PersianBankDialogComponent],
            providers: [
                { provide: SaveService, useValue: { getProfile: async () => ({ money: 10, bankMoney: 100 }) } },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                { provide: HomeDeedsService, useValue: { offers: async () => [], purchaseLineKey: () => 'line' } },
                { provide: HomeService, useValue: { markDirty: () => undefined } },
                {
                    provide: HomeYardPlotsService,
                    useValue: {
                        standing: async () => current,
                        buy: async (id: string) => {
                            const result = await buySpy(id);
                            if (result.ok) current = { current: { w: result.plot.w, h: result.plot.h } };
                            return result;
                        },
                    },
                },
                { provide: HomeTerrainService, useValue: {} },
                { provide: DialogService, useValue: { ignoreHeldConfirm: vi.fn() } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
                { provide: TranslationService, useValue: { instant } },
            ],
        });
        const fixture = TestBed.createComponent(PersianBankDialogComponent);
        await settle(fixture);
        return { fixture, root: fixture.nativeElement as HTMLElement, buySpy };
    }

    const onOffer: YardPlotStanding = {
        current: { w: 7, h: 7 },
        next: { plot: RING, price: 8000, affordable: true },
    };

    it('has no yard section before the cabin deed', async () => {
        const { root } = await setup(null);
        expect(root.querySelector('section.yard')).toBeNull();
    });

    it('names the upgrade, its price and its cells on a row like a deed', async () => {
        const { root } = await setup(onOffer);
        const row = root.querySelector('section.yard li.deed')!;
        expect(row.querySelector('.deed-label')?.textContent.trim()).toBe('story.home.yard.plot.ring');
        expect(row.querySelector('.price')?.textContent.trim()).toBe(`${(8000).toLocaleString('en')} P`);
        const button = row.querySelector<HTMLButtonElement>('button.yard-buy')!;
        expect(button.hasAttribute('libgamebtn')).toBe(true);
        expect(button.getAttribute('aria-label'))
            .toBe('story.home.yard.buy-label(story.home.yard.plot.ring,8000,9,9,81)');
    });

    it('draws the current outline inside the new one, around the house cell, with a text alternative', async () => {
        const { root } = await setup(onOffer);
        const svg = root.querySelector('svg.yard-preview')!;
        expect(svg.getAttribute('role')).toBe('img');
        expect(svg.getAttribute('aria-label'))
            .toBe('story.home.yard.preview-label(7,7,49,9,9,81)');
        expect(svg.getAttribute('viewBox')).toBe('0 0 9 9');
        expect(svg.querySelectorAll('rect.cell')).toHaveLength(81);
        expect(svg.querySelectorAll('rect.cell.owned')).toHaveLength(49);
        const current = svg.querySelector('rect.outline-current')!;
        expect(['x', 'y', 'width', 'height'].map(name => current.getAttribute(name))).toEqual(['1', '1', '7', '7']);
        const house = svg.querySelector('rect.house')!;
        expect(Number(house.getAttribute('x'))).toBeCloseTo(4.12);
        expect(Number(house.getAttribute('y'))).toBeCloseTo(4.12);
        // The same sizes written out, so nothing is in the picture alone.
        const caption = root.querySelector('figcaption.yard-sizes')?.textContent ?? '';
        expect(caption).toContain('story.home.yard.legend.current(7,7,49)');
        expect(caption).toContain('story.home.yard.legend.next(9,9,81)');
        expect(caption).toContain('story.home.yard.legend.house');
    });

    it('buys on a click, says Persian\'s line, and moves on to what the yard is now', async () => {
        const { root, fixture, buySpy } = await setup(onOffer);
        root.querySelector<HTMLButtonElement>('button.yard-buy')!.click();
        await settle(fixture);
        expect(buySpy).toHaveBeenCalledWith('ring');
        expect(root.querySelector('.notice')?.textContent).toContain('story.home.yard.bought(9,9,81)');
        expect(root.querySelector('button.yard-buy')).toBeNull();
        expect(root.querySelector('.yard-maxed')?.textContent).toContain('story.home.yard.maxed(9,9,81)');
    });

    it('says a refusal in Persian\'s words', async () => {
        const { root, fixture } = await setup(onOffer, async () => ({ ok: false, reason: 'not-enough-banked' }));
        root.querySelector<HTMLButtonElement>('button.yard-buy')!.click();
        await settle(fixture);
        expect(root.querySelector('.notice')?.textContent).toContain('story.home.yard.refused.not-enough-banked');
    });

    it('says a failed save out loud', async () => {
        const { root, fixture } = await setup(onOffer, async () => { throw new Error('disk full'); });
        root.querySelector<HTMLButtonElement>('button.yard-buy')!.click();
        await settle(fixture);
        expect(root.querySelector('.notice')?.textContent).toContain('story.home.yard.save-failed');
    });

    it('says the yard is as large as Persian sells when no camp would hold more', async () => {
        const { root } = await setup({ current: { w: 15, h: 15 } });
        expect(root.querySelector('button.yard-buy')).toBeNull();
        expect(root.querySelector('.yard-maxed')?.textContent?.trim()).toBe('story.home.yard.maxed(15,15,225)');
    });

    it('names the ground when the camp is what stops the yard (#6142)', async () => {
        const { root } = await setup({ current: { w: 15, h: 15 }, stoppedBy: 'spring' });
        expect(root.querySelector('button.yard-buy')).toBeNull();
        expect(root.querySelector('.yard-maxed')?.textContent?.trim())
            .toBe('story.home.yard.maxed-ground(15,15,225,story.home.terrain.spring.name)');
    });

    it('buys on Enter and on Space alike', async () => {
        for (const key of ['Enter', ' '] as const) {
            const { root, fixture, buySpy } = await setup(onOffer);
            const button = root.querySelector<HTMLButtonElement>('button.yard-buy')!;
            button.focus();
            expect(document.activeElement).toBe(button);
            expect(pressActivationKey(button, key)).toBe(true);
            await settle(fixture);
            expect(buySpy).toHaveBeenCalledWith('ring');
            TestBed.resetTestingModule();
        }
    });
});

describe('PersianBankDialogComponent — the cabin deed\'s ground question', () => {
    interface Ask { maybeAskForGround(): Promise<void> }

    function counter(only2d: boolean) {
        const open = vi.fn(() => ({ closed: { subscribe: () => undefined } }));
        const load = vi.fn(async () => undefined);
        const subject = Object.assign(Object.create(PersianBankDialogComponent.prototype) as object, {
            view2d: { camp: () => only2d },
            terrains: { load, chosen: () => true },
            dialogs: { open },
            crashReports: { reportRejection: () => vi.fn() },
        });
        return { ask: () => (PersianBankDialogComponent.prototype as unknown as Ask).maybeAskForGround.call(subject), open, load };
    }

    it('asks nothing in 2D-only mode, and reads and writes nothing for it (owner 2026-12-21)', async () => {
        const { ask, open, load } = counter(true);
        await ask();
        expect(load).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
    });

    it('reads the ground as before otherwise', async () => {
        const { ask, load } = counter(false);
        await ask();
        expect(load).toHaveBeenCalledOnce();
    });
});

describe('PersianBankDialogComponent — the amount', () => {
    afterEach(() => TestBed.resetTestingModule());

    async function setup(money: number, bankMoney: number) {
        const depositMoney = vi.fn(async () => true);
        TestBed.configureTestingModule({
            imports: [PersianBankDialogComponent],
            providers: [
                { provide: SaveService, useValue: { getProfile: async () => ({ money, bankMoney }), depositMoney } },
                { provide: SyncService, useValue: { markDirty: () => undefined } },
                { provide: HomeDeedsService, useValue: { offers: async () => [], purchaseLineKey: () => 'line' } },
                { provide: HomeService, useValue: { markDirty: () => undefined } },
                { provide: HomeYardPlotsService, useValue: { standing: async () => null } },
                { provide: HomeTerrainService, useValue: {} },
                { provide: DialogService, useValue: { ignoreHeldConfirm: vi.fn() } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
                { provide: TranslationService, useValue: { instant } },
            ],
        });
        const fixture = TestBed.createComponent(PersianBankDialogComponent);
        await settle(fixture);
        const root = fixture.nativeElement as HTMLElement;
        const field = root.querySelector<HTMLInputElement>('#bank-amount')!;
        return {
            root,
            field,
            depositMoney,
            type: (text: string) => {
                field.value = text;
                field.dispatchEvent(new Event('input', { bubbles: true }));
                fixture.detectChanges();
            },
            key: (key: string) => {
                const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
                field.dispatchEvent(event);
                fixture.detectChanges();
                return event;
            },
            wheel: (deltaY: number) => {
                const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
                field.dispatchEvent(event);
                fixture.detectChanges();
                return event;
            },
            press: (which: 'up' | 'down') => {
                root.querySelector<HTMLButtonElement>(`.step-${which}`)!.click();
                fixture.detectChanges();
            },
        };
    }

    it('steps by 100 on the arrow keys, in place of the browser\'s own step', async () => {
        const { field, key } = await setup(5000, 0);
        expect(field.value).toBe('100');
        expect(key('ArrowUp').defaultPrevented).toBe(true);
        expect(field.value).toBe('200');
        key('ArrowUp');
        expect(field.value).toBe('300');
        expect(key('ArrowDown').defaultPrevented).toBe(true);
        expect(field.value).toBe('200');
        // The caret's keys and the digits stay the browser's.
        expect(key('ArrowLeft').defaultPrevented).toBe(false);
        expect(key('7').defaultPrevented).toBe(false);
    });

    it('steps the same on the − and + buttons, which a pad presses', async () => {
        const { field, press } = await setup(5000, 0);
        press('up');
        expect(field.value).toBe('200');
        press('down');
        press('down');
        expect(field.value).toBe('1');
        press('up');
        expect(field.value).toBe('100');
    });

    it('steps the same on the wheel over the focused field, and leaves it alone unfocused', async () => {
        const { root, field, wheel } = await setup(5000, 0);
        document.body.appendChild(root);
        expect(wheel(-100).defaultPrevented).toBe(false);
        expect(field.value).toBe('100');
        field.focus();
        expect(wheel(-100).defaultPrevented).toBe(true);
        expect(field.value).toBe('200');
        wheel(100);
        expect(field.value).toBe('100');
        root.remove();
    });

    it('goes from a typed 137 to the next round hundred', async () => {
        const { field, type, key } = await setup(5000, 0);
        type('137');
        key('ArrowUp');
        expect(field.value).toBe('200');
        type('137');
        key('ArrowDown');
        expect(field.value).toBe('100');
    });

    it.each([
        ['carried', 437, 20],
        ['banked', 20, 437],
    ])('stops at the most the player has (%s)', async (_, money, banked) => {
        const { root, field, type, press } = await setup(money, banked);
        type('400');
        press('up');
        expect(field.value).toBe('437');
        expect(root.querySelector('.step-up')?.getAttribute('aria-disabled')).toBe('true');
        press('up');
        expect(field.value).toBe('437');
        press('down');
        expect(field.value).toBe('400');
        expect(root.querySelector('.step-up')?.hasAttribute('aria-disabled')).toBe(false);
    });

    it('takes a typed 137 as valid and deposits exactly that', async () => {
        const { root, field, type, depositMoney } = await setup(5000, 0);
        type('137');
        expect(field.checkValidity()).toBe(true);
        const deposit = root.querySelector<HTMLButtonElement>('.actions button')!;
        expect(deposit.disabled).toBe(false);
        deposit.click();
        expect(depositMoney).toHaveBeenCalledWith(137);
    });
});
