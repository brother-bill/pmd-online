import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';

import { Scenes } from '../../../../shared/enums/scenes';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { HubWorldScene } from '../hub-world/hub-world.scene';
import { GuildGroundsScene } from './guild-grounds.scene';
import { GuildHallScene } from './guild-hall.scene';
import { NORTH_STATIONS } from './guild-grounds-stations';
import {
    GUILD_TOUR_BEAT,
    guildTourHandOffData,
    readGuildTourHandOff,
} from './guild-tour-handoff';
import {
    GROUNDS_POST_STOP,
    GROUNDS_TOUR_STOPS,
    GUILD_STAIRS_STOP,
    GUILD_TOUR_CHOICE,
    GUILD_TOUR_PAN_MS,
    SQUARE_TOUR_STOPS,
    askGuildTour,
    playDeskNews,
    GUILD_DESK_NEWS,
    groundsStopLine,
    playGroundsTour,
    playSquareTour,
    playStairsTour,
    playTourSkip,
    type GroundsTourPlace,
    type GuildTourContext,
} from './guild-tour-cutscene';
import { SQUARE_STATIONS } from '../hub-world/square-stations';

/**
 * A1-4's town tour (R84, doc 87 §4): Ampharos's desk in the square asks Tour
 * or Skip, the tour pans the square's stalls (the guild's stairs among them),
 * then the Guild Grounds' places, then comes back to the square for the
 * stairs, and the induction plays in the guild hall at the stairs' foot,
 * which is the only place the beat is recorded. What is under test here is the route and the bookkeeping: which
 * map hands what to which, that a tour left halfway records nothing, and that
 * a failing leg still lands the player in the hall. The induction's own
 * staging is `guild-induction-cutscene.spec.ts`'s.
 *
 * Scenes are hand-built stand-ins over the real prototypes, as
 * `hub-story-moments.spec.ts` and `district-story-moments.spec.ts` do: a real
 * one needs a Phaser game.
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Partner' };

function script(): StoryScript {
    return new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER });
}

const call = (proto: object, scene: object, method: string, ...args: unknown[]): Promise<unknown> =>
    (proto as Record<string, (...a: unknown[]) => Promise<unknown>>)[method].apply(scene, args);

/** A tour context over a camera double: what was looked at, how, and what was said. */
function tourContext(options: { reducedMotion?: boolean; answer?: string; missing?: string[] } = {}) {
    const said: string[] = [];
    const looked: { how: 'pan' | 'cut'; x: number; y: number; ms?: number }[] = [];
    const camera = {
        stopFollow: vi.fn(),
        centerOn: vi.fn((x: number, y: number) => void looked.push({ how: 'cut', x, y })),
    };
    const places: Record<string, { x: number; y: number }> = {};
    [...SQUARE_TOUR_STOPS.map(s => s.station), ...GROUNDS_TOUR_STOPS.map(s => s.station), GROUNDS_POST_STOP.station].forEach((station, i) => {
        places[station] = { x: 100 + i * 10, y: 200 + i };
    });
    for (const gone of options.missing ?? []) delete places[gone];
    const ctx: GuildTourContext = {
        scene: { cameras: { main: camera } } as unknown as Phaser.Scene,
        director: {
            panTo: vi.fn(async (point: { x: number; y: number }, ms: number) => void looked.push({ how: 'pan', ...point, ms })),
            wait: vi.fn(async () => undefined),
        } as unknown as GuildTourContext['director'],
        script: script(),
        speciesName: species => species,
        say: vi.fn(async (lines: (string | StoryLine)[]) => {
            const result: Record<string, string> = {};
            for (const line of lines) {
                if (typeof line === 'string') continue;
                said.push(line.text);
                if (line.choice) result[line.choice.id] = options.answer ?? 'tour';
            }
            return result;
        }),
        reducedMotion: () => options.reducedMotion ?? false,
        placeAt: station => places[station] ?? null,
        onward: () => ({ x: 9, y: 9 }),
    };
    return { ctx, said, looked, camera, places };
}

