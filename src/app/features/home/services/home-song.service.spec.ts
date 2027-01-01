import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { enTranslation } from '../../../../testing/fakes/translation';
import { MusicService } from '../../../core/services/music/music.service';
import { CAMP_BGM, NIGHT_BGM, PLOT_BGM } from '../../../shared/config/music-registry';
import { HOME_SONG_KEY, HomeSongService, homeSongChange } from './home-song.service';

afterEach(() => vi.restoreAllMocks());

function build(playing: string | null = CAMP_BGM) {
    TestBed.resetTestingModule();
    const track = signal(playing);
    TestBed.configureTestingModule({
        providers: [
            { provide: MusicService, useValue: { track } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    return { track, songs: TestBed.inject(HomeSongService) };
}

describe('the song at home', () => {
    it('is nobody\'s choice at first, then what was chosen, remembered on the device', () => {
        const { songs } = build();
        expect(songs.choice()).toBeNull();
        expect(songs.track()).toBeNull();
        songs.choose('base');
        expect(songs.track()).toBe(PLOT_BGM);
        expect(build().songs.choice()).toBe('base');
        songs.choose('camp');
        expect(build().songs.track()).toBe(CAMP_BGM);
        songs.choose(null);
        expect(localStorage.getItem(HOME_SONG_KEY)).toBeNull();
        expect(build().songs.choice()).toBeNull();
    });

    it('drops a stored word it does not know, and lives with blocked storage', () => {
        localStorage.setItem(HOME_SONG_KEY, 'polka');
        expect(build().songs.choice()).toBeNull();
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        const { songs } = build();
        songs.choose('base');
        expect(songs.track()).toBe(PLOT_BGM);
    });

    it('says which song plays now, not which was chosen', () => {
        const { songs, track } = build();
        expect(songs.buttonLabel()).toBe('Song: Wayfarer\'s Rest');
        track.set(NIGHT_BGM);
        expect(songs.playingLine()).toBe('Playing now: Realm of Sovereign Grimoire');
        track.set(PLOT_BGM);
        expect(songs.playingLine()).toBe('Playing now: Rescue Team Base');
        track.set('explorers_of_sky/1-26-team-skull');
        expect(songs.buttonLabel()).toBe('Home music');
        expect(songs.playingLine()).toBe('Another song is playing. Your choice comes back after it.');
        track.set(null);
        expect(songs.playingLine()).toBe('No song is playing.');
    });

    it('opens in the scene that is up, and a scene leaving late takes back only its own way in', () => {
        const { songs } = build();
        const [first, second] = [vi.fn(), vi.fn()];
        songs.openMenu();
        expect(songs.offered(), 'no home to be in').toBe(false);
        const release = songs.setOpener(first);
        const releaseSecond = songs.setOpener(second);
        release();
        expect(songs.offered()).toBe(true);
        songs.openMenu();
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledOnce();
        releaseSecond();
        expect(songs.offered()).toBe(false);
    });
});

describe('homeSongChange', () => {
    it('moves the music between the home\'s own songs, and leaves any other, and silence, alone', () => {
        expect(homeSongChange(PLOT_BGM, CAMP_BGM)).toBe(PLOT_BGM);
        expect(homeSongChange(CAMP_BGM, NIGHT_BGM)).toBe(CAMP_BGM);
        expect(homeSongChange(PLOT_BGM, PLOT_BGM)).toBeNull();
        expect(homeSongChange(PLOT_BGM, 'explorers_of_sky/1-26-team-skull')).toBeNull();
        expect(homeSongChange(PLOT_BGM, null)).toBeNull();
    });
});
