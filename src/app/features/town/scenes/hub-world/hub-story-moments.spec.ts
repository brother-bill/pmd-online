import { describe, expect, it, vi } from 'vitest';

import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { HubWorldScene } from './hub-world.scene';
import { Scenes } from '../../../../shared/enums/scenes';
import { fakeStoryDirector } from '../../../../../testing/fake-story-director';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { RASCAL_CHASE_CHOICE } from './act2-square-cutscenes';
import { CHIME_CLIMB_CHOICE } from './act3-square-cutscenes';
import { RASCAL_CHASE_ID, SKYREACH_BELL_ID } from '../../../story/config/story-runs.config';
import { CHAT_INTRO_DEX_NOS, CHAT_INTRO_SFX } from './chat-intro-cutscene';
import { TUTORIAL_PARTY_PLEA_DEX_NOS, tutorialPartyPleaAnimations } from './tutorial-party-plea-cutscene';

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
    'startGuildTour',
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
        player: { sprite: { x: 200, y: 100 }, face: vi.fn() },
        // The staged one-liners' hooks (the chat badge, the party plea): a
        // desk with no keeper and a stage whose sprite never loads, so each
        // plays its line alone. Their staging is their own specs'.
        sceneStage: { spawn: vi.fn(async () => null), remove: vi.fn(), place: vi.fn() },
        sceneDirector: { panTo: vi.fn(async () => undefined), emote: vi.fn(async () => undefined) },
        stations: [],
        stationNpcs: new Map(),
        storyWaypoint: () => ({ x: 300, y: 150 }),
        effectiveReducedMotion: () => true,
        battleSfx: { play: vi.fn() },
        restoreCameraFollow: vi.fn(),
        runStoryScene: vi.fn(async (_script, _portraits, play: () => Promise<unknown>) => play()),
        scene: { isActive: () => true },
        session: { isActive: () => options.party ?? false, hasCompany: () => options.party ?? false },
        run: { isActive: () => false, startTutorialRun: vi.fn() },
        changeScene: vi.fn(async () => undefined),
        bagExtras: { moveOnArrival: vi.fn(async () => undefined), returnBoosts: vi.fn(async () => undefined) },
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
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.BeachIntro);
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
        expect(charter.scene.transitionTo).toHaveBeenCalledWith(Scenes.Plot);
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

    it('starts the town tour once A1-3 has played, and records nothing at the desk (R84)', async () => {
        const { scene, director, marked, bodies, crashReports } = makeScene({
            held: ['act1.awakening', 'act1.tutorial', 'act1.alakazam-sighting'],
        });

        await openGuild(scene);

        expect(crashReports.reported).toEqual([]);

        // The director handed the induction to the desk; the hall records it
        // once it has played there (`guild-tour.spec.ts`).
        expect(director.moments).toEqual([{ kind: 'station', where: 'guild' }]);
        expect(bodies).toEqual(['startGuildTour']);
        expect(director.playedIds()).toEqual([]);
        expect(marked).toEqual([]);
        expect(scene['featureGates'].refresh).not.toHaveBeenCalled();
    });

    it('hands over the chat badge through the director once the charter has played', async () => {
        const { scene, director, marked, said, crashReports } = makeScene({
            held: ['act1.alakazam-sighting', 'act1.guild-induction', 'square.charter'],
            cleared: ['tiny-woods'],
        });

        await openGuild(scene);
        await openGuild(scene);

        expect(crashReports.reported).toEqual([]);
        // Staged at the desk (`chat-intro-cutscene.ts`), inside a story scene,
        // once; the second visit is the standing line, said by the desk.
        expect(scene['runStoryScene']).toHaveBeenCalledOnce();
        expect(vi.mocked(scene['runStoryScene']).mock.calls[0][1]).toEqual([...CHAT_INTRO_DEX_NOS]);
        expect(scene['battleSfx'].play).toHaveBeenCalledExactlyOnceWith(CHAT_INTRO_SFX);
        expect(said).toEqual(['story.square.chat.badge', 'story.act1.lead.tiny-woods.after', 'story.act1.lead.frosty-forest.why']);
        expect(director.playedIds()).toEqual(['square.chat-intro']);
        expect(marked).toEqual([]);
    });

    it('still hands the badge over straight after the induction, before the charter', async () => {
        // The registry waits for the charter here; the desk never did. Kept
        // (and recorded without the director) until the owner decides.
        const { scene, director, marked, said } = makeScene({
            held: ['act1.alakazam-sighting', 'act1.guild-induction'],
            cleared: ['tiny-woods'],
        });

        await openGuild(scene);
        await openGuild(scene);

        expect(scene['runStoryScene']).toHaveBeenCalledOnce();
        expect(said).toEqual(['story.square.chat.badge', 'story.act1.lead.tiny-woods.after', 'story.act1.lead.frosty-forest.why']);
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual(['square.chat-intro']);
    });

    it('rotates the standing lines once both beats are held, and Act 1 is over', async () => {
        const { scene, said } = makeScene({
            held: ['act1.alakazam-sighting', 'act1.guild-induction', 'square.chat-intro'],
            cleared: ['tiny-woods', 'surrounded-sea'],
        });

        for (let visit = 0; visit < 4; visit++) await openGuild(scene);

        expect(said).toEqual([
            'story.act1.guild.done.1',
            'story.square.chat.ambient.1',
            'story.square.chat.ambient.2',
            'story.act1.guild.done.1',
        ]);
    });

    it("gives the guild's news in the standing line's turn while Act 1 is on (owner playtest 2026-11-29)", async () => {
        const { scene, said } = makeScene({
            held: ['act1.alakazam-sighting', 'act1.guild-induction', 'square.chat-intro'],
            cleared: ['tiny-woods', 'frosty-forest', 'mt-thunder'],
        });

        for (let visit = 0; visit < 4; visit++) await openGuild(scene);

        // What changed since the last clear, then where the guild needs a
        // team next and why; the chat lines keep their turns.
        expect(said).toEqual([
            'story.act1.lead.mt-thunder.after',
            'story.act1.lead.mt-blaze.why',
            'story.square.chat.ambient.1',
            'story.square.chat.ambient.2',
            'story.act1.lead.mt-thunder.after',
            'story.act1.lead.mt-blaze.why',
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
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.BeachIntro);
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
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.BeachIntro);
    });

    it('defers with peers, says the line once, and leaves quiet-entry logic available', async () => {
        const { scene, director, said } = makeScene({ held: ['act1.awakening', 'home.arrival'], party: true });
        expect(await enterSquare(scene)).toBeNull();
        expect(await enterSquare(scene)).toBeNull();
        expect(said).toEqual(['story.act1.tutorial.party-deferral.parent']);
        // Staged (`tutorial-party-plea-cutscene.ts`): the parent walks in for
        // it, inside a story scene, once a visit (`tutorialPartyDeferred`).
        expect(scene['runStoryScene']).toHaveBeenCalledOnce();
        expect(vi.mocked(scene['runStoryScene']).mock.calls[0].slice(1, 2)).toEqual([[...TUTORIAL_PARTY_PLEA_DEX_NOS]]);
        expect(vi.mocked(scene['runStoryScene']).mock.calls[0][3]).toEqual(tutorialPartyPleaAnimations());
        expect(scene['sceneStage']!.spawn).toHaveBeenCalledOnce();
        // A party is not sent to the beach: the tutorial is solo.
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(scene['run'].startTutorialRun).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
    });

    it('sends a rescued team home, and pays, stages and records nothing here', async () => {
        const { scene, director, marked, said } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene['homeDeeds'].grantTutorialPlot).toHaveBeenCalledOnce();
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.Plot);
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
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.BeachIntro);
        expect(director.played).not.toHaveBeenCalled();
    });

    it('sends a save with the child found home: a new player never sees the plaza thank-you', async () => {
        const { scene, director } = makeScene({ held: ['act1.awakening'], flags: ['tutorial-child-found'] });
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene.transitionTo).not.toHaveBeenCalledWith(Scenes.BeachIntro);
        expect(scene['runStoryScene']).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.Plot);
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
        expect(scene.transitionTo).toHaveBeenCalledWith(Scenes.Plot);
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

