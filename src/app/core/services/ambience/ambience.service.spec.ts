import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    installFakeAudioContext,
    stubMediaElementPlayback,
    type FakeAudioHarness,
    type FakeGainNode,
} from '../../../../testing/fake-audio-context';
import { BALANCE } from '../../../shared/config/balance.config';
import { AudioGraphService } from '../audio-graph/audio-graph.service';
import { AudioSettingsService } from '../audio-settings/audio-settings.service';
import { MUSIC_BASE_VOLUME, MusicService } from '../music/music.service';
import { SceneService } from '../scene/scene.service';
import { ambienceTracks, catalogTrack } from '../../../shared/config/music-catalog';
import { AMBIENCE_BGM, HUB_BGM, SOUTH_BGM } from '../../../shared/config/music-registry';
import { AMBIENCE_REGISTRY, AMBIENCE_TRACKS } from './ambience-registry';
import type { AmbienceId, AmbienceTrack } from './ambience-registry';
import { AmbienceService } from './ambience.service';

/** The loops ticket #6495 names (doc 70 §14 item 18, doc 71 §15 item 18), besides the summit's wind. */
const ACTS_3_AND_4_BEDS: readonly AmbienceId[] = [
    'clocks-out-of-step',
    'halfturn-river',
    'spacial-rift',
    'abyss-backwards-wind',
    'nightmare-sleepers',
    'crater-rumble',
    'plateau-wind',
    'observatory-snow',
    'evensong-evening',
    'barley-wind',
    'orchard-hooves',
    'lastlight-cliff',
    'loyal-chains',
    'hiding-forest',
    'crowd-cobbles',
    'silent-chimes',
    'well-voices',
];

/**
 * The ambient beds (owner R21 point 33; owner 2026-11-28): the sea at the
 * Landing, the lake at the pond. A loop at a track's base × row level ×
 * master × music, through the graph's gain (never `el.volume`, which iOS
 * ignores), fading in and out; the place's library track as its music; the
 * loop ducked under any other music; and every claim let go when the next
 * scene visit starts (owner playtest 2026-11-29).
 */
