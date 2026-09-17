import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CasinoTableComponent } from './casino-table.component';
import { CasinoService } from '../../../../core/services/casino/casino.service';
import type { CasinoSnapshot } from '../../../../core/services/casino/casino.service';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { BALANCE } from '../../../config/balance.config';
import type { CasinoResult } from '../../../../core/services/casino/casino.service';
import { blackjackRound, coinRound } from '../../../lib/minigames/casino';

async function render(state: CasinoSnapshot, game: 'coin' | 'blackjack' = 'blackjack') {
    TestBed.resetTestingModule();
    const play = vi.fn();
    const snapshot = vi.fn(async () => state);
    const start = vi.fn<() => Promise<CasinoResult>>(async () => ({ ...state, ok: true }));
    const act = vi.fn(async () => ({ ...state, ok: true }));
    TestBed.configureTestingModule({
        imports: [CasinoTableComponent],
        providers: [
            { provide: CasinoService, useValue: { snapshot, start, act } },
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
    const fixture = TestBed.createComponent(CasinoTableComponent);
    fixture.componentRef.setInput('game', game);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, start, act, play, snapshot };
}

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

afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.unstubAllGlobals();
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
        h.el.querySelector('button')!.click();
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
            for (const button of el.querySelectorAll('button')) {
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
            expect(el.querySelector('button')!.disabled).toBe(false);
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
        await fixture.componentInstance.refresh();
        fixture.detectChanges();
        expect(snapshot).toHaveBeenCalledTimes(1);
        expect(el.querySelector('[role="status"]')!.textContent).toContain('flipping');
        expect(el.querySelector('button')!.disabled).toBe(true);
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
        el.querySelector('button')!.click();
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
