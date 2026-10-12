import { readFileSync } from 'node:fs';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioSettingsService } from '../../../../core/services/audio-settings/audio-settings.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { BuildVersionService } from '../../../../core/services/build-version/build-version.service';
import { ChatService } from '../../../../core/services/chat/chat.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { scopePhaserKeyboardCapture } from '../../../lib/input/scope-phaser-keyboard';
import { ControlsDialogComponent } from '../controls-dialog/controls-dialog.component';
import { CreditsDialogComponent } from '../credits-dialog/credits-dialog.component';
import { AudioSettingsDialogComponent } from './audio-settings-dialog.component';

const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as {
    story: { settings: { interface: Record<string, string> } };
};
const strings = en.story.settings.interface;

/** The dialog's collaborators, stubbed; `registerAction` and `events` are the pad. */
function configureSettings(
    registerAction: ReturnType<typeof vi.fn>,
    events: Subject<{ type: string; action: string }>,
): void {
    TestBed.configureTestingModule({
        providers: [
            { provide: TranslationService, useValue: { instant: (key: string) =>
                key.startsWith('story.settings.interface.') ? strings[key.split('.').at(-1)!] : key } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            { provide: LibGamepadService, useValue: {
                registerAction, unregisterAction: vi.fn(), buttonEvents: () => events,
            } },
            { provide: AudioSettingsService, useValue: {
                master: signal(0.5), music: signal(0.5), sfx: signal(0.5),
            } },
            { provide: ChatService, useValue: { chatEnabled: signal(false) } },
            { provide: PmdAuthService, useValue: { isSignedIn: signal(false) } },
            { provide: BuildVersionService, useValue: { label: () => 'test', shortRevision: () => null } },
        ],
    });
    // jsdom has no layout. Keep the real dialog's visibility-filtered focus walk.
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
        return this.parentElement;
    });
}