/**
 * The two square re-asks (`act2.rascal-chase`, `act3.chime`) in a party
 * (#6488): the scene asks the same choice it asks solo, and a "go" starts
 * the story run through `launchStoryRun`, which takes it to the party
 * (`story-run-resume.spec.ts`). Staged in `square-reask-cutscene.spec.ts`.
 */
describe('HubWorldScene hub-enter moment — the square re-asks, in a party too', () => {
    const REASKS = [
        { beat: 'act2.rascal-chase', choiceId: RASCAL_CHASE_CHOICE.id, runId: RASCAL_CHASE_ID },
        { beat: 'act3.chime', choiceId: CHIME_CLIMB_CHOICE.id, runId: SKYREACH_BELL_ID },
    ] as const;

    /** The square, handed `beat` by the director, with the scene's own stage stubbed out and the box answering `answer`. */
    function reaskScene(beat: string, party: boolean, answer: 'go' | 'later') {
        const made = makeScene({ held: ['act1.awakening', 'act1.tutorial'], party });
        const asked: string[] = [];
        const launchStoryRun = vi.fn(async () => undefined);
        Object.assign(made.scene, {
            raiseStoryMoment: vi.fn(async () => ({ beat: { id: beat } })),
            playAct2Square: vi.fn(async (_cast: unknown, play: (ctx: unknown) => Promise<unknown>) => sceneAnswers(play, answer, asked)),
            launchStoryRun,
        });
        return { ...made, asked, launchStoryRun };
    }

    /** Play a captured scene body over a stage whose sprite never loads, every choice box answered `answer`. */
    function sceneAnswers(play: (ctx: unknown) => Promise<unknown>, answer: string, asked: string[]) {
        return play({
            script: new StoryScript({ instant: (key: string) => key }, {
                hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
                partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
            }),
            speciesName: (species: string) => species,
            stage: { ensureLoaded: async () => undefined, spawn: async () => null, remove: () => undefined },
            director: { emote: async () => undefined },
            playerSprite: { x: 100, y: 100 },
            waypoint: () => ({ x: 100, y: 20 }),
            roadAt: () => ({ x: 100, y: 20 }),
            reducedMotion: () => true,
            say: async (said: StoryLine[]) => {
                const choice = said.find(line => line.choice)?.choice;
                if (!choice) return {};
                asked.push(choice.id);
                return { [choice.id]: answer };
            },
        });
    }

    for (const reask of REASKS) {
        for (const party of [true, false]) {
            const who = party ? 'in a party' : 'solo';
            it(`${reask.beat}, ${who}: asks the choice, and a "go" starts the story run`, async () => {
                const { scene, said, asked, launchStoryRun } = reaskScene(reask.beat, party, 'go');
                expect(await enterSquare(scene)).toBeNull();
                // Nothing is said inline by the square: the scene says it all.
                expect(said).toEqual([]);
                expect(asked).toEqual([reask.choiceId]);
                expect(launchStoryRun).toHaveBeenCalledExactlyOnceWith(reask.runId);
            });

            it(`${reask.beat}, ${who}: a "later" starts nothing`, async () => {
                const { scene, asked, launchStoryRun } = reaskScene(reask.beat, party, 'later');
                expect(await enterSquare(scene)).toBeNull();
                expect(asked).toEqual([reask.choiceId]);
                expect(launchStoryRun).not.toHaveBeenCalled();
            });
        }
    }
});

