import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it, vi } from 'vitest';
import { CasinoTableComponent } from './casino-table.component';
import { CasinoService } from '../../../../core/services/casino/casino.service';
import type { CasinoSnapshot } from '../../../../core/services/casino/casino.service';
import { blackjackRound } from '../../../lib/minigames/casino';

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
