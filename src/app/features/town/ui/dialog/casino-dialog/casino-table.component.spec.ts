import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApplicationRef, Component, input, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CasinoTableComponent } from './casino-table.component';
import { CasinoDialogComponent } from './casino-dialog.component';
import { CasinoService } from '../../../services/casino.service';
import type { CasinoSnapshot } from '../../../services/casino.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { CasinoResult } from '../../../services/casino.service';
import { hearVisits } from '../../../../../../testing/heard-visits';
import { blackjackRound, coinRound, playBlackjack } from '../../../../../shared/lib/minigames/casino';

/**
 * The table as the casino dialog mounts it: its commands are a template the
 * dialog stamps into the frame footer, so a table rendered alone has no
 * buttons. This host does the same stamping, and `el` holds both.
 */
@Component({
    imports: [CasinoTableComponent, NgTemplateOutlet],
    template: `<app-casino-table #table [game]="game()" />
        <div class="footer"><ng-container [ngTemplateOutlet]="table.actions()" /></div>`,
})
class TableHost {
    readonly game = input<'coin' | 'blackjack'>('blackjack');
    readonly table = viewChild.required(CasinoTableComponent);
}

async function render(state: CasinoSnapshot, game: 'coin' | 'blackjack' = 'blackjack') {
    TestBed.resetTestingModule();
    const hears = hearVisits();
    const play = vi.fn();
    const snapshot = vi.fn(async () => state);
    const start = vi.fn<() => Promise<CasinoResult>>(async () => ({ ...state, ok: true }));
    const act = vi.fn(async () => ({ ...state, ok: true }));
    TestBed.configureTestingModule({
        imports: [TableHost],
        providers: [
            { provide: CasinoService, useValue: { snapshot, start, act } },
            hears.provider,
            { provide: LibSoundFxService, useValue: { play } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        `${key} ${JSON.stringify(params ?? {})}`,
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(TableHost);
    fixture.componentRef.setInput('game', game);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, start, act, play, snapshot, heard: hears.heard };
}

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('casino controls', () => {
    it('has a labeled native slider for keyboard and shared gamepad navigation', async () => {
        const { el, fixture, start } = await render({ money: 1000, round: null }, 'coin');
        const slider = el.querySelector('input')!;
        expect(el.querySelector(`label[for="${slider.id}"]`)).not.toBeNull();
        expect(slider.type).toBe('range');
        slider.value = '200';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        const buttons = el.querySelectorAll<HTMLButtonElement>('.footer button');
        expect(buttons[0].textContent).toContain('bet-heads');
        expect(buttons[1].textContent).toContain('bet-tails');
        buttons[1].click();
        buttons[1].click();
        await fixture.whenStable();
        expect(start).toHaveBeenCalledExactlyOnceWith('coin', 200, 0, 'tails');
    });

    it('hides the dealer hole card while preserving hit/stand controls on reload', async () => {
        const { el, fixture, act } = await render({
            money: 900,
            round: blackjackRound(1, 100, [10, 8, 7, 9, 2]),
        });
        expect(el.textContent).toContain('dealer-hidden');
        expect(el.textContent).not.toContain('"cards":"8, 9"');
        expect(el.querySelector('input')).toBeNull();
        expect(el.querySelector('[role="status"]')?.textContent).toContain('"total":17');
        const buttons = el.querySelectorAll<HTMLButtonElement>('.footer button');
        expect(buttons[0].textContent).toContain('hit');
        expect(buttons[1].textContent).toContain('stand');
        buttons[1].click();
        await fixture.whenStable();
        expect(act).toHaveBeenCalledExactlyOnceWith(1, 0, 'stand');
    });

    it('disables wagers when carried money is insufficient', async () => {
        const { el } = await render({ money: 0, round: null }, 'coin');
        expect([...el.querySelectorAll<HTMLButtonElement>('.footer button')].every(button => button.disabled)).toBe(true);
    });

    it('does not offer a second wager over an unfinished blackjack hand', async () => {
        const { el } = await render(
            { money: 900, round: blackjackRound(1, 100, [10, 8, 7, 9]) },
            'coin',
        );
        expect(el.textContent).toContain('resume-other');
        expect(el.querySelector('button')).toBeNull();
    });
});

describe('coin presentation follows the saved receipt', () => {
    async function toss(reduced = false, side: 'heads' | 'tails' = 'heads') {
        const h = await render({ money: 1000, round: null }, 'coin');
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        vi.stubGlobal(
            'matchMedia',
            vi.fn(() => ({ matches: reduced })),
        );
        const result = {
            ok: true,
            money: side === 'heads' ? 1100 : 900,
            round: coinRound(1, 100, 'heads', side),
        };
        h.start.mockResolvedValue(result);
        h.el.querySelector<HTMLButtonElement>('.footer button')!.click();
        await vi.advanceTimersByTimeAsync(0);
        h.fixture.detectChanges();
        return { ...h, result };
    }

    it.each(['heads', 'tails'] as const)(
        'lands on saved %s, with stake visible and no early result',
        async side => {
            const { fixture, el, start, play } = await toss(false, side);
            expect(el.querySelector('.spinning')).not.toBeNull();
            expect(el.querySelector('.stake')?.textContent).toContain('"bet":100');
            expect(el.querySelector('.stake')?.textContent).toContain('heads');
            expect(el.querySelector('[role="status"]')?.textContent).toContain('flipping');
            expect(el.textContent).not.toContain('story.casino.result');
            expect(el.textContent).toContain('"money":1000');
            expect(el.querySelector('input')!.disabled).toBe(true);
            for (const button of el.querySelectorAll<HTMLButtonElement>('.footer button')) {
                expect(button.disabled).toBe(true);
                button.click();
            }
            expect(start).toHaveBeenCalledTimes(1);
            expect(play.mock.calls.map(call => call[0])).toEqual(['menuSelect']);
            await vi.advanceTimersByTimeAsync(BALANCE.casino.coinFlipMs - 1);
            fixture.detectChanges();
            expect(el.querySelector('.spinning')).not.toBeNull();
            await vi.advanceTimersByTimeAsync(1);
            fixture.detectChanges();
            expect(el.querySelector('.spinning')).toBeNull();
            expect(el.querySelector('.coin')!.classList.contains('tails')).toBe(side === 'tails');
            const status = el.querySelector('[role="status"]')!;
            expect(status.getAttribute('aria-live')).toBe('polite');
            expect(status.getAttribute('aria-atomic')).toBe('true');
            expect(status.textContent).toContain(`story.casino.${side}`);
            expect(status.textContent).toContain('story.casino.result');
            expect(play.mock.calls.map(call => call[0])).toEqual([
                'menuSelect',
                side === 'heads' ? 'menuConfirm' : 'menuCancel',
            ]);
            expect(el.querySelector<HTMLButtonElement>('.footer button')!.disabled).toBe(false);
        },
    );

    it('shortens reduced motion but still shows and announces the landing', async () => {
        const { fixture, el } = await toss(true, 'tails');
        expect(el.querySelector('.reduced.spinning')).not.toBeNull();
        await vi.advanceTimersByTimeAsync(BALANCE.casino.coinFlipReducedMs);
        fixture.detectChanges();
        expect(el.querySelector('.spinning')).toBeNull();
        expect(el.querySelector('[role="status"]')!.textContent).toContain('story.casino.tails');
    });

    it('defers a daily-prize refresh until landing instead of exposing or unlocking the wager', async () => {
        const { fixture, el, snapshot, result } = await toss();
        snapshot.mockResolvedValue({ ...result, money: result.money + 500 });
        await fixture.componentInstance.table().refresh();
        fixture.detectChanges();
        expect(snapshot).toHaveBeenCalledTimes(1);
        expect(el.querySelector('[role="status"]')!.textContent).toContain('flipping');
        expect(el.querySelector<HTMLButtonElement>('.footer button')!.disabled).toBe(true);
        await vi.advanceTimersByTimeAsync(BALANCE.casino.coinFlipMs);
        fixture.detectChanges();
        expect(snapshot).toHaveBeenCalledTimes(2);
        expect(el.textContent).toContain('"money":1600');
    });

    it('does not flip before save resolves, and a refused wager never animates', async () => {
        const { fixture, el, start, play } = await render({ money: 1000, round: null }, 'coin');
        let resolve!: (result: CasinoResult) => void;
        start.mockImplementation(
            () =>
                new Promise(done => {
                    resolve = done;
                }),
        );
        el.querySelector<HTMLButtonElement>('.footer button')!.click();
        fixture.detectChanges();
        expect(el.querySelector('.spinning')).toBeNull();
        expect(play).not.toHaveBeenCalled();
        resolve({ ok: false, money: 1000, round: null });
        await fixture.whenStable();
        expect(el.querySelector('.spinning')).toBeNull();
        expect(play).not.toHaveBeenCalled();
    });

    it('cancels presentation on close; reopening shows the saved result without another wager', async () => {
        const { fixture, play, result } = await toss();
        fixture.destroy();
        await vi.advanceTimersByTimeAsync(BALANCE.casino.coinFlipMs);
        expect(play).toHaveBeenCalledTimes(1);
        vi.useRealTimers();
        const reopened = await render(result, 'coin');
        expect(reopened.el.querySelector('.spinning')).toBeNull();
        expect(reopened.el.querySelector('[role="status"]')!.textContent).toContain(
            'story.casino.heads',
        );
        expect(reopened.start).not.toHaveBeenCalled();
        expect(reopened.play).not.toHaveBeenCalled();
    });
});
describe('blackjack table presentation', () => {
    it('shows distinct soft/hard totals, a hidden hole face and a funded split option', async () => {
        const { el } = await render({
            money: 100,
            round: blackjackRound(1, 100, [1, 10, 1, 8, 10, 9]),
        });
        expect(el.querySelector('.hand.current .total.soft')?.textContent).toContain('soft-total');
        expect(el.querySelector('.dealer .cards')?.getAttribute('aria-label')).toContain(
            'dealer-hidden',
        );
        expect(el.querySelector('.dealer app-casino-card:last-child')?.textContent).not.toContain(
            '8',
        );
        const split = [...el.querySelectorAll<HTMLButtonElement>('.footer button')].find(button =>
            button.textContent?.includes('casino.split'),
        )!;
        expect(split.disabled).toBe(false);
        expect(el.querySelector('.stake img')?.getAttribute('alt')).toBe('');
    });

    it('disables extra wagers when funds are short without blocking hit and stand', async () => {
        const { el } = await render({
            money: 99,
            round: blackjackRound(1, 100, [8, 10, 8, 8, 10]),
        });
        expect([...el.querySelectorAll<HTMLButtonElement>('.footer button')].map(button => button.disabled)).toEqual([
            false,
            false,
            true,
            true,
        ]);
    });

    it('deals alternating cards in sequence and locks actions until the deal finishes', async () => {
        const { el, fixture, start } = await render({ money: 1000, round: null });
        vi.useFakeTimers();
        const round = blackjackRound(1, 100, [5, 10, 6, 8, 10]);
        start.mockResolvedValueOnce({ money: 900, round, ok: true });
        el.querySelector<HTMLButtonElement>('.footer button')!.click();
        await vi.advanceTimersByTimeAsync(0);
        fixture.detectChanges();
        expect(el.querySelectorAll('app-casino-card')).toHaveLength(1);
        expect([...el.querySelectorAll<HTMLButtonElement>('.footer button')].every(button => button.disabled)).toBe(true);
        await vi.advanceTimersByTimeAsync(BALANCE.casino.dealMs);
        fixture.detectChanges();
        expect(el.querySelectorAll('app-casino-card')).toHaveLength(2);
        expect(el.querySelectorAll('.dealer app-casino-card')).toHaveLength(1);
        await vi.runAllTimersAsync();
        fixture.detectChanges();
        expect(el.querySelectorAll('app-casino-card')).toHaveLength(4);
        expect(el.querySelector('.turn')?.textContent).toContain('player-turn');
        expect(el.querySelector<HTMLButtonElement>('.footer button')!.disabled).toBe(false);
    });

    it('turns over the existing hole card before dealing dealer hits and announcing settlement', async () => {
        const round = blackjackRound(1, 100, [10, 10, 8, 6, 5]);
        const { el, fixture, act } = await render({ money: 900, round });
        const hole = el.querySelector('.dealer app-casino-card:last-child')!;
        vi.useFakeTimers();
        act.mockResolvedValueOnce({ money: 900, round: playBlackjack(round, 'stand'), ok: true });
        el.querySelectorAll<HTMLButtonElement>('.footer button')[1].click();
        await vi.advanceTimersByTimeAsync(0);
        fixture.detectChanges();
        expect(el.querySelector('.dealer app-casino-card:last-child')).toBe(hole);
        expect(hole.querySelector('.hidden')).toBeNull();
        expect(el.querySelector('.turn')?.textContent).toContain('dealer-turn');
        expect(el.querySelectorAll('.dealer app-casino-card')).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(BALANCE.casino.holeFlipMs);
        fixture.detectChanges();
        expect(el.querySelectorAll('.dealer app-casino-card')).toHaveLength(3);
        await vi.runAllTimersAsync();
        fixture.detectChanges();
        expect(el.querySelector('[role="status"]')?.textContent).toContain('casino.result');
    });

    it('skips presentation delays with reduced motion and preserves both split hand results', async () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        const round = blackjackRound(1, 100, [1, 10, 1, 8, 10, 9]);
        const { el, fixture, act } = await render({ money: 900, round });
        const result = playBlackjack(round, 'split');
        act.mockResolvedValueOnce({ money: 1200, round: result, ok: true });
        el.querySelectorAll<HTMLButtonElement>('.footer button')[3].click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(el.querySelectorAll('.hand')).toHaveLength(3);
        expect(el.querySelectorAll('.stake')).toHaveLength(2);
        expect(el.querySelector('.turn')?.textContent).toContain('settled');
        expect(el.querySelector('.hidden')).toBeNull();
    });
});

it('reaches double/split with the shared keyboard and gamepad bridge and confirms once', async () => {
    const events = new Subject<{ type: string; action: string }>();
    const round = blackjackRound(1, 100, [8, 10, 8, 8, 10]);
    const state = { money: 900, round };
    const act = vi.fn(async () => ({ ...state, ok: true }));
    TestBed.configureTestingModule({
        providers: [
            { provide: CasinoService, useValue: { snapshot: async () => state, act } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    armConfirmGrace: vi.fn(),
                    buttonEvents: () => events,
                },
            },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
        ],
    });
    const dialogs = TestBed.inject(DialogService);
    const ref = dialogs.open(CasinoDialogComponent);
    try {
        await TestBed.inject(ApplicationRef).whenStable();
        const pane = document.querySelector('.pmd-dialog-pane')!;
        const table = pane.querySelector('app-casino-table')!;
        const controls = pane.querySelectorAll<HTMLElement>('button, summary');
        // jsdom has no layout: provide visibility for the shared focus walker.
        for (const el of controls)
            Object.defineProperty(el, 'offsetParent', {
                get: () => el.parentElement,
                configurable: true,
            });
        // The commands are the frame's whole footer: leaving is the X.
        const buttons = pane.querySelectorAll<HTMLButtonElement>('.frame-foot .actions button');
        expect(buttons).toHaveLength(4);
        expect(table.querySelector('button')).toBeNull();
        expect(pane.querySelectorAll('.frame-foot button')).toHaveLength(4);
        buttons[1].focus();
        buttons[1].dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
        );
        expect(document.activeElement).toBe(buttons[2]);
        events.next({ type: 'down', action: 'pmdDialogDown' });
        expect(document.activeElement).toBe(buttons[3]);
        events.next({ type: 'down', action: 'pmdDialogConfirm' });
        events.next({ type: 'down', action: 'pmdDialogConfirm' });
        await Promise.resolve();
        await Promise.resolve();
        TestBed.tick();
        expect(act).toHaveBeenCalledExactlyOnceWith(1, 0, 'split');
        expect(table.querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('polite');
    } finally {
        ref.close();
        events.complete();
        document.querySelectorAll('.cdk-overlay-container').forEach(el => el.remove());
    }
});

describe('stakes: bounds, the purse cap and the quick row (owner, 2026-09-29)', () => {
    const quick = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.quick button')];
    const slider = (el: HTMLElement) => el.querySelector<HTMLInputElement>('input[type="range"]')!;
    const stakeLabel = (el: HTMLElement) => el.querySelector('.bet label')!.textContent!;
    const refusal = (el: HTMLElement) => el.querySelector('.refusal')!.textContent!.trim();

    it('ends the slider at the table limit or the purse, whichever is less', async () => {
        const rich = await render({ money: 1_000_000, round: null }, 'coin');
        expect(slider(rich.el).min).toBe(String(BALANCE.casino.minBet));
        expect(slider(rich.el).max).toBe('50000');
        expect(slider(rich.el).step).toBe(String(BALANCE.casino.betStep));
        const modest = await render({ money: 3_456, round: null }, 'coin');
        expect(slider(modest.el).max).toBe('3450');
    });

    it('names every quick stake, and takes each one in a single press', async () => {
        const { el, fixture, start } = await render({ money: 20_000, round: null });
        const buttons = quick(el);
        expect(buttons.map(b => b.textContent!.trim())).toEqual([
            '100',
            '1,000',
            '10,000',
            expect.stringContaining('quick-max'),
            '½',
            '×2',
        ]);
        expect(el.querySelector('.quick')!.getAttribute('role')).toBe('group');
        expect(el.querySelector('.quick')!.getAttribute('aria-label')).toContain('quick-bets');
        // Each accessible name carries its visible label (WCAG 2.5.3); the
        // translated half of that is pinned per pack below.
        for (const button of buttons.slice(0, 3))
            expect(button.getAttribute('aria-label')).toContain(button.textContent!.trim());
        expect(buttons[3].getAttribute('aria-label')).toContain('quick-max-label');
        expect(buttons[3].getAttribute('aria-label')).toContain('"bet":"20,000"');
        expect(buttons[4].getAttribute('aria-label')).toContain('quick-half');
        expect(buttons[5].getAttribute('aria-label')).toContain('quick-double');
        const press = (index: number) => {
            quick(el)[index].click();
            fixture.detectChanges();
        };
        press(1);
        expect(stakeLabel(el)).toContain('"amount":"1,000"');
        press(2);
        expect(stakeLabel(el)).toContain('"amount":"10,000"');
        press(3); // Max: the whole purse
        expect(stakeLabel(el)).toContain('"amount":"20,000"');
        press(4); // ½
        expect(stakeLabel(el)).toContain('"amount":"10,000"');
        press(5); // ×2
        expect(stakeLabel(el)).toContain('"amount":"20,000"');
        expect(refusal(el)).toBe('');
        el.querySelector<HTMLButtonElement>('.footer button')!.click();
        await fixture.whenStable();
        expect(start).toHaveBeenCalledExactlyOnceWith('blackjack', 20_000, 0, 'heads');
    });

    it('refuses a stake over the purse in words and leaves the stake alone', async () => {
        const { el, fixture } = await render({ money: 3_000, round: null }, 'coin');
        const tenThousand = quick(el)[2];
        // Reachable (so pressing it can explain itself), but marked unavailable.
        expect(tenThousand.disabled).toBe(false);
        expect(tenThousand.getAttribute('aria-disabled')).toBe('true');
        expect(quick(el)[1].getAttribute('aria-disabled')).toBeNull();
        tenThousand.click();
        fixture.detectChanges();
        expect(stakeLabel(el)).toContain('"amount":"100"');
        expect(refusal(el)).toContain('over-purse');
        expect(refusal(el)).toContain('"money":"3,000"');
        expect(el.querySelector('.refusal')!.getAttribute('role')).toBe('status');
        // Any accepted change clears the words.
        quick(el)[3].click();
        fixture.detectChanges();
        expect(stakeLabel(el)).toContain('"amount":"3,000"');
        expect(refusal(el)).toBe('');
        // Doubling AT the purse is refused too.
        quick(el)[5].click();
        fixture.detectChanges();
        expect(stakeLabel(el)).toContain('"amount":"3,000"');
        expect(refusal(el)).toContain('over-purse');
    });

    it('doubles onto the purse, halves onto the grain, and stops at the table limit', async () => {
        const { el, fixture } = await render({ money: 1_000_000, round: null }, 'coin');
        const press = (index: number) => {
            quick(el)[index].click();
            fixture.detectChanges();
        };
        press(0); // 100
        press(4); // ½ → 50
        expect(stakeLabel(el)).toContain('"amount":"50"');
        press(4); // ½ → 25, down to the grain: 20
        expect(stakeLabel(el)).toContain('"amount":"20"');
        press(4);
        press(4); // never under the minimum
        expect(stakeLabel(el)).toContain(`"amount":"${BALANCE.casino.minBet}"`);
        press(3);
        expect(stakeLabel(el)).toContain('"amount":"50,000"');
        press(5);
        expect(stakeLabel(el)).toContain('"amount":"50,000"');
        expect(refusal(el)).toContain('over-limit');
    });

    it.each(['en', 'es', 'ja'])('%s: every quick name starts with what the button shows', lang => {
        const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
        const pack = JSON.parse(readFileSync(join(cwd, `public/i18n/${lang}.json`), 'utf8')) as {
            story: { casino: Record<string, string> };
        };
        const casino = pack.story.casino;
        expect(casino['quick-half'].startsWith('½')).toBe(true);
        expect(casino['quick-double'].startsWith('×2')).toBe(true);
        expect(casino['quick-max-label'].startsWith(casino['quick-max'])).toBe(true);
        expect(casino['quick-set']).toContain('{{bet}}');
    });

    it('says in words why nothing can be staked under the minimum', async () => {
        const { el } = await render({ money: 5, round: null }, 'coin');
        expect(slider(el).disabled).toBe(true);
        expect(quick(el).every(button => button.disabled)).toBe(true);
        expect(refusal(el)).toContain('story.casino.short');
        expect(refusal(el)).toContain(`"min":${BALANCE.casino.minBet}`);
    });

    it('brings a stake the purse no longer covers down to it when the receipt lands', async () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        const { el, fixture, start } = await render({ money: 1_000, round: null });
        quick(el)[3].click(); // Max: 1,000
        fixture.detectChanges();
        const lost = { ...blackjackRound(1, 1_000, [10, 10, 7, 9]) };
        start.mockResolvedValueOnce({
            ok: true,
            money: 400,
            round: playBlackjack(lost, 'stand'),
        });
        el.querySelector<HTMLButtonElement>('.footer button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(slider(el).max).toBe('400');
        expect(stakeLabel(el)).toContain('"amount":"400"');
    });
});

describe('arriving at the blackjack table deals nothing (owner, 2026-09-29)', () => {
    it('opens on an empty felt with Deal waiting, and buys nothing', async () => {
        const { el, start } = await render({ money: 1_000, round: null });
        expect(el.querySelectorAll('app-casino-card')).toHaveLength(0);
        expect(el.querySelector('.idle')?.textContent).toContain('story.casino.idle');
        expect(el.querySelector('.turn')).toBeNull();
        const deal = el.querySelector<HTMLButtonElement>('.footer button')!;
        expect(deal.textContent).toContain('deal');
        expect(deal.disabled).toBe(false);
        expect(start).not.toHaveBeenCalled();
    });

    it('shows an earlier visit’s settled hand as a result line, not as cards in play', async () => {
        const settled = playBlackjack(blackjackRound(1, 100, [10, 10, 7, 9]), 'stand');
        expect(settled.outcome).toBeDefined();
        const { el, start } = await render({ money: 900, round: settled });
        expect(el.querySelectorAll('app-casino-card')).toHaveLength(0);
        expect(el.querySelector('.turn')).toBeNull();
        expect(el.querySelector('.last')?.textContent).toContain('story.casino.last-hand');
        expect(el.querySelector('.last')?.textContent).toContain('"bet":100');
        expect(el.querySelector<HTMLButtonElement>('.footer button')!.textContent).toContain('deal');
        expect(start).not.toHaveBeenCalled();
    });

    it('keeps a hand it dealt on the felt once it settles', async () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        const { el, fixture, start } = await render({ money: 1_000, round: null });
        const natural = blackjackRound(1, 100, [1, 10, 13, 7]);
        expect(natural.outcome).toBe('blackjack');
        start.mockResolvedValueOnce({ ok: true, money: 1_150, round: natural });
        el.querySelector<HTMLButtonElement>('.footer button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(el.querySelectorAll('app-casino-card').length).toBeGreaterThan(0);
        expect(el.querySelector('.idle')).toBeNull();
        expect(el.querySelector('.turn')?.textContent).toContain('settled');
    });
});

describe('the visit, for the player numbers', () => {
    type Table = Awaited<ReturnType<typeof render>>;
    const HAND = blackjackRound(1, 100, [10, 10, 8, 6, 5]);

    beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined })));

    async function press({ el, fixture }: Table, button: number): Promise<void> {
        el.querySelectorAll<HTMLButtonElement>('.footer button')[button].click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(el.querySelector('.footer button:not([disabled])')).not.toBeNull();
        }, { timeout: 5_000 });
    }

    it('coin toss: any number of tosses is one visit, won or lost by the most of them', async () => {
        const table = await render({ money: 1000, round: null }, 'coin');
        for (const [id, side] of [[1, 'heads'], [2, 'tails'], [3, 'heads']] as const) {
            table.start.mockResolvedValueOnce({ money: 1000, round: coinRound(id, 100, 'heads', side), ok: true });
            await press(table, 0);
        }
        table.fixture.destroy();
        expect(table.heard).toEqual([{ game: 'coin-toss', end: 'won', rounds: 3, players: 1 }]);
    });

    it('coin toss: leaving while the coin is in the air, the paid toss counts', async () => {
        const table = await render({ money: 1000, round: null }, 'coin');
        table.start.mockResolvedValueOnce({ money: 900, round: coinRound(1, 100, 'heads', 'tails'), ok: true });
        table.el.querySelectorAll<HTMLButtonElement>('.footer button')[0].click();
        await Promise.resolve();
        await Promise.resolve();
        table.fixture.destroy();
        expect(table.heard).toEqual([{ game: 'coin-toss', end: 'lost', rounds: 1, players: 1 }]);
    });

    it('blackjack: a hand played out', async () => {
        const table = await render({ money: 900, round: HAND });
        const settled = playBlackjack(HAND, 'stand');
        table.act.mockResolvedValueOnce({ money: 900, round: settled, ok: true });
        await press(table, 1);
        table.fixture.destroy();
        const end = settled.outcome === 'loss' ? 'lost' : settled.outcome === 'push' ? 'drawn' : 'won';
        expect(table.heard).toEqual([{ game: 'blackjack', end, rounds: 1, players: 1 }]);
    });

    it('blackjack: left with a hand on the table', async () => {
        const table = await render({ money: 1000, round: null });
        table.start.mockResolvedValueOnce({ money: 900, round: HAND, ok: true });
        await press(table, 0);
        table.fixture.destroy();
        expect(table.heard).toEqual([{ game: 'blackjack', end: 'left', rounds: 0, players: 1 }]);
    });

    it.each([['no toss', 'coin', null], ['an old hand only looked at', 'blackjack', HAND]] as const)('%s is no visit', async (_, game, round) => {
        const table = await render({ money: 1000, round }, game);
        table.fixture.destroy();
        expect(table.heard).toEqual([]);
    });

    it('a bet the save refused is no round', async () => {
        const table = await render({ money: 1000, round: null }, 'coin');
        table.start.mockResolvedValueOnce({ money: 1000, round: null, ok: false });
        await press(table, 0);
        table.fixture.destroy();
        expect(table.heard).toEqual([]);
    });
});