/**
 * A4-7a, Nib's name (doc 71 §15 item 20): the square hands it to the guild
 * hall, which tells it, records it and sends the player back
 * (`guild-hall-names.spec.ts`). Only when the hall's painting will not load
 * does the square tell it over the `guild-hall` painting, as before, and
 * record it itself.
 */
describe('HubWorldScene hub-enter moment — A4-7a goes to the guild hall', () => {
    function namesScene(opts: { hallLoads: boolean; nickname: string | null }) {
        const made = makeScene({ held: ['act1.awakening', 'act1.tutorial'] });
        Object.assign(made.scene, {
            raiseStoryMoment: vi.fn(async () => ({ beat: { id: 'epilogue.names' } })),
            handOffGuildHallStory: vi.fn(async () => opts.hallLoads),
            playAct2Square: vi.fn(async () => undefined),
            recordStoryBeat: vi.fn(async () => undefined),
        });
        Object.assign((made.scene as unknown as { storyState: object }).storyState, {
            getChoice: vi.fn(async (id: string) => (id === 'nib-nickname' ? opts.nickname : null)),
        });
        const stubs = made.scene as unknown as Record<'handOffGuildHallStory' | 'playAct2Square' | 'recordStoryBeat', ReturnType<typeof vi.fn>>;
        return { scene: made.scene, stubs };
    }

    it('hands it to the hall with the nickname fact, and neither plays nor records it in the square', async () => {
        const { scene, stubs } = namesScene({ hallLoads: true, nickname: 'keepsake' });
        expect(await enterSquare(scene)).toBe('epilogue.names');
        expect(stubs.handOffGuildHallStory).toHaveBeenCalledOnce();
        expect(stubs.handOffGuildHallStory.mock.calls[0][0]).toEqual({ beat: 'epilogue.names', hadNickname: true });
        expect(stubs.playAct2Square).not.toHaveBeenCalled();
        expect(stubs.recordStoryBeat).not.toHaveBeenCalled();
    });

    it("tells it over the painting and records it here when the hall's painting will not load", async () => {
        const { scene, stubs } = namesScene({ hallLoads: false, nickname: null });
        expect(await enterSquare(scene)).toBe('epilogue.names');
        expect(stubs.handOffGuildHallStory.mock.calls[0][0]).toEqual({ beat: 'epilogue.names', hadNickname: false });
        expect(stubs.playAct2Square).toHaveBeenCalledOnce();
        expect(stubs.recordStoryBeat).toHaveBeenCalledOnce();
        expect(stubs.recordStoryBeat.mock.calls[0][1]).toBe('epilogue.names');
    });
});

