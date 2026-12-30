import { describe, expect, it, vi } from 'vitest';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { fakeStoryDirector } from '../../../../../testing/fake-story-director';
import { Scenes } from '../../../../shared/enums/scenes';
import { LandingScene } from './landing.scene';

/**
 * When the Landing's sea has its color (doc 32 §8): the pond's own door says
 * so, whatever the beats do, and `square.pond` is the scene that gives it
 * back. Driven through `LandingScene.prototype`: a real district needs a
 * Phaser game.
 */

interface Options {
    beats?: string[];
    door?: boolean;
    heard?: boolean;
    /** The save cannot be read. */
    unreadable?: boolean;
    /** The pond's scene ends without having played (no script). */
    noScript?: boolean;
}

interface Internals {
    beforeDistrictMusic(): Promise<void>;
    seaStartsColored(): Promise<boolean>;
    raiseArrivalMoment(): Promise<void>;
    openPondStation(): Promise<void>;
    onUiClosed(): void;
    hearSea(): Promise<void>;
    pondUnlocked: boolean;
    seaHeard: boolean;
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
        seaHeard: beats.includes('act2.sea-sound'),
    }) as unknown as Internals;
    return { scene, doors, log, wake };
}

describe("the Landing's sea as a visit starts", () => {
    it.each([
        ['gray while the pond is shut', {}, false],
        ['in color once the pond has opened', { door: true, beats: ['square.pond'] }, true],
        ['gray on the one visit whose arrival is the pond\'s scene', { door: true }, false],
        ['in color for a save that has heard the sea, whatever its pond says', { beats: ['act2.sea-sound'] }, true],
    ] as const)('is %s', async (_name, options, colored) => {
        const { scene } = landing(options as Options);
        await expect(scene.seaStartsColored()).resolves.toBe(colored);
    });

    it('is never gray for a save that cannot be read', async () => {
        const { scene, log } = landing({ unreadable: true });
        await scene.beforeDistrictMusic();
        await expect(scene.seaStartsColored()).resolves.toBe(true);
        expect(log).toEqual([]); // The harbor theme, no waves.
    });

    it('has no waves with the pond open and the sea not heard yet', async () => {
        const { scene, log } = landing({ door: true, beats: ['square.pond'] });
        await scene.beforeDistrictMusic();
        expect(log).toEqual([]);
        await expect(scene.seaStartsColored()).resolves.toBe(true);
    });
});

describe("the sea's color and the arrival", () => {
    it('stays gray through an arrival with the pond shut', async () => {
        const { scene, wake } = landing();
        await scene.raiseArrivalMoment();
        expect(wake).not.toHaveBeenCalled();
    });

    it("waits for the pond's scene, and is there after it", async () => {
        const { scene, log } = landing({ door: true });
        await scene.raiseArrivalMoment();
        expect(log).toEqual(['scene', 'color']);
    });

    it('comes back by itself when that scene cannot play', async () => {
        const { scene, log } = landing({ door: true, noScript: true });
        await scene.raiseArrivalMoment();
        expect(log).toEqual(['color']);
    });

    it('is there before any other scene of the arrival', async () => {
        const { scene, log } = landing({ door: true, beats: ['act1.complete'] });
        await scene.raiseArrivalMoment();
        expect(log.slice(0, 2)).toEqual(['color:cut', 'scene']);
    });

    it('is there before the lake opens', async () => {
        const open = landing({ door: true });
        await open.scene.openPondStation();
        expect(open.log).toEqual(['color:cut', 'lake']);
    });
});

it('the sea sound brings the waves and leaves the picture alone', async () => {
    const { scene, log, wake } = landing({ door: true, beats: ['square.pond'] });
    await scene.hearSea();
    expect(log).toEqual(['sound:beach-waves']);
    expect(scene.seaHeard).toBe(true);
    expect(wake).not.toHaveBeenCalled();
});