describe('the hand-off between the tour legs', () => {
    it('carries the induction beat and the leg, and reads only its own leg back', () => {
        const grounds = guildTourHandOffData('grounds', 'hub');
        expect(grounds).toEqual({ from: 'hub', guildTour: { beat: GUILD_TOUR_BEAT, leg: 'grounds' } });
        expect(readGuildTourHandOff(grounds, 'grounds')).toEqual({ beat: 'act1.guild-induction', leg: 'grounds' });
        expect(readGuildTourHandOff(grounds, 'hall')).toBeNull();
        expect(readGuildTourHandOff(guildTourHandOffData('hall', Scenes.HubWorld), 'hall')?.leg).toBe('hall');
        const stairs = guildTourHandOffData('stairs', 'north');
        expect(readGuildTourHandOff(stairs, 'stairs')).toEqual({ beat: GUILD_TOUR_BEAT, leg: 'stairs' });
        expect(readGuildTourHandOff(stairs, 'hall')).toBeNull();
        expect(readGuildTourHandOff(stairs, 'grounds')).toBeNull();
    });

    it('an ordinary arrival, or data of another shape, carries no tour', () => {
        for (const data of [undefined, {}, { from: 'hub' }, { guildTour: 'hall' }, { guildTour: { beat: 'act2.x', leg: 'hall' } }, { guildTour: { beat: GUILD_TOUR_BEAT } }]) {
            expect(readGuildTourHandOff(data, 'hall')).toBeNull();
            expect(readGuildTourHandOff(data, 'grounds')).toBeNull();
            expect(readGuildTourHandOff(data, 'stairs')).toBeNull();
        }
    });
});

