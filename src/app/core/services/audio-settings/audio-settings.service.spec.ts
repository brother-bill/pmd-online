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

    it('starts unmuted, with background mute ON (owner 2026-12-10)', () => {
        const settings = service();
        expect(settings.muted()).toBe(false);
        expect(settings.muteInBackground()).toBe(true);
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

    it('keeps the mute and the background setting across a reload, a deliberate off included', () => {
        const first = service();
        first.setMuted(true);
        first.setMuteInBackground(false);
        TestBed.resetTestingModule();

        const next = service();
        expect(next.muted()).toBe(true);
        expect(next.muteInBackground()).toBe(false);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ v: 3, muted: true, muteInBackground: false });
    });

    it('reads a save from before the mute as unmuted with background mute on, keeping its sliders', () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, master: 0.5, music: 0.4, sfx: 0.9 }));
        const settings = service();
        expect(settings.muted()).toBe(false);
        expect(settings.muteInBackground()).toBe(true);
        expect(settings.master()).toBe(0.5);
        expect(settings.musicGain()).toBeCloseTo(0.5 * 0.4);
    });

    it('turns background mute on once for a v2 save, whose stored off was the old default and never a choice', () => {
        // Every v2 write stored muteInBackground: false, and v2 had no row to set it.
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({ v: 2, master: 0.5, music: 0.4, sfx: 0.9, muted: true, muteInBackground: false }),
        );
        const settings = service();
        expect(settings.muteInBackground()).toBe(true);
        expect(settings.muted()).toBe(true);
        expect(settings.master()).toBe(0.5);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
            v: 3,
            master: 0.5,
            music: 0.4,
            sfx: 0.9,
            muted: true,
            muteInBackground: true,
        });
    });

    it('keeps a v3 save that turned background mute off, and writes nothing at boot', () => {
        const record = { v: 3, master: 0.5, music: 0.4, sfx: 0.9, muted: false, muteInBackground: false };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
        const write = vi.spyOn(Storage.prototype, 'setItem');
        const settings = service();
        expect(settings.muteInBackground()).toBe(false);
        expect(write).not.toHaveBeenCalled();
        write.mockRestore();
    });

    it('still re-baselines master for a v1 save, and turns background mute on with it', () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ master: 1, music: 0.4, sfx: 0.9, muteInBackground: false }));
        const settings = service();
        expect(settings.master()).toBe(0.3);
        expect(settings.music()).toBe(0.4);
        expect(settings.muteInBackground()).toBe(true);
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ v: 3, master: 0.3, muteInBackground: true });
    });

    it('ignores a stored mute that is not a boolean', () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, master: 0.5, music: 0.4, sfx: 0.9, muted: 'yes' }));
        expect(service().muted()).toBe(false);
    });

    it('is silent while the page is hidden only with background mute on', () => {
        const settings = service();
        settings.start();
        settings.setMuteInBackground(false);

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
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 3, master: 0.3, music: 0.7, sfx: 1, muteInBackground: true }));
        const settings = service();
        settings.start();
        expect(settings.silenced()).toBe(true);
    });

    it('is silent in the background by default, with nothing stored', () => {
        visibility = 'hidden';
        const settings = service();
        settings.start();
        expect(settings.silenced()).toBe(true);
        setVisibility('visible');
        expect(settings.silenced()).toBe(false);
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

    describe('leaving and coming back, told inside the event', () => {
        function listening(): boolean[] {
            const told: boolean[] = [];
            const settings = service();
            settings.start();
            settings.onBackgroundSilence(silenced => told.push(silenced));
            return told;
        }

        it('tells a listener before the event is over, and once per change', () => {
            const told = listening();
            setVisibility('hidden');
            expect(told).toEqual([true]);
            window.dispatchEvent(new Event('pagehide'));
            expect(told).toEqual([true]);
            setVisibility('visible');
            expect(told).toEqual([true, false]);
        });

        it.each([
            ['pagehide', 'pageshow', () => window],
            ['freeze', 'resume', () => document],
        ] as const)('takes %s without a visibilitychange as leaving, and %s as coming back', (away, back, target) => {
            const told = listening();
            target().dispatchEvent(new Event(away));
            expect(service().silenced()).toBe(true);
            target().dispatchEvent(new Event(back));
            expect(told).toEqual([true, false]);
        });

        it('stays away on a return event while the page is still hidden', () => {
            const told = listening();
            setVisibility('hidden');
            window.dispatchEvent(new Event('pageshow'));
            expect(told).toEqual([true]);
        });

        it.each(['focus', 'pointerdown', 'keydown'])('a %s in front of the player ends a silence whose return was missed', type => {
            const told = listening();
            window.dispatchEvent(new Event('pagehide'));
            window.dispatchEvent(new Event(type));
            expect(told).toEqual([true, false]);
        });

        it('says nothing with the setting off, and follows the setting on a hidden page', () => {
            const told = listening();
            service().setMuteInBackground(false);
            setVisibility('hidden');
            expect(told).toEqual([]);
            service().setMuteInBackground(true);
            service().setMuteInBackground(false);
            expect(told).toEqual([true, false]);
        });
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

describe('AudioSettingsService: every open tab follows the quick mute (owner 2026-12-09)', () => {
    afterEach(() => TestBed.resetTestingModule());

    /** What the browser fires in THIS tab when another tab of the origin writes the record. */
    function otherTabWrites(record: object | string | null, key: string | null = STORAGE_KEY): void {
        const newValue = record === null ? null : typeof record === 'string' ? record : JSON.stringify(record);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
    }

    function started(): AudioSettingsService {
        const settings = TestBed.inject(AudioSettingsService);
        settings.start();
        return settings;
    }

    it('mutes when another tab mutes, and turns sound back on when it does', () => {
        const settings = started();
        otherTabWrites({ v: 3, master: 0.3, music: 0.7, sfx: 1, muted: true, muteInBackground: true });
        expect(settings.muted()).toBe(true);
        expect(settings.musicGain()).toBe(0);
        expect(settings.sfxGain()).toBe(0);

        otherTabWrites({ v: 3, master: 0.3, music: 0.7, sfx: 1, muted: false, muteInBackground: true });
        expect(settings.muted()).toBe(false);
        expect(settings.sfxGain()).toBeCloseTo(0.3);
    });

    it('takes the sliders and the background switch too, so its own next write cannot put old levels back', () => {
        const settings = started();
        otherTabWrites({ v: 3, master: 0.9, music: 0.2, sfx: 0.5, muted: false, muteInBackground: false });
        expect(settings.master()).toBe(0.9);
        expect(settings.music()).toBe(0.2);
        expect(settings.sfx()).toBe(0.5);
        expect(settings.muteInBackground()).toBe(false);

        settings.toggleMuted();
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
            v: 3,
            master: 0.9,
            music: 0.2,
            sfx: 0.5,
            muted: true,
            muteInBackground: false,
        });
    });

    it("keeps its own background switch when a tab still on the old build writes a v2 record", () => {
        const settings = started();
        settings.setMuteInBackground(false);
        otherTabWrites({ v: 2, master: 0.6, music: 0.7, sfx: 1, muted: true, muteInBackground: true });
        expect(settings.muteInBackground()).toBe(false);
        expect(settings.muted()).toBe(true);
        expect(settings.master()).toBe(0.6);
    });

    it('does not write back what it took, so two tabs never echo', () => {
        const settings = started();
        const write = vi.spyOn(Storage.prototype, 'setItem');
        otherTabWrites({ v: 3, master: 0.3, music: 0.7, sfx: 1, muted: true });
        expect(settings.muted()).toBe(true);
        expect(write).not.toHaveBeenCalled();
        write.mockRestore();
    });

    it('ignores another key, a cleared storage and a record it cannot read', () => {
        const settings = started();
        otherTabWrites({ muted: true }, 'pmd:something-else');
        otherTabWrites(null, null);
        otherTabWrites(null);
        otherTabWrites('{not json');
        otherTabWrites({ v: 3, master: 'loud', muted: 'yes' });
        expect(settings.muted()).toBe(false);
        expect(settings.master()).toBe(0.3);
    });

    it('hears nothing before start(), and stops hearing when the injector is destroyed', () => {
        const settings = TestBed.inject(AudioSettingsService);
        otherTabWrites({ v: 3, master: 0.3, music: 0.7, sfx: 1, muted: true });
        expect(settings.muted()).toBe(false);

        const remove = vi.spyOn(window, 'removeEventListener');
        settings.start();
        TestBed.resetTestingModule();
        expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
        remove.mockRestore();
        otherTabWrites({ v: 3, master: 0.3, music: 0.7, sfx: 1, muted: true });
        expect(settings.muted()).toBe(false);
    });
});
