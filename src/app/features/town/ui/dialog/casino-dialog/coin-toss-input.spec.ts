import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, expect, it, vi } from 'vitest';
import { CasinoService } from '../../../services/casino.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { setReducedMotionOverride } from '../../../../../shared/lib/motion/reduced-motion';
import { coinRound } from '../../../../../shared/lib/minigames/casino';
import { HELD_CONFIRMS } from '../../../../../../testing/held-confirm';
import { CasinoDialogComponent } from './casino-dialog.component';

afterEach(() => {
    TestBed.inject(DialogService).closeAll();
    TestBed.resetTestingModule();
    setReducedMotionOverride(undefined);
    vi.restoreAllMocks();
    vi.useRealTimers();
});

it('uses the shared keyboard walk and gamepad slider/confirm path through landing', async () => {
    const events = new Subject<{ type: string; action: string }>();
    const registerAction = vi.fn();
    const start = vi.fn(async () => ({
        ok: true,
        money: 1110,
        round: coinRound(1, 110, 'tails', 'tails'),
    }));
    TestBed.configureTestingModule({
        providers: [
            {
                provide: CasinoService,
                useValue: { snapshot: async () => ({ money: 1000, round: null }), start },
            },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction,
                    unregisterAction: vi.fn(),
                    armConfirmGrace: vi.fn(),
                    buttonEvents: () => events,
                },
            },
        ],
    });
    // jsdom has no layout; let the shared navigation's visibility filter
    // see the real controls. No focus or activation logic is mocked.
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
        this: HTMLElement,
    ) {
        return this.parentElement;
    });
    const dialogs = TestBed.inject(DialogService);
    const ref = dialogs.open(CasinoDialogComponent);
    await TestBed.inject(ApplicationRef).whenStable();
    const pane = document.querySelector('.pmd-dialog-pane')!;
    [...pane.querySelectorAll<HTMLElement>('[role="tab"]')]
        .find(tab => tab.textContent?.includes('tab.coin'))!
        .click();
    await TestBed.inject(ApplicationRef).whenStable();
    const slider = pane.querySelector('input')!;
    // The bets are the frame footer's first row, not the body's.
    const [heads, tails] = pane.querySelectorAll<HTMLButtonElement>('.frame-foot .actions button');
    expect(heads.textContent).toContain('bet-heads');
    const pad = (button: number) => {
        const registration = registerAction.mock.calls.find(([, binding]) =>
            binding.gamepad.buttons.includes(button),
        );
        expect(registration).toBeDefined();
        events.next({ type: 'down', action: registration![0] });
    };
    slider.focus();
    pad(LibGamepadButton.DPAD_RIGHT);
    expect(slider.value).toBe('110');
    expect(document.activeElement).toBe(slider);
    // Keyboard arrows leave the native slider to its own value handling;
    // from a button, the same dialog service walks to the next choice.
    heads.focus();
    heads.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(tails);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    pad(LibGamepadButton.A);
    pad(LibGamepadButton.A);
    await vi.advanceTimersByTimeAsync(0);
    ref.componentRef!.changeDetectorRef.detectChanges();
    expect(start).toHaveBeenCalledExactlyOnceWith('coin', 110, 0, 'tails');
    expect(pane.querySelector('.spinning')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(BALANCE.casino.coinFlipMs);
    ref.componentRef!.changeDetectorRef.detectChanges();
    expect(pane.querySelector('[role="status"]')!.textContent).toContain('story.casino.tails');
    expect(tails.disabled).toBe(false);
    pad(LibGamepadButton.B);
    expect(dialogs.hasOpenDialogs()).toBe(false);
    events.complete();
});

// Focus is put back on a bet once the coin is down, where a held press went on staking.
it.each(HELD_CONFIRMS.map(press => [press.name, press] as const))('%s held on a bet stakes once, and a new press stakes again', async (_name, press) => {
    let round = 0;
    const start = vi.fn(async () => ({ ok: true, money: 1000, round: coinRound(++round, 100, 'heads', 'heads') }));
    TestBed.configureTestingModule({
        providers: [
            { provide: CasinoService, useValue: { snapshot: async () => ({ money: 1000, round: null }), start } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
        ],
    });
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
    // No flight, so the held press meets the bets again at once.
    setReducedMotionOverride(true);
    vi.useFakeTimers();
    TestBed.inject(DialogService).open(CasinoDialogComponent);
    await vi.advanceTimersByTimeAsync(50);
    [...document.querySelectorAll<HTMLElement>('.pmd-dialog-pane [role="tab"]')].find(tab => tab.textContent?.includes('tab.coin'))!.click();
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(50);
    TestBed.tick();
    const heads = document.querySelector<HTMLButtonElement>('.pmd-dialog-pane .frame-foot .actions button')!;
    heads.focus();
    await press.hold();
    expect(document.activeElement).toBe(heads);
    expect(start).toHaveBeenCalledOnce();
    await press.letGo();
    await press.hold();
    expect(start).toHaveBeenCalledTimes(2);
    await press.letGo();
});
