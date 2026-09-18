import { ApplicationRef, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, expect, it, vi } from 'vitest';
import { CasinoService } from '../../../../core/services/casino/casino.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../config/balance.config';
import { coinRound } from '../../../lib/minigames/casino';
import { CasinoTableComponent } from '../casino-dialog/casino-table.component';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';

@Component({
    imports: [PmdDialogFrameComponent, CasinoTableComponent],
    template: `<app-pmd-dialog-frame label="Coin toss"
        ><app-casino-table game="coin"
    /></app-pmd-dialog-frame>`,
})
class CoinInputDialog {}

afterEach(() => {
    TestBed.inject(DialogService).closeAll();
    TestBed.resetTestingModule();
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
                useValue: { registerAction, buttonEvents: () => events },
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
    const ref = dialogs.open(CoinInputDialog);
    await TestBed.inject(ApplicationRef).whenStable();
    const pane = document.querySelector('.pmd-dialog-pane')!;
    const slider = pane.querySelector('input')!;
    const [heads, tails] = pane.querySelectorAll('button');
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