describe('the tour lines', () => {
    it('stops at stations both maps really have', () => {
        const square = new Set(SQUARE_STATIONS.map(station => station.key as string));
        for (const stop of SQUARE_TOUR_STOPS) expect(square.has(stop.station), stop.station).toBe(true);
        // The guild's stairs are the square's last stop before the north road (doc 87 §4).
        expect(SQUARE_TOUR_STOPS.at(-1)).toEqual({ station: GUILD_STAIRS_STOP, line: 'story.act1.guild.tour.square.stairs' });
        const north = new Set(NORTH_STATIONS.map(station => station.key as string));
        for (const stop of GROUNDS_TOUR_STOPS) expect(north.has(stop.station), stop.station).toBe(true);
        // The Pelipper Post Office's door (doc 87 §4, G-5): the leg's last stop before the road home.
        expect(north.has(GROUNDS_POST_STOP.station)).toBe(true);
        expect(GROUNDS_TOUR_STOPS.map(stop => stop.place)).toEqual(['cafe', 'dojo', 'colosseum', 'yard']);
    });

    it('asks Tour or Skip in Ampharos\'s voice, as a story-box choice; anything but Skip is the tour', async () => {
        const skip = tourContext({ answer: 'skip' });
        expect(await askGuildTour(skip.ctx)).toBe('skip');
        const line = vi.mocked(skip.ctx.say).mock.calls[0][0][0] as StoryLine;
        expect(line.text).toBe(GUILD_TOUR_CHOICE.prompt);
        expect(line.speaker?.dexNo).toBe(181);
        expect(line.choice?.options.map(option => [option.key, option.label])).toEqual([
            ['tour', 'story.act1.guild.tour.ask-opt.tour'],
            ['skip', 'story.act1.guild.tour.ask-opt.skip'],
        ]);
        expect(await askGuildTour(tourContext({ answer: 'tour' }).ctx)).toBe('tour');
        expect(await askGuildTour(tourContext({ answer: 'whatever' }).ctx)).toBe('tour');
    });

    it("tells Ampharos the Team Alakazam news at the desk, the Partner first (R34: A1-3's \"Ampharos should hear about this\")", async () => {
        const { ctx, said } = tourContext();
        await playDeskNews(ctx);
        expect(said).toEqual([GUILD_DESK_NEWS.partner, ...GUILD_DESK_NEWS.master]);
        const lines = vi.mocked(ctx.say).mock.calls[0][0] as StoryLine[];
        expect(lines[0].speaker?.dexNo).not.toBe(181);
        expect(lines.slice(1).map(line => line.speaker?.dexNo)).toEqual([181, 181]);
        expect(lines.some(line => line.choice)).toBe(false);
    });

    it('the skip looks at the stairs beside the desk, says its word and goes nowhere by itself', async () => {
        const { ctx, said, looked, places } = tourContext();
        await playTourSkip(ctx);
        expect(said).toEqual(['story.act1.guild.tour.skip.1', 'story.act1.guild.tour.inside']);
        expect(looked).toEqual([{ how: 'pan', ...places[GUILD_STAIRS_STOP], ms: GUILD_TOUR_PAN_MS }]);
        // A square with no stairs station: the word alone.
        const bare = tourContext({ missing: [GUILD_STAIRS_STOP] });
        await playTourSkip(bare.ctx);
        expect(bare.looked).toEqual([]);
        expect(bare.said).toEqual(['story.act1.guild.tour.skip.1', 'story.act1.guild.tour.inside']);
    });

    it('pans the square stall by stall, one line each, then to the north road', async () => {
        const { ctx, said, looked, places } = tourContext();
        await playSquareTour(ctx);
        expect(said).toEqual([
            'story.act1.guild.tour.square.intro',
            ...SQUARE_TOUR_STOPS.map(stop => stop.line),
            'story.act1.guild.tour.square.north',
            'story.act1.guild.tour.square.partner',
        ]);
        expect(looked).toEqual([
            ...SQUARE_TOUR_STOPS.map(stop => ({ how: 'pan', ...places[stop.station], ms: GUILD_TOUR_PAN_MS })),
            { how: 'pan', x: 9, y: 9, ms: GUILD_TOUR_PAN_MS },
        ]);
    });

    it('cuts instead of panning under reduced motion', async () => {
        const { ctx, looked, camera } = tourContext({ reducedMotion: true });
        await playSquareTour(ctx);
        expect(looked.every(look => look.how === 'cut')).toBe(true);
        expect(looked).toHaveLength(SQUARE_TOUR_STOPS.length + 1);
        expect(camera.stopFollow).toHaveBeenCalled();
        expect(ctx.director.panTo).not.toHaveBeenCalled();
    });

    it('passes over a stall the map does not have', async () => {
        const { ctx, said } = tourContext({ missing: ['bank'] });
        await playSquareTour(ctx);
        expect(said).not.toContain('story.act1.guild.tour.square.bank');
        expect(said).toContain('story.act1.guild.tour.square.board');
    });

    it('says each Grounds place as open or as something to come, by its own gate, then the post office, then the road back to the square', async () => {
        const open: Record<GroundsTourPlace, boolean> = { cafe: false, dojo: false, colosseum: false, yard: true };
        const { ctx, said, looked, places } = tourContext();
        await playGroundsTour(ctx, place => open[place]);
        expect(said).toEqual([
            'story.act1.guild.tour.grounds.intro',
            'story.act1.guild.tour.grounds.cafe.soon',
            'story.act1.guild.tour.grounds.dojo.soon',
            'story.act1.guild.tour.grounds.colosseum.soon',
            'story.act1.guild.tour.grounds.yard.open',
            GROUNDS_POST_STOP.line,
            'story.act1.guild.tour.grounds.hall',
            'story.act1.guild.tour.grounds.partner',
        ]);
        expect(looked).toHaveLength(GROUNDS_TOUR_STOPS.length + 2);
        // The post office's door, then the leg's way on (the road home).
        expect(looked.at(-2)).toEqual({ how: 'pan', ...places[GROUNDS_POST_STOP.station], ms: GUILD_TOUR_PAN_MS });
        expect(looked.at(-1)).toEqual({ how: 'pan', x: 9, y: 9, ms: GUILD_TOUR_PAN_MS });
        expect(groundsStopLine('cafe', true)).toBe('story.act1.guild.tour.grounds.cafe.open');
    });
});

describe("the square's last leg (playStairsTour)", () => {
    it('pans to the stairs, then Ampharos, the Partner and in', async () => {
        const { ctx, said, looked, places } = tourContext();
        await playStairsTour(ctx);
        expect(looked).toEqual([{ how: 'pan', ...places[GUILD_STAIRS_STOP], ms: GUILD_TOUR_PAN_MS }]);
        expect(said).toEqual([
            'story.act1.guild.tour.stairs.1',
            'story.act1.guild.tour.stairs.partner',
            'story.act1.guild.tour.inside',
        ]);
    });

    it('cuts to the stairs under reduced motion', async () => {
        const { ctx, looked, places } = tourContext({ reducedMotion: true });
        await playStairsTour(ctx);
        expect(looked).toEqual([{ how: 'cut', ...places[GUILD_STAIRS_STOP] }]);
        expect(ctx.director.panTo).not.toHaveBeenCalled();
    });
});

