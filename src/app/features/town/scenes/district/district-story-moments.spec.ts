import { describe, expect, it, vi } from 'vitest';

import { GuildGroundsScene } from './guild-grounds.scene';
import { LandingScene } from './landing.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import { fakeStoryDirector } from '../../../../../testing/fake-story-director';
import { getTownFeature, isFeatureRemembered } from '../../../../shared/config/town/town-features';
import type { TownFeatureId } from '../../../../shared/config/town/town-features';
import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';

/**
 * Arrival on the two painted districts is a story moment: `hub-enter` with
 * the district as `where` (doc 35 §2.1), which is the home the campaign
 * registry gives `square.pond` / `square.post-intro` (the Landing) and
 * `square.yard` (the Guild Grounds).
 *
 * What plays, and where, is unchanged: the pond on arrival at the Landing
 * under its own gates, Pelipper at the Trade Post counter, Munchlax at the
 * Play Yard's table. The director's answer decides how a beat it handed out
 * is recorded — through `played()` — and nothing else.
 *
 * The director is the real scheduling function over the shipped campaigns
 * (`fakeStoryDirector`). Private methods are driven through
 * `prototype[...].call` over a hand-built stand-in, as
 * `dungeon-story-moments.spec.ts` does — a real district needs a Phaser game.
 */

interface Options {
    held?: string[];
    cleared?: string[];
}

function standIn<T extends object>(proto: T, key: Scenes, options: Options) {
    const director = fakeStoryDirector(options);
    const marked: string[] = [];
    const scenes: number[][] = [];
    const script = { cast: { hero: { dexNo: 4 }, partner: { dexNo: 7 } } };
    const scene = Object.assign(Object.create(proto), {
        descriptor: { key },
        scene: { isActive: () => true },
        storyDirector: director,
        storyState: {
            hasBeat: async (beat: string) => director.beats.has(beat),
            markBeat: vi.fn(async (beat: string) => {
                marked.push(beat);
                director.beats.add(beat);
            }),
            speciesName: (species: string) => species,
        },
        progress: { isCleared: (id: string) => director.cleared.has(id) },
        save: { getProfile: async () => ({ rankPoints: 0 }) },
        // The door reads the town-feature row over the director's save.
        featureGates: {
            isRemembered: async (id: TownFeatureId) =>
                isFeatureRemembered(getTownFeature(id), {
                    ...emptyGateSnapshot(),
                    beats: new Set(director.beats),
                    clearedCounts: Object.fromEntries([...director.cleared].map(c => [c, 1])),
                }),
        },
        buildStoryScript: async () => script,
        buildLeaderStandInScript: async () => script,
        // Which cast was staged is enough: the scene bodies are unchanged code.
        runStoryScene: vi.fn(async (_script: unknown, dexNos: number[]) => {
            scenes.push(dexNos);
        }),
        openSimpleDialog: vi.fn(),
        refreshStationTints: vi.fn(),
        stationAt: () => null,
        player: { sprite: {} },
    }) as T;
    return { scene, director, marked, scenes };
}

function call(proto: object, scene: object, method: string, ...args: unknown[]): unknown {
    return (proto as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);
}

describe('LandingScene arrival moment — the pond', () => {
    const arrive = (options: Options) => {
        const made = standIn(LandingScene.prototype, Scenes.DistrictSouth, options);
        return {
            ...made,
            run: () => call(LandingScene.prototype, made.scene, 'raiseArrivalMoment'),
        };
    };

    it('raises hub-enter at the Landing and plays the pond through the director', async () => {
        const { run, director, marked, scenes } = arrive({
            held: ['act1.guild-induction', 'square.charter', 'act1.first-graypatch'],
            cleared: ['frosty-forest', 'tiny-woods'],
        });

        await run();

        expect(director.moments).toEqual([{ kind: 'hub-enter', where: Scenes.DistrictSouth }]);
        expect(scenes).toHaveLength(1);
        expect(director.playedIds()).toEqual(['square.pond']);
        expect(marked).toEqual([]);
    });

    it('still opens the pond on its door where the campaign would wait', async () => {
        // First graypatch + Tiny Woods is the pond's town-feature row (its
        // door); the campaign registry wants the charter and Frosty Forest.
        // The door rules, and the beat goes straight onto the save.
        const { run, director, marked, scenes } = arrive({
            held: ['act1.first-graypatch'],
            cleared: ['tiny-woods'],
        });

        await run();

        expect(scenes).toHaveLength(1);
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual(['square.pond']);
    });

    it('plays nothing on arrival for Pelipper, whose introduction is the counter', async () => {
        const { run, director, marked, scenes } = arrive({
            held: ['act1.guild-induction', 'square.charter'],
        });

        await run();

        const answer = await director.moment.mock.results[0].value;
        expect(answer.due?.beat.id).toBe('square.post-intro');
        expect(answer.due?.delivery).toBe('home');
        expect(scenes).toEqual([]);
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual([]);
    });

    it('plays nothing once the unlock scene has played, but the arrival is still a moment', async () => {
        // The door being open is NOT "already played": the door opens the
        // moment the gate passes, which is when the scene is due. Only its
        // own beat stops it (audit 2026-09-11 §F2).
        const { run, director, scenes } = arrive({
            held: ['act1.first-graypatch', 'square.pond'],
            cleared: ['tiny-woods'],
        });

        await run();

        expect(director.moments).toHaveLength(1);
        expect(scenes).toEqual([]);
    });
});

describe('GuildGroundsScene arrival moment — the Play Yard', () => {
    const arrive = async (options: Options) => {
        const made = standIn(GuildGroundsScene.prototype, Scenes.DistrictNorth, options);
        call(GuildGroundsScene.prototype, made.scene, 'raiseArrivalMoment');
        await (made.scene as unknown as { arrivalBeat: Promise<unknown> }).arrivalBeat;
        return {
            ...made,
            openYard: () => call(GuildGroundsScene.prototype, made.scene, 'openPlayYard'),
        };
    };

    it('raises hub-enter at the Grounds and plays nothing on arrival', async () => {
        const { director, scenes } = await arrive({
            held: ['act1.guild-induction', 'square.charter'],
            cleared: ['mt-thunder'],
        });

        expect(director.moments).toEqual([{ kind: 'hub-enter', where: Scenes.DistrictNorth }]);
        const answer = await director.moment.mock.results[0].value;
        expect(answer.due?.beat.id).toBe('square.yard');
        expect(scenes).toEqual([]);
        expect(director.played).not.toHaveBeenCalled();
    });

    it("plays Munchlax's opening at the table, through the director it was handed by", async () => {
        const { openYard, director, marked, scenes } = await arrive({
            held: ['act1.guild-induction', 'square.charter'],
            cleared: ['mt-thunder'],
        });

        await openYard();

        expect(scenes).toHaveLength(1);
        expect(director.playedIds()).toEqual(['square.yard']);
        expect(marked).toEqual([]);
    });

    it('still opens the yard with no gate but the beat, as the table always has', async () => {
        const { openYard, director, marked, scenes } = await arrive({});

        await openYard();

        expect(scenes).toHaveLength(1);
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual(['square.yard']);
    });
});
