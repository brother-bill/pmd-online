import type { TutorialSkipRegistration } from '../../services/tutorial-skip/tutorial-skip-controls.service';
import { DistrictScene } from '../district/district.scene';
import { describe, expect, it, vi } from 'vitest';

import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../../services/database/database.service';
import { fakeDatabaseService } from '../../services/database/database.testing';
import { SaveService } from '../../services/save/save.service';
import { ItemGrantService } from '../../services/grant/item-grant.service';
import { DialogService } from '../../services/dialog/dialog.service';
import { HubWorldScene } from './hub-world.scene';
import type { StoryScript } from '../../../shared/lib/story/story-script';
import { tiersCrossed } from '../../../shared/lib/dungeon/progression';
import { TUTORIAL_REWARD } from '../../../shared/config/tutorial.config';
import { playTutorialPlea, type TutorialPleaContext } from './tutorial-plea-cutscene';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { fakeStoryDirector } from '../../../../testing/fake-story-director';
import { fakeCrashReports } from '../../../../testing/fake-crash-reports';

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
        crashReports,
        db: database.service,
        auth: { get accountVersion() { return ownership.account; }, isSignedIn: () => false },
        player: { sprite: { x: 200, y: 100 } },
        sceneStage: { spawn: vi.fn(async () => null), remove: vi.fn() }, sceneDirector: {},
        runStoryScene: vi.fn(async (_script, _portraits, play: () => Promise<unknown>) => play()),
        ambienceSettings: { reduceMotion: () => false },
        storySay: { close: vi.fn(), hold: (work: () => Promise<unknown>) => work() },
        battleSfx: { playAsset: vi.fn(async () => undefined) },
        scene: { isActive: () => true },
        session: { isActive: () => options.party ?? false, hasCompany: () => options.party ?? false },
        run: { isActive: () => false, startTutorialRun: vi.fn() },
        changeScene: vi.fn(async () => undefined),
        grants: { grant: vi.fn(async () => undefined), drain: vi.fn(async () => undefined) },
        playTutorialThanks: vi.fn(async () => true),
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
        const { scene, director } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene['playTutorialThanks']).toHaveBeenCalledOnce();
        expect(scene['grants'].grant).toHaveBeenCalledTimes(3);
        for (const material of TUTORIAL_REWARD.materials) {
            expect(scene['grants'].grant).toHaveBeenCalledWith({ id: `story:act1.tutorial:${material.itemId}`, ...material });
        }
        expect(scene['save'].claimStoryReward).toHaveBeenCalledWith('tutorial-reward-paid', TUTORIAL_REWARD.money, TUTORIAL_REWARD.rp);
        expect(director.playedIds()).toEqual(['act1.tutorial']);
        await enterSquare(scene);
        expect(scene['save'].claimStoryReward).toHaveBeenCalledOnce();
    });

    it('records only after the final handout closes and retries aborted or failed playback', async () => {
        for (const interrupted of ['departed', 'failure', 'aborted'] as const) {
            const { scene, director, crashReports } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
            let release!: () => void;
            const pending = new Promise<void>(resolve => { release = resolve; });
            const entered = vi.fn();
            vi.mocked(scene['playTutorialThanks']).mockImplementationOnce(async () => {
                entered();
                await pending;
                if (interrupted === 'failure') throw new Error('presentation interrupted');
                return interrupted !== 'aborted';
            });
            const playing = enterSquare(scene);
            await vi.waitFor(() => expect(entered).toHaveBeenCalledOnce());
            expect(director.played).not.toHaveBeenCalled();
            if (interrupted === 'departed') scene['hubVisitId']++;
            release();
            expect(await playing).toBeNull();
            expect(director.played).not.toHaveBeenCalled();
            expect(await enterSquare(scene)).toBe('act1.tutorial');
            expect(director.playedIds()).toEqual(['act1.tutorial']);
            expect(await enterSquare(scene)).toBeNull();
            expect(scene['save'].claimStoryReward).toHaveBeenCalledTimes(2);
            expect(crashReports.wheres()).toEqual(interrupted === 'failure' ? ['hub/story-cutscene'] : []);
        }
    });

    it('closes the owning final handout before completion and never closes a replacement box', async () => {
        for (const replaced of [false, true]) {
            const { scene } = makeScene();
            vi.spyOn(scene['ambienceSettings'], 'reduceMotion').mockReturnValue(true);
            let release!: () => void;
            const pending = new Promise<void>(resolve => { release = resolve; });
            const final = vi.fn();
            vi.mocked(scene['sayStory']).mockImplementation(async () => {
                if (vi.mocked(scene['sayStory']).mock.calls.length === 6) {
                    final();
                    await pending;
                }
                return {};
            });
            const script = await scene['buildStoryScript']();
            const playing = call(scene, 'playTutorialThanks', script, () => true);
            await vi.waitFor(() => expect(final).toHaveBeenCalledOnce());
            expect(scene['storySay'].close).not.toHaveBeenCalled();
            if (replaced) scene['sceneStage'] = {} as NonNullable<HubWorldScene['sceneStage']>;
            release();
            expect(await playing).toBe(!replaced);
            expect(scene['storySay'].close).toHaveBeenCalledTimes(replaced ? 0 : 1);
        }
    });

    it('shows every rank crossed by the RP award', async () => {
        const { scene } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        const crossed = tiersCrossed(0, 100);
        vi.mocked(scene['save'].claimStoryReward).mockResolvedValueOnce({ claimed: true, crossed });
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

    it('retries an interrupted payment instead of marking an unpaid rescue complete', async () => {
        const { scene, director, crashReports } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        vi.mocked(scene['save'].claimStoryReward).mockRejectedValueOnce(new Error('storage interrupted'));
        expect(await enterSquare(scene)).toBeNull();
        expect(director.played).not.toHaveBeenCalled();
        await enterSquare(scene);
        expect(scene['save'].claimStoryReward).toHaveBeenCalledTimes(2);
        expect(crashReports.reported).toEqual([
            { where: 'hub/story-cutscene', error: expect.objectContaining({ message: 'storage interrupted' }) },
        ]);
    });
    it('real storage and paid presentation failures recover every reward exactly once', async () => {
        const fake = fakeDatabaseService({ profile: [{ id: 'main', teamName: 'Team', money: 7, rankPoints: 0, storyFlags: { 'tutorial-child-found': true }, updatedAt: '' }] });
        TestBed.configureTestingModule({ providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: DialogService, useValue: { open: () => ({ closed: of(undefined) }) } },
        ] });
        const { scene, director, crashReports } = makeScene({ held: ['act1.awakening', 'home.arrival'] });
        Object.assign(scene, { save: TestBed.inject(SaveService), grants: TestBed.inject(ItemGrantService) });
        const claim = vi.spyOn(scene['save'], 'claimStoryReward');
        vi.spyOn(fake.collections.pmdPendingGrants, 'insert').mockRejectedValueOnce(new Error('disk unavailable'));
        expect(await enterSquare(scene)).toBeNull();
        expect(director.played).not.toHaveBeenCalled();
        expect(claim).not.toHaveBeenCalled();
        expect(await scene['save'].getProfile()).toMatchObject({ money: 7, rankPoints: 0 });
        vi.mocked(scene['playTutorialThanks']).mockRejectedValueOnce(new Error('handout interrupted'));
        expect(await enterSquare(scene)).toBeNull();
        expect(director.played).not.toHaveBeenCalled();
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(await scene['save'].getProfile()).toMatchObject({ money: 7 + TUTORIAL_REWARD.money, rankPoints: TUTORIAL_REWARD.rp });
        const held = [...await scene['save'].getBag(), ...await scene['save'].getStorage()];
        for (const reward of TUTORIAL_REWARD.materials) {
            expect(held.filter(row => row.itemId === reward.itemId).reduce((sum, row) => sum + row.qty, 0)).toBe(reward.qty);
        }
        await enterSquare(scene);
        expect(claim).toHaveBeenCalledTimes(2);
        expect(director.playedIds()).toEqual(['act1.tutorial']);
        expect(crashReports.reported.map(report => [report.where, (report.error as Error).message])).toEqual([
            ['hub/story-cutscene', 'disk unavailable'],
            ['hub/story-cutscene', 'handout interrupted'],
        ]);
    });
    it('does not launch or record from an outgoing visit after deferred plea or grant work', async () => {
        for (const returning of [false, true]) {
            const { scene, director } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: returning ? ['tutorial-child-found'] : [], choice: 'go' });
            let release!: () => void;
            const pending = new Promise<void>(resolve => { release = resolve; });
            if (returning) vi.mocked(scene['grants'].grant).mockImplementationOnce(async () => { await pending; return 'bag'; });
            else vi.mocked(scene['playTutorialPlea']).mockImplementationOnce(async () => { await pending; return { 'tutorial-plea': 'go' }; });
            const playing = enterSquare(scene);
            await vi.waitFor(() => expect(returning ? scene['grants'].grant : scene['playTutorialPlea']).toHaveBeenCalledOnce());
            scene['hubVisitId']++;
            release();
            expect(await playing).toBeNull();
            expect(scene['run'].startTutorialRun).not.toHaveBeenCalled();
            expect(scene['save'].claimStoryReward).not.toHaveBeenCalled();
            expect(director.played).not.toHaveBeenCalled();
        }
    });
});