// ─── the desk (the square) ───

function hubStandIn(options: { answer?: string; fail?: boolean; leaveDuringTour?: boolean } = {}) {
    const crashReports = fakeCrashReports();
    const marked: string[] = [];
    const tour = tourContext({ answer: options.answer });
    const camera = sceneCamera();
    const scene = Object.assign(Object.create(HubWorldScene.prototype), {
        hubVisitId: 0,
        crashReports,
        scene: { isActive: () => true },
        player: { inputLocked: false, sprite: { x: 1, y: 1 } },
        cameras: { main: camera },
        storyState: { markBeat: vi.fn(async (beat: string) => void marked.push(beat)), speciesName: (s: string) => s },
        storyDirector: { played: vi.fn(), playedBeat: vi.fn() },
        guildTourContext: () => tour.ctx,
        buildStoryScript: async () => script(),
        runStoryScene: vi.fn(async (_script: unknown, _dex: number[], play: () => Promise<unknown>) => {
            if (options.fail) throw new Error('story box gone');
            const result = await play();
            camera.refollowWalker();
            if (options.leaveDuringTour) scene.hubVisitId++;
            return result;
        }),
        fadeOut: vi.fn(async () => undefined),
        transitionTo: vi.fn(async function (this: { leavingFor?: string }, key: string) { this.leavingFor = key; }),
        transitionToLazy: vi.fn(async function (this: { leavingFor?: string }, key: string) { this.leavingFor = key; }),
    });
    return { scene, crashReports, marked, said: tour.said, camera };
}

/**
 * The scene camera as the tour leaves it: on what it last showed (the
 * tour's own pans put it there), until the story scene's end re-follows
 * the walker, which snaps the scroll onto the walker (`startFollow`).
 */
function sceneCamera() {
    const camera = {
        scrollX: 300,
        scrollY: 120,
        stopFollow: vi.fn(),
        centerOn: vi.fn(),
        setScroll: vi.fn((x: number, y: number) => {
            camera.scrollX = x;
            camera.scrollY = y;
            return camera;
        }),
        refollowWalker: () => {
            camera.scrollX = 1;
            camera.scrollY = 1;
        },
    };
    return camera;
}

describe('the desk starts the tour (HubWorldScene.startGuildTour)', () => {
    it('Tour: the square leg inside a story scene, then the Guild Grounds carrying the tour, by the north road', async () => {
        const { scene, marked, said, camera } = hubStandIn({ answer: 'tour' });
        await call(HubWorldScene.prototype, scene, 'startGuildTour', script());
        // One story scene: the party sees this player in a cutscene, and the cast's faces are warm.
        expect(scene.runStoryScene).toHaveBeenCalledOnce();
        expect(vi.mocked(scene.runStoryScene).mock.calls[0][1]).toEqual([181, HERO.dexNo, PARTNER.dexNo]);
        expect(said).toContain('story.act1.guild.tour.square.gate');
        expect(scene.player.inputLocked).toBe(true);
        expect(scene.fadeOut).toHaveBeenCalledOnce();
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.DistrictNorth, guildTourHandOffData('grounds', 'hub'));
        expect(scene.transitionToLazy).not.toHaveBeenCalled();
        // The fade goes down on what the tour last showed, not on the walker
        // the scene's end had already snapped the camera back to.
        expect(camera.stopFollow).toHaveBeenCalled();
        expect({ x: camera.scrollX, y: camera.scrollY }).toEqual({ x: 300, y: 120 });
        // Nothing is recorded at the desk.
        expect(marked).toEqual([]);
        expect(scene.storyDirector.played).not.toHaveBeenCalled();
    });

    it("Skip: straight down the stairs into the hall, arriving at the stairs' foot", async () => {
        const { scene, marked, said } = hubStandIn({ answer: 'skip' });
        await call(HubWorldScene.prototype, scene, 'startGuildTour', script());
        expect(said).not.toContain('story.act1.guild.tour.square.intro');
        expect(scene.transitionToLazy).toHaveBeenCalledExactlyOnceWith(
            Scenes.GuildHall,
            guildTourHandOffData('hall', Scenes.HubWorld),
        );
        expect(scene.player.inputLocked).toBe(true);
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(marked).toEqual([]);
    });

    it('a tour that fails at the desk is reported and still lands in the hall', async () => {
        const { scene, crashReports } = hubStandIn({ fail: true });
        await call(HubWorldScene.prototype, scene, 'startGuildTour', script());
        expect(crashReports.reported.length).toBe(1);
        expect(scene.transitionToLazy).toHaveBeenCalledExactlyOnceWith(Scenes.GuildHall, guildTourHandOffData('hall', Scenes.HubWorld));
    });

    it('a square visit that ended during the tour goes nowhere', async () => {
        const { scene } = hubStandIn({ leaveDuringTour: true });
        await call(HubWorldScene.prototype, scene, 'startGuildTour', script());
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(scene.transitionToLazy).not.toHaveBeenCalled();
    });
});

