import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { stageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../story/lib/story-script';
import { ACT3_BEATS } from '../../../story/lib/campaigns/act3.campaign';
import { isNightAt } from '../../../story/lib/story-dusk';
import { TOWN_BELL_SFX } from '../../../story/config/story-sound.config';
import { ACT3_SQUARE_LINES } from '../hub-world/act3-square-cutscenes';
import { HubWorldScene } from '../hub-world/hub-world.scene';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { onGround } from '../../../../../testing/stage-walk-audit';
import type { StageRunParts } from '../../../../../testing/stage-walk-audit';
import { playOnRegion, regionAnchor, regionCase, regionGrid, regionSceneFaults } from '../../../../../testing/region-stage-cases';
import { SKYREACH_MAP } from './region-maps';
import { SkyreachStepsScene } from './region.scene';
import { readRegionStoryHandOff, regionStoryHandOffData, type LongWalkStory } from './region-story-handoff';
import {
    CHIME_GLYPH,
    CHIME_TEND,
    HAND_CHIMES,
    LONG_WALK_CAST,
    LONG_WALK_FOOTING,
    LONG_WALK_MARKS,
    bronzongSpot,
    longWalkAnimations,
    markFrom,
    playLongWalk,
    type LongWalkAnchor,
    type LongWalkContext,
} from './skyreach-long-walk-cutscene';

/**
 * A3-2b, the Long Walk, told at the Skyreach waystation (the file's
 * `stage-audit` marker names this spec).
 *
 * - **Ground:** the real stage over the shipped waystation map
 *   (`region-skyreach.json`, `src/testing/region-stage-cases.ts`), every
 *   arrival, every variant: the pair and Chime walk and stand where the
 *   player could; Bronzong stands on its own townsfolk spot; Noctowl's perch
 *   is the lookout the player walks up to.
 * - **Staging:** a recording stage, for what happens on cue: the walk up and
 *   the evening bell, Chime tending the bell and turning to the pair, the two
 *   chimes on `hand`, Noctowl at night only, reduced motion, a body that will
 *   not load, and the set struck in `finally`.
 * - **Hand-off and record:** the square's `case 'act3.long-walk'` fades and
 *   hands off with the scene in the data and records nothing; the waystation
 *   records the beat once, and only when the scene was told to its end.
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Partner' };
const script = () => new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER });

const SKYREACH = regionCase(SKYREACH_MAP);
const anchorOf = (name: LongWalkAnchor): StagePoint => regionAnchor(SKYREACH, name);

const VARIANTS = [
    { night: false, tookEmber: false },
    { night: true, tookEmber: false },
    { night: false, tookEmber: true },
    { night: true, tookEmber: true },
] as const;

const text = (line: string | StoryLine) => (typeof line === 'string' ? line : line.text);

/** The Long Walk a waystation arrival carries, as the hand-off reads it. */
const readLongWalk = (data: unknown) => readRegionStoryHandOff(data, Scenes.RegionSkyreach)?.story ?? null;
const longWalkData = (story: LongWalkStory) => regionStoryHandOffData({ story, back: null });

/** The keys the scene says, in order, for a variant. */
function expectedKeys(story: { night: boolean; tookEmber: boolean }): string[] {
    const L = ACT3_SQUARE_LINES.longWalk;
    return [...L.open, ...L.count, ...L.chime, ...(story.tookEmber ? L.ember : []), ...L.give, ...L.hand, ...(story.night ? L.night : [])].map(line => line.key);
}

// ─── ground: the real stage on the shipped map ───

function groundContext(parts: StageRunParts, still: boolean): LongWalkContext {
    return {
        scene: parts.scene,
        stage: parts.stage,
        director: parts.director,
        script: script(),
        speciesName: species => species,
        say: async () => ({}),
        anchor: name => anchorOf(name),
        reducedMotion: () => still,
        playSfx: () => undefined,
        setPlayerVisible: () => undefined,
        standPlayer: () => undefined,
        restoreCamera: () => undefined,
    };
}

describe('the Long Walk keeps to the waystation\'s ground', () => {
    it('stands on the map the region ships with', () => {
        // The marks are offsets from these three points; a re-authored map moves them.
        expect(anchorOf('spawn')).toEqual(SKYREACH_MAP.descriptor.spawnDefault);
        expect(SKYREACH.arrivals.length).toBeGreaterThan(0);
    });

    for (const still of [false, true]) {
        for (const story of VARIANTS) {
            const name = `${story.night ? 'night' : 'dusk'}${story.tookEmber ? ', the ember taken' : ''}${still ? ', reduced motion' : ''}`;
            it(`${name}: every walk and every spot is clear, from every arrival`, async () => {
                const play = (parts: StageRunParts) => playLongWalk(groundContext(parts, still), story);
                expect(await regionSceneFaults(SKYREACH, play)).toEqual([]);

                const run = await playOnRegion(SKYREACH, SKYREACH.arrivals[0], play);
                const species = run.cast.map(actor => actor.species);
                // Somebody was staged, so an early return cannot pass for clean ground.
                expect(species).toEqual(expect.arrayContaining([HERO.species, PARTNER.species, LONG_WALK_CAST.chime.species, LONG_WALK_CAST.bronzong.species]));
                expect(species.includes(LONG_WALK_CAST.noctowl.species)).toBe(story.night);
                // The pair walk up the stair unless reduced motion holds them to their marks.
                const walked = run.cast.filter(actor => actor.walks.length > 0).map(actor => actor.species);
                if (still) expect(walked).toEqual([]);
                else expect(walked).toEqual(expect.arrayContaining([HERO.species, PARTNER.species]));
            });
        }
    }

    it('puts Bronzong on the waystation\'s own Bronzong, on ground, and Noctowl on the lookout\'s rail', async () => {
        const grid = regionGrid(SKYREACH);
        const bell = anchorOf('bell');
        const run = await playOnRegion(SKYREACH, SKYREACH.arrivals[0], parts => playLongWalk(groundContext(parts, false), { night: true, tookEmber: false }));
        const bronzong = run.cast.find(actor => actor.species === LONG_WALK_CAST.bronzong.species)!;
        expect(bronzong.footing).toBe(LONG_WALK_FOOTING.bronzong);
        expect(bronzong.spawn).toEqual(bronzongSpot(bell));
        expect(onGround(grid, bronzong.spawn)).toBe(true);

        // A perch off the walkable ground, but within the walk-up prompt's
        // reach of it: where the player stands to look through the lookout.
        const noctowl = run.cast.find(actor => actor.species === LONG_WALK_CAST.noctowl.species)!;
        expect(noctowl.footing).toBe(LONG_WALK_FOOTING.noctowl);
        expect(noctowl.spawn).toEqual(markFrom(anchorOf('lookout'), LONG_WALK_MARKS.noctowl));
        const ground = stageGround({ width: SKYREACH.width, height: SKYREACH.height, colliders: SKYREACH.colliders, home: anchorOf('spawn') });
        const nearest = ground.nearest(noctowl.spawn);
        expect(Math.hypot(nearest.x - noctowl.spawn.x, nearest.y - noctowl.spawn.y)).toBeLessThanOrEqual(BALANCE.walkUpPromptRadiusPx);
    });

    it('marks every walker on ground the player can reach', () => {
        const grid = regionGrid(SKYREACH);
        const spawn = anchorOf('spawn');
        const bell = anchorOf('bell');
        const chime = markFrom(bell, LONG_WALK_MARKS.chime);
        const marks = {
            'start hero': markFrom(spawn, LONG_WALK_MARKS.start.hero),
            'start partner': markFrom(spawn, LONG_WALK_MARKS.start.partner),
            'stop hero': markFrom(spawn, LONG_WALK_MARKS.stop.hero),
            'stop partner': markFrom(spawn, LONG_WALK_MARKS.stop.partner),
            'arrive hero': markFrom(bell, LONG_WALK_MARKS.arrive.hero),
            'arrive partner': markFrom(bell, LONG_WALK_MARKS.arrive.partner),
            chime,
            hand: markFrom(chime, LONG_WALK_MARKS.hand),
        };
        const off = Object.entries(marks).filter(([, at]) => !onGround(grid, at)).map(([name]) => name);
        expect(off).toEqual([]);
    });
});

// ─── staging: a recording stage ───

interface FakeActor {
    species: string;
    position: StagePoint;
    footing: string;
    direction: string;
    sprite: { x: number; y: number };
    driver: { playNamed: ReturnType<typeof vi.fn>; setIdle: ReturnType<typeof vi.fn>; hasAnimationInManifest: (name: string) => boolean; getAnimDurationMs: () => number };
    walkTo: ReturnType<typeof vi.fn>;
    face: ReturnType<typeof vi.fn>;
    faceToward: ReturnType<typeof vi.fn>;
}

function staging(opts: { still?: boolean; missing?: string[]; failOn?: string } = {}) {
    const events: string[] = [];
    const said: string[] = [];
    const actors: FakeActor[] = [];
    const removed: FakeActor[] = [];
    const lights: { destroyed: boolean }[] = [];
    const fadeListeners: (() => void)[] = [];
    const camera = {
        stopFollow: vi.fn(),
        centerOn: vi.fn(() => void events.push('cut')),
        once: (_event: string, fn: () => void) => void fadeListeners.push(fn),
        off: () => camera,
        fadeOut: vi.fn(() => {
            events.push('fade-out');
            for (const fn of fadeListeners.splice(0)) fn();
        }),
        fadeIn: vi.fn(() => void events.push('fade-in')),
        width: 960,
        height: 540,
    };
    const rectangle = () => {
        const part = { destroyed: false, setScrollFactor: () => part, setDepth: () => part, setAlpha: () => part, destroy: () => void (part.destroyed = true) };
        lights.push(part);
        return part;
    };
    const scene = { cameras: { main: camera }, add: { rectangle }, tweens: { killTweensOf: () => undefined } };
    const place = (actor: FakeActor, at: StagePoint) => {
        actor.position = { ...at };
        actor.sprite.x = at.x;
        actor.sprite.y = at.y;
    };
    const stage = {
        ensureLoaded: vi.fn(async () => void events.push('ensureLoaded')),
        spawn: vi.fn(async (species: string, at: StagePoint, spawnOpts: { facing?: string; footing?: string }) => {
            events.push(`spawn:${species}`);
            if (opts.missing?.includes(species)) return null;
            const actor: FakeActor = {
                species,
                position: { ...at },
                footing: spawnOpts.footing ?? 'ground',
                direction: spawnOpts.facing ?? 'down',
                sprite: { x: at.x, y: at.y },
                driver: {
                    playNamed: vi.fn((name: string) => void events.push(`anim:${species}:${name}`)),
                    setIdle: vi.fn(),
                    // Chimecho's sheet in this double has no swing: the fallback plays.
                    hasAnimationInManifest: (name: string) => name === 'Nod' || name === 'Idle' || name === 'Walk',
                    getAnimDurationMs: () => 0,
                },
                walkTo: vi.fn(async (to: StagePoint) => {
                    events.push(`walk:${species}`);
                    place(actor, to);
                }),
                face: vi.fn(),
                faceToward: vi.fn(() => void events.push(`turn:${species}`)),
            };
            actors.push(actor);
            return actor;
        }),
        place: vi.fn((actor: FakeActor, at: StagePoint) => {
            events.push(`place:${actor.species}`);
            place(actor, at);
        }),
        remove: vi.fn((actor: FakeActor) => void removed.push(actor)),
    };
    const director = {
        panTo: vi.fn(async () => void events.push('pan')),
        wait: vi.fn(async () => undefined),
        emote: vi.fn(async (target: { x: number; y: number }, glyph: string) => {
            const over = actors.find(actor => actor.sprite === target)?.species ?? '?';
            events.push(`emote:${over}:${glyph}`);
        }),
    };
    const ctx = {
        scene,
        stage,
        director,
        script: script(),
        speciesName: (species: string) => species,
        say: vi.fn(async (lines: (string | StoryLine)[]) => {
            for (const line of lines) {
                const key = text(line);
                if (opts.failOn === key) throw new Error(`a beat threw at ${key}`);
                said.push(key);
                events.push(`say:${key}`);
            }
            return {};
        }),
        anchor: (name: LongWalkAnchor) => anchorOf(name),
        reducedMotion: () => opts.still === true,
        playSfx: vi.fn((key: string) => void events.push(`sfx:${key}`)),
        setPlayerVisible: vi.fn((visible: boolean) => void events.push(`player:${visible ? 'shown' : 'hidden'}`)),
        standPlayer: vi.fn(),
        restoreCamera: vi.fn(() => void events.push('restore-camera')),
    };
    const find = (species: string) => actors.find(actor => actor.species === species);
    return { ctx: ctx as unknown as LongWalkContext, raw: ctx, events, said, actors, removed, lights, camera, stage, director, find };
}

describe('the Long Walk: staging', () => {
    it.each(VARIANTS)('says every line of the variant in order, and no narration: the staging shows what the narrator said (%o)', async story => {
        const run = staging();
        await expect(playLongWalk(run.ctx, story)).resolves.toBe(true);
        expect(run.said).toEqual(expectedKeys(story));
        const narrated = Object.values(ACT3_SQUARE_LINES.longWalk).flat().filter(line => line.who === 'narrator');
        expect(narrated).toEqual([]);
    });

    it('loads the cast\'s animations first, inside the play code (Noctowl only at night)', async () => {
        const run = staging();
        await playLongWalk(run.ctx, { night: true, tookEmber: false });
        expect(run.events[0]).toBe('ensureLoaded');
        expect(run.stage.ensureLoaded).toHaveBeenCalledWith(longWalkAnimations(run.raw.script, true));
        const day = longWalkAnimations(run.raw.script, false).map(need => need.species);
        expect(day).not.toContain(LONG_WALK_CAST.noctowl.species);
        const chime = longWalkAnimations(run.raw.script, false).find(need => need.species === LONG_WALK_CAST.chime.species)!;
        expect(chime.animations).toEqual(expect.arrayContaining(['Walk', CHIME_TEND.name, CHIME_TEND.fallback]));
    });

    it('spawns Chime and Bronzong at the bell, the pair at the stair\'s foot, and Noctowl on the lookout only at night', async () => {
        const bell = anchorOf('bell');
        const spawn = anchorOf('spawn');
        for (const night of [false, true]) {
            const run = staging();
            await playLongWalk(run.ctx, { night, tookEmber: false });
            const spawned = run.stage.spawn.mock.calls.map(([species, at]) => ({ species, at }));
            expect(spawned).toEqual(expect.arrayContaining([
                { species: HERO.species, at: markFrom(spawn, LONG_WALK_MARKS.start.hero) },
                { species: PARTNER.species, at: markFrom(spawn, LONG_WALK_MARKS.start.partner) },
                { species: LONG_WALK_CAST.chime.species, at: markFrom(bell, LONG_WALK_MARKS.chime) },
                { species: LONG_WALK_CAST.bronzong.species, at: bronzongSpot(bell) },
            ]));
            const owl = spawned.filter(entry => entry.species === LONG_WALK_CAST.noctowl.species);
            expect(owl).toEqual(night ? [{ species: LONG_WALK_CAST.noctowl.species, at: markFrom(anchorOf('lookout'), LONG_WALK_MARKS.noctowl) }] : []);
        }
    });

    it('walks the pair up the stair with the camera, and stops them for the evening bell before they talk', async () => {
        const run = staging();
        await playLongWalk(run.ctx, { night: false, tookEmber: false });
        const spawn = anchorOf('spawn');
        const hero = run.find(HERO.species)!;
        const partner = run.find(PARTNER.species)!;
        expect(hero.walkTo.mock.calls[0][0]).toEqual(markFrom(spawn, LONG_WALK_MARKS.stop.hero));
        expect(partner.walkTo.mock.calls[0][0]).toEqual(markFrom(spawn, LONG_WALK_MARKS.stop.partner));
        // …then on up to the waystation.
        const bell = anchorOf('bell');
        expect(hero.walkTo.mock.calls[1][0]).toEqual(markFrom(bell, LONG_WALK_MARKS.arrive.hero));
        expect(partner.walkTo.mock.calls[1][0]).toEqual(markFrom(bell, LONG_WALK_MARKS.arrive.partner));
        expect(run.director.panTo).toHaveBeenCalled();
        expect(run.events).not.toContain('cut');
        expect(run.stage.place).not.toHaveBeenCalled();

        const firstWalk = run.events.indexOf(`walk:${HERO.species}`);
        const ring = run.events.indexOf(`sfx:${TOWN_BELL_SFX}`);
        const firstLine = run.events.findIndex(event => event.startsWith('say:'));
        expect(firstWalk).toBeGreaterThanOrEqual(0);
        expect(ring).toBeGreaterThan(firstWalk);
        expect(firstLine).toBeGreaterThan(ring);
        // The walker is hidden for the scene: the hero stands in for it.
        expect(run.events.indexOf('player:hidden')).toBeLessThan(run.events.indexOf(`spawn:${HERO.species}`));
    });

    it('has Chime tending the bell (the fallback one-shot, then ♪) and turning to the pair on its lines', async () => {
        const run = staging();
        await playLongWalk(run.ctx, { night: false, tookEmber: false });
        const chime = LONG_WALK_CAST.chime.species;
        const tend = run.events.indexOf(`anim:${chime}:${CHIME_TEND.fallback}`);
        const note = run.events.indexOf(`emote:${chime}:${CHIME_GLYPH}`);
        const turn = run.events.indexOf(`turn:${chime}`);
        const line = run.events.indexOf(`say:${ACT3_SQUARE_LINES.longWalk.chime[0].key}`);
        expect(tend).toBeGreaterThanOrEqual(0);
        expect(note).toBeGreaterThan(tend);
        expect(turn).toBeGreaterThan(note);
        expect(line).toBeGreaterThan(turn);
        // The pair have reached the waystation by then.
        expect(tend).toBeGreaterThan(run.events.lastIndexOf(`walk:${HERO.species}`));
    });

    it('on `hand`, steps the Partner to Chime, who takes the bell and chimes twice (two rings, two ♪)', async () => {
        const run = staging();
        await playLongWalk(run.ctx, { night: false, tookEmber: false });
        const L = ACT3_SQUARE_LINES.longWalk;
        const chime = LONG_WALK_CAST.chime.species;
        const afterGive = run.events.indexOf(`say:${L.give.at(-1)!.key}`);
        const beforeHand = run.events.indexOf(`say:${L.hand[0].key}`);
        const between = run.events.slice(afterGive + 1, beforeHand);
        expect(between[0]).toBe(`walk:${PARTNER.species}`);
        const partner = run.find(PARTNER.species)!;
        expect(partner.walkTo.mock.calls.at(-1)![0]).toEqual(markFrom(markFrom(anchorOf('bell'), LONG_WALK_MARKS.chime), LONG_WALK_MARKS.hand));
        expect(between.filter(event => event === `sfx:${TOWN_BELL_SFX}`)).toHaveLength(HAND_CHIMES);
        expect(between.filter(event => event === `emote:${chime}:${CHIME_GLYPH}`)).toHaveLength(HAND_CHIMES);
        expect(HAND_CHIMES).toBe(2);
    });

    it('takes in the lookout for Noctowl\'s line at night', async () => {
        const run = staging();
        await playLongWalk(run.ctx, { night: true, tookEmber: false });
        const owl = run.events.indexOf(`say:${ACT3_SQUARE_LINES.longWalk.night[0].key}`);
        const turn = run.events.indexOf(`turn:${LONG_WALK_CAST.noctowl.species}`);
        expect(turn).toBeGreaterThanOrEqual(0);
        expect(run.events.lastIndexOf('pan', owl)).toBeGreaterThan(turn);
    });

    it('under reduced motion, places everyone and cuts: no walk, no pan', async () => {
        const run = staging({ still: true });
        await expect(playLongWalk(run.ctx, { night: true, tookEmber: true })).resolves.toBe(true);
        expect(run.director.panTo).not.toHaveBeenCalled();
        for (const actor of run.actors) expect(actor.walkTo).not.toHaveBeenCalled();
        expect(run.camera.centerOn).toHaveBeenCalled();
        // The pair start on the stair's halfway marks, and are set on each mark after.
        const spawn = anchorOf('spawn');
        expect(run.stage.spawn.mock.calls.find(([species]) => species === HERO.species)![1]).toEqual(markFrom(spawn, LONG_WALK_MARKS.stop.hero));
        const partnerPlaced = run.stage.place.mock.calls.filter(([actor]) => actor.species === PARTNER.species).map(([, at]) => at);
        expect(partnerPlaced.at(-1)).toEqual(markFrom(markFrom(anchorOf('bell'), LONG_WALK_MARKS.chime), LONG_WALK_MARKS.hand));
        // The lines and the two chimes are all still there.
        expect(run.said).toEqual(expectedKeys({ night: true, tookEmber: true }));
        expect(run.events.filter(event => event === `sfx:${TOWN_BELL_SFX}`)).toHaveLength(1 + HAND_CHIMES);
    });

    it('spawns no body for a speaker with no sprite, and keeps its lines', async () => {
        const run = staging({ missing: [LONG_WALK_CAST.chime.species, LONG_WALK_CAST.noctowl.species] });
        await expect(playLongWalk(run.ctx, { night: true, tookEmber: true })).resolves.toBe(true);
        expect(run.find(LONG_WALK_CAST.chime.species)).toBeUndefined();
        expect(run.events.some(event => event.startsWith(`emote:${LONG_WALK_CAST.chime.species}`))).toBe(false);
        expect(run.said).toEqual(expectedKeys({ night: true, tookEmber: true }));
        // The chimes are still heard.
        expect(run.events.filter(event => event === `sfx:${TOWN_BELL_SFX}`)).toHaveLength(1 + HAND_CHIMES);
    });

    it('strikes the set in `finally` on success: the cast, the grade, the walker where the hero stood, the camera', async () => {
        const run = staging();
        await playLongWalk(run.ctx, { night: true, tookEmber: false });
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.lights.length).toBeGreaterThan(0);
        expect(run.lights.every(part => part.destroyed)).toBe(true);
        const hero = run.find(HERO.species)!;
        expect(run.raw.standPlayer).toHaveBeenCalledWith(hero.position, 'down');
        expect(run.events.slice(-3)).toEqual(['player:shown', 'restore-camera', 'fade-in']);
        const lastLine = run.events.map(event => event.startsWith('say:')).lastIndexOf(true);
        expect(run.events.indexOf('fade-out')).toBeGreaterThan(lastLine);
    });

    it('strikes the set in `finally` when a beat throws, and rejects', async () => {
        const run = staging({ failOn: ACT3_SQUARE_LINES.longWalk.give[0].key });
        await expect(playLongWalk(run.ctx, { night: true, tookEmber: false })).rejects.toThrow(/a beat threw/);
        expect(run.actors.length).toBeGreaterThan(0);
        expect(run.removed).toHaveLength(run.actors.length);
        expect(run.lights.every(part => part.destroyed)).toBe(true);
        expect(run.raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(run.raw.restoreCamera).toHaveBeenCalled();
        // It never faded out, so it does not fade in from black.
        expect(run.camera.fadeIn).not.toHaveBeenCalled();
    });
});

// ─── the hand-off from the square ───

function square(opts: { leaveDuringFade?: boolean; ember?: string | null; now?: Date } = {}) {
    let active = true;
    const due = { campaignId: 'act3', beat: { id: ACT3_BEATS.longWalk }, delivery: 'home' };
    const events: string[] = [];
    const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        hubVisitId: 0,
        pleaUnanswered: false,
        crashReports: fakeCrashReports(),
        db: { saveGeneration: 0 },
        auth: { accountVersion: 0, isSignedIn: () => false },
        player: { inputLocked: false, sprite: { x: 0, y: 0 } },
        scene: { isActive: () => active },
        session: { isActive: () => false, hasCompany: () => false },
        progress: { whenLoaded: async () => undefined },
        buildStoryScript: async () => script(),
        buildLeaderStandInScript: async () => script(),
        raiseStoryMoment: vi.fn(async () => due),
        storyClock: { now: () => opts.now ?? new Date('2026-11-21T22:30:00') },
        storyDirector: { played: vi.fn(async () => undefined), playedBeat: vi.fn(async () => undefined) },
        storyState: {
            // Past the beach: the awakening and the plea are both played.
            hasBeat: async () => true,
            cast: async () => script().cast,
            getChoice: vi.fn(async (id: string) => (id === 'faraway-ember' ? (opts.ember ?? null) : null)),
            markBeat: vi.fn(async () => undefined),
        },
        save: { getStoryFlag: async () => true },
        recordStoryBeat: vi.fn(async () => undefined),
        fadeOut: vi.fn(async () => {
            events.push('fade-out');
            if (opts.leaveDuringFade) active = false;
        }),
        transitionToLazy: vi.fn(async function (this: { leavingFor?: string }, key: string, _data: object) {
            events.push('hand-off');
            this.leavingFor = key;
        }),
        transitionTo: vi.fn(async () => undefined),
    }) as unknown as HubWorldScene & Record<string, ReturnType<typeof vi.fn> & { inputLocked?: boolean }>;
    const enter = () => (HubWorldScene.prototype as unknown as Record<string, () => Promise<string | null>>)['maybePlayStoryCutscenes'].call(scene);
    return { scene: scene as unknown as Record<string, any>, enter, events };
}