describe('AmbienceService', () => {
    /** Loops only: the loop's own behavior, with no music moving. */
    const SHIPPED: readonly AmbienceTrack[] = [
        { id: 'beach-waves', kind: 'sea', file: 'sound/ambience/beach-waves.mp3', shipped: true, level: 0.5 },
        { id: 'halfturn-river', kind: 'river', file: 'sound/ambience/halfturn-river.mp3', shipped: true, level: 0.25 },
    ];
    const SEA_TRACK = 'rescue_team_dx/1-69-friend-area-southern-island';
    const LAKE_TRACK = 'rescue_team_dx/1-75-friend-area-healing-forest';
    /** Loops with the place's music over them, as the game ships. */
    const PLACES: readonly AmbienceTrack[] = [
        { ...SHIPPED[0], music: SEA_TRACK },
        { ...SHIPPED[1], music: LAKE_TRACK },
    ];

    let audio: FakeAudioHarness;
    let restoreMedia: () => void;
    let played: string[];
    let paused: string[];

    /** The loop's gain at the shipped defaults (master 30%, music 70%) unless told otherwise. */
    function loopGain(level: number, master = 0.3, music = 0.7): number {
        return MUSIC_BASE_VOLUME * level * master * music;
    }

    /** A new scene visit, as `BaseScene.init` publishes it. */
    function startVisit(): void {
        TestBed.inject(SceneService).setCurrentScene({} as never);
    }

    beforeEach(() => {
        localStorage.clear();
        vi.useFakeTimers();
        audio = installFakeAudioContext();
        restoreMedia = stubMediaElementPlayback();
        played = [];
        paused = [];
        const proto = HTMLMediaElement.prototype as unknown as Record<string, unknown>;
        proto['play'] = function play(this: HTMLMediaElement): Promise<void> {
            played.push(this.src);
            return Promise.resolve();
        };
        proto['pause'] = function pause(this: HTMLMediaElement): void {
            paused.push(this.src);
        };
    });

    afterEach(() => {
        // The service lets its elements go on teardown: while playback is still stubbed.
        TestBed.resetTestingModule();
        audio.restore();
        restoreMedia();
        vi.useRealTimers();
    });

    async function setup(tracks: readonly AmbienceTrack[] = SHIPPED) {
        TestBed.configureTestingModule({ providers: [{ provide: AMBIENCE_REGISTRY, useValue: tracks }] });
        const graph = TestBed.inject(AudioGraphService);
        await graph.unlock();
        const settings = TestBed.inject(AudioSettingsService);
        const music = TestBed.inject(MusicService);
        const ambience = TestBed.inject(AmbienceService);
        ambience.start();
        TestBed.tick();
        return { ambience, settings, music };
    }

    /** The gain the bed streaming `file` runs through. */
    function gainOf(file: string): FakeGainNode {
        const ctx = audio.context();
        const at = ctx.sources.findIndex(source => source.mediaElement.src.endsWith(file));
        const gain = ctx.gains[at];
        if (at < 0 || !gain) throw new Error(`${file} was never routed`);
        return gain;
    }

    async function settle(ms: number) {
        await vi.advanceTimersByTimeAsync(ms);
    }

    it('swells a bed in from silence to a track\'s base × row level × master × music, on the gain', async () => {
        const { ambience, settings } = await setup();
        settings.setMaster(0.8);
        settings.setMusic(0.5);

        ambience.play('beach-waves');
        expect(played.at(-1)).toContain('sound/ambience/beach-waves.mp3');
        const gain = gainOf('beach-waves.mp3');
        expect(gain.gain.ramps().at(-1)?.value).toBeCloseTo(loopGain(0.5, 0.8, 0.5), 5);

        await settle(BALANCE.ambience.fadeInMs);
        expect(gain.gain.value).toBeCloseTo(0.35 * 0.5 * 0.8 * 0.5, 5);
        expect(audio.context().sources.at(-1)?.mediaElement.volume).toBe(1);
    });

    it('carries a loop with a seam over its end on a second element: the next pass rises as this one falls', async () => {
        const seamMs = 1_500;
        const { ambience, settings } = await setup([{ ...SHIPPED[0], seamMs }]);
        ambience.play('beach-waves');
        await settle(BALANCE.ambience.fadeInMs);
        const elements = () => audio.context().sources.map(source => source.mediaElement as HTMLAudioElement);
        const gains = () => audio.context().gains.slice(0, elements().length).map(gain => gain.gain);
        const at = (el: HTMLAudioElement, seconds: number) => {
            Object.defineProperties(el, {
                duration: { configurable: true, value: 90 },
                paused: { configurable: true, value: false },
                currentTime: { configurable: true, writable: true, value: seconds },
            });
            el.dispatchEvent(new Event('timeupdate'));
        };
        const [first] = elements();
        at(first, 45);
        expect(elements()).toHaveLength(1);
        at(first, 88.4);
        expect(elements()).toHaveLength(2);
        const [, second] = elements();
        expect(played).toHaveLength(1);
        at(first, 88.5);
        await settle(110);
        expect(played).toHaveLength(2);
        expect(paused).toHaveLength(0);
        await settle(seamMs);
        // The second pass is at the loop's level, the first is silent and stopped.
        expect(gains()[1].value).toBeCloseTo(loopGain(0.5), 5);
        expect(gains()[0].value).toBe(0);
        expect(paused).toHaveLength(1);
        // The sliders reach the pass that sounds, and it is the one that is let go.
        settings.setMusic(0.35);
        TestBed.tick();
        expect(gains()[1].value).toBeCloseTo(loopGain(0.5, 0.3, 0.35), 5);
        ambience.stop('beach-waves');
        Object.defineProperty(second, 'paused', { configurable: true, value: false });
        await settle(BALANCE.ambience.fadeOutMs + 50);
        expect(paused).toHaveLength(2);
        expect(ambience.probe().claims).toEqual([]);
    });

    it('loops, and asks for CORS before the source (a tainted element is silent through the graph)', async () => {
        const { ambience } = await setup();
        ambience.play('beach-waves');
        const el = audio.context().sources.at(-1)?.mediaElement;
        expect(el?.loop).toBe(true);
        expect(el?.crossOrigin).toBe('anonymous');
    });

    it('follows the master and music sliders live, and goes silent with either at 0 (no slider of its own)', async () => {
        const { ambience, settings } = await setup();
        ambience.play('beach-waves');
        await settle(BALANCE.ambience.fadeInMs);
        const gain = gainOf('beach-waves.mp3');

        settings.setMusic(0.4);
        TestBed.tick();
        expect(gain.gain.value).toBeCloseTo(loopGain(0.5, 0.3, 0.4), 5);

        settings.setMusic(0);
        TestBed.tick();
        expect(gain.gain.value).toBe(0);

        settings.setMusic(1);
        settings.setMaster(0);
        TestBed.tick();
        expect(gain.gain.value).toBe(0);

        settings.setMaster(0.3);
        settings.setSfx(0);
        TestBed.tick();
        // The SFX slider is not the bed's.
        expect(gain.gain.value).toBeCloseTo(loopGain(0.5, 0.3, 1), 5);
    });

    it('at master 10% the loop\'s gain is exactly a tenth of its gain at 100% (owner playtest 2026-11-29)', async () => {
        const { ambience, settings } = await setup();
        settings.setMusic(1);
        settings.setMaster(1);
        ambience.play('beach-waves');
        await settle(BALANCE.ambience.fadeInMs);
        const gain = gainOf('beach-waves.mp3');
        const full = gain.gain.value;
        expect(full).toBeCloseTo(MUSIC_BASE_VOLUME * 0.5, 5);

        settings.setMaster(0.1);
        TestBed.tick();
        expect(gain.gain.value / full).toBeCloseTo(0.1, 5);
        // Nothing past the gain: the element itself is left wide open.
        expect(audio.context().sources.at(-1)?.mediaElement.volume).toBe(1);
    });

    it('never adds gain over a track: every row\'s level is at most 1', () => {
        for (const track of AMBIENCE_TRACKS) {
            expect(track.level, track.id).toBeGreaterThan(0);
            expect(track.level, track.id).toBeLessThanOrEqual(1);
        }
    });

    it('lands on a slider moved during the swell', async () => {
        const { ambience, settings } = await setup();
        ambience.play('beach-waves');
        settings.setMusic(0.5);
        TestBed.tick();
        await settle(BALANCE.ambience.fadeInMs);
        expect(gainOf('beach-waves.mp3').gain.value).toBeCloseTo(loopGain(0.5, 0.3, 0.5), 5);
    });

    it('ebbs a bed out on stop, then pauses it', async () => {
        const { ambience } = await setup();
        ambience.play('beach-waves');
        await settle(BALANCE.ambience.fadeInMs);

        ambience.stop('beach-waves');
        expect(ambience.current()).toBeNull();
        expect(paused).toEqual([]);
        await settle(BALANCE.ambience.fadeOutMs);
        expect(gainOf('beach-waves.mp3').gain.value).toBe(0);
        expect(paused.at(-1)).toContain('beach-waves.mp3');
    });

    it('a play during the ebb keeps the bed going (a quick leave and return)', async () => {
        const { ambience } = await setup();
        ambience.play('beach-waves');
        await settle(BALANCE.ambience.fadeInMs);
        ambience.stop('beach-waves');
        await settle(BALANCE.ambience.fadeOutMs / 2);
        ambience.play('beach-waves');
        await settle(BALANCE.ambience.fadeOutMs + BALANCE.ambience.fadeInMs);

        expect(paused).toEqual([]);
        expect(gainOf('beach-waves.mp3').gain.value).toBeCloseTo(loopGain(0.5), 5);
        // One element for the session, never re-tapped.
        expect(audio.context().sources).toHaveLength(1);
    });

    it('the pond replaces the sea while it is up and gives it back after', async () => {
        const { ambience } = await setup();
        ambience.play('beach-waves');
        await settle(BALANCE.ambience.fadeInMs);

        ambience.play('halfturn-river');
        expect(ambience.current()).toBe('halfturn-river');
        await settle(BALANCE.ambience.fadeInMs);
        expect(gainOf('halfturn-river.mp3').gain.value).toBeCloseTo(loopGain(0.25), 5);
        expect(gainOf('beach-waves.mp3').gain.value).toBe(0);
        expect(paused.at(-1)).toContain('beach-waves.mp3');

        ambience.stop('halfturn-river');
        expect(ambience.current()).toBe('beach-waves');
        await settle(BALANCE.ambience.fadeInMs);
        expect(gainOf('beach-waves.mp3').gain.value).toBeCloseTo(loopGain(0.5), 5);
        expect(gainOf('halfturn-river.mp3').gain.value).toBe(0);
    });

    it('claims are idempotent: a second play moves a bed up, a stop of nothing does nothing', async () => {
        const { ambience } = await setup();
        ambience.stop('halfturn-river');
        ambience.play('beach-waves');
        ambience.play('halfturn-river');
        ambience.play('beach-waves');
        expect(ambience.current()).toBe('beach-waves');
        ambience.stop('beach-waves');
        expect(ambience.current()).toBe('halfturn-river');
        ambience.stop('halfturn-river');
        expect(ambience.current()).toBeNull();
    });

    it('an unshipped loop is claimed but never fetched, and the place under it falls quiet while it is the place', async () => {
        const { ambience } = await setup([SHIPPED[0], { ...SHIPPED[1], shipped: false }]);
        ambience.play('beach-waves');
        await settle(BALANCE.ambience.fadeInMs);
        ambience.play('halfturn-river');
        expect(ambience.isClaimed('halfturn-river')).toBe(true);
        expect(ambience.current()).toBeNull();
        expect(played.some(src => src.includes('halfturn-river'))).toBe(false);
        await settle(BALANCE.ambience.fadeOutMs);
        expect(paused.at(-1)).toContain('beach-waves.mp3');

        ambience.stop('halfturn-river');
        expect(ambience.current()).toBe('beach-waves');
    });

    it('a bed the autoplay policy refused starts on the next gesture, if still wanted', async () => {
        const { ambience } = await setup();
        const proto = HTMLMediaElement.prototype as unknown as Record<string, unknown>;
        let refuse = true;
        proto['play'] = function play(this: HTMLMediaElement): Promise<void> {
            played.push(this.src);
            if (refuse) return Promise.reject(Object.assign(new Error('no gesture'), { name: 'NotAllowedError' }));
            return Promise.resolve();
        };
        ambience.play('beach-waves');
        await settle(0);
        expect(played).toHaveLength(1);

        refuse = false;
        window.dispatchEvent(new KeyboardEvent('keydown'));
        await settle(0);
        expect(played).toHaveLength(2);
        // …once: the retry unhooks itself.
        window.dispatchEvent(new KeyboardEvent('keydown'));
        expect(played).toHaveLength(2);
    });

    it('the two place loops are shipped (the summit\'s wind since 2026-12-20, the beach\'s waves since 2026-12-30), each under the place\'s own music', () => {
        const places = AMBIENCE_TRACKS.filter(track => track.file && !ACTS_3_AND_4_BEDS.includes(track.id));
        expect(places.map(track => track.id).sort()).toEqual(['beach-waves', 'summit-wind']);
        for (const track of places) {
            expect(track.file?.startsWith('sound/ambience/'), track.id).toBe(true);
            expect(track.shipped, track.id).toBe(true);
            const music = track.music ? catalogTrack(track.music) : undefined;
            expect(music?.uses, track.id).toContain('ambience');
            expect(ambienceTracks(track.kind).map(t => t.id), track.id).toContain(track.music);
        }
        expect(AMBIENCE_TRACKS.find(t => t.id === 'beach-waves')?.music).toBe(AMBIENCE_BGM.landingSea);
    });

    it("plays the beach's waves at the very gain its song has: the file is mastered for that (the owner's ear, 2026-12-30)", async () => {
        const waves = AMBIENCE_TRACKS.find(track => track.id === 'beach-waves')!;
        expect(waves.level).toBe(1);
        const { ambience, settings } = await setup(AMBIENCE_TRACKS);
        ambience.play('beach-waves');
        await settle(BALANCE.ambience.fadeInMs + 100);
        const [bed] = ambience.probe().loops;
        expect(bed.gain).toBeCloseTo(MUSIC_BASE_VOLUME * settings.musicGain(), 5);
    });

    it('never plays the generated sea and lake loops the owner turned down', () => {
        expect(AMBIENCE_TRACKS.map(track => track.file).filter(file => /landing-sea|pond-lake/.test(file ?? ''))).toEqual([]);
    });

    it('the Acts 3 and 4 beds (ticket #6495) are pure loops in the ambience folder, each shipped under its own key', () => {
        expect(AMBIENCE_TRACKS.map(track => track.id)).toEqual(expect.arrayContaining([...ACTS_3_AND_4_BEDS]));
        for (const id of ACTS_3_AND_4_BEDS) {
            const track = AMBIENCE_TRACKS.find(row => row.id === id);
            expect(track?.file, id).toBe(`sound/ambience/${id}.mp3`);
            // A pure loop: no music of its own, so the beat's track or the
            // Keeper's is never replaced by it (it ducks under them).
            expect(track?.music, id).toBeUndefined();
            expect(track?.level, id).toBeLessThanOrEqual(1);
            // On the CDN since 2026-12-20 (cdn-keys.json records each).
            expect(track?.shipped, id).toBe(true);
        }
    });

    describe('the place\'s music (owner 2026-11-28)', () => {
        /** The loop's gain for `file`, once the swell is over. */
        async function swollen(file: string): Promise<FakeGainNode> {
            await settle(BALANCE.ambience.fadeInMs);
            return gainOf(file);
        }

        function musicElement(track: string): HTMLMediaElement {
            const source = [...audio.context().sources].reverse().find(s => s.mediaElement.src.includes(track));
            if (!source) throw new Error(`${track} never played`);
            return source.mediaElement;
        }

        it('a claim crossfades the scene\'s track to the place\'s, on the music slider, and the loop plays under it at full level', async () => {
            const { ambience, music } = await setup(PLACES);
            void music.play(SOUTH_BGM);
            ambience.play('beach-waves');
            expect(music.current()).toBe(SEA_TRACK);
            expect(ambience.placeMusic()).toBe(SEA_TRACK);
            expect(played.some(src => src.includes(`sound/${SEA_TRACK}.mp3`))).toBe(true);

            const gain = await swollen('beach-waves.mp3');
            TestBed.tick();
            // Its own music is not "other" music: no duck.
            expect(gain.gain.value).toBeCloseTo(loopGain(0.5), 5);
        });

        it("the beach's song alone, then its waves under it: the song is not started again, and a leave takes both", async () => {
            const { ambience, music } = await setup(AMBIENCE_TRACKS);
            const songs = () => played.filter(src => src.includes(AMBIENCE_BGM.landingSea)).length;
            void music.play(SOUTH_BGM);
            ambience.play('beach-song');
            expect(music.current()).toBe(AMBIENCE_BGM.landingSea);
            expect(ambience.placeMusic()).toBe(AMBIENCE_BGM.landingSea);
            expect(ambience.current()).toBeNull();
            await settle(BALANCE.ambience.musicCrossfadeMs);
            expect(songs()).toBe(1);
            // The stubbed element does not say it is playing; a real one does.
            Object.defineProperty(musicElement(AMBIENCE_BGM.landingSea), 'paused', { configurable: true, value: false });

            ambience.play('beach-waves');
            expect(ambience.current()).toBe('beach-waves');
            expect(music.current()).toBe(AMBIENCE_BGM.landingSea);
            expect(songs()).toBe(1);

            startVisit();
            expect(ambience.probe()).toMatchObject({ claims: [], placeMusic: null, current: null });
        });

        it('a theme over the place ducks the loop (it does not cut), and the place\'s music coming back raises it', async () => {
            const { ambience, music } = await setup(PLACES);
            ambience.play('beach-waves');
            const gain = await swollen('beach-waves.mp3');

            void music.play('explorers_of_sky/1-14-end-of-day', { crossfadeMs: 900 });
            TestBed.tick();
            expect(gain.gain.ramps().at(-1)?.value).toBeCloseTo(loopGain(0.5) * BALANCE.ambience.duckLevel, 5);
            await settle(BALANCE.ambience.duckMs);
            expect(gain.gain.value).toBeCloseTo(loopGain(0.5) * BALANCE.ambience.duckLevel, 5);
            expect(paused.some(src => src.includes('beach-waves'))).toBe(false);
            // …and it stays there under the theme.
            await settle(10_000);
            expect(gain.gain.value).toBeCloseTo(loopGain(0.5) * BALANCE.ambience.duckLevel, 5);

            void music.play(ambience.placeMusic() ?? '', { crossfadeMs: 1200 });
            TestBed.tick();
            await settle(BALANCE.ambience.riseMs);
            expect(gain.gain.value).toBeCloseTo(loopGain(0.5), 5);
        });

        it('a stinger that ends lets the loop back up', async () => {
            const { ambience, music } = await setup(PLACES);
            ambience.play('beach-waves');
            const gain = await swollen('beach-waves.mp3');

            void music.play('explorers_of_sky/1-13-job-clear', { loop: false });
            TestBed.tick();
            await settle(BALANCE.ambience.duckMs);
            expect(gain.gain.value).toBeCloseTo(loopGain(0.5) * BALANCE.ambience.duckLevel, 5);

            musicElement('1-13-job-clear').dispatchEvent(new Event('ended'));
            TestBed.tick();
            await settle(BALANCE.ambience.riseMs);
            expect(gain.gain.value).toBeCloseTo(loopGain(0.5), 5);
        });

        it('a duck follows the music slider too', async () => {
            const { ambience, music, settings } = await setup(PLACES);
            ambience.play('beach-waves');
            const gain = await swollen('beach-waves.mp3');
            void music.play('explorers_of_sky/1-14-end-of-day');
            TestBed.tick();
            await settle(BALANCE.ambience.duckMs);
            settings.setMusic(0.5);
            TestBed.tick();
            expect(gain.gain.value).toBeCloseTo(loopGain(0.5, 0.3, 0.5) * BALANCE.ambience.duckLevel, 5);
        });

        it('the pond takes the music to the lake\'s track and gives the sea\'s back when it closes', async () => {
            const { ambience, music } = await setup(PLACES);
            void music.play(SOUTH_BGM);
            ambience.play('beach-waves');
            ambience.play('halfturn-river');
            expect(music.current()).toBe(LAKE_TRACK);
            const lake = await swollen('halfturn-river.mp3');
            TestBed.tick();
            expect(lake.gain.value).toBeCloseTo(loopGain(0.25), 5);

            ambience.stop('halfturn-river');
            expect(music.current()).toBe(SEA_TRACK);
        });

        it('the last claim going hands back the track it replaced, unless the scene is leaving', async () => {
            const first = await setup(PLACES);
            void first.music.play(SOUTH_BGM);
            first.ambience.play('halfturn-river');
            first.ambience.stop('halfturn-river');
            expect(first.music.current()).toBe(SOUTH_BGM);
            expect(first.ambience.placeMusic()).toBeNull();

            first.ambience.play('beach-waves');
            first.ambience.stop('beach-waves', { handBackMusic: false });
            // The next scene plays its own: the sea's track is left to it.
            expect(first.music.current()).toBe(SEA_TRACK);
        });

        it('a theme playing when the place changes is left alone; the scene restores through placeMusic()', async () => {
            const { ambience, music } = await setup(PLACES);
            void music.play(SOUTH_BGM);
            ambience.play('beach-waves');
            ambience.play('halfturn-river');
            void music.play('explorers_of_sky/1-14-end-of-day');
            ambience.stop('halfturn-river');
            expect(music.current()).toBe('explorers_of_sky/1-14-end-of-day');
            expect(ambience.placeMusic()).toBe(SEA_TRACK);
            ambience.stop('beach-waves');
            expect(music.current()).toBe('explorers_of_sky/1-14-end-of-day');
        });

        it('a row with no music leaves the scene\'s track playing, and ducks under it', async () => {
            const { ambience, music } = await setup(SHIPPED);
            void music.play(SOUTH_BGM);
            ambience.play('beach-waves');
            expect(music.current()).toBe(SOUTH_BGM);
            const gain = await swollen('beach-waves.mp3');
            TestBed.tick();
            await settle(BALANCE.ambience.duckMs);
            expect(gain.gain.value).toBeCloseTo(loopGain(0.5) * BALANCE.ambience.duckLevel, 5);
        });

        it('a row with music and no loop still gives the place its music', async () => {
            const { ambience, music } = await setup([{ id: 'beach-waves', kind: 'sea', shipped: false, level: 0.5, music: SEA_TRACK }]);
            ambience.play('beach-waves');
            expect(music.current()).toBe(SEA_TRACK);
            expect(ambience.current()).toBeNull();
            expect(played.some(src => src.includes('ambience/'))).toBe(false);
        });
    });
    describe('a claim is its scene visit\'s (owner playtest 2026-11-29)', () => {
        it('the next visit\'s start lets every claim go: the loop ebbs and pauses, the place\'s music fades out', async () => {
            const { ambience, music } = await setup(PLACES);
            void music.play(SOUTH_BGM);
            ambience.play('beach-waves');
            await settle(BALANCE.ambience.fadeInMs);

            startVisit();
            expect(ambience.isClaimed('beach-waves')).toBe(false);
            expect(ambience.current()).toBeNull();
            // Not the harbor theme either: the next scene plays its own.
            expect(music.current()).toBeNull();
            await settle(BALANCE.ambience.fadeOutMs);
            expect(gainOf('beach-waves.mp3').gain.value).toBe(0);
            expect(paused.some(src => src.includes('beach-waves.mp3'))).toBe(true);
            expect(paused.some(src => src.includes(SEA_TRACK))).toBe(true);
        });

        it('the incoming scene asks for its track before the outgoing one shuts down, and gets its own', async () => {
            const { ambience, music } = await setup(PLACES);
            ambience.play('beach-waves');
            await settle(BALANCE.ambience.fadeInMs);

            // A 0 ms transition: the square inits and creates first…
            startVisit();
            const squareTrack = ambience.placeMusic() ?? HUB_BGM;
            void music.play(squareTrack, { crossfadeMs: 600, fadeInMs: 600 });
            // …and the Landing's shutdown comes a step later.
            ambience.stop('beach-waves', { handBackMusic: false });

            expect(squareTrack).toBe(HUB_BGM);
            expect(music.current()).toBe(HUB_BGM);
            expect(ambience.probe()).toEqual(expect.objectContaining({ claims: [], placeMusic: null, current: null }));
        });

        it('a next scene that already plays its own track keeps it', async () => {
            const { ambience, music } = await setup(PLACES);
            ambience.play('beach-waves');
            void music.play(HUB_BGM);

            startVisit();
            expect(music.current()).toBe(HUB_BGM);
        });

        it('the pond\'s claim goes too, and its close afterwards changes nothing', async () => {
            const { ambience, music } = await setup(PLACES);
            ambience.play('beach-waves');
            ambience.play('halfturn-river');

            startVisit();
            expect(ambience.current()).toBeNull();
            expect(music.current()).toBeNull();
            void music.play(HUB_BGM);
            ambience.stop('halfturn-river');
            expect(music.current()).toBe(HUB_BGM);
            expect(ambience.current()).toBeNull();
        });

        it('a visit with no claims touches nothing', async () => {
            const { music } = await setup(PLACES);
            void music.play(SOUTH_BGM);
            startVisit();
            expect(music.current()).toBe(SOUTH_BGM);
        });

        it('the visit\'s own claim after its start holds, so the Landing re-entered keeps its sea', async () => {
            const { ambience, music } = await setup(PLACES);
            ambience.play('beach-waves');
            startVisit();
            ambience.play('beach-waves');
            expect(ambience.current()).toBe('beach-waves');
            expect(music.current()).toBe(SEA_TRACK);
        });

        it('probe() reads the loop as heard, on the gain, and changes nothing', async () => {
            const { ambience } = await setup(PLACES);
            ambience.play('beach-waves');
            await settle(BALANCE.ambience.fadeInMs);
            const read = ambience.probe();
            expect(read.claims).toEqual(['beach-waves']);
            expect(read.placeMusic).toBe(SEA_TRACK);
            expect(read.loops).toEqual([
                { id: 'beach-waves', playing: expect.any(Boolean), routed: true, fading: false, gain: expect.any(Number), level: 0.5 },
            ]);
            expect(read.loops[0]?.gain).toBeCloseTo(loopGain(0.5), 5);
            expect(ambience.probe()).toEqual(read);
        });
    });
});
