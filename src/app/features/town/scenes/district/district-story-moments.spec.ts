import { describe, expect, it, vi } from 'vitest';

import { GuildGroundsScene } from './guild-grounds.scene';
import { LandingScene } from './landing.scene';
import { PostOfficeScene } from './post-office.scene';
import { of } from 'rxjs';
import { Scenes } from '../../../../shared/enums/scenes';
import { fakeStoryDirector } from '../../../../../testing/fake-story-director';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { getTownFeature, isFeatureRemembered } from '../../../../shared/config/town/town-features';
import type { TownFeatureId } from '../../../../shared/config/town/town-features';
import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';

/**
 * Arrival on the two painted districts is a story moment: `hub-enter` with
 * the district as `where` (doc 35 §2.1), which is the home the campaign
 * registry gives `square.pond` (the Landing) and `square.yard` (the Guild
 * Grounds). `square.post-intro`'s home is the Pelipper Post Office since
 * doc 87 §2 (G-5).
 *
 * What plays, and where: the pond on arrival at the Landing under its own
 * gates, Pelipper at the post office's counter, Munchlax at the Play Yard's
 * table. The director's answer decides how a beat it handed out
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
        currentVisit: () => () => true,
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
        placeSound: { play: vi.fn() },
        crashReports: fakeCrashReports(),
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

    it('is no longer the home of Pelipper\'s introduction, which moved to the post office (doc 87 §4)', async () => {
        const { run, director, marked, scenes } = arrive({
            held: ['act1.guild-induction', 'square.charter'],
        });

        await run();

        const answer = await director.moment.mock.results[0].value;
        expect(answer.due?.beat.id === 'square.post-intro' && answer.due?.delivery === 'home').toBe(false);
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

describe("PostOfficeScene's counter — Pelipper's introduction (square.post-intro, doc 87 §4)", () => {
    /**
     * The counter, played for real down to the scene body: `runStoryScene`
     * is a stand-in that runs the scene it is handed and says whether each
     * line, pan, glyph and sound happened inside it. Everything is written
     * to one log, so the order is the assertion.
     */
    const counter = (options: Options & { reducedMotion?: boolean; keeper?: boolean } = {}) => {
        // The post's gate open: the Charter, and Buried Relic for the slow path.
        const made = standIn(PostOfficeScene.prototype, Scenes.PostOffice, {
            held: ['act1.guild-induction', 'square.charter'],
            cleared: ['buried-relic'],
            ...options,
        });
        const log: string[] = [];
        let inScene = false;
        const where = () => (inScene ? 'in-scene' : 'outside');
        const keeper = { x: 176, y: 160, displayHeight: 40, visible: true, active: true };
        const player = { x: 300, y: 400 };
        const script = {
            cast: { hero: { dexNo: 4 }, partner: { dexNo: 7 } },
            narrator: (key: string) => ({ text: key }),
            as: (who: { dexNo: number }) => (key: string) => ({ text: key, speaker: { dexNo: who.dexNo } }),
        };
        const runStoryScene = vi.fn(async (_script: unknown, dexNos: number[], scene: () => Promise<unknown>) => {
            log.push(`scene start [${dexNos.join(',')}]`);
            inScene = true;
            try {
                return await scene();
            } finally {
                inScene = false;
                log.push('scene end');
            }
        });
        const { storyState } = made.scene as unknown as { storyState: { markBeat(beat: string): Promise<void> } };
        const recordBeat = storyState.markBeat;
        storyState.markBeat = vi.fn(async (beat: string) => {
            log.push(`mark ${beat} ${where()}`);
            await recordBeat(beat);
        });
        Object.assign(made.scene, {
            buildStoryScript: async () => script,
            buildLeaderStandInScript: async () => script,
            runStoryScene,
            sceneDirector: {
                panTo: async (point: { x: number; y: number }, ms: number) => {
                    log.push(`pan ${point === player ? 'player' : 'counter'} ${ms}ms ${where()}`);
                },
                emote: async (target: unknown, glyph: string) => {
                    log.push(`emote ${glyph} ${target === keeper ? 'pelipper' : 'other'} ${where()}`);
                },
            },
            sayStory: vi.fn(async (lines: { text: string }[]) => {
                log.push(`say ${lines.map(line => line.text).join(' ')} ${where()}`);
                return {};
            }),
            storyText: (key: string) => key,
            stationAt: (key: string) => (key === 'postmaster' ? { x: 176, y: 160 } : null),
            stationNpcs: new Map(options.keeper === false ? [] : [['postmaster', { sprite: keeper }]]),
            turns: { visit: -1, talks: { postmaster: 0, sorter: 0 } },
            dialogBusy: false,
            dialogService: {
                open: vi.fn(() => {
                    log.push(`dialog ${where()}`);
                    return { closed: of(undefined) };
                }),
            },
            player: { sprite: player },
            effectiveReducedMotion: () => options.reducedMotion === true,
            battleSfx: { play: async (key: string) => void log.push(`sfx ${key} ${where()}`) },
            restoreCameraFollow: () => void log.push(`follow ${where()}`),
            crashReports: { reportRejection: () => (error: unknown) => void log.push(`crash ${String(error)}`) },
        });
        return {
            ...made,
            log,
            runStoryScene,
            open: () => call(PostOfficeScene.prototype, made.scene, 'openStation', 'postmaster') as Promise<void>,
        };
    };

    it('plays the introduction inside runStoryScene: the counter, the mail, the "!", the camera home, then the dialog', async () => {
        const { open, log, runStoryScene, marked } = counter();

        await open();

        expect(runStoryScene).toHaveBeenCalledTimes(1);
        expect(log).toEqual([
            'scene start [279]',
            'pan counter 600ms in-scene',
            'say story.square.post.intro.1 in-scene',
            'sfx EVT_CH02_Item_Place in-scene',
            'emote ! pelipper in-scene',
            'say story.square.post.intro.2 story.square.post.intro.3 story.square.post.intro.4 story.square.post.intro.5 story.square.post.intro.sorter in-scene',
            'pan player 600ms in-scene',
            'follow in-scene',
            'scene end',
            'mark square.post-intro outside',
            'dialog outside',
        ]);
        expect(marked).toEqual(['square.post-intro']);
    });

    it('records its beat once: every later walk-up is the postmaster\'s next turn, with no scene', async () => {
        const { open, log, runStoryScene, marked } = counter();

        await open();
        log.length = 0;
        await open();
        await open();

        expect(runStoryScene).toHaveBeenCalledTimes(1);
        expect(marked).toEqual(['square.post-intro']);
        expect(log).toEqual([
            'say story.square.post.return.1 outside',
            'dialog outside',
            'say story.district.postOffice.postmaster.greeting.1 outside',
            'dialog outside',
        ]);
    });

    it('cuts rather than pans under reduced motion', async () => {
        const { open, log } = counter({ reducedMotion: true });

        await open();

        expect(log.filter(line => line.startsWith('pan '))).toEqual([
            'pan counter 0ms in-scene',
            'pan player 0ms in-scene',
        ]);
    });

    it('still tells it over the counter when Pelipper has no sprite up, with no glyph', async () => {
        const { open, log, marked } = counter({ keeper: false });

        await open();

        expect(log.some(line => line.startsWith('emote'))).toBe(false);
        expect(log).toContain('pan counter 600ms in-scene');
        expect(marked).toEqual(['square.post-intro']);
    });

    it('records nothing when the scene never played, and the counter still opens', async () => {
        const made = counter();
        made.runStoryScene.mockImplementation(async () => undefined);

        await made.open();

        expect(made.marked).toEqual([]);
        expect(made.log).toEqual(['dialog outside']);
        made.runStoryScene.mockClear();
        made.runStoryScene.mockImplementation(async (_s: unknown, _d: number[], scene: () => Promise<unknown>) => scene());
        await made.open();
        expect(made.runStoryScene).toHaveBeenCalledTimes(1);
        expect(made.marked).toEqual(['square.post-intro']);
    });

    it('a scene that throws is reported, records nothing, and never shuts the counter', async () => {
        const made = counter();
        made.runStoryScene.mockImplementation(async () => {
            throw new Error('boom');
        });

        await made.open();

        expect(made.marked).toEqual([]);
        expect(made.log).toEqual(['crash Error: boom', 'dialog outside']);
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

describe("GuildGroundsScene arrival — Spinda's café (A2-2a, R80)", () => {
    /**
     * Act 2 open, the café not yet played: what the story browser writes for
     * every point from Team Alakazam to Saltlight, and the save a player
     * holds the first time they walk up the north road in Act 2.
     */
    const ACT2_OPEN = ['act1.awakening', 'act1.tutorial', 'act1.guild-induction', 'square.charter', 'square.yard', 'act1.complete'];

    /**
     * `told`: what `runStoryScene` answers (true: the scene reached its last
     * line; undefined: the visit ended before it started). `leaveDuring`:
     * the visit ends while the scene runs.
     */
    const arrive = (opts: { told: true | undefined; leaveDuring?: boolean }) => {
        const made = standIn(GuildGroundsScene.prototype, Scenes.DistrictNorth, { held: ACT2_OPEN });
        let owned = true;
        let release!: () => void;
        const playing = new Promise<void>(resolve => (release = resolve));
        const degradations: string[] = [];
        const runStoryScene = vi.fn(async (_script: unknown, dexNos: number[]) => {
            made.scenes.push(dexNos);
            await playing;
            if (opts.leaveDuring) owned = false;
            return opts.told;
        });
        Object.assign(made.scene, {
            runStoryScene,
            currentVisit: () => () => owned,
            crashReports: {
                captureDegradation: vi.fn((where: string, message: string) => degradations.push(`${where}: ${message}`)),
                reportRejection: (where: string) => (error: unknown) => degradations.push(`crash ${where}: ${String(error)}`),
            },
        });
        const debug = () => (made.scene as unknown as { arrivalStoryForDebug(): { settled: boolean; beat: string | null } }).arrivalStoryForDebug();
        const done = call(GuildGroundsScene.prototype, made.scene, 'playArrivalStory',
            (made.scene as unknown as { raiseStoryMoment(m: unknown): Promise<unknown> }).raiseStoryMoment({ kind: 'hub-enter', where: Scenes.DistrictNorth }),
            (due: { beat: { id: string } } | null) =>
                due?.beat.id === 'act2.cafe-visitor'
                    ? call(GuildGroundsScene.prototype, made.scene, 'playCafeVisitorBeat', due)
                    : Promise.resolve(),
        ) as Promise<void>;
        return { ...made, done, release, debug, degradations, runStoryScene };
    };

    it('is unsettled while the café plays and names it, then settles once it has been told and recorded', async () => {
        const { done, release, debug, director, scenes, degradations } = arrive({ told: true });

        await vi.waitFor(() => expect(scenes).toHaveLength(1));
        expect(debug()).toEqual({ settled: false, beat: 'act2.cafe-visitor' });
        expect(director.played).not.toHaveBeenCalled();

        release();
        await done;

        expect(debug()).toEqual({ settled: true, beat: 'act2.cafe-visitor' });
        expect(director.playedIds()).toEqual(['act2.cafe-visitor']);
        expect(degradations).toEqual([]);
    });

    it('records nothing when the visit ended before the scene started, and says so', async () => {
        const { done, release, debug, director, marked, degradations } = arrive({ told: undefined });

        release();
        await done;

        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual([]);
        expect(degradations).toEqual([
            'guild-grounds/cafe-visitor: A2-2a did not finish before it started; its beat stays unplayed',
        ]);
        // Settled all the same: nothing waits on it forever.
        expect(debug().settled).toBe(true);
    });

    it('records nothing when the map was left mid-scene, and says so', async () => {
        const { done, release, director, marked, degradations } = arrive({ told: true, leaveDuring: true });

        release();
        await done;

        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual([]);
        expect(degradations).toEqual([
            'guild-grounds/cafe-visitor: A2-2a did not finish before the map was left; its beat stays unplayed',
        ]);
    });

    it('is due again on the next arrival after an interrupted one, and played once told', async () => {
        const first = arrive({ told: undefined });
        first.release();
        await first.done;
        expect(first.director.played).not.toHaveBeenCalled();

        const answer = await first.director.moment({ kind: 'hub-enter', where: Scenes.DistrictNorth });
        expect(answer.due?.beat.id).toBe('act2.cafe-visitor');
    });

    it('is settled from the start on a map that asks nothing on arrival', () => {
        const scene = Object.assign(Object.create(GuildGroundsScene.prototype), { visitArrival: { settled: true, beat: null } });
        expect((scene as { arrivalStoryForDebug(): unknown }).arrivalStoryForDebug()).toEqual({ settled: true, beat: null });
        expect(call(GuildGroundsScene.prototype, scene, 'raisesArrivalStory')).toBe(true);
        expect(call(LandingScene.prototype, scene, 'raisesArrivalStory')).toBe(true);
    });
});