/**
 * A4-7c, Evensong (#6903): the square hands it to Evensong, which tells it
 * on the town's own map, records it and sends the player back
 * (`evensong-region-cutscene.spec.ts`). Only when the town's painting will
 * not load does the square tell it over `partner-town-dusk` (`playEvensong`),
 * as before, and record it itself.
 */
describe('HubWorldScene hub-enter moment — A4-7c goes to Evensong', () => {
    function evensongScene(opts: { townLoads: boolean; lantern: string | null }) {
        const made = makeScene({ held: ['act1.awakening', 'act1.tutorial'] });
        const told = new Error('told by playEvensong');
        Object.assign(made.scene, {
            raiseStoryMoment: vi.fn(async () => ({ beat: { id: 'epilogue.evensong' } })),
            handOffRegionStory: vi.fn(async () => opts.townLoads),
            playAct2Square: vi.fn(async () => undefined),
            recordStoryBeat: vi.fn(async () => undefined),
            // `playEvensong` reads Reduce motion first off the context it is handed.
            act4Context: vi.fn(() => ({
                script: new StoryScript({ instant: (key: string) => key }, {
                    hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
                    partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
                }),
                speciesName: (species: string) => species,
                reducedMotion: () => {
                    throw told;
                },
            })),
        });
        Object.assign((made.scene as unknown as { storyState: object }).storyState, {
            getChoice: vi.fn(async (id: string) => (id === 'blank-lantern' ? opts.lantern : null)),
        });
        const stubs = made.scene as unknown as Record<'handOffRegionStory' | 'playAct2Square' | 'recordStoryBeat' | 'act4Context', ReturnType<typeof vi.fn>>;
        return { scene: made.scene, stubs, told };
    }

    it('hands it to Evensong with the `blank-lantern` answer, and neither plays nor records it in the square', async () => {
        const { scene, stubs } = evensongScene({ townLoads: true, lantern: 'song' });
        expect(await enterSquare(scene)).toBe('epilogue.evensong');
        expect(stubs.handOffRegionStory).toHaveBeenCalledOnce();
        expect(stubs.handOffRegionStory.mock.calls[0][0]).toEqual({ beat: 'epilogue.evensong', lantern: 'song' });
        expect(stubs.playAct2Square).not.toHaveBeenCalled();
        expect(stubs.recordStoryBeat).not.toHaveBeenCalled();
    });

    it('hands a save that never answered the lantern (or answered something else) over with none', async () => {
        for (const lantern of [null, 'bell']) {
            const { scene, stubs } = evensongScene({ townLoads: true, lantern });
            await enterSquare(scene);
            expect(stubs.handOffRegionStory.mock.calls[0][0]).toEqual({ beat: 'epilogue.evensong', lantern: null });
        }
    });

    it("tells it over the painting (`playEvensong`) and records it here when the town's painting will not load", async () => {
        const { scene, stubs, told } = evensongScene({ townLoads: false, lantern: 'fit' });
        expect(await enterSquare(scene)).toBe('epilogue.evensong');
        expect(stubs.handOffRegionStory.mock.calls[0][0]).toEqual({ beat: 'epilogue.evensong', lantern: 'fit' });
        expect(stubs.playAct2Square).toHaveBeenCalledOnce();
        expect(stubs.recordStoryBeat).toHaveBeenCalledOnce();
        expect(stubs.recordStoryBeat.mock.calls[0][1]).toBe('epilogue.evensong');
        // The telling it hands the square is the painting's, on the square's Act 4 context.
        const [, play] = stubs.playAct2Square.mock.calls[0] as [unknown, (ctx: unknown) => Promise<void>];
        const squareCtx = { scene: 'the square' };
        await expect(play(squareCtx)).rejects.toBe(told);
        expect(stubs.act4Context).toHaveBeenCalledWith(squareCtx);
    });
});