describe('tutorial plea async ownership', () => {
    function context(spawn: Promise<unknown>, active: () => boolean = () => true) {
        const ctx = {
            stage: { spawn: vi.fn(() => spawn), remove: vi.fn(), destroyAll: vi.fn() },
            director: { panTo: vi.fn(async () => undefined) },
            script: { as: () => (key: string) => key, partner: (key: string) => key, choice: () => 'choice' },
            speciesName: (species: string) => species, entrance: { x: 0, y: 0 }, destination: { x: 1, y: 1 },
            say: vi.fn(async () => ({ 'tutorial-plea': 'later' })), restoreCamera: vi.fn(), isActive: active,
        };
        return { ctx, playing: () => playTutorialPlea(ctx as unknown as TutorialPleaContext) };
    }
    it('removes a late actor from an outgoing visit without speaking or restoring its camera', async () => {
        let release!: (actor: unknown) => void;
        let active = true;
        const { ctx, playing } = context(new Promise(resolve => { release = resolve; }), () => active);
        const work = playing();
        active = false;
        const actor = { walkTo: vi.fn(), face: vi.fn() };
        release(actor);
        await work;
        expect(ctx.stage.remove).toHaveBeenCalledWith(actor);
        expect(ctx.say).not.toHaveBeenCalled();
        expect(ctx.restoreCamera).not.toHaveBeenCalled();
        expect(actor.walkTo).not.toHaveBeenCalled();
    });
    it('a stalled loader falls back to dialogue and disposes its eventual actor once', async () => {
        vi.useFakeTimers();
        try {
            let release!: (actor: unknown) => void;
            const { ctx, playing } = context(new Promise(resolve => { release = resolve; }));
            const work = playing();
            await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs + 1);
            await expect(work).resolves.toEqual({ 'tutorial-plea': 'later' });
            expect(ctx.say).toHaveBeenCalledTimes(2);
            const actor = { walkTo: vi.fn(), face: vi.fn() };
            release(actor);
            await Promise.resolve();
            expect(ctx.stage.remove).toHaveBeenCalledExactlyOnceWith(actor);
            expect(ctx.say).toHaveBeenCalledTimes(2);
        } finally { vi.useRealTimers(); }
    });
    it('a rejected camera pan does not interrupt the plea or escape as an unhandled rejection', async () => {
        const actor = { walkTo: vi.fn(async () => undefined), face: vi.fn() };
        const { ctx, playing } = context(Promise.resolve(actor));
        ctx.director.panTo.mockRejectedValueOnce(new Error('camera unavailable'));
        await expect(playing()).resolves.toEqual({ 'tutorial-plea': 'later' });
        expect(ctx.director.panTo).toHaveBeenCalledOnce();
        expect(actor.walkTo).toHaveBeenCalledOnce();
        expect(ctx.say).toHaveBeenCalledTimes(2);
        expect(ctx.stage.destroyAll).toHaveBeenCalledOnce();
    });
    it('a rejected loader still plays the keyed plea', async () => {
        const { ctx, playing } = context(Promise.reject(new Error('unavailable')));
        await expect(playing()).resolves.toEqual({ 'tutorial-plea': 'later' });
        expect(ctx.say).toHaveBeenCalledTimes(2);
    });
});