describe("back in the square, down the stairs (HubWorldScene.continueGuildTour)", () => {
    it('tells the stairs leg inside a story scene, then goes down into the hall with the tour', async () => {
        const { scene, said, camera, marked } = hubStandIn();
        await call(HubWorldScene.prototype, scene, 'continueGuildTour');
        expect(scene.runStoryScene).toHaveBeenCalledOnce();
        expect(said).toEqual([
            'story.act1.guild.tour.stairs.1',
            'story.act1.guild.tour.stairs.partner',
            'story.act1.guild.tour.inside',
        ]);
        expect(scene.player.inputLocked).toBe(true);
        expect(scene.transitionToLazy).toHaveBeenCalledExactlyOnceWith(Scenes.GuildHall, guildTourHandOffData('hall', Scenes.HubWorld));
        // The curtain goes down on the stairs, where the leg left the camera.
        expect({ x: camera.scrollX, y: camera.scrollY }).toEqual({ x: 300, y: 120 });
        expect(marked).toEqual([]);
    });

    it('a stairs leg that fails is reported and still lands in the hall; a visit that ended goes nowhere', async () => {
        const failed = hubStandIn({ fail: true });
        await call(HubWorldScene.prototype, failed.scene, 'continueGuildTour');
        expect(failed.crashReports.reported.length).toBe(1);
        expect(failed.scene.transitionToLazy).toHaveBeenCalledExactlyOnceWith(Scenes.GuildHall, guildTourHandOffData('hall', Scenes.HubWorld));

        const left = hubStandIn({ leaveDuringTour: true });
        await call(HubWorldScene.prototype, left.scene, 'continueGuildTour');
        expect(left.scene.transitionToLazy).not.toHaveBeenCalled();
    });

    it('reads the stairs leg off the Grounds hand-off at entry, and nothing else', () => {
        const scene = Object.create(HubWorldScene.prototype) as Record<string, unknown>;
        void call(HubWorldScene.prototype, scene, 'onInit', guildTourHandOffData('stairs', 'north'));
        expect(scene['arrivalGuildTour']).toEqual({ beat: GUILD_TOUR_BEAT, leg: 'stairs' });
        void call(HubWorldScene.prototype, scene, 'onInit', { from: 'north' });
        expect(scene['arrivalGuildTour']).toBeNull();
    });
});

// ─── the Guild Grounds ───

