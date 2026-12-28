import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ISSUE_REPORT_DIALOG } from '../../../../core/dialogs/issue-report.dialog';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS, PAD_STICK, type InputAction } from '../../../../shared/config/input-bindings.config';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import { Camp3dWalkService } from '../../services/camp-3d-walk.service';
import { View3dFallbackNoticeComponent } from './view-3d-fallback-notice.component';

/**
 * The one notice of 2D-only mode (owner 2026-12-21): the line for the camp
 * or the room, "Report a bug" (the game's issue report), "Try 3D again"
 * only after a failure, dismiss; every button by pointer, Enter and Space,
 * and F6 / the right stick up for the keyboard's and the pad's way there.
 */

async function render(opts: { surface?: 'camp' | 'room'; retry?: boolean; online?: boolean; device?: 'keyboard' | 'gamepad' | 'touch' } = {}) {
    const release = vi.fn();
    const dialogs = { openDialog: vi.fn(), hasOpenDialogs: vi.fn(() => false), claimInput: vi.fn(() => release) };
    const walk = { setHudFocus: vi.fn() };
    TestBed.configureTestingModule({
        imports: [View3dFallbackNoticeComponent],
        providers: [
            { provide: DialogService, useValue: dialogs },
            { provide: Camp3dWalkService, useValue: walk },
            { provide: ONLINE_FEATURES, useValue: opts.online ?? true },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            {
                provide: InputDeviceService,
                useValue: { device: signal(opts.device ?? 'keyboard'), boundPrompt: (label: string) => `[F6] ${label}` },
            },
            {
                provide: InputBindingsService,
                useValue: {
                    buttonsFor: (action: InputAction) => (action === INPUT_ACTIONS.CAMP_HUD_FOCUS ? [PAD_STICK.RIGHT_UP] : []),
                    actionFor: (event: KeyboardEvent, among: readonly InputAction[]) =>
                        (event.key === 'F6' && among.includes(INPUT_ACTIONS.CAMP_HUD_FOCUS) ? INPUT_ACTIONS.CAMP_HUD_FOCUS : null),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(View3dFallbackNoticeComponent);
    fixture.componentRef.setInput('surface', opts.surface ?? 'camp');
    fixture.componentRef.setInput('retry', opts.retry ?? false);
    const retried = vi.fn();
    const dismissed = vi.fn();
    fixture.componentInstance.retried.subscribe(retried);
    fixture.componentInstance.dismissed.subscribe(dismissed);
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const el: HTMLElement = fixture.nativeElement;
    const button = (command: string) => el.querySelector<HTMLButtonElement>(`button[data-command="${command}"]`);
    const commands = () => Array.from(el.querySelectorAll('button')).map(b => b.getAttribute('data-command'));
    return { fixture, el, button, commands, dialogs, walk, release, retried, dismissed };
}

describe('View3dFallbackNoticeComponent: the 2D-only notice (owner 2026-12-21)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it.each([
        ['camp', false, 'story.home.view3d.only-2d.camp'],
        ['camp', true, 'story.home.view3d.only-2d.camp-failed'],
        ['room', false, 'story.home.view3d.only-2d.room'],
        ['room', true, 'story.home.view3d.only-2d.room-failed'],
    ] as const)('the %s, retry %s: says %s, as an alert that takes no focus', async (surface, retry, line) => {
        const { el } = await render({ surface, retry });
        const alert = el.querySelector('[role="alert"]')!;
        expect(alert.querySelector('p')?.textContent).toBe(line);
        expect(el.contains(document.activeElement)).toBe(false);
    });

    it('where the device cannot: Report a bug and dismiss, no retry; after a failure: all three', async () => {
        expect((await render()).commands()).toEqual(['report', 'dismiss']);
        TestBed.resetTestingModule();
        expect((await render({ retry: true })).commands()).toEqual(['report', 'retry', 'dismiss']);
    });

    it('"Report a bug" opens the game\'s issue report, as the hub menu does, and the notice stays', async () => {
        const { button, dialogs, el } = await render();
        expect(button('report')!.textContent?.trim()).toBe('story.issueReport.open');
        button('report')!.click();
        expect(dialogs.openDialog).toHaveBeenCalledExactlyOnceWith(ISSUE_REPORT_DIALOG);
        expect(el.querySelector('[role="alert"]')).not.toBeNull();
    });

    it('offers no report in a build without a server, where nothing could send it', async () => {
        expect((await render({ online: false })).commands()).toEqual(['dismiss']);
    });

    it.each(['Enter', ' '] as const)('every button is a game button that %j presses', async key => {
        const { button, dialogs, retried, dismissed } = await render({ retry: true });
        for (const command of ['report', 'retry', 'dismiss']) {
            expect(button(command)!.hasAttribute('libgamebtn')).toBe(true);
            expect(pressActivationKey(button(command)!, key)).toBe(true);
        }
        expect(dialogs.openDialog).toHaveBeenCalledOnce();
        expect(retried).toHaveBeenCalledOnce();
        expect(dismissed).toHaveBeenCalledOnce();
    });

    it('F6 takes focus to the first button and holds the walker; the arrows step, Escape hands focus back', async () => {
        const { fixture, button, walk, dialogs, release } = await render({ retry: true });
        const before = document.createElement('input');
        document.body.appendChild(before);
        before.focus();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true }));
        expect(fixture.componentInstance.focusHeld()).toBe(true);
        expect(document.activeElement).toBe(button('report'));
        expect(walk.setHudFocus).toHaveBeenLastCalledWith(true);
        expect(dialogs.claimInput).toHaveBeenCalledOnce();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        expect(document.activeElement).toBe(button('retry'));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
        expect(document.activeElement, 'wrapping').toBe(button('dismiss'));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        expect(fixture.componentInstance.focusHeld()).toBe(false);
        expect(release).toHaveBeenCalledOnce();
        expect(walk.setHudFocus).toHaveBeenLastCalledWith(false);
        expect(document.activeElement).toBe(before);
    });

    // Each way out of the mode hands the walker back (owner 2026-12-26: "i get soft locked from this").
    it.each([
        ['a click on the game, which takes no focus', async () => { document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true })); }],
        ['a tap on the notice beside its buttons', async (el: HTMLElement) => { el.querySelector('p')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true })); }],
        ['the window losing focus', async () => { window.dispatchEvent(new Event('blur')); }],
        ['focus going nowhere', async () => { (document.activeElement as HTMLElement).blur(); await new Promise(done => setTimeout(done)); }],
        ['a dialog taking focus', async () => { const field = document.body.appendChild(document.createElement('input')); field.focus(); }],
    ])('%s ends the mode', async (_way, leave) => {
        const { fixture, el, walk, release, button } = await render();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true }));
        button('dismiss')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }));
        button('dismiss')!.focus();
        expect(fixture.componentInstance.focusHeld(), 'a press on its own button does not').toBe(true);
        await leave(el);
        expect(fixture.componentInstance.focusHeld()).toBe(false);
        expect(release).toHaveBeenCalledOnce();
        expect(walk.setHudFocus).toHaveBeenLastCalledWith(false);
    });

    it('the pad: the right stick up enters, the d-pad steps, A presses, B leaves', async () => {
        const frames: FrameRequestCallback[] = [];
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
            frames.push(callback);
            return frames.length;
        });
        let y = 0;
        let pressed: number[] = [];
        const pad = () => ({
            axes: [0, 0, 0, y], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
            connected: true, id: 'pad', index: 0, mapping: 'standard', timestamp: 0,
        }) as unknown as Gamepad;
        const had = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad()] });
        try {
            const { fixture, button, dismissed } = await render({ device: 'gamepad' });
            const tick = () => frames.splice(0).forEach(frame => frame(0));
            tick();
            y = -1;
            tick();
            expect(fixture.componentInstance.focusHeld()).toBe(true);
            expect(document.activeElement).toBe(button('report'));
            y = 0;
            pressed = [15]; // d-pad right
            tick();
            expect(document.activeElement).toBe(button('dismiss'));
            pressed = [];
            tick();
            pressed = [0]; // A
            tick();
            expect(dismissed).toHaveBeenCalledOnce();
            pressed = [];
            tick();
            pressed = [1]; // B
            tick();
            expect(fixture.componentInstance.focusHeld()).toBe(false);
        } finally {
            if (had) Object.defineProperty(navigator, 'getGamepads', had);
            else delete (navigator as { getGamepads?: unknown }).getGamepads;
        }
    });

    it('names the way there off touch, "[F6] On-screen buttons", and nothing on touch', async () => {
        const { el } = await render();
        expect(el.querySelector('.prompt')?.textContent).toBe('[F6] story.home.view3d.camp.hud-focus');
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        expect((await render({ device: 'touch' })).el.querySelector('.prompt')).toBeNull();
    });
});
