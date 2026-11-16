import { describe, expect, it, vi } from 'vitest';

import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { HubWorldScene } from './hub-world.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import { fakeStoryDirector } from '../../../../../testing/fake-story-director';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';

/**
 * The square's two story moments (doc 35 §2.1): `hub-enter`, raised where the
 * `if (gate && !hasBeat(x))` chain of `maybePlayStoryCutscenes` used to run,
 * and `station` / `guild`, raised at the Guildmaster's desk. Each switches on
 * the beat the director hands out over the same scene bodies, and records it
 * through the director.
 *
 * The director is the real scheduling function over the shipped campaigns
 * (`fakeStoryDirector`). The cutscene bodies are stubbed on the stand-in —
 * what is under test is WHICH one plays and how it is recorded; the bodies
 * themselves are unchanged code. Private methods are driven through
 * `HubWorldScene.prototype[...].call`, as `dungeon-story-moments.spec.ts`
 * does — a real HubWorldScene needs a Phaser game.
 */

const BODIES = [
    'playTeamAlakazam',
    'playVignetteBell',
    'playCharter',
    'playPlotGrant',
    'playGuildInduction',
] as const;

function makeScene(
    options: {
        held?: string[];
        cleared?: string[];
        flags?: string[];
        /** false = a roster with no Partner yet: `buildStoryScript` is null. */
        cast?: boolean;
        party?: boolean;
        /** The walk into town from a beach plea that could not be asked. */
        pleaUnanswered?: boolean;
    } = {},
) {
    const director = fakeStoryDirector(options);
    const flags = new Set(options.flags ?? []);
    const ownership = { generation: 0, account: 0 };
    const database = fakeDatabaseService();
    Object.defineProperty(database.service, 'saveGeneration', { get: () => ownership.generation });
    const marked: string[] = [];
    const bodies: string[] = [];
    const said: string[] = [];
    const script = {
        cast: { hero: { dexNo: 4 }, partner: { dexNo: 7 } },
        as: () => (key: string) => key,
        t: (key: string) => key,
    };
    const profile = { storyFlags: {} as Record<string, boolean> };
    const stubs = {
        openSimpleDialog: vi.fn(),
        grantPlot: vi.fn(async () => undefined),
        openPlotRoad: vi.fn(),
    };
    const crashReports = fakeCrashReports();
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        hubVisitId: 0,
        pleaUnanswered: options.pleaUnanswered ?? false,
        crashReports,
        db: database.service,
        auth: { get accountVersion() { return ownership.account; }, isSignedIn: () => false },
        player: { sprite: { x: 200, y: 100 } },
        sceneStage: { spawn: vi.fn(async () => null), remove: vi.fn() }, sceneDirector: {},
        runStoryScene: vi.fn(async (_script, _portraits, play: () => Promise<unknown>) => play()),
        scene: { isActive: () => true },
        session: { isActive: () => options.party ?? false, hasCompany: () => options.party ?? false },
        run: { isActive: () => false, startTutorialRun: vi.fn() },
        changeScene: vi.fn(async () => undefined),
        grants: { grant: vi.fn(async () => undefined), drain: vi.fn(async () => undefined) },
        progress: {
            whenLoaded: async () => undefined,
            isCleared: (id: string) => director.cleared.has(id),
        },
        buildStoryScript: async () => (options.cast === false ? null : script),
        buildLeaderStandInScript: async () => script,
        storyDirector: director,
        storyState: {
            hasBeat: async (beat: string) => director.beats.has(beat),
            cast: async () => (options.cast === false ? null : script.cast),
            markBeat: vi.fn(async (beat: string) => {
                marked.push(beat);
                director.beats.add(beat);
            }),
            setChoice: vi.fn(async () => undefined),
            speciesName: (species: string) => species,
        },
        save: {
            claimStoryReward: vi.fn(async (flag: string, _money: number, _rp: number) => {
                const claimed = !profile.storyFlags[flag];
                profile.storyFlags[flag] = true;
                return { claimed, crossed: [] };
            }),
            getStoryFlag: async (flag: string) => flags.has(flag),
            setStoryFlag: vi.fn(async (flag: string) => void flags.add(flag)),
        },
        sayStory: vi.fn(async (lines: string[]) => void said.push(...lines)),
        openSimpleDialog: stubs.openSimpleDialog,
        homeDeeds: { grantPlot: stubs.grantPlot, grantTutorialPlot: vi.fn(async () => undefined) },
        featureGates: { refresh: vi.fn(async () => undefined) },
        openPlotRoad: stubs.openPlotRoad,
        guildLineCursor: 0,
        transitionTo: vi.fn(async () => undefined),
        ...Object.fromEntries(
            BODIES.map(name => [name, vi.fn(async () => void bodies.push(name))]),
        ),
    }) as HubWorldScene;
    return { scene, director, flags, marked, bodies, said, stubs, ownership, crashReports };
}