function groundsStandIn(options: { remembered?: string[]; colosseum?: boolean; fail?: boolean } = {}) {
    const crashReports = fakeCrashReports();
    const remembered = new Set(options.remembered ?? []);
    const said: string[] = [];
    const camera = sceneCamera();
    const scene = Object.assign(Object.create(GuildGroundsScene.prototype), {
        debugVisit: 3,
        crashReports,
        scene: { isActive: () => true, key: Scenes.DistrictNorth },
        player: { inputLocked: false },
        cameras: { main: camera },
        map: { anchors: new Map([['colosseum', { x: 770, y: 352 }]]) },
        stationAt: (key: string) => (key === 'colosseum' ? null : { x: 10, y: 20 }),
        featureGates: { isRemembered: vi.fn(async (id: string) => remembered.has(id)) },
        colosseumGate: { open: () => options.colosseum ?? false },
        storyState: { speciesName: (s: string) => s },
        storyDirector: { played: vi.fn(), playedBeat: vi.fn() },
        buildStoryScript: async () => script(),
        sceneDirector: { panTo: vi.fn(async () => undefined), wait: vi.fn(async () => undefined) },
        effectiveReducedMotion: () => false,
        sayStory: vi.fn(async (lines: StoryLine[]) => {
            said.push(...lines.map(line => line.text));
            return {};
        }),
        runStoryScene: vi.fn(async (_script: unknown, _dex: number[], play: () => Promise<unknown>) => {
            if (options.fail) throw new Error('box gone');
            const result = await play();
            camera.refollowWalker();
            return result;
        }),
        exitRects: new Map([['hub', { x: 112, y: 680, w: 96, h: 16 }]]),
        fadeOut: vi.fn(async () => undefined),
        transitionTo: vi.fn(async function (this: { leavingFor?: string }, key: string) { this.leavingFor = key; }),
        transitionToLazy: vi.fn(async function (this: { leavingFor?: string }, key: string) { this.leavingFor = key; }),
    });
    return { scene, crashReports, said, camera };
}

describe('the Guild Grounds tell their half (GuildGroundsScene.continueGuildTour)', () => {
    it("tells each place by its own door's gate, then goes back to the square with the tour, for the stairs", async () => {
        const { scene, said, camera } = groundsStandIn({ remembered: ['restaurant'] });
        await call(GuildGroundsScene.prototype, scene, 'continueGuildTour');
        expect(said).toContain('story.act1.guild.tour.grounds.cafe.open');
        expect(said).toContain('story.act1.guild.tour.grounds.dojo.soon');
        expect(said).toContain('story.act1.guild.tour.grounds.colosseum.soon');
        expect(said).toContain('story.act1.guild.tour.grounds.yard.soon');
        // The Colosseum's gate is not up before the arena launches: the camera still goes to its spot.
        expect(scene.sceneDirector.panTo).toHaveBeenCalledWith({ x: 770, y: 352 }, GUILD_TOUR_PAN_MS);
        // The last look: up the road home from its mouth, on the road.
        expect(scene.sceneDirector.panTo).toHaveBeenLastCalledWith({ x: 160, y: 632 }, GUILD_TOUR_PAN_MS);
        expect(scene.player.inputLocked).toBe(true);
        expect(scene.fadeOut).toHaveBeenCalledOnce();
        // Down the road, landing where walking it lands (`spawns.north`).
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.HubWorld, guildTourHandOffData('stairs', 'north'));
        expect(scene.transitionToLazy).not.toHaveBeenCalled();
        expect(scene.storyDirector.played).not.toHaveBeenCalled();
        // The curtain goes down on the road, where the tour left the camera.
        expect({ x: camera.scrollX, y: camera.scrollY }).toEqual({ x: 300, y: 120 });
    });

    it('says the Colosseum is open only with the dojo open AND the arena launched', async () => {
        const launched = groundsStandIn({ remembered: ['dojo'], colosseum: true });
        await call(GuildGroundsScene.prototype, launched.scene, 'continueGuildTour');
        expect(launched.said).toContain('story.act1.guild.tour.grounds.colosseum.open');
        const dark = groundsStandIn({ remembered: ['dojo'], colosseum: false });
        await call(GuildGroundsScene.prototype, dark.scene, 'continueGuildTour');
        expect(dark.said).toContain('story.act1.guild.tour.grounds.dojo.open');
        expect(dark.said).toContain('story.act1.guild.tour.grounds.colosseum.soon');
    });

    it('a Grounds leg that fails is reported and still goes on to the stairs', async () => {
        const { scene, crashReports } = groundsStandIn({ fail: true });
        await call(GuildGroundsScene.prototype, scene, 'continueGuildTour');
        expect(crashReports.reported.length).toBe(1);
        expect(scene.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.HubWorld, guildTourHandOffData('stairs', 'north'));
    });
});