describe('the Long Walk: the square hands it to the waystation', () => {
    it('fades the square and hands off to Skyreach with the beat, night and tookEmber, and records nothing', async () => {
        const run = square({ ember: 'take' });
        expect(await run.enter()).toBe(ACT3_BEATS.longWalk);
        expect(run.events).toEqual(['fade-out', 'hand-off']);
        expect(run.scene['player'].inputLocked).toBe(true);
        const [key, data] = run.scene['transitionToLazy'].mock.calls[0];
        expect(key).toBe(Scenes.RegionSkyreach);
        expect(data.from).toBe('gate');
        expect(readLongWalk(data)).toEqual({ beat: ACT3_BEATS.longWalk, night: expect.any(Boolean), tookEmber: true });
        expect(run.scene['recordStoryBeat']).not.toHaveBeenCalled();
        expect(run.scene['storyDirector'].played).not.toHaveBeenCalled();
        expect(run.scene['storyState'].markBeat).not.toHaveBeenCalled();
    });

    it('reads the night off the story clock, and an ember left behind as not taken', async () => {
        // One instant each side of the night, on the game's own clock (`isNightAt`).
        const hours = Array.from({ length: 24 }, (_, hour) => new Date(Date.UTC(2026, 10, 21, hour, 30)));
        const day = hours.find(at => !isNightAt(at))!;
        const night = hours.find(at => isNightAt(at))!;
        const handed = async (now: Date, ember: string | null) => {
            const run = square({ ember, now });
            await run.enter();
            return readLongWalk(run.scene['transitionToLazy'].mock.calls[0][1]);
        };
        expect(await handed(day, 'leave')).toEqual({ beat: ACT3_BEATS.longWalk, night: false, tookEmber: false });
        expect(await handed(night, null)).toEqual({ beat: ACT3_BEATS.longWalk, night: true, tookEmber: false });
    });

    it('does not hand off when the square was left during its fade', async () => {
        const run = square({ leaveDuringFade: true });
        await run.enter();
        expect(run.events).toEqual(['fade-out']);
        expect(run.scene['transitionToLazy']).not.toHaveBeenCalled();
    });

    it('carries the scene only in the hand-off\'s own shape', () => {
        const story: LongWalkStory = { beat: ACT3_BEATS.longWalk, night: true, tookEmber: false };
        expect(readLongWalk(longWalkData(story))).toEqual(story);
        expect(readLongWalk({ from: 'gate' })).toBeNull();
        expect(readLongWalk(undefined)).toBeNull();
        expect(readLongWalk({ regionStory: { story: { ...story, beat: 'act3.offer' }, back: null } })).toBeNull();
        expect(readLongWalk({ regionStory: { story: { ...story, night: 'yes' }, back: null } })).toBeNull();
        // Another region's story is not the waystation's to tell.
        expect(readLongWalk(regionStoryHandOffData({ story: { beat: 'act2.saltlight' }, back: null }))).toBeNull();
    });
});

