import { describe, expect, it, vi } from 'vitest';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { fakeStoryDirector } from '../../../../../testing/fake-story-director';
import { AMBIENCE_TRACKS } from '../../../../core/services/ambience/ambience-registry';
import { AMBIENCE_BGM } from '../../../../shared/config/music-registry';
import { Scenes } from '../../../../shared/enums/scenes';
import { LANDING_SEA_STAGES } from './landing-sea-stages';
import { LandingScene } from './landing.scene';

/**
 * When the Landing's sea has its color, its song and its waves (doc 32 §8):
 * the pond's own door gives it the first two, whatever the beats do, in
 * `square.pond`; `act2.sea-sound` gives it the waves. Driven through `LandingScene.prototype`: a real district needs a
 * Phaser game.
 */

interface Options {
    beats?: string[];
    door?: boolean;
    /** The save cannot be read. */
    unreadable?: boolean;
    /** The pond's scene ends without having played (no script). */
    noScript?: boolean;
}

interface Internals {
    beforeDistrictMusic(): Promise<void>;
    raiseArrivalMoment(): Promise<void>;
    openPondStation(): Promise<void>;
    hearSea(): Promise<void>;
    seaStage: string;
}

function landing({ beats = [], door = false, unreadable = false, noScript = false }: Options = {}) {
    const director = fakeStoryDirector({ held: beats });
    const log: string[] = [];
    const doors = { open: door };
    const wake = vi.fn(async (ms?: number) => void log.push(ms === 0 ? 'color:cut' : 'color'));
    const scene = Object.assign(Object.create(LandingScene.prototype) as object, {
        descriptor: { key: Scenes.DistrictSouth },
        scene: { isActive: () => true },
        currentVisit: () => () => true,
        storyDirector: director,
        storyState: {
            hasBeat: async (beat: string) => {
                if (unreadable) throw new Error('no save');
                return director.beats.has(beat);
            },
            markBeat: async (beat: string) => void director.beats.add(beat),
            speciesName: (species: string) => species,
        },
        featureGates: { isRemembered: async () => doors.open },
        buildStoryScript: async () => (noScript ? null : { cast: { hero: { dexNo: 4 }, partner: { dexNo: 7 } } }),
        buildLeaderStandInScript: async () => null,
        runStoryScene: async () => void log.push('scene'),
        refreshStationTints: () => undefined,
        stationAt: () => null,
        player: { sprite: {} },
        crashReports: fakeCrashReports(),
        placeSound: { play: (id: string) => void log.push(`sound:${id}`) },
        pond: { open: async () => void log.push('lake') },
        cameras: { main: { stopFollow: () => undefined, centerOn: () => undefined } },
        effectiveReducedMotion: () => true,
        sea: { wake },
        pondUnlocked: door,
        seaStage: 'asleep',
    }) as unknown as Internals;
    return { scene, doors, log, wake };
}

describe("the Landing's sea as a visit starts", () => {
    it.each([
        ['asleep while the pond is shut', {}, 'asleep', []],
        ['awake with its song, and no waves, once the pond has opened', { door: true, beats: ['square.pond'] }, 'awake', ['sound:beach-song']],
        ["asleep on the one visit whose arrival is the pond's scene", { door: true }, 'asleep', []],
        ['heard for a save that has heard it, whatever its pond says', { beats: ['act2.sea-sound'] }, 'heard', ['sound:beach-waves']],
        ['awake, never gray, for a save that cannot be read', { unreadable: true }, 'awake', ['sound:beach-song']],
    ] as const)('is %s', async (_name, options, stage, sounds) => {
        const { scene, log } = landing(options as unknown as Options);
        await scene.beforeDistrictMusic();
        expect(scene.seaStage).toBe(stage);
        expect(log).toEqual(sounds);
    });

    it('is colored at every stage but the first', () => {
        expect(Object.entries(LANDING_SEA_STAGES).filter(([, row]) => !row.colored).map(([stage]) => stage)).toEqual(['asleep']);
    });

    it('has one song from the pond on, so going on to the waves starts nothing again', () => {
        const music = (stage: 'awake' | 'heard') => AMBIENCE_TRACKS.find(row => row.id === LANDING_SEA_STAGES[stage].sound)?.music;
        expect(music('awake')).toBe(AMBIENCE_BGM.landingSea);
        expect(music('heard')).toBe(music('awake'));
        expect(AMBIENCE_TRACKS.find(row => row.id === 'beach-song')?.file).toBeUndefined();
    });
});

/** One arrival, from the music on, as the scene runs it. */
async function arrive(options: Options) {
    const made = landing(options);
    await made.scene.beforeDistrictMusic();
    await made.scene.raiseArrivalMoment();
    return made;
}

describe('the sea and the arrival', () => {
    it('sleeps through an arrival with the pond shut', async () => {
        const { log } = await arrive({});
        expect(log).toEqual([]);
    });

    it("waits for the pond's scene, and is awake after it", async () => {
        const { log } = await arrive({ door: true });
        expect(log).toEqual(['scene', 'color', 'sound:beach-song']);
    });

    it('wakes by itself when that scene cannot play', async () => {
        const { log } = await arrive({ door: true, noScript: true });
        expect(log).toEqual(['color', 'sound:beach-song']);
    });

    it('is awake before any other scene of the arrival', async () => {
        const { log } = await arrive({ door: true, beats: ['act1.complete'] });
        expect(log.slice(0, 3)).toEqual(['color:cut', 'sound:beach-song', 'scene']);
    });

    it('is awake before the lake opens', async () => {
        const { scene, log } = landing({ door: true });
        await scene.openPondStation();
        expect(log).toEqual(['color:cut', 'sound:beach-song', 'lake']);
    });
});

it('the sea sound brings the waves, once', async () => {
    const { scene, log } = await arrive({ door: true, beats: ['square.pond'] });
    log.length = 0;
    await scene.hearSea();
    await scene.hearSea();
    expect(log.filter(entry => entry.startsWith('sound:'))).toEqual(['sound:beach-waves']);
    expect(scene.seaStage).toBe('heard');
});
