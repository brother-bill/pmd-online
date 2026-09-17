import { Component } from '@angular/core';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CasinoTableComponent } from './casino-table.component';
import { CasinoService } from '../../../../core/services/casino/casino.service';
import type { CasinoSnapshot } from '../../../../core/services/casino/casino.service';
import { BALANCE } from '../../../config/balance.config';
import { blackjackRound, playBlackjack } from '../../../lib/minigames/casino';

async function render(state: CasinoSnapshot, game: 'coin' | 'blackjack' = 'blackjack') {
    const start = vi.fn(async () => ({ ...state, ok: true }));
    const act = vi.fn(async () => ({ ...state, ok: true }));
    TestBed.configureTestingModule({
        imports: [CasinoTableComponent],
        providers: [
            { provide: CasinoService, useValue: { snapshot: async () => state, start, act } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        `${key} ${JSON.stringify(params ?? {})}`,
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(CasinoTableComponent);
    fixture.componentRef.setInput('game', game);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, start, act };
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
        const buttons = el.querySelectorAll('button');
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
        const buttons = el.querySelectorAll('button');
        expect(buttons[0].textContent).toContain('hit');
        expect(buttons[1].textContent).toContain('stand');
        buttons[1].click();
        await fixture.whenStable();
        expect(act).toHaveBeenCalledExactlyOnceWith(1, 0, 'stand');
    });

    it('disables wagers when carried money is insufficient', async () => {
        const { el } = await render({ money: 0, round: null }, 'coin');
        expect([...el.querySelectorAll('button')].every(button => button.disabled)).toBe(true);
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
        const split = [...el.querySelectorAll('button')].find(button =>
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
        expect([...el.querySelectorAll('button')].map(button => button.disabled)).toEqual([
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
        el.querySelector('button')!.click();
        await vi.advanceTimersByTimeAsync(0);
        fixture.detectChanges();
        expect(el.querySelectorAll('app-casino-card')).toHaveLength(1);
        expect([...el.querySelectorAll('button')].every(button => button.disabled)).toBe(true);
        await vi.advanceTimersByTimeAsync(BALANCE.casino.dealMs);
        fixture.detectChanges();
        expect(el.querySelectorAll('app-casino-card')).toHaveLength(2);
        expect(el.querySelectorAll('.dealer app-casino-card')).toHaveLength(1);
        await vi.runAllTimersAsync();
        fixture.detectChanges();
        expect(el.querySelectorAll('app-casino-card')).toHaveLength(4);
        expect(el.querySelector('.turn')?.textContent).toContain('player-turn');
        expect(el.querySelector('button')!.disabled).toBe(false);
    });

    it('turns over the existing hole card before dealing dealer hits and announcing settlement', async () => {
        const round = blackjackRound(1, 100, [10, 10, 8, 6, 5]);
        const { el, fixture, act } = await render({ money: 900, round });
        const hole = el.querySelector('.dealer app-casino-card:last-child')!;
        vi.useFakeTimers();
        act.mockResolvedValueOnce({ money: 900, round: playBlackjack(round, 'stand'), ok: true });
        el.querySelectorAll('button')[1].click();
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
        el.querySelectorAll('button')[3].click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(el.querySelectorAll('.hand')).toHaveLength(3);
        expect(el.querySelectorAll('.stake')).toHaveLength(2);
        expect(el.querySelector('.turn')?.textContent).toContain('settled');
        expect(el.querySelector('.hidden')).toBeNull();
    });
});

@Component({
    imports: [PmdDialogFrameComponent, CasinoTableComponent],
    template: '<app-pmd-dialog-frame label="Blackjack"><app-casino-table /></app-pmd-dialog-frame>',
})
class CasinoNavigationTestComponent {}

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
                useValue: { registerAction: vi.fn(), buttonEvents: () => events },
            },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
        ],
    });
    const dialogs = TestBed.inject(DialogService);
    const ref = dialogs.open(CasinoNavigationTestComponent);
    try {
        await Promise.resolve();
        TestBed.tick();
        const table = document.querySelector('app-casino-table')!;
        const controls = table.querySelectorAll<HTMLElement>('button, summary');
        // jsdom has no layout: provide visibility for the shared focus walker.
        for (const el of controls)
            Object.defineProperty(el, 'offsetParent', {
                get: () => el.parentElement,
                configurable: true,
            });
        const buttons = table.querySelectorAll('button');
        expect(buttons).toHaveLength(4);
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
