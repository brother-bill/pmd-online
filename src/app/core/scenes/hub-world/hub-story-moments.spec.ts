import { describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import type { StoryScript } from '../../../shared/lib/story/story-script';
import { tiersCrossed } from '../../../shared/lib/dungeon/progression';
import { TUTORIAL_REWARD } from '../../../shared/config/tutorial.config';
import { Scenes } from '../../../shared/enums/scenes';
import { fakeStoryDirector } from '../../../../testing/fake-story-director';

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
        choice?: 'go' | 'later';
    } = {},
) {
    const director = fakeStoryDirector(options);
    const flags = new Set(options.flags ?? []);
    const marked: string[] = [];
    const bodies: string[] = [];
    const said: string[] = [];
    const script = {
        cast: { hero: { dexNo: 4 }, partner: { dexNo: 7 } },
        as: () => (key: string) => key,
    };
    let profile = { storyFlags: {} as Record<string, boolean> };
    const stubs = {
        openSimpleDialog: vi.fn(),
        grantPlot: vi.fn(async () => undefined),
        openPlotRoad: vi.fn(),
    };
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        session: { isActive: () => options.party ?? false, hasCompany: () => options.party ?? false },
        run: { isActive: () => false, startTutorialRun: vi.fn() },
        changeScene: vi.fn(async () => undefined),
        grants: { grant: vi.fn(async () => undefined), drain: vi.fn(async () => undefined) },
        playTutorialPlea: vi.fn(async () => ({ 'tutorial-plea': options.choice ?? 'later' })),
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
            earnMoney: vi.fn(async () => undefined),
            awardRp: vi.fn(async () => ({ crossed: [] })),
            mutateProfile: vi.fn(async (mutate: (p: typeof profile) => { patch: Partial<typeof profile>; result: boolean }) => {
                const { patch, result } = mutate(profile);
                profile = { ...profile, ...patch };
                return result;
            }),
            getStoryFlag: async (flag: string) => flags.has(flag),
            setStoryFlag: vi.fn(async (flag: string) => void flags.add(flag)),
        },
        sayStory: vi.fn(async (lines: string[]) => void said.push(...lines)),
        openSimpleDialog: stubs.openSimpleDialog,
        homeDeeds: { grantPlot: stubs.grantPlot },
        openPlotRoad: stubs.openPlotRoad,
        guildLineCursor: 0,
        transitionTo: vi.fn(async () => undefined),
        ...Object.fromEntries(
            BODIES.map(name => [name, vi.fn(async () => void bodies.push(name))]),
        ),
    }) as HubWorldScene;
    return { scene, director, flags, marked, bodies, said, stubs };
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
        const { scene, director, marked, bodies } = makeScene({
            held: ['act1.awakening', 'act1.tutorial', 'act1.alakazam-sighting'],
        });

        await openGuild(scene);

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
    it('launches solo on go without recording the beat', async () => {
        const { scene, director } = makeScene({ held: ['act1.awakening', 'home.arrival'], choice: 'go' });
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene['run'].startTutorialRun).toHaveBeenCalledOnce();
        expect(scene.changeScene).toHaveBeenCalledOnce();
        expect(director.played).not.toHaveBeenCalled();
    });

    it('leaves later due for the next visit', async () => {
        const { scene, director } = makeScene({ held: ['act1.awakening', 'home.arrival'], choice: 'later' });
        await enterSquare(scene);
        await enterSquare(scene);
        expect(scene['playTutorialPlea']).toHaveBeenCalledTimes(2);
        expect(scene['run'].startTutorialRun).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
    });

    it('defers with peers, says the line once, and leaves quiet-entry logic available', async () => {
        const { scene, director, said } = makeScene({ held: ['act1.awakening', 'home.arrival'], party: true });
        expect(await enterSquare(scene)).toBeNull();
        expect(await enterSquare(scene)).toBeNull();
        expect(said).toEqual(['story.act1.tutorial.party-deferral.parent']);
        expect(scene['playTutorialPlea']).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
    });

    it('grants the return rewards before recording completion', async () => {
        const { scene, director, said } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(said).toEqual(['story.act1.tutorial.return.placeholder']);
        expect(scene['grants'].grant).toHaveBeenCalledTimes(3);
        for (const material of TUTORIAL_REWARD.materials) {
            expect(scene['grants'].grant).toHaveBeenCalledWith({ id: `story:act1.tutorial:${material.itemId}`, ...material });
        }
        expect(scene['save'].earnMoney).toHaveBeenCalledWith(TUTORIAL_REWARD.money);
        expect(scene['save'].awardRp).toHaveBeenCalledWith(TUTORIAL_REWARD.rp);
        expect(director.playedIds()).toEqual(['act1.tutorial']);
        await enterSquare(scene);
        expect(scene['save'].earnMoney).toHaveBeenCalledOnce();
    });

    it('shows every rank crossed by the RP award', async () => {
        const { scene } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        const crossed = tiersCrossed(0, 100);
        vi.mocked(scene['save'].awardRp).mockResolvedValueOnce({ oldRp: 0, newRp: 100, crossed });
        const translate = vi.fn((key: string) => key);
        scene['buildStoryScript'] = vi.fn(async () => ({
            as: () => (key: string) => ({ text: key }), t: translate,
        }) as unknown as StoryScript);
        await enterSquare(scene);
        expect(crossed.length).toBeGreaterThan(0);
        for (const tier of crossed) {
            expect(translate).toHaveBeenCalledWith('story.act1.tutorial.rank-up', { rank: tier.name });
            expect(translate).toHaveBeenCalledWith('story.act1.tutorial.rank-reward', { money: String(tier.rewardMoney), slots: String(tier.bagSlots) });
        }
    });

    it('never repeats currency after a crash between the latch and completion', async () => {
        const { scene, director } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        vi.mocked(scene['save'].awardRp).mockRejectedValueOnce(new Error('interrupted'));
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            expect(await enterSquare(scene)).toBeNull();
            expect(director.played).not.toHaveBeenCalled();
            await enterSquare(scene);
            expect(scene['save'].earnMoney).toHaveBeenCalledOnce();
            expect(scene['save'].awardRp).toHaveBeenCalledOnce();
            expect(director.playedIds()).toEqual(['act1.tutorial']);
        } finally { error.mockRestore(); }
    });
});
