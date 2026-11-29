import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DistrictScene } from './district.scene';
import { DistrictLightingVisit } from '../../../../core/scenes/district-kit/district-lighting';
import type { AmbienceId } from '../../../../core/services/ambience/ambience-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { AMBIENCE_BGM, BOSS_ENDING_BGM, HUB_BGM, STORY_BGM, STORY_SCORE_BGM } from '../../../../shared/config/music-registry';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryScore } from '../../../story/config/story-score.config';

/**
 * The story score in the shared district runner (`DistrictScene.runStoryScene`,
 * `story-score.config.ts`, owner R20): a beat's scene opens on its row's
 * music, its cue resolves through the same row, and the map's own track
 * comes back when it ends. One place, for every cutscene on every map.
 */

const hero = { rosterId: 'hero', species: 'Charmander', name: 'Hero', dexNo: 4, shiny: false };
const partner = { rosterId: 'partner', species: 'Pikachu', name: 'Partner', dexNo: 25, shiny: false };
const script = new StoryScript({ instant: key => key }, { hero, partner });

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

/**
 * A `silence` row that holds an ambient bed. No beat's row holds one today
 * (A3-7e's wind bed gave way to a track on 2026-11-29), so the probe stands
 * one in through the runner's lookup, and the path keeps its tests.
 */
const BED_BEAT = 'spec.silence-with-bed';
const BED_ROW: StoryScore = { kind: 'silence', ambience: 'summit-wind', cue: STORY_SCORE_BGM.seaOfTime, why: 'spec' };

class Probe extends DistrictScene {
    protected override storyScoreRow(beat: string): StoryScore | undefined {
        return beat === BED_BEAT ? BED_ROW : super.storyScoreRow(beat);
    }
    playBeat<T>(beat: string | null, play: () => Promise<T>): Promise<T | undefined> {
        const run = () => this.runStoryScene(script, [4, 25], play, []);
        return beat === null ? run() : this.playingBeat(beat, run);
    }
    cue(): void { this.playScoreCue(); }
    opening(): void { this.playScoreOpening(); }
    nested(inner: () => Promise<void>, outer: () => void): Promise<void> {
        return this.playingBeat('act3.offer', async () => {
            await this.playingBeat('act2.rascal-heist', inner);
            outer();
        });
    }
    stop(): void { this.onShutdown(); }
}

function harness(opts: { placeMusic?: string | null } = {}) {
    const visit = new DistrictLightingVisit(); visit.begin();
    const scene = Object.create(Probe.prototype) as Probe;
    let track: string | null = HUB_BGM;
    const music = {
        play: vi.fn(async (next: string) => { track = next; return 'playing' as const; }),
        stop: vi.fn(async () => { track = null; }),
        current: () => track,
    };
    const claims: AmbienceId[] = [];
    const placeSound = {
        play: vi.fn((id: AmbienceId) => { if (!claims.includes(id)) claims.push(id); }),
        stop: vi.fn((id: AmbienceId) => { const at = claims.indexOf(id); if (at >= 0) claims.splice(at, 1); }),
        isClaimed: (id: AmbienceId) => claims.includes(id),
        placeMusic: vi.fn(() => opts.placeMusic ?? null),
    };
    Object.assign(scene, {
        lightingVisit: visit,
        player: { inputLocked: false, destroy: vi.fn() },
        portraits: { preloadPortraitsFor: vi.fn(async () => undefined) },
        storyState: { cast: vi.fn(async () => null) },
        save: { getStoryFlag: vi.fn(async () => false), setStoryFlag: vi.fn(async () => undefined) },
        session: { updateLocalStatus: vi.fn() },
        musicService: music,
        placeSound,
        descriptor: { bgm: HUB_BGM },
        pokemonLoader: {}, scene: { isActive: () => true }, events: new EventEmitter(),
        trans: { instant: (key: string) => key },
        setStationSittersVisible: vi.fn(), setPlayerVisible: vi.fn(), restoreCameraFollow: vi.fn(), sayStory: vi.fn(async () => ({})),
        // A scene cut short closes its story box (`DistrictScene.onShutdown`).
        storySay: { close: vi.fn(), currentSpeaker: () => null },
        stationNpcs: new Map(), stationSitters: new Map(), swappableKeepers: new Set(), districtLabels: new Set(), clearInteractables: vi.fn(),
    });
    return { scene, visit, music, placeSound, claims, now: () => track };
}

afterEach(() => vi.restoreAllMocks());