describe('tutorial first-visit seam hub', () => {
    it('offers the plea after only awakening', async () => {
        const { scene, director } = makeScene({ held: ['act1.awakening'], choice: 'go' });
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(scene['run'].startTutorialRun).toHaveBeenCalledOnce();
        expect(director.played).not.toHaveBeenCalled();
    });
    it('waits for the real plot handoff after thanks before spending completion or routing home', async () => {
        const { scene, director } = makeScene({ held: ['act1.awakening', 'home.arrival'], flags: ['tutorial-child-found'] });
        let finish!: () => void;
        const pending = new Promise<void>(resolve => { finish = resolve; });
        vi.mocked(scene['homeDeeds'].grantTutorialPlot).mockImplementation(async () => pending);
        const returning = enterSquare(scene);
        await vi.waitFor(() => expect(scene['playTutorialThanks']).toHaveBeenCalledOnce());
        await vi.waitFor(() => expect(scene['homeDeeds'].grantTutorialPlot).toHaveBeenCalledOnce());
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).not.toHaveBeenCalled();
        finish();
        expect(await returning).toBe('act1.tutorial');
        expect(director.playedIds()).toEqual(['act1.tutorial']);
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
    it('leaves a failed plot handoff retryable with the original paid reward receipt', async () => {
        const { scene, director, crashReports } = makeScene({ held: ['act1.awakening'], flags: ['tutorial-child-found'] });
        const claimed: boolean[] = [];
        const actualClaim = vi.mocked(scene['save'].claimStoryReward).getMockImplementation()!;
        vi.spyOn(scene['save'], 'claimStoryReward').mockImplementation(async (...args) => { const result = await actualClaim(...args); claimed.push(result.claimed); return result; });
        vi.mocked(scene['homeDeeds'].grantTutorialPlot).mockRejectedValueOnce(new Error('plot unavailable'));
        expect(await enterSquare(scene)).toBeNull();
        expect(director.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(await enterSquare(scene)).toBe('act1.tutorial');
        expect(claimed).toEqual([true, false]);
        expect(director.playedIds()).toEqual(['act1.tutorial']);
        expect(scene.transitionTo).toHaveBeenCalledOnce();
        expect(crashReports.reported).toEqual([
            { where: 'hub/story-cutscene', error: expect.objectContaining({ message: 'plot unavailable' }) },
        ]);
    });
});


describe('owned tutorial plea skip staging', () => {
    it('retires an actual inherited preload without opening late dialogue or unlocking its admitted visit', async () => {
        const { scene, director } = makeScene({ held: ['act1.awakening'] });
        let release!: () => void;
        const entered = vi.fn();
        const preload = new Promise<void>(resolve => { release = resolve; });
        const register = vi.fn((_owner: TutorialSkipRegistration) => vi.fn());
        const narrative = { say: vi.fn(async () => ({})), retire: vi.fn(), hold: async (work: () => Promise<unknown>) => work() };
        const player = { sprite: { x: 200, y: 100 }, inputLocked: false };
        Object.assign(scene, {
            player, lightingVisit: { current: () => () => true },
            addInjectableSceneIfNotExists: vi.fn(async () => Scenes.Plot), transitionToKey: vi.fn(),
            tutorialSkip: { action: {}, register },
            storySay: { createSession: () => narrative },
            portraits: { preloadPortraitsFor: async () => { entered(); await preload; } }, pokemonLoader: {},
            setStationSittersVisible: vi.fn(), setPlayerVisible: vi.fn(), restoreCameraFollow: vi.fn(),
            runStoryScene: DistrictScene.prototype['runStoryScene'],
            playTutorialPlea: HubWorldScene.prototype['playTutorialPlea'],
        });
        Object.assign(scene['session'], { updateLocalStatus: vi.fn() });
        const work = enterSquare(scene);
        await vi.waitFor(() => expect(entered).toHaveBeenCalledOnce());
        const owner = register.mock.calls[0][0];
        expect(owner.admit()).toBe(true); owner.retire();
        release(); await work;
        expect(narrative.say).not.toHaveBeenCalled(); expect(narrative.retire).toHaveBeenCalled();
        expect(player.inputLocked).toBe(true); expect(scene['run'].startTutorialRun).not.toHaveBeenCalled();
        expect(director.playedIds()).not.toContain('act1.tutorial');
        expect(scene['transitionTo']).not.toHaveBeenCalled();
        await owner.routeHome(); expect(scene['transitionToKey']).toHaveBeenCalledWith(Scenes.Plot);
    });
});
