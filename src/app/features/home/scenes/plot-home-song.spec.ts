import { Injector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { CAMP_BGM, NIGHT_BGM, PLOT_BGM } from '../../../shared/config/music-registry';
import { terrainFor } from '../../../shared/config/terrain-registry';
import { newYorkTime } from '../../../../testing/civil-time';
import { HomeSongDialogComponent } from '../ui/dialog/home-song-dialog/home-song-dialog.component';
import { PlotScene } from './plot.scene';

/** The plot at an hour, over the real `mapMusic` and the real watcher; the music is a recorder. */
function plot(hour: number) {
    const choice = signal<string | null>(null);
    const visiting = signal(false);
    let playing: string | null = null;
    const music = { current: () => playing, play: vi.fn((track: string, _opts?: object) => { playing = track; return Promise.resolve(); }) };
    const open = vi.fn(() => ({ closed: { subscribe: vi.fn() } }));
    let opener: (() => void) | null = null;
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        descriptor: { ...terrainFor('forest').descriptor, lighting: {} },
        lightingClock: { now: () => newYorkTime(2026, 9, 3, hour), profile: (profile: object) => profile },
        placeSound: { placeMusic: () => null },
        visits: { readOnly: visiting },
        mapPreview: { active: () => false },
        homeSong: { choice, track: choice, setOpener: (next: () => void) => { opener = next; return () => { opener = null; }; } },
        musicService: music,
        injector: TestBed.inject(Injector),
        scene: { isActive: () => true },
        editor: { open: () => false },
        dialogService: { open, hasOpenDialogs: () => false },
        busyUntilClosed: vi.fn(),
    });
    const call = (name: string) => (Reflect.get(scene, name) as () => unknown).call(scene);
    const arrive = () => { playing = call('mapMusic') as string; call('watchHomeSong'); TestBed.tick(); };
    return {
        scene, choice, visiting, music, open, arrive, call,
        press: () => opener?.(),
        offered: () => opener !== null,
        choose: (track: string | null) => { choice.set(track); TestBed.tick(); },
        playing: () => playing,
        play: (track: string) => { playing = track; },
    };
}

describe('the song at home, on the plot', () => {
    it('is the place\'s own until one is chosen: the camp\'s by day, the night\'s after dark', () => {
        expect(plot(12).call('mapMusic')).toBe(CAMP_BGM);
        expect(plot(23).call('mapMusic')).toBe(NIGHT_BGM);
    });

    it('changes at once to the one chosen, by night too, and back to the night song', () => {
        const home = plot(23);
        home.arrive();
        expect(home.music.play).not.toHaveBeenCalled();
        home.choose(PLOT_BGM);
        const { crossfadeMs } = BALANCE.homeSong;
        expect(home.music.play).toHaveBeenLastCalledWith(PLOT_BGM, { crossfadeMs, fadeInMs: crossfadeMs });
        // The night's own check leaves the chosen song playing.
        home.call('followHourMusic');
        expect(home.playing()).toBe(PLOT_BGM);
        home.choose(null);
        expect(home.playing()).toBe(NIGHT_BGM);
    });

    it('is never the host\'s: a visit plays the place\'s own song', () => {
        const home = plot(12);
        home.choice.set(PLOT_BGM);
        home.arrive();
        expect(home.playing()).toBe(PLOT_BGM);
        expect(home.offered()).toBe(true);
        home.visiting.set(true);
        TestBed.tick();
        expect(home.playing()).toBe(CAMP_BGM);
        expect(home.offered(), 'no button for it').toBe(false);
        home.call('openHomeSongs');
        expect(home.open).not.toHaveBeenCalled();
        home.visiting.set(false);
        TestBed.tick();
        expect(home.offered()).toBe(true);
    });

    it('leaves a story\'s score and a room\'s own track alone', () => {
        const home = plot(12);
        home.arrive();
        home.play('explorers_of_sky/1-26-team-skull');
        home.choose(PLOT_BGM);
        expect(home.music.play).not.toHaveBeenCalled();
        home.play(CAMP_BGM);
        Object.assign(home.scene, { roomBgmPlaying: true });
        home.choose(NIGHT_BGM);
        expect(home.music.play).not.toHaveBeenCalled();
    });

    it('opens the choice from the button, but not over a scene, the editor or another window', () => {
        const home = plot(12);
        home.arrive();
        home.press();
        expect(home.open).toHaveBeenCalledExactlyOnceWith(HomeSongDialogComponent, expect.anything());
        for (const held of [{ cutsceneActive: true }, { departing: true }, { dialogBusy: true }, { editor: { open: () => true } }]) {
            const busy = plot(12);
            busy.arrive();
            Object.assign(busy.scene, held);
            busy.press();
            expect(busy.open, Object.keys(held)[0]).not.toHaveBeenCalled();
        }
    });
});