const call = (scene: HubWorldScene, method: string, ...args: unknown[]) =>
    (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[
        method
    ].apply(scene, args);

const enterSquare = (scene: HubWorldScene) => call(scene, 'maybePlayStoryCutscenes');
const openGuild = (scene: HubWorldScene) => call(scene, 'openGuildStation');

describe('HubWorldScene hub-enter moment — the square beats', () => {
    it('sends a save that owes the cold open to the beach, and plays nothing here', async () => {
        const { scene, director, marked, bodies } = makeScene({ cleared: ['tiny-woods'] });

        expect(await enterSquare(scene)).toBe('act1.awakening');

        // Not even asked: the director is the beach's to raise
        // (`BeachIntroScene`), and the team-name prompt waits for an entry
        // that stays.
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro, expect.any(Function));
        expect(director.moments).toEqual([]);
        expect(bodies).toEqual([]);
        expect(marked).toEqual([]);
    });

    it('is never handed the awakening by the director, even unplayed', async () => {
        // Its home is the beach and it is never pushed: a square that asked
        // on a save that owes it would be told nothing at all.
        const { director } = makeScene();
        const answer = await director.moment({ kind: 'hub-enter' });
        expect(answer.due).toBeNull();
    });

    it('plays Act 1 and the square in the old order, one beat per entry', async () => {
        const { scene, director, marked, bodies } = makeScene({
            held: ['act1.awakening', 'act1.tutorial'],
            cleared: ['tiny-woods', 'mt-blaze'],
        });

        for (let entry = 0; entry < 3; entry++) await enterSquare(scene);
        // The induction is the desk's, not the square's (next describe).
        director.beats.add('act1.guild-induction');
        for (let entry = 0; entry < 3; entry++) await enterSquare(scene);

        expect(bodies).toEqual([
            'playTeamAlakazam',
            'playVignetteBell',
            'playCharter',
            'playPlotGrant',
        ]);
        expect(director.playedIds()).toEqual([
            'act1.alakazam-sighting',
            'act1.vignette-bell',
            'square.charter',
            'square.plot',
        ]);
        expect(marked).toEqual([]);
        expect(director.moments).toHaveLength(6);
    });

    it('keeps the side effects each beat had: flag, Team Log, plot deed', async () => {
        const { scene, flags } = makeScene({
            held: ['act1.awakening', 'act1.tutorial'],
            cleared: ['tiny-woods'],
        });

        await enterSquare(scene);
        expect(flags.has('team-alakazam-intro')).toBe(true);

        const charter = makeScene({ held: ['act1.awakening', 'act1.tutorial', 'act1.guild-induction'] });
        await enterSquare(charter.scene);
        expect(charter.director.playedIds()).toEqual(['square.charter']);
        expect(charter.stubs.openSimpleDialog).toHaveBeenCalledTimes(1);

        await enterSquare(charter.scene);
        expect(charter.director.playedIds()).toEqual(['square.charter', 'square.plot']);
        expect(charter.stubs.grantPlot).toHaveBeenCalledTimes(1);
        expect(charter.stubs.openPlotRoad).toHaveBeenCalledTimes(1);
        expect(charter.scene.transitionTo).toHaveBeenCalledWith(Scenes.Plot, expect.any(Function));
    });

    it('leaves a pushed beat unplayed: the induction still waits at the desk', async () => {
        const { scene, director, bodies } = makeScene({
            held: ['act1.awakening', 'act1.tutorial', 'act1.alakazam-sighting'],
            cleared: ['tiny-woods'],
        });

        await enterSquare(scene); // patience 1: this entry is the grace
        await enterSquare(scene);

        // The declared patience really does run out and the director really
        // does push — which is why the square keeps only a `home` delivery.
        const answer = await director.moment.mock.results[1].value;
        expect(answer.due?.beat.id).toBe('act1.guild-induction');
        expect(answer.due?.delivery).toBe('push');
        expect(bodies).toEqual([]);
        expect(director.played).not.toHaveBeenCalled();
    });

    it('without a Partner, plays the stand-in beats it always did and asks nothing', async () => {
        const { scene, director, marked, bodies } = makeScene({
            cast: false,
            cleared: ['tiny-woods', 'mt-blaze'],
        });

        await enterSquare(scene);
        director.beats.add('act1.guild-induction');
        await enterSquare(scene);
        await enterSquare(scene);

        // No cold open, bell or plot (they need the Partner), and the two
        // leader-cast scenes are not held back behind them.
        expect(bodies).toEqual(['playTeamAlakazam', 'playCharter']);
        expect(marked).toEqual(['act1.alakazam-sighting', 'square.charter']);
        expect(director.moments).toEqual([]);
    });
});