// ─── the hall ───

function hallStandIn(options: { held?: boolean; fail?: boolean; leave?: boolean; leaveAfter?: boolean } = {}) {
    const crashReports = fakeCrashReports();
    const due = { beat: { id: GUILD_TOUR_BEAT }, delivery: 'home', campaignId: 'act1' };
    const scene = Object.assign(Object.create(GuildHallScene.prototype), {
        debugVisit: 1,
        crashReports,
        scene: { isActive: () => true },
        storyState: { speciesName: (s: string) => s, markBeat: vi.fn() },
        storyDirector: {
            dueBeat: vi.fn(async () => (options.held ? null : due)),
            played: vi.fn(async () => {
                // The player walks out while the beat's writes are in flight.
                if (options.leaveAfter) scene.debugVisit++;
            }),
        },
        featureGates: { refresh: vi.fn(async () => undefined) },
        buildStoryScript: async () => script(),
        // The induction's own staging is its spec's; here it plays, throws, or
        // the visit ends under it, which `runStoryScene` answers with
        // undefined (or a cancellation) rather than true.
        runStoryScene: vi.fn(async (_script: unknown, _dex: number[], _play: unknown, _animations: unknown) => {
            if (options.fail) throw new Error('box gone');
            if (options.leave) {
                scene.debugVisit++;
                return undefined;
            }
            return true;
        }),
    });
    return { scene, crashReports, due };
}

describe('the hall plays the induction and records it (GuildHallScene.tellInduction)', () => {
    const tour = { beat: GUILD_TOUR_BEAT, leg: 'hall' } as const;

    it('records the beat through the director only once the induction has played, and opens chat', async () => {
        const { scene, due } = hallStandIn();
        const staged = vi.fn();
        expect(await call(GuildHallScene.prototype, scene, 'tellInduction', tour, staged)).toBe(true);
        expect(scene.runStoryScene).toHaveBeenCalledOnce();
        expect(scene.storyDirector.played).toHaveBeenCalledOnce();
        expect(vi.mocked(scene.storyDirector.played).mock.calls[0][0]).toBe(due);
        expect(scene.featureGates.refresh).toHaveBeenCalledOnce();
        expect(staged).toHaveBeenCalled();
    });

    it('plays nothing when the beat is no longer due (recorded since the tour set off)', async () => {
        const { scene } = hallStandIn({ held: true });
        const staged = vi.fn();
        expect(await call(GuildHallScene.prototype, scene, 'tellInduction', tour, staged)).toBe(false);
        expect(scene.runStoryScene).not.toHaveBeenCalled();
        expect(scene.storyDirector.played).not.toHaveBeenCalled();
        // The hall still fades in at once.
        expect(staged).toHaveBeenCalled();
    });

    it('records nothing for an induction that failed (reported) or a visit that ended under it', async () => {
        const failed = hallStandIn({ fail: true });
        expect(await call(GuildHallScene.prototype, failed.scene, 'tellInduction', tour)).toBe(false);
        expect(failed.crashReports.reported.length).toBe(1);
        expect(failed.scene.storyDirector.played).not.toHaveBeenCalled();

        const left = hallStandIn({ leave: true });
        expect(await call(GuildHallScene.prototype, left.scene, 'tellInduction', tour)).toBe(false);
        expect(left.scene.storyDirector.played).not.toHaveBeenCalled();
        expect(left.scene.storyState.markBeat).not.toHaveBeenCalled();
    });

    it('keeps the beat of an induction played to its end when the player walks out at once (#chat 2026-12-06)', async () => {
        const { scene, due } = hallStandIn({ leaveAfter: true });
        expect(await call(GuildHallScene.prototype, scene, 'tellInduction', tour)).toBe(false);
        expect(scene.storyDirector.played).toHaveBeenCalledOnce();
        const [beat, ownedBy] = vi.mocked(scene.storyDirector.played).mock.calls[0] as unknown[];
        expect(beat).toBe(due);
        // Not tied to the visit: a scene change cannot cancel the write.
        expect(ownedBy).toBeUndefined();
        expect(scene.featureGates.refresh).toHaveBeenCalledOnce();
    });
});