// ─── the waystation records the beat ───

/** `RegionScene.tellRegionStory` on a scene double, for the Long Walk handed over with no way back. */
function tellOn(scene: object, story: LongWalkStory): Promise<boolean> {
    const proto = SkyreachStepsScene.prototype as unknown as Record<string, (handOff: unknown) => Promise<boolean>>;
    return proto['tellRegionStory'].call(scene, { story, back: null });
}

function waystation(opts: { told?: unknown; throws?: boolean; leave?: boolean; cast?: boolean } = {}) {
    let active = true;
    const crashReports = fakeCrashReports();
    const playedBeat = vi.fn(async () => undefined);
    const scene = Object.assign(Object.create(SkyreachStepsScene.prototype) as object, {
        storyVisit: 0,
        arrivalStory: null,
        region: SKYREACH_MAP,
        crashReports,
        scene: { isActive: () => active },
        buildStoryScript: async () => (opts.cast === false ? null : script()),
        storyDirector: { playedBeat },
        runStoryScene: vi.fn(async () => {
            if (opts.throws) throw new Error('the scene threw');
            if (opts.leave) active = false;
            return opts.told;
        }),
    }) as unknown as Record<string, any>;
    const tell = (story: LongWalkStory) => tellOn(scene, story);
    return { scene, tell, playedBeat, crashReports, leave: () => (active = false) };
}