describe('HubWorldScene station moment — the Guildmaster desk', () => {
    it('raises station/guild and is closed before Team Alakazam', async () => {
        const { scene, director, said, bodies } = makeScene({ held: ['act1.awakening', 'act1.tutorial'] });

        await openGuild(scene);

        expect(director.moments).toEqual([{ kind: 'station', where: 'guild' }]);
        expect(said).toEqual(['story.act1.guild.closed.1']);
        expect(bodies).toEqual([]);
    });

    it('plays the induction through the director once A1-3 has played', async () => {
        const { scene, director, marked, bodies, crashReports } = makeScene({
            held: ['act1.awakening', 'act1.tutorial', 'act1.alakazam-sighting'],
        });

        await openGuild(scene);

        expect(crashReports.reported).toEqual([]);

        expect(bodies).toEqual(['playGuildInduction']);
        expect(director.playedIds()).toEqual(['act1.guild-induction']);
        expect(marked).toEqual([]);
    });

    it('hands over the chat badge through the director once the charter has played', async () => {
        const { scene, director, marked, said } = makeScene({
            held: ['act1.alakazam-sighting', 'act1.guild-induction', 'square.charter'],
        });

        await openGuild(scene);

        expect(said).toEqual(['story.square.chat.badge']);
        expect(director.playedIds()).toEqual(['square.chat-intro']);
        expect(marked).toEqual([]);
    });

    it('still hands the badge over straight after the induction, before the charter', async () => {
        // The registry waits for the charter here; the desk never did. Kept
        // (and recorded without the director) until the owner decides.
        const { scene, director, marked, said } = makeScene({
            held: ['act1.alakazam-sighting', 'act1.guild-induction'],
        });

        await openGuild(scene);

        expect(said).toEqual(['story.square.chat.badge']);
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual(['square.chat-intro']);
    });

    it('rotates the standing lines once both beats are held', async () => {
        const { scene, said } = makeScene({
            held: ['act1.alakazam-sighting', 'act1.guild-induction', 'square.chat-intro'],
        });

        for (let visit = 0; visit < 4; visit++) await openGuild(scene);

        expect(said).toEqual([
            'story.act1.guild.done.1',
            'story.square.chat.ambient.1',
            'story.square.chat.ambient.2',
            'story.act1.guild.done.1',
        ]);
    });

    it('raises nothing before there is a cast to stage it with', async () => {
        const { scene, director, said } = makeScene({ cast: false });

        await openGuild(scene);

        expect(director.moments).toEqual([]);
        expect(said).toEqual([]);
    });
});

describe('tutorial home grant compatibility', () => {
    it('plays a pending plaza beat on the next entry from home', async () => {
        const { scene, director, bodies } = makeScene({
            held: ['act1.awakening', 'act1.tutorial', 'square.plot', 'home.arrival'],
            cleared: ['tiny-woods'],
        });
        expect(await enterSquare(scene)).toBe('act1.alakazam-sighting');
        expect(bodies).toEqual(['playTeamAlakazam']);
        expect(director.playedIds()).toEqual(['act1.alakazam-sighting']);
    });

    it('does not replay Persian for a save whose tutorial already granted the plot', async () => {
        const { scene, bodies, stubs } = makeScene({ held: [
            'act1.awakening', 'act1.tutorial', 'act1.guild-induction', 'square.charter', 'square.plot', 'home.arrival',
        ] });
        await enterSquare(scene);
        expect(bodies).not.toContain('playPlotGrant');
        expect(stubs.grantPlot).not.toHaveBeenCalled();
    });
});


