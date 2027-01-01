import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TutorialSkipComponent } from './tutorial-skip.component';
import { holdPadButton } from '../../../../../testing/hold-pad-button';
import { driveInputDevice } from '../../../../../testing/input-device-drive';
import { TutorialSkipState } from '../../services/tutorial-skip-controls.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../../shared/enums/scenes';

function render({ realPad = false } = {}) {
    const eligible = signal(true), busy = signal(false), menuOpen = signal(false), dialog = signal(false), failed = signal(false);
    const request = vi.fn(async () => undefined);
    const scene = signal({ scene: { key: Scenes.BeachIntro } });
    const pad = new Subject<{ type: string; action: string }>(), unregisterAction = vi.fn();
    TestBed.configureTestingModule({ imports: [TutorialSkipComponent], providers: [
        { provide: TutorialSkipState, useValue: { eligible, busy, menuOpen, failed, request,
            openMenu: () => menuOpen.set(true), closeMenu: () => menuOpen.set(false) } },
        { provide: DialogService, useValue: { hasOpenDialogs: dialog } },
        { provide: SceneService, useValue: { currentScene: scene } },
        { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ...(realPad ? [] : [{ provide: LibGamepadService, useValue: { registerAction: vi.fn(), unregisterAction, buttonEvents: () => pad } }]),
    ] });
    const fixture = TestBed.createComponent(TutorialSkipComponent);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement, eligible, busy, menuOpen, dialog, failed, request, scene, pad, unregisterAction };
}

afterEach(() => TestBed.resetTestingModule());

describe('tutorial skip launcher and Beach-only menu', () => {
    it('opens the Beach menu with Escape, the game\'s menu key, and leaves Tab to move focus (owner 2026-12-01)', () => {
        const view = render();
        const first = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        document.dispatchEvent(first); view.fixture.detectChanges();
        expect(first.defaultPrevented).toBe(false);
        expect(view.host.querySelector('section')).toBeNull();
        const open = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        document.dispatchEvent(open); view.fixture.detectChanges();
        expect(open.defaultPrevented).toBe(true);
        expect(view.host.querySelector('section')).not.toBeNull();
        const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        document.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
        expect(view.request).not.toHaveBeenCalled();
        // Escape again closes it.
        const close = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        document.dispatchEvent(close); view.fixture.detectChanges();
        expect(view.host.querySelector('section')).toBeNull();
    });

    it('a held START opens the Beach menu and leaves it open', () => {
        const view = render({ realPad: true });
        const states = new Set<boolean>();
        holdPadButton(TestBed.inject(LibGamepadService), LibGamepadButton.START, () => states.add(view.menuOpen()));
        expect([...states]).toEqual([true]);
    });

    it('leaves Hub menus and dialog focus ownership untouched', () => {
        const view = render();
        view.scene.set({ scene: { key: Scenes.HubWorld } });
        const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        document.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
        expect(view.menuOpen()).toBe(false);
        view.dialog.set(true); view.fixture.detectChanges();
        expect(view.host.querySelector('button')).toBeNull();
        view.scene.set({ scene: { key: Scenes.BeachIntro } });
        view.pad.next({ type: 'down', action: 'tutorialSkipMenu' });
        expect(view.menuOpen()).toBe(false);
    });

    it('draws nothing on a tutorial floor, whose skip is the HUD toolbar\'s (R70)', () => {
        const view = render();
        expect(view.host.querySelector('.tutorial-skip-launcher')).not.toBeNull();
        view.scene.set({ scene: { key: Scenes.Dungeon } });
        view.failed.set(true);
        view.fixture.detectChanges();
        // Not the launcher, and not the failure note: the toolbar says that.
        expect(view.host.querySelector('button')).toBeNull();
        expect(view.host.querySelector('[role="status"]')).toBeNull();
    });

    it('uses START/A on the real focused menu action and unregisters on teardown', () => {
        const view = render();
        view.pad.next({ type: 'down', action: 'tutorialSkipMenu' }); view.fixture.detectChanges();
        const skip = view.host.querySelector<HTMLButtonElement>('section button')!;
        skip.focus();
        view.pad.next({ type: 'down', action: 'tutorialSkipSelect' });
        expect(view.request).toHaveBeenCalledOnce();
        view.pad.next({ type: 'down', action: 'tutorialSkipBack' });
        expect(view.menuOpen()).toBe(false);
        view.fixture.destroy();
        expect(view.unregisterAction).toHaveBeenCalledTimes(3);
    });

    it('announces failed recovery while retaining the same real retry action', () => {
        const view = render(); view.failed.set(true); view.fixture.detectChanges();
        expect(view.host.querySelector('[role="status"]')?.textContent).toContain('story.tutorial.skip.recoveryFailed');
        expect(view.host.querySelector<HTMLButtonElement>('button')!.disabled).toBe(false);
        view.menuOpen.set(true); view.fixture.detectChanges();
        expect(view.host.querySelector('[role="status"]')).toBeNull();
        view.menuOpen.set(false); view.fixture.detectChanges();
        expect(view.host.querySelector('[role="status"]')).not.toBeNull();
    });

    it('disables duplicate requests while busy and removes retired controls', () => {
        const view = render();
        view.busy.set(true); view.fixture.detectChanges();
        expect(view.host.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);
        view.host.querySelector<HTMLButtonElement>('button')!.click();
        expect(view.request).not.toHaveBeenCalled();
        view.eligible.set(false); view.fixture.detectChanges();
        expect(view.host.querySelector('button')).toBeNull();
    });
    it('the menu hint names the device the player last USED, not the pad that is plugged in', () => {
        const view = render();
        const drive = driveInputDevice();
        drive.idlePad();
        drive.mouseMove();
        view.menuOpen.set(true);
        view.fixture.detectChanges();
        const hint = () => view.host.querySelector('section p')?.textContent?.trim() ?? null;
        expect(hint()).toBe('story.tutorial.skip.keyHint');
        drive.padEdge();
        view.fixture.detectChanges();
        expect(hint()).toBe('story.tutorial.skip.padHint');
        drive.keyDown();
        view.fixture.detectChanges();
        expect(hint()).toBe('story.tutorial.skip.keyHint');
        // Touch taps the buttons themselves: no shortcut line at all.
        drive.touch();
        view.fixture.detectChanges();
        expect(hint()).toBeNull();
    });
});
