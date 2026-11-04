import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { UnstuckRowComponent } from './unstuck-row.component';
import { UnstuckService } from '../../../../core/services/dungeon-action/unstuck.service';
import { BALANCE } from '../../../config/balance.config';
import type { UnstuckReport } from '../../../lib/dungeon/turn-system/unstuck';

/**
 * Unstuck's home since the ground menu lost it (owner, playtest 2026-11-03):
 * a row in Options, only while a floor is live. It closes Options and runs;
 * cooling down it stays readable, aria-disabled, and says how long is left.
 */
function render(opts: { live?: boolean } = {}) {
    const report: UnstuckReport = { outcome: 'nothing', line: { key: 'dungeon.log.unstuck.nothing' }, detail: '' };
    const runner = vi.fn(() => Promise.resolve(report));
    const close = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [UnstuckRowComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: {
                instant: (key: string, params?: Record<string, unknown>) =>
                    params ? `${key} ${JSON.stringify(params)}` : key,
            } },
        ],
    });
    const unstuck = TestBed.inject(UnstuckService);
    if (opts.live ?? true) unstuck.register(runner);
    const fixture = TestBed.createComponent(UnstuckRowComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return { fixture, runner, close, button: () => host.querySelector<HTMLButtonElement>('.unstuck-btn') };
}

describe('the Unstuck row in Options', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('is absent off a floor (no runner registered)', () => {
        expect(render({ live: false }).button()).toBeNull();
    });

    it('closes Options and runs; then cools down, refuses, and is ready again', async () => {
        const view = render();
        view.button()!.click();
        await vi.advanceTimersByTimeAsync(0);
        view.fixture.detectChanges();
        expect(view.close).toHaveBeenCalledOnce();
        expect(view.runner).toHaveBeenCalledOnce();

        const row = view.button()!;
        expect(row.getAttribute('aria-disabled')).toBe('true');
        expect(row.textContent).toContain(
            `dungeon.hud.unstuck.button_wait ${JSON.stringify({ seconds: BALANCE.unstuckCooldownMs / 1000 })}`,
        );
        row.click();
        expect(view.runner).toHaveBeenCalledOnce();

        await vi.advanceTimersByTimeAsync(BALANCE.unstuckCooldownMs + 1_000);
        view.fixture.detectChanges();
        expect(view.button()!.hasAttribute('aria-disabled')).toBe(false);
        view.button()!.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(view.runner).toHaveBeenCalledTimes(2);
    });
});