describe('the story score in the district runner (R20)', () => {
    it('a `track` beat opens on its track and gives the map its own track back when the scene ends', async () => {
        const h = harness();
        let during: string | null = null;
        await h.scene.playBeat('act3.stash', async () => { during = h.now(); return 'told'; });
        expect(during).toBe(STORY_SCORE_BGM.powerOfDarkness);
        const { fadeInMs, crossfadeMs, restoreMs } = BALANCE.storyScore;
        expect(h.music.play).toHaveBeenNthCalledWith(1, STORY_SCORE_BGM.powerOfDarkness, { fadeInMs, crossfadeMs });
        expect(h.music.play).toHaveBeenLastCalledWith(HUB_BGM, { fadeInMs: restoreMs, crossfadeMs: restoreMs });
        expect(h.now()).toBe(HUB_BGM);
    });

    it('A3-7e opens on its track from the first line, its cue crossfades to the farewell, and the map comes back after', async () => {
        const h = harness();
        const steps: (string | null)[] = [];
        await h.scene.playBeat('act3.map', async () => {
            steps.push(h.now());
            h.scene.cue();
            steps.push(h.now());
            return 'told';
        });
        expect(steps).toEqual([STORY_SCORE_BGM.worldCalamity, STORY_SCORE_BGM.seaOfTime]);
        // No bed is claimed: claiming one plays its music, the windy track the owner heard as wrong.
        expect(h.placeSound.play).not.toHaveBeenCalled();
        expect(h.now()).toBe(HUB_BGM);
    });

    it('A3-2a opens on its own track (ticket #5223), the door cues the evening song, and the hold brings the opening back', async () => {
        const h = harness();
        const steps: (string | null)[] = [];
        await h.scene.playBeat('act3.offer', async () => {
            steps.push(h.now());
            h.scene.cue();
            steps.push(h.now());
            h.scene.opening();
            steps.push(h.now());
            return 'told';
        });
        expect(steps).toEqual([STORY_SCORE_BGM.atTheEndOfTheRoad, BOSS_ENDING_BGM.goodnight, STORY_SCORE_BGM.atTheEndOfTheRoad]);
        expect(h.now()).toBe(HUB_BGM);
    });

    it('the opening comes back only for a `track` row; a `map` row, or no beat, plays nothing', async () => {
        for (const beat of ['square.charter', null]) {
            const h = harness();
            await h.scene.playBeat(beat, async () => { h.scene.opening(); return 'told'; });
            expect(h.music.play, String(beat)).not.toHaveBeenCalled();
        }
    });

    it('the map comes back as the place sounds now: the ambient bed\'s music while one is claimed', async () => {
        const h = harness({ placeMusic: AMBIENCE_BGM.landingSea });
        await h.scene.playBeat('act2.epilogue.saltlight', async () => 'told');
        expect(h.now()).toBe(AMBIENCE_BGM.landingSea);
    });

    it('the map is given back after a scene that throws, too', async () => {
        const h = harness();
        await expect(h.scene.playBeat('act3.nib', async () => { throw new Error('script'); })).rejects.toThrow('script');
        expect(h.now()).toBe(HUB_BGM);
    });

    it('a `silence` beat fades the map out, holds its bed for the scene, plays its cue at the scene\'s moment and lets the bed go after', async () => {
        const h = harness();
        const steps: (string | null)[] = [];
        await h.scene.playBeat(BED_BEAT, async () => {
            steps.push(h.now());
            expect(h.claims).toEqual(['summit-wind']);
            h.scene.cue();
            steps.push(h.now());
            return 'told';
        });
        expect(h.music.stop).toHaveBeenCalledWith(BALANCE.storyScore.crossfadeMs);
        expect(steps).toEqual([null, STORY_SCORE_BGM.seaOfTime]);
        expect(h.placeSound.stop).toHaveBeenCalledWith('summit-wind', { handBackMusic: false });
        expect(h.claims).toEqual([]);
        expect(h.now()).toBe(HUB_BGM);
    });

    it('a bed the map already holds is the map\'s: the score neither claims nor releases it', async () => {
        const h = harness();
        h.claims.push('summit-wind');
        await h.scene.playBeat(BED_BEAT, async () => 'told');
        expect(h.placeSound.play).not.toHaveBeenCalled();
        expect(h.placeSound.stop).not.toHaveBeenCalled();
        expect(h.claims).toEqual(['summit-wind']);
    });

    it('a `map` row leaves the music alone; a `scene` row\'s scene plays its own', async () => {
        for (const beat of ['square.charter', 'act4.farewell']) {
            const h = harness();
            await h.scene.playBeat(beat, async () => 'told');
            expect(h.music.play, beat).not.toHaveBeenCalled();
            expect(h.music.stop, beat).not.toHaveBeenCalled();
        }
    });

    it('a cue on a `map` or `scene` row plays at the scene\'s moment and the map comes back after', async () => {
        const h = harness();
        await h.scene.playBeat('act1.vignette-bell', async () => {
            expect(h.music.play).not.toHaveBeenCalled();
            h.scene.cue();
            expect(h.now()).toBe(STORY_BGM.endOfDay);
            return 'told';
        });
        expect(h.now()).toBe(HUB_BGM);
        const offer = harness();
        await offer.scene.playBeat('act3.offer', async () => { offer.scene.cue(); expect(offer.now()).toBe(BOSS_ENDING_BGM.goodnight); });
    });

    it('a scene with no beat keeps the evening theme its cue always played, and touches nothing else', async () => {
        const h = harness();
        await h.scene.playBeat(null, async () => { h.scene.cue(); return 'told'; });
        expect(h.music.play).toHaveBeenCalledOnce();
        expect(h.music.play).toHaveBeenCalledWith(STORY_BGM.endOfDay, expect.anything());
    });

    it('nested beats resolve the inner scene\'s cue and hand the outer beat back', async () => {
        const h = harness();
        await h.scene.nested(
            async () => { h.scene.cue(); expect(h.now()).toBe(STORY_SCORE_BGM.teamSkull); },
            () => { h.scene.cue(); expect(h.now()).toBe(BOSS_ENDING_BGM.goodnight); },
        );
        // Outside every beat, the cue is the old evening theme again.
        h.scene.cue();
        expect(h.now()).toBe(STORY_BGM.endOfDay);
    });

    it('a scene cut short by leaving lets the bed go and leaves the next scene\'s music to it', async () => {
        const h = harness();
        const done = deferred<string>();
        const pending = h.scene.playBeat(BED_BEAT, () => done.promise);
        await vi.waitFor(() => expect(h.claims).toEqual(['summit-wind']));
        h.scene.stop();
        expect(h.claims).toEqual([]);
        // …and the line it was on goes with it.
        expect((h.scene as unknown as { storySay: { close: ReturnType<typeof vi.fn> } }).storySay.close).toHaveBeenCalledOnce();
        h.visit.begin();
        h.music.play.mockClear();
        done.resolve('late');
        await pending;
        expect(h.music.play).not.toHaveBeenCalled();
    });
});
