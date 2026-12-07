import { TestBed } from '@angular/core/testing';
import { AudioSettingsService } from './audio-settings.service';

const STORAGE_KEY = 'pmd:audio-settings';

describe('AudioSettingsService: the quick mute and background mute', () => {
    let visibility: DocumentVisibilityState;
    const original = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');

    beforeEach(() => {
        visibility = 'visible';
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        Reflect.deleteProperty(document, 'visibilityState');
        if (original) Object.defineProperty(Document.prototype, 'visibilityState', original);
    });

    function service(): AudioSettingsService {
        return TestBed.inject(AudioSettingsService);
    }

    function setVisibility(next: DocumentVisibilityState): void {
        visibility = next;
        document.dispatchEvent(new Event('visibilitychange'));
    }

    it('starts unmuted, with background mute off (owner 2026-12-06)', () => {
        const settings = service();
        expect(settings.muted()).toBe(false);
        expect(settings.muteInBackground()).toBe(false);
        expect(settings.silenced()).toBe(false);
        expect(settings.musicGain()).toBeCloseTo(0.3 * 0.7);
        expect(settings.sfxGain()).toBeCloseTo(0.3);
    });

    it('silences both gains while muted, and leaves every slider where it was', () => {
        const settings = service();
        settings.setMaster(0.8);
        expect(settings.toggleMuted()).toBe(true);
        expect(settings.musicGain()).toBe(0);
        expect(settings.sfxGain()).toBe(0);
        expect(settings.master()).toBe(0.8);
        expect(settings.music()).toBe(0.7);
        expect(settings.sfx()).toBe(1);

        expect(settings.toggleMuted()).toBe(false);
        expect(settings.musicGain()).toBeCloseTo(0.8 * 0.7);
        expect(settings.sfxGain()).toBeCloseTo(0.8);
    });

    it('keeps the mute and the background setting across a reload', () => {
        const first = service();
        first.setMuted(true);
        first.setMuteInBackground(true);
        TestBed.resetTestingModule();

        const next = service();
        expect(next.muted()).toBe(true);
        expect(next.muteInBackground()).toBe(true);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ muted: true, muteInBackground: true });
    });

    it('reads a save from before the mute as unmuted, keeping its sliders', () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, master: 0.5, music: 0.4, sfx: 0.9 }));
        const settings = service();
        expect(settings.muted()).toBe(false);
        expect(settings.muteInBackground()).toBe(false);
        expect(settings.master()).toBe(0.5);
        expect(settings.musicGain()).toBeCloseTo(0.5 * 0.4);
    });

    it('ignores a stored mute that is not a boolean', () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, master: 0.5, music: 0.4, sfx: 0.9, muted: 'yes' }));
        expect(service().muted()).toBe(false);
    });

    it('is silent while the page is hidden only with background mute on', () => {
        const settings = service();
        settings.start();

        setVisibility('hidden');
        expect(settings.pageHidden()).toBe(true);
        expect(settings.silenced()).toBe(false);
        expect(settings.musicGain()).toBeGreaterThan(0);

        settings.setMuteInBackground(true);
        expect(settings.silenced()).toBe(true);
        expect(settings.musicGain()).toBe(0);
        expect(settings.sfxGain()).toBe(0);

        setVisibility('visible');
        expect(settings.silenced()).toBe(false);
        expect(settings.sfxGain()).toBeCloseTo(0.3);
    });

    it('reads the page as it is when started, so a game booted in a background tab starts silent', () => {
        visibility = 'hidden';
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, master: 0.3, music: 0.7, sfx: 1, muteInBackground: true }));
        const settings = service();
        settings.start();
        expect(settings.silenced()).toBe(true);
    });

    it('stays muted when the page comes back, if the player muted it', () => {
        const settings = service();
        settings.start();
        settings.setMuteInBackground(true);
        settings.setMuted(true);
        setVisibility('hidden');
        setVisibility('visible');
        expect(settings.silenced()).toBe(true);
    });

    it('arms the listener once, and lets it go when the injector is destroyed', () => {
        const add = vi.spyOn(document, 'addEventListener');
        const remove = vi.spyOn(document, 'removeEventListener');
        const settings = service();
        settings.start();
        settings.start();
        expect(add.mock.calls.filter(([type]) => type === 'visibilitychange')).toHaveLength(1);
        TestBed.resetTestingModule();
        expect(remove.mock.calls.filter(([type]) => type === 'visibilitychange')).toHaveLength(1);
        add.mockRestore();
        remove.mockRestore();
    });
});
