import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { AudioSettingsService } from '../../../../core/services/audio-settings/audio-settings.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { DEFAULT_INPUT_BINDINGS, GLOBAL_ACTIONS, INPUT_ACTIONS, findBindingConflict } from '../../../../shared/config/input-bindings.config';
import { ACTION_LABEL_KEYS } from '../../../../shared/lib/controls-labels/controls-labels';
import { HudDockComponent } from '../../../../shared/components/overlays/hud-dock/hud-dock.component';
import { HudDockService } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { fakeGamepad } from '../../../../../testing/fake-gamepad';
import { MuteShortcutComponent } from './mute-shortcut.component';

/** The shortcut beside the dock it puts its speaker into, as the game shell mounts them. */
@Component({
    standalone: true,
    imports: [HudDockComponent, MuteShortcutComponent],
    template: `<app-hud-dock /><app-mute-shortcut />`,
})
class ShellHost {}

describe('the quick mute (owner 2026-12-06)', () => {
    let fixture: ComponentFixture<ShellHost>;
    let settings: AudioSettingsService;
    let current: Gamepad;
    const original = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');

    beforeEach(() => {
        current = fakeGamepad();
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [current] });
        TestBed.configureTestingModule({
            imports: [ShellHost],
            providers: [
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, string>) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
            ],
        });
        fixture = TestBed.createComponent(ShellHost);
        fixture.detectChanges();
        settings = TestBed.inject(AudioSettingsService);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        if (original) Object.defineProperty(navigator, 'getGamepads', original);
        else Reflect.deleteProperty(navigator, 'getGamepads');
    });

    const root = () => fixture.nativeElement as HTMLElement;
    const indicator = () => root().querySelector<HTMLButtonElement>('app-hud-dock [data-testid="hud-dock-unmute"]');
    const status = () => root().querySelector('[data-testid="mute-status"]')!.textContent!.trim();

    function key(keyName: string, options: KeyboardEventInit = {}, target: Element = document.body): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...options });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event;
    }

    it('ships as Ctrl+M (Cmd+M on a Mac), a global action with no pad button, named in Controls', () => {
        expect(DEFAULT_INPUT_BINDINGS[INPUT_ACTIONS.AUDIO_MUTE]).toEqual({ keys: ['ctrl+m'], buttons: [] });
        expect(GLOBAL_ACTIONS).toContain(INPUT_ACTIONS.AUDIO_MUTE);
        expect(ACTION_LABEL_KEYS[INPUT_ACTIONS.AUDIO_MUTE]).toBe('story.controls.action.audioMute');
    });

    it('leaves M to the dungeon minimap and the song at home: neither takes the other route', () => {
        const map = DEFAULT_INPUT_BINDINGS;
        expect(findBindingConflict(map, INPUT_ACTIONS.AUDIO_MUTE, { key: 'ctrl+m' })).toBeNull();
        expect(findBindingConflict(map, INPUT_ACTIONS.AUDIO_MUTE, { key: 'm' })).toEqual({ action: INPUT_ACTIONS.HOME_SONG, group: 'plot' });
        expect(findBindingConflict(map, INPUT_ACTIONS.DUNGEON_MINIMAP, { key: 'm' })).toBeNull();
        expect(findBindingConflict(map, INPUT_ACTIONS.HOME_SONG, { key: 'm' })).toBeNull();
    });

    it('mutes on Ctrl+M and on Cmd+M, and turns sound back on with the next press', () => {
        const press = key('m', { ctrlKey: true });
        expect(press.defaultPrevented).toBe(true);
        expect(settings.muted()).toBe(true);
        expect(settings.musicGain()).toBe(0);
        expect(status()).toBe('story.settings.audio.mute.off');

        key('M', { metaKey: true });
        expect(settings.muted()).toBe(false);
        expect(settings.musicGain()).toBeGreaterThan(0);
        expect(status()).toBe('story.settings.audio.mute.on');
    });

    it('does nothing on a bare M, a repeat, a composition, or a press something else already took', () => {
        const prevented = new KeyboardEvent('keydown', { key: 'm', ctrlKey: true, bubbles: true, cancelable: true });
        prevented.preventDefault();
        document.body.dispatchEvent(prevented);
        for (const event of [
            key('m'),
            key('m', { ctrlKey: true, repeat: true }),
            key('m', { ctrlKey: true, isComposing: true }),
            key('m', { ctrlKey: true, altKey: true }),
        ]) {
            expect(event.defaultPrevented).toBe(false);
        }
        expect(settings.muted()).toBe(false);
    });

    it('mutes from a text field on the chord, but a bare key remapped here stays a letter there', () => {
        const field = document.createElement('input');
        document.body.append(field);
        field.focus();
        try {
            key('m', { ctrlKey: true }, field);
            expect(settings.muted()).toBe(true);

            TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.AUDIO_MUTE, { keys: ['k'] });
            fixture.detectChanges();
            expect(key('k', {}, field).defaultPrevented).toBe(false);
            expect(settings.muted()).toBe(true);
            key('k');
            expect(settings.muted()).toBe(false);
        } finally {
            field.remove();
        }
    });

    it('follows a remap: the new key mutes, Ctrl+M no longer does', () => {
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.AUDIO_MUTE, { keys: ['f7'] });
        fixture.detectChanges();
        expect(key('m', { ctrlKey: true }).defaultPrevented).toBe(false);
        expect(settings.muted()).toBe(false);
        key('F7');
        expect(settings.muted()).toBe(true);
    });

    it('shows a speaker in the HUD dock only while muted, named with its key, and pressing it turns sound back on', () => {
        expect(indicator()).toBeNull();
        key('m', { ctrlKey: true });
        const button = indicator()!;
        expect(button).not.toBeNull();
        expect(button.querySelector('app-hud-icon')).not.toBeNull();
        expect(button.textContent).toContain('story.settings.audio.mute.indicator');
        expect(button.getAttribute('aria-label')).toBe('story.settings.audio.mute.unmuteKey {"key":"story.controls.key.ctrl + M"}');

        button.click();
        fixture.detectChanges();
        expect(settings.muted()).toBe(false);
        expect(indicator()).toBeNull();
        expect(status()).toBe('story.settings.audio.mute.on');
    });

    it('names the speaker without a key when the mute has none', () => {
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.AUDIO_MUTE, { keys: [] });
        settings.setMuted(true);
        fixture.detectChanges();
        expect(indicator()!.getAttribute('aria-label')).toBe('story.settings.audio.mute.unmute');
    });

    it('shows the speaker for a mute kept from an earlier visit', () => {
        settings.setMuted(true);
        fixture.detectChanges();
        expect(indicator()).not.toBeNull();
    });

    it('toggles once per press of a pad button the player bound, holding included', () => {
        const pad = TestBed.inject(LibGamepadService);
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.AUDIO_MUTE, { buttons: [LibGamepadButton.L3] });
        fixture.detectChanges();
        const frame = (pressed: boolean) => {
            current = fakeGamepad(pressed ? { [LibGamepadButton.L3]: 1 } : {});
            pad['poll']();
        };
        frame(false);
        frame(true);
        expect(settings.muted()).toBe(true);
        frame(true);
        expect(settings.muted()).toBe(true);
        frame(false);
        frame(true);
        expect(settings.muted()).toBe(false);
    });

    it('docks the speaker out of the dock row, so muting moves no other HUD (owner 2026-12-09)', () => {
        settings.setMuted(true);
        fixture.detectChanges();
        expect(root().querySelector('app-hud-dock .hud-dock-float [data-testid="hud-dock-unmute"]')).not.toBeNull();
        expect(TestBed.inject(HudDockService).endItems()).toHaveLength(0);
    });

    it('follows a mute pressed in another tab of the game, without saying it here', () => {
        settings.start();
        const record = (muted: boolean) =>
            JSON.stringify({ v: 3, master: 0.3, music: 0.7, sfx: 1, muted, muteInBackground: true });
        window.dispatchEvent(new StorageEvent('storage', { key: 'pmd:audio-settings', newValue: record(true) }));
        fixture.detectChanges();
        expect(settings.muted()).toBe(true);
        expect(indicator()).not.toBeNull();
        expect(status()).toBe('');

        window.dispatchEvent(new StorageEvent('storage', { key: 'pmd:audio-settings', newValue: record(false) }));
        fixture.detectChanges();
        expect(indicator()).toBeNull();
        expect(status()).toBe('');
    });
});