describe('tutorial rescue hub flow', () => {
    it('sends a solo save that owes the plea to the beach, and plays nothing here', async () => {
        // The old order's mid-intro save: it woke on the beach, arrived here
        // and never answered the plea. The plea is the beach's now.
        const { scene, director, said } = makeScene({ held: ['act1.awakening', 'home.arrival'] });
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.BeachIntro, expect.any(Function));
        expect(director.moments).toEqual([]);
        expect(said).toEqual([]);
        expect(scene['run'].startTutorialRun).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
    });

    it('keeps the walk in from an unanswered plea in the square, and the next entry goes back to the beach', async () => {
        const { scene, director, said } = makeScene({ held: ['act1.awakening', 'home.arrival'], pleaUnanswered: true });
        // No beat of its own: the entry is the square's to breathe in.
        expect(await enterSquare(scene)).toBeNull();
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(said).toEqual([]);
        expect(director.played).not.toHaveBeenCalled();
        scene['pleaUnanswered'] = false;
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.BeachIntro, expect.any(Function));
    });

    it('defers with peers, says the line once, and leaves quiet-entry logic available', async () => {
        const { scene, director, said } = makeScene({ held: ['act1.awakening', 'home.arrival'], party: true });
        expect(await enterSquare(scene)).toBeNull();
        expect(await enterSquare(scene)).toBeNull();
        expect(said).toEqual(['story.act1.tutorial.party-deferral.parent']);
        // A party is not sent to the beach: the tutorial is solo.
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(scene['run'].startTutorialRun).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
    });

    it('sends a rescued team home, and pays, stages and records nothing here', async () => {
        const { scene, director, marked, said } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene['homeDeeds'].grantTutorialPlot).toHaveBeenCalledOnce();
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.Plot, expect.any(Function));
        // The thanks, the reward and the beat are the plot's (`PlotScene`).
        expect(scene['save'].claimStoryReward).not.toHaveBeenCalled();
        expect(scene['grants'].grant).not.toHaveBeenCalled();
        expect(scene['runStoryScene']).not.toHaveBeenCalled();
        expect(said).toEqual([]);
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual([]);
        // Still owed until the plot records it: the next entry sends it home again.
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene.transitionTo).toHaveBeenCalledTimes(2);
    });

    it('does not route an outgoing visit home after a deferred plot grant', async () => {
        const { scene, director } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        let release!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        vi.mocked(scene['homeDeeds'].grantTutorialPlot).mockImplementationOnce(async () => pending);
        const playing = enterSquare(scene);
        await vi.waitFor(() => expect(scene['homeDeeds'].grantTutorialPlot).toHaveBeenCalledOnce());
        scene['hubVisitId']++;
        release();
        expect(await playing).toBeNull();
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).not.toHaveBeenCalled();
    });
});

describe('tutorial first-visit seam hub', () => {
    it('sends a save with only the awakening to the beach for the plea', async () => {
        const { scene, director } = makeScene({ held: ['act1.awakening'] });
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.BeachIntro, expect.any(Function));
        expect(director.played).not.toHaveBeenCalled();
    });

    it('sends a save with the child found home: a new player never sees the plaza thank-you', async () => {
        const { scene, director } = makeScene({ held: ['act1.awakening'], flags: ['tutorial-child-found'] });
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene.transitionTo).not.toHaveBeenCalledWith(Scenes.BeachIntro, expect.any(Function));
        expect(scene['runStoryScene']).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.Plot, expect.any(Function));
    });
    it('waits for the real plot grant before routing home', async () => {
        const { scene } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        let finish!: () => void;
        const pending = new Promise<void>(resolve => { finish = resolve; });
        vi.mocked(scene['homeDeeds'].grantTutorialPlot).mockImplementation(async () => pending);
        const returning = enterSquare(scene);
        await vi.waitFor(() => expect(scene['homeDeeds'].grantTutorialPlot).toHaveBeenCalledOnce());
        expect(scene.transitionTo).not.toHaveBeenCalled();
        finish();
        expect(await returning).toBe('act1.tutorial');
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.Plot, expect.any(Function));
    });
});

describe('tutorial first-visit seam ownership', () => {
    it.each(['visit', 'account', 'save'] as const)('does not complete or route a retired %s after a deferred handoff', async kind => {
        const { scene, director, ownership } = makeScene({ held: ['act1.awakening'], flags: ['tutorial-child-found'] });
        let finish!: () => void;
        const pending = new Promise<void>(resolve => { finish = resolve; });
        let owns!: () => boolean;
        vi.mocked(scene['homeDeeds'].grantTutorialPlot).mockImplementation(async active => { owns = active!; await pending; });
        const returning = enterSquare(scene);
        await vi.waitFor(() => expect(scene['homeDeeds'].grantTutorialPlot).toHaveBeenCalledOnce());
        if (kind === 'visit') scene['hubVisitId']++;
        if (kind === 'account') ownership.account++;
        if (kind === 'save') ownership.generation++;
        expect(owns()).toBe(false);
        finish();
        expect(await returning).toBeNull();
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).not.toHaveBeenCalled();
    });
    it('leaves a failed plot grant retryable, routing home only once it lands', async () => {
        const { scene, director, crashReports } = makeScene({ held: ['act1.awakening'], flags: ['tutorial-child-found'] });
        vi.mocked(scene['homeDeeds'].grantTutorialPlot).mockRejectedValueOnce(new Error('plot unavailable'));
        expect(await enterSquare(scene)).toBeNull();
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene['save'].claimStoryReward).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).toHaveBeenCalledOnce();
        expect(crashReports.reported).toEqual([
            { where: 'hub/story-cutscene', error: expect.objectContaining({ message: 'plot unavailable' }) },
        ]);
    });
});