const STORY: LongWalkStory = { beat: ACT3_BEATS.longWalk, night: false, tookEmber: false };

describe('the Long Walk: the waystation records the beat', () => {
    it('records it once, through the director, after a scene told to its end', async () => {
        const run = waystation({ told: true });
        expect(await run.tell(STORY)).toBe(true);
        expect(run.playedBeat).toHaveBeenCalledTimes(1);
        expect(run.playedBeat).toHaveBeenCalledWith(ACT3_BEATS.longWalk, expect.any(Function));
    });

    it('records nothing when the scene throws (reported), is left, or never started', async () => {
        const threw = waystation({ throws: true });
        expect(await threw.tell(STORY)).toBe(false);
        expect(threw.crashReports.wheres()).toEqual(['skyreach/long-walk']);

        const left = waystation({ told: true, leave: true });
        expect(await left.tell(STORY)).toBe(false);

        const unowned = waystation({ told: undefined });
        expect(await unowned.tell(STORY)).toBe(false);

        const castless = waystation({ cast: false, told: true });
        expect(await castless.tell(STORY)).toBe(false);
        expect(castless.scene['runStoryScene']).not.toHaveBeenCalled();

        for (const run of [threw, left, unowned, castless]) expect(run.playedBeat).not.toHaveBeenCalled();
    });

    it('records nothing for a telling a shutdown overtook', async () => {
        const run = waystation({ told: true });
        run.scene['runStoryScene'] = vi.fn(async () => {
            // The visit ends while the scene plays: `onShutdown` bumps the visit.
            run.scene['storyVisit']++;
            return true;
        });
        expect(await run.tell(STORY)).toBe(false);
        expect(run.playedBeat).not.toHaveBeenCalled();
    });

    it('plays it only on the hand-off\'s arrival, not on an ordinary visit', async () => {
        const handed = waystation({ told: true });
        const tell = vi.fn(async () => true);
        handed.scene['tellRegionStory'] = tell;
        const proto = SkyreachStepsScene.prototype as unknown as Record<string, (this: unknown, ...args: unknown[]) => unknown>;
        // `onInit` reads the data (BaseScene's own onInit does nothing); the
        // story starts once the region's own staging is up.
        proto['onInit'].call(handed.scene, longWalkData(STORY));
        proto['startArrivalStory'].call(handed.scene);
        expect(tell).toHaveBeenCalledWith({ story: STORY, back: null });
        // A second create of the same arrival does not tell it twice.
        proto['startArrivalStory'].call(handed.scene);
        expect(tell).toHaveBeenCalledTimes(1);

        const visit = waystation();
        const none = vi.fn(async () => true);
        visit.scene['tellRegionStory'] = none;
        proto['onInit'].call(visit.scene, { from: 'gate' });
        proto['startArrivalStory'].call(visit.scene);
        expect(none).not.toHaveBeenCalled();
    });

    it('tells it on the waystation\'s own map, and stands the walker where the hero stood', async () => {
        const run = staging();
        const reset = vi.fn();
        const face = vi.fn();
        let active = true;
        const scene = Object.assign(Object.create(SkyreachStepsScene.prototype) as object, {
            storyVisit: 0,
            region: SKYREACH_MAP,
            crashReports: fakeCrashReports(),
            scene: { isActive: () => active },
            cameras: run.raw.scene.cameras,
            add: run.raw.scene.add,
            tweens: run.raw.scene.tweens,
            map: { anchors: SKYREACH.anchors },
            player: { sprite: { body: { reset } }, face },
            battleSfx: { play: vi.fn(async () => undefined) },
            storyState: { speciesName: (species: string) => species },
            sayStory: run.raw.say,
            effectiveReducedMotion: () => false,
            setPlayerVisible: vi.fn(),
            restoreCameraFollow: vi.fn(),
            buildStoryScript: async () => script(),
            storyDirector: { playedBeat: vi.fn(async () => undefined) },
            sceneStage: run.stage,
            sceneDirector: run.director,
            runStoryScene: vi.fn(async (_script: unknown, _portraits: unknown, play: () => Promise<unknown>) => play()),
        }) as unknown as Record<string, any>;
        const told = await tellOn(scene, STORY);
        expect(told).toBe(true);
        expect(scene['storyDirector'].playedBeat).toHaveBeenCalledTimes(1);
        expect(run.said).toEqual(expectedKeys(STORY));
        // Chime by the bell, as the map has it.
        expect(run.stage.spawn.mock.calls.find(([species]) => species === LONG_WALK_CAST.chime.species)![1]).toEqual(markFrom(anchorOf('bell'), LONG_WALK_MARKS.chime));
        // Two chimes and the evening bell, through the scene's own sfx.
        expect(scene['battleSfx'].play).toHaveBeenCalledTimes(1 + HAND_CHIMES);
        const hero = run.find(HERO.species)!;
        expect(reset).toHaveBeenCalledWith(hero.position.x, hero.position.y);
        expect(face).toHaveBeenCalledWith('down');
        active = false;
    });
});