describe('Settings Always daytime', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;
    let settings: UiSettingsService;
    let box: HTMLInputElement;

    beforeEach(async () => {
        events = new Subject();
        registerAction = vi.fn();
        configureSettings(registerAction, events);
        settings = TestBed.inject(UiSettingsService);
        dialogs = TestBed.inject(DialogService);
        dialogs.open(AudioSettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        box = document.querySelector<HTMLInputElement>('#always-daytime-toggle')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('exposes the native name, hint and live checked state beside reduced motion', () => {
        expect(box.type).toBe('checkbox');
        expect(box.labels?.[0].textContent?.trim()).toBe('Always daytime');
        expect(box.getAttribute('role')).toBeNull();
        expect(box.getAttribute('aria-checked')).toBeNull();
        expect(box.tabIndex).toBe(0);
        expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent?.trim())
            .toBe(strings['daytimeHint']);
        expect(box.closest('.row')?.previousElementSibling?.id).toBe('reduce-motion-hint');
        expect(box.checked).toBe(false);
        settings.setAlwaysDaytime(true);
        TestBed.tick();
        expect(box.checked).toBe(true);
        expect(box.closest('.row')?.querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('On');
    });

    it('activates with Enter and leaves Space uncancelled through Phaser keyboard capture', () => {
        box.focus();
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        expect(settings.alwaysDaytime()).toBe(true);
        const manager = { preventDefault: true, captures: [32] };
        const release = scopePhaserKeyboardCapture(manager, window);
        const phaserKeydown = (event: KeyboardEvent): void => {
            if (manager.preventDefault && manager.captures.includes(event.keyCode)) event.preventDefault();
        };
        window.addEventListener('keydown', phaserKeydown);
        try {
            const space = new KeyboardEvent('keydown', { key: ' ', keyCode: 32, bubbles: true, cancelable: true });
            box.dispatchEvent(space);
            expect(space.defaultPrevented).toBe(false);
            // jsdom lacks key -> click activation; supply only the browser's uncancelled default.
            if (!space.defaultPrevented) box.click();
            expect(settings.alwaysDaytime()).toBe(false);
        } finally {
            window.removeEventListener('keydown', phaserKeydown);
            release();
        }
    });

    it('uses the existing d-pad walk, A activation and shared focus ring', () => {
        const pad = (button: number): void => {
            const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(button));
            expect(registration).toBeDefined();
            events.next({ type: 'down', action: registration![0] });
        };
        document.querySelector<HTMLInputElement>('#reduce-motion-toggle')!.focus();
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(box);
        pad(LibGamepadButton.A);
        expect(settings.alwaysDaytime()).toBe(true);
        pad(LibGamepadButton.DPAD_UP);
        expect(document.activeElement?.id).toBe('reduce-motion-toggle');
        // The global :focus rule covers keyboard AND programmatic gamepad focus.
        // jsdom cannot paint it; verify the shipped selector and inset ring contract.
        box.focus();
        expect(box.matches('.pmd-dialog-pane :focus:not(cdk-dialog-container, .cdk-visually-hidden)')).toBe(true);
        const css = readFileSync('src/styles.scss', 'utf8');
        expect(css).toMatch(/\.pmd-dialog-pane :focus[^{}]+\{\s*outline: 2px solid var\(--pmd-gold\);\s*outline-offset: -3px;/);
    });
});

describe('Settings Change controls', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;
    let button: HTMLButtonElement;

    beforeEach(async () => {
        events = new Subject();
        registerAction = vi.fn();
        configureSettings(registerAction, events);
        dialogs = TestBed.inject(DialogService);
        dialogs.open(AudioSettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        button = document.querySelector<HTMLButtonElement>('button.change-controls')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('sits under the control reference, keyed, as a real button', () => {
        expect(button).not.toBeNull();
        expect(button.type).toBe('button');
        expect(button.classList).toContain('pmd-button');
        expect(button.textContent?.trim()).toBe('story.settings.controls.change');
        expect(button.closest('.report-row')?.previousElementSibling?.classList).toContain('controls');
    });

    it('opens ControlsDialogComponent through DialogService, over Settings', async () => {
        const open = vi.spyOn(dialogs, 'open');
        button.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(open).toHaveBeenCalledTimes(1);
        expect(open.mock.calls[0][0]).toBe(ControlsDialogComponent);
        expect(document.querySelector('app-controls-dialog')).not.toBeNull();
        // Settings is still mounted underneath, so closing Controls lands back in it.
        expect(document.querySelector('app-audio-settings-dialog')).not.toBeNull();
        expect(document.querySelectorAll('.pmd-dialog-pane')).toHaveLength(2);
    });

    it('is in the d-pad walk and A activates it', async () => {
        const open = vi.spyOn(dialogs, 'open');
        const pad = (which: number): void => {
            const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(which));
            expect(registration).toBeDefined();
            events.next({ type: 'down', action: registration![0] });
        };
        const focusables = [...document.querySelectorAll<HTMLElement>('.pmd-dialog-pane button, .pmd-dialog-pane input')];
        focusables[focusables.indexOf(button) - 1].focus();
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(button);
        expect(button.matches('.pmd-dialog-pane :focus:not(cdk-dialog-container, .cdk-visually-hidden)')).toBe(true);
        pad(LibGamepadButton.A);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(open.mock.calls[0]?.[0]).toBe(ControlsDialogComponent);
    });
});

describe('Settings Credits', () => {
    let events: Subject<{ type: string; action: string }>;
    let registerAction: ReturnType<typeof vi.fn>;
    let dialogs: DialogService;
    let button: HTMLButtonElement;

    beforeEach(async () => {
        events = new Subject();
        registerAction = vi.fn();
        configureSettings(registerAction, events);
        dialogs = TestBed.inject(DialogService);
        dialogs.open(AudioSettingsDialogComponent);
        await TestBed.inject(ApplicationRef).whenStable();
        button = document.querySelector<HTMLButtonElement>('button.credits-open')!;
    });

    afterEach(() => {
        dialogs.closeAll();
        events.complete();
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        vi.restoreAllMocks();
    });

    it('is a keyed button in Settings', () => {
        expect(button).not.toBeNull();
        expect(button.type).toBe('button');
        expect(button.classList).toContain('pmd-button');
        expect(button.textContent?.trim()).toBe('story.settings.credits.open');
    });

    it('opens the Credits screen over Settings, which Done lands back in', async () => {
        button.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(document.querySelector('app-credits-dialog')).not.toBeNull();
        expect(document.querySelectorAll('.pmd-dialog-pane')).toHaveLength(2);
        document.querySelector<HTMLButtonElement>('app-credits-dialog .actions button')!.click();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(document.querySelector('app-credits-dialog')).toBeNull();
        expect(document.querySelector('app-audio-settings-dialog')).not.toBeNull();
    });

    it('is in the d-pad walk and A activates it', async () => {
        const open = vi.spyOn(dialogs, 'open');
        const pad = (which: number): void => {
            const registration = registerAction.mock.calls.find(([, binding]) => binding.gamepad.buttons.includes(which));
            expect(registration).toBeDefined();
            events.next({ type: 'down', action: registration![0] });
        };
        const focusables = [...document.querySelectorAll<HTMLElement>('.pmd-dialog-pane button, .pmd-dialog-pane input')];
        focusables[focusables.indexOf(button) - 1].focus();
        pad(LibGamepadButton.DPAD_DOWN);
        expect(document.activeElement).toBe(button);
        pad(LibGamepadButton.A);
        await TestBed.inject(ApplicationRef).whenStable();
        expect(open.mock.calls[0]?.[0]).toBe(CreditsDialogComponent);
    });
});
