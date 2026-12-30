import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../story/lib/story-script';
import { LANTERN, setLanterns } from '../../../story/scenes/story-lanterns';
import { STORY_LIGHT_DEPTH } from '../../../story/scenes/story-staging';
import {
    ACT2_FESTIVAL_CAST,
    ACT2_FESTIVAL_CROWD,
    ACT2_FESTIVAL_LINES,
    ACT2_FESTIVAL_MARKS,
    ACT2_FESTIVAL_REACTIONS,
    ACT2_FESTIVAL_WAVES,
    BLANK_LANTERN_CHOICE,
    FESTIVAL_HOP,
    act2AfterglowLanterns,
    act2FestivalAnimations,
    festivalLantern,
    playLanternFestival,
    type FestivalLanternOwner,
} from './act2-festival-cutscene';
import { LANDING_FESTIVAL_POINT, LANDING_FESTIVAL_WHISCASH, landingWaterlineAt } from './landing-stations';
import type { Act2LandingContext } from './act2-landing-cutscenes';

/**
 * A2-4b staged (owner, 2026-11-20): who stands on the pond, what reduced
 * motion turns off, where the lanterns go, and that the set comes down in a
 * `finally` even when the box fails. Where the cast stands on the real map
 * is `landing-cutscene-ground.spec.ts`; that every crowd line is said once,
 * boxed or bubbled, is `act2-epilogue.spec.ts`.
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero', shiny: true };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };
const POND = LANDING_FESTIVAL_POINT;
const SPRING = { x: 792, y: 342 };

interface FakeObject {
    kind: string;
    x: number;
    y: number;
    destroy: ReturnType<typeof vi.fn>;
    [method: string]: unknown;
}

/** A Phaser scene that records what was drawn and every tween, finishing each tween at once. */
function fakeScene() {
    const objects: FakeObject[] = [];
    const tweens: Record<string, unknown>[] = [];
    const make = (kind: string) => (x = 0, y = 0) => {
        const obj: FakeObject = { kind, x, y, alpha: 1, destroy: vi.fn() };
        for (const method of ['setScrollFactor', 'setAngle', 'setScale', 'setOrigin']) obj[method] = () => obj;
        obj['setDepth'] = (depth: number) => ((obj['depth'] = depth), obj);
        obj['setAlpha'] = (alpha: number) => ((obj['alpha'] = alpha), obj);
        obj['setPosition'] = (nx: number, ny: number) => ((obj.x = nx), (obj.y = ny), obj);
        objects.push(obj);
        return obj;
    };
    const camera = {
        width: 640,
        height: 360,
        zoom: 3,
        stopFollow: vi.fn(),
        centerOn: vi.fn(),
        fadeIn: vi.fn(),
        shake: vi.fn(),
    };
    const scene = {
        cameras: { main: camera },
        add: {
            rectangle: make('rectangle'),
            circle: make('circle'),
            ellipse: make('ellipse'),
            container: make('container'),
        },
        tweens: {
            add: (config: { onComplete?: () => void } & Record<string, unknown>) => {
                tweens.push(config);
                if (config['repeat'] !== -1) config.onComplete?.();
            },
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: (_ms: number, fn: () => void) => fn() },
    } as unknown as Phaser.Scene;
    return { scene, camera, objects, tweens };
}

interface FakeActor {
    species: string;
    at: { x: number; y: number };
    opts: Record<string, unknown>;
    sprite: { x: number; y: number; active: boolean; once: ReturnType<typeof vi.fn> };
    direction: string;
    driver: { playNamed: ReturnType<typeof vi.fn>; setIdle: ReturnType<typeof vi.fn> };
    faceToward: ReturnType<typeof vi.fn>;
    setAlpha: ReturnType<typeof vi.fn>;
    fadeTo: ReturnType<typeof vi.fn>;
}

function harness(opts: { still: boolean; failAtSay?: number; answer?: string } = { still: true }) {
    const fake = fakeScene();
    const actors: FakeActor[] = [];
    const stage = {
        spawn: vi.fn(async (species: string, at: { x: number; y: number }, spawnOpts: Record<string, unknown> = {}) => {
            const actor: FakeActor = {
                species,
                at: { ...at },
                opts: spawnOpts,
                sprite: { ...at, active: true, once: vi.fn() },
                direction: 'down',
                driver: { playNamed: vi.fn(), setIdle: vi.fn() },
                faceToward: vi.fn(),
                setAlpha: vi.fn(),
                fadeTo: vi.fn(async () => undefined),
            };
            actors.push(actor);
            return actor;
        }),
        remove: vi.fn(),
        destroyAll: vi.fn(),
    };
    const director = { panTo: vi.fn(async () => undefined), emote: vi.fn(async () => undefined), wait: vi.fn(async () => undefined) };
    const said: StoryLine[] = [];
    let calls = 0;
    const bubbles: { text: string; speaker: string; destroy: ReturnType<typeof vi.fn> }[] = [];
    const ctx = {
        scene: fake.scene,
        director,
        stage,
        script: new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER }),
        speciesName: (species: string) => species,
        say: vi.fn(async (lines: (string | StoryLine)[]) => {
            calls++;
            if (opts.failAtSay === calls) throw new Error('the box failed');
            said.push(...(lines as StoryLine[]));
            return lines.some(line => typeof line !== 'string' && line.choice)
                ? { [BLANK_LANTERN_CHOICE.id]: opts.answer ?? 'song' }
                : {};
        }),
        stationAt: (key: string) => (key === 'pond' ? { ...POND } : key === 'spring' ? { ...SPRING } : null),
        playerSprite: { x: 252, y: 12 },
        reducedMotion: () => opts.still,
        restoreCamera: vi.fn(),
        playScoreCue: vi.fn(),
        restoreTheme: vi.fn(),
        fadeOut: vi.fn(async () => undefined),
        setPlayerVisible: vi.fn(),
        faceStation: vi.fn(),
        placeStation: vi.fn(),
        bubbleOver: vi.fn((_body: unknown, text: string, speaker: string) => {
            const bubble = { text, speaker, destroy: vi.fn() };
            bubbles.push(bubble);
            return bubble;
        }),
    };
    return { ctx: ctx as unknown as Act2LandingContext, raw: ctx, fake, actors, stage, director, said, bubbles };
}

const mark = (id: keyof typeof ACT2_FESTIVAL_MARKS) => ({ x: POND.x + ACT2_FESTIVAL_MARKS[id].x, y: POND.y + ACT2_FESTIVAL_MARKS[id].y });

describe('A2-4b on stage: who stands on the pond', () => {
    it('stands the crowd at their marks, the pair on the pier in their own coats, and Jirachi floating over its end', async () => {
        const { ctx, actors, raw } = harness({ still: true });
        await playLanternFestival(ctx, { celebiMet: false });

        const crowdSpecies = ACT2_FESTIVAL_CROWD.map(id => ACT2_FESTIVAL_CAST[id].species);
        expect(actors.map(actor => actor.species).sort()).toEqual(
            [...crowdSpecies, 'Jirachi', HERO.species, PARTNER.species].sort(),
        );
        for (const id of ACT2_FESTIVAL_CROWD) {
            const at = mark(id);
            const actor = actors.find(candidate => candidate.at.x === at.x && candidate.at.y === at.y);
            expect(actor?.species, id).toBe(ACT2_FESTIVAL_CAST[id].species);
            // Walkers, set down on the bank: never excused as posts or fliers.
            expect(actor?.opts['footing'] ?? 'ground', id).toBe('ground');
        }
        // The TM shop's brother in his purple coat; the hero in theirs (a shiny save stays shiny).
        expect(actors.find(actor => actor.at.x === mark('tmshop').x)?.opts['variant']).toEqual({ variantId: '0001' });
        expect(actors.find(actor => actor.species === HERO.species)?.opts['variant']).toMatchObject({ shiny: true });
        expect(actors.find(actor => actor.species === HERO.species)?.at).toEqual(mark('hero'));
        expect(actors.find(actor => actor.species === PARTNER.species)?.at).toEqual(mark('partner'));
        const jirachi = actors.find(actor => actor.species === 'Jirachi');
        expect(jirachi?.at).toEqual(mark('jirachi'));
        expect(jirachi?.opts['footing']).toBe('air');
        // The walker hides while the hero stands in for it, and comes back.
        expect(raw.setPlayerVisible).toHaveBeenNthCalledWith(1, false);
        expect(raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
    });

    it("floats the lanterns under the map's own light where it has a night of its own, and over the night tint where not", async () => {
        const depths = async (own: object) => {
            const { ctx, fake } = harness({ still: true });
            Object.assign(ctx, own);
            await playLanternFestival(ctx, { celebiMet: false });
            return new Set(fake.objects.filter(obj => obj.kind === 'container').map(obj => obj['depth']));
        };
        expect(await depths({ nightfall: () => ({ destroy: vi.fn() }), floatingLanterns: { depth: 3.5 } })).toEqual(new Set([3.5]));
        expect(await depths({})).toEqual(new Set([STORY_LIGHT_DEPTH + 2]));
    });

    it('never stages Whiscash or Manaphy twice: their own keepers are turned and emoted over', async () => {
        const { ctx, actors, raw, director } = harness({ still: true });
        await playLanternFestival(ctx, { celebiMet: false });
        expect(actors.map(actor => actor.species)).not.toContain('Whiscash');
        expect(actors.map(actor => actor.species)).not.toContain('Manaphy');
        expect(raw.faceStation).toHaveBeenCalledWith('pond', expect.objectContaining({ x: expect.any(Number) }));
        expect(raw.faceStation).toHaveBeenCalledWith('spring', POND);
        expect(director.emote).toHaveBeenCalledWith(LANDING_FESTIVAL_WHISCASH, '♪');
        expect(director.emote).toHaveBeenCalledWith(SPRING, '!');
        // Whiscash is brought up from the end of the pier for it, and put back there.
        expect(raw.placeStation.mock.calls).toEqual([['pond', LANDING_FESTIVAL_WHISCASH], ['pond', null]]);
        // …and back to their rest when the scene ends.
        expect(raw.faceStation).toHaveBeenCalledWith('pond', null);
        expect(raw.faceStation).toHaveBeenCalledWith('spring', null);
    });

    it('turns every crowd speaker and pops their reaction as their line plays', async () => {
        const { ctx, actors, director } = harness({ still: true });
        await playLanternFestival(ctx, { celebiMet: false });
        for (const id of ACT2_FESTIVAL_CROWD) {
            const at = mark(id);
            const actor = actors.find(candidate => candidate.at.x === at.x && candidate.at.y === at.y)!;
            expect(actor.faceToward, id).toHaveBeenCalled();
            expect(director.emote, id).toHaveBeenCalledWith(actor.sprite, ACT2_FESTIVAL_REACTIONS[id].glyph);
        }
    });

    it('brings Celebi to the far edge of the pond only for a team that met it, and fades it before the Partner turns', async () => {
        const { ctx, actors, stage, said } = harness({ still: false });
        await playLanternFestival(ctx, { celebiMet: true });
        const celebi = actors.find(actor => actor.species === 'Celebi');
        expect(celebi?.opts['footing']).toBe('air');
        expect(celebi?.at).toEqual(mark('celebi'));
        expect(celebi?.fadeTo).toHaveBeenCalledWith(0, expect.any(Number));
        expect(stage.remove).toHaveBeenCalledWith(celebi);
        expect(said.map(line => line.text)).toEqual(expect.arrayContaining(ACT2_FESTIVAL_LINES.celebi.map(line => line.key)));
    });

    it('puts the overhead lines up two at a time, over their own speakers, and takes each pair down with its box', async () => {
        const { ctx, bubbles, raw } = harness({ still: true });
        await playLanternFestival(ctx, { celebiMet: false });
        expect(bubbles.map(bubble => bubble.text)).toEqual(ACT2_FESTIVAL_WAVES.flatMap(wave =>
            wave.bubbles.map(id => ACT2_FESTIVAL_LINES.chatter.find(line => line.who === id)!.key),
        ));
        for (const bubble of bubbles) expect(bubble.destroy).toHaveBeenCalled();
        // Named for the screen reader by the speaker's own name.
        expect(raw.bubbleOver).toHaveBeenCalledWith(expect.anything(), 'story.act2.festival.crowd.chime.1', 'Chime');
    });

    it('declares Idle and Walk for everyone, Hop for the three who hop, and Celebi only when it will come', () => {
        const script = new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER });
        const decl = act2FestivalAnimations(script, { celebiMet: false });
        const species = decl.map(need => need.species);
        expect(species).toEqual(expect.arrayContaining(['Jirachi', HERO.species, PARTNER.species, 'Kecleon']));
        expect(species).not.toContain('Celebi');
        expect(new Set(species).size).toBe(species.length);
        for (const need of decl) expect(need.animations).toEqual(expect.arrayContaining(['Idle', 'Walk']));
        const hoppers = decl.filter(need => need.animations.includes(FESTIVAL_HOP)).map(need => need.species).sort();
        expect(hoppers).toEqual(['Munchlax', 'Pachirisu', 'Wobbuffet']);
        expect(act2FestivalAnimations(script, { celebiMet: true }).map(need => need.species)).toContain('Celebi');
    });
});

describe('A2-4b on stage: motion', () => {
    it('dips to black, pans along the pier and hops, with motion on', async () => {
        const { ctx, raw, director, actors, fake } = harness({ still: false });
        await playLanternFestival(ctx, { celebiMet: false });
        expect(raw.fadeOut).toHaveBeenCalled();
        expect(fake.camera.fadeIn).toHaveBeenCalled();
        expect(director.panTo).toHaveBeenCalled();
        const hopped = actors.filter(actor => actor.driver.playNamed.mock.calls.some(call => call[0] === FESTIVAL_HOP));
        expect(hopped.map(actor => actor.species).sort()).toEqual(['Munchlax', 'Pachirisu', 'Wobbuffet']);
        // The lanterns bloom, drift and bob.
        expect(fake.tweens.some(tween => tween['repeat'] === -1 && tween['yoyo'] === true)).toBe(true);
    });

    it('under reduced motion: no fade, no pan (the camera cuts), no hop, and every lantern lit, still, where it rests', async () => {
        const { ctx, raw, director, actors, fake } = harness({ still: true });
        await playLanternFestival(ctx, { celebiMet: false });
        expect(raw.fadeOut).not.toHaveBeenCalled();
        expect(director.panTo).not.toHaveBeenCalled();
        expect(fake.camera.centerOn).toHaveBeenCalled();
        for (const actor of actors) expect(actor.driver.playNamed).not.toHaveBeenCalled();
        expect(fake.tweens).toEqual([]);
        const lanterns = fake.objects.filter(obj => obj.kind === 'container');
        expect(lanterns).toHaveLength(ACT2_FESTIVAL_CROWD.length + 3);
        // Each at its resting place: set on the water, drifted out to sea.
        for (const lantern of lanterns) expect(lantern.y).toBeGreaterThan(POND.y - 32);
    });
});

describe('A2-4b on stage: the lanterns', () => {
    const owners: FestivalLanternOwner[] = [...ACT2_FESTIVAL_CROWD, 'manaphy', 'jirachi', 'partner'];

    it('sets every lantern on the water, off the pier, and drifts it out to sea', () => {
        owners.forEach((owner, i) => {
            const at = owner === 'manaphy' ? SPRING : mark(owner);
            const lantern = festivalLantern(owner, at, POND, i);
            // On the water: below the beach's edge there…
            expect(lantern.y, owner).toBeGreaterThan(landingWaterlineAt(lantern.x));
            // …and never on the pier's boards.
            expect(Math.abs(lantern.x - POND.x), owner).toBeGreaterThanOrEqual(27 + LANTERN.radius);
            expect(lantern.drift!.y, owner).toBeGreaterThan(0);
        });
    });

    it("sets each townsfolk's below where they stand, on their side of the pier", () => {
        ACT2_FESTIVAL_CROWD.forEach((id, i) => {
            const lantern = festivalLantern(id, mark(id), POND, i);
            expect(Math.sign(lantern.x - POND.x) || -1, id).toBe(Math.sign(mark(id).x - POND.x) || -1);
            if (Math.abs(mark(id).x - POND.x) >= 34) expect(lantern.x, id).toBe(mark(id).x);
        });
    });

    it("leaves only Jirachi's and the Partner's blank, and they go out last", () => {
        const order = [...ACT2_FESTIVAL_WAVES.flatMap(wave => wave.lanterns), 'jirachi', 'partner'] as FestivalLanternOwner[];
        expect(new Set(order).size).toBe(order.length);
        expect([...order].sort()).toEqual([...owners].sort());
        const blank = order.filter((owner, i) => festivalLantern(owner, POND, POND, i).blank);
        expect(blank).toEqual(['jirachi', 'partner']);
        expect(order.slice(-2)).toEqual(['jirachi', 'partner']);
    });

    it("floats Jirachi's and the Partner's off the pier's sides from where each actually stands, not from their marks", async () => {
        const { ctx, stage, fake } = harness({ still: false });
        // The ground moves both off their marks (`StageGround`): Jirachi 10px
        // further out over the water, the Partner 6px along the boards.
        const moved: Record<string, number> = { Jirachi: -10, [PARTNER.species]: 6 };
        const spawn = stage.spawn.getMockImplementation()!;
        stage.spawn.mockImplementation(async (species, at, spawnOpts) => {
            const actor = await spawn(species, at, spawnOpts);
            actor.sprite.x += moved[species] ?? 0;
            return actor;
        });
        await playLanternFestival(ctx, { celebiMet: false });
        const lanterns = fake.objects.filter(obj => obj.kind === 'container');
        expect(lanterns).toHaveLength(ACT2_FESTIVAL_CROWD.length + 3);
        const [jirachiLantern, partnerLantern] = lanterns.slice(-2);
        expect([jirachiLantern.x, jirachiLantern.y]).toEqual([Math.min(mark('jirachi').x - 10, POND.x - 54), POND.y - 8]);
        expect([partnerLantern.x, partnerLantern.y]).toEqual([POND.x + 54, POND.y - 8]);
        // Each on its owner's side of the pier, so the two never touch.
        expect(partnerLantern.x - jirachiLantern.x).toBeGreaterThanOrEqual(24);
    });

    it("keeps a blank lantern clear of the pier's boards and posts, on its owner's side, wherever they stand", () => {
        expect(festivalLantern('jirachi', POND, POND).x).toBe(POND.x - 54);
        expect(festivalLantern('partner', POND, POND).x).toBe(POND.x + 54);
        expect(festivalLantern('partner', { x: POND.x + 4, y: POND.y }, POND).x).toBe(POND.x + 54);
        expect(festivalLantern('jirachi', { x: POND.x + 70, y: POND.y }, POND).x).toBe(POND.x + 70);
    });

    it('lights each from dark, raises the light over the pond and the sky with them, and resolves once lit', async () => {
        const { scene, objects, tweens } = fakeScene();
        const water = setLanterns(scene, { pond: { x: 252, y: 470, radiusX: 170, radiusY: 46 }, expected: 2 });
        await water.launch([{ x: 200, y: 444, drift: { x: -6, y: 24 } }, { x: 240, y: 488, drift: { x: 0, y: 30 }, blank: true }]);
        const lanterns = objects.filter(obj => obj.kind === 'container');
        // Set where asked, then drifted there over time.
        expect(lanterns.map(obj => [obj.x, obj.y])).toEqual([[200, 444], [240, 488]]);
        expect(tweens.filter(tween => tween['targets'] === lanterns[0]).map(tween => [tween['x'], tween['y']])).toEqual([[194, 468]]);
        // The glow blooms from a fraction of its size to its full.
        expect(tweens.some(tween => tween['scale'] === 1 && tween['alpha'] === LANTERN.glowAlpha)).toBe(true);
        // Both lit: the pond's glow and the sky at their full.
        const pond = objects.find(obj => obj.kind === 'ellipse')!;
        expect(tweens.filter(tween => tween['targets'] === pond).at(-1)?.['alpha']).toBeGreaterThan(0);
        expect(water.lanterns().map(state => state.blank)).toEqual([false, true]);
        water.destroy();
        for (const obj of objects) expect(obj.destroy).toHaveBeenCalled();
    });

    it('resolves a launch cut short by destroy, so a scene never waits on a lantern that is gone', async () => {
        const { scene } = fakeScene();
        // Tweens that never finish: the loop is parked.
        (scene.tweens as unknown as { add: () => void }).add = () => undefined;
        const water = setLanterns(scene, {});
        const lit = water.launch([{ x: 0, y: 0 }]);
        water.destroy();
        await expect(lit).resolves.toBeUndefined();
    });
});

describe('A2-4b on stage: teardown', () => {
    it('strikes the set in a finally when the box fails mid-scene: actors, bubbles, lanterns, light, music, camera, walker', async () => {
        const { ctx, raw, stage, bubbles, fake } = harness({ still: false, failAtSay: 3 });
        await expect(playLanternFestival(ctx, { celebiMet: false })).rejects.toThrow('the box failed');
        expect(stage.destroyAll).toHaveBeenCalled();
        expect(bubbles.length).toBeGreaterThan(0);
        for (const bubble of bubbles) expect(bubble.destroy).toHaveBeenCalled();
        for (const obj of fake.objects) expect(obj.destroy).toHaveBeenCalled();
        expect(raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(raw.faceStation).toHaveBeenCalledWith('pond', null);
        expect(raw.restoreTheme).toHaveBeenCalled();
        expect(raw.restoreCamera).toHaveBeenCalled();
        // The dip to black is lifted, not left down.
        expect(fake.camera.fadeIn).toHaveBeenCalled();
    });

    it("resolves with the player's answer, and plays as dialogue alone when no sprite loads", async () => {
        const { ctx, stage, said } = harness({ still: true, answer: 'fit' });
        stage.spawn.mockImplementation(async () => null as never);
        await expect(playLanternFestival(ctx, { celebiMet: false })).resolves.toBe('fit');
        expect(said.map(line => line.text)).toEqual(expect.arrayContaining(ACT2_FESTIVAL_LINES.fit.map(line => line.key)));
        expect(stage.destroyAll).toHaveBeenCalled();
    });
});

describe('A2-4b after the scene: the lanterns stay on the pond (owner, R14 point 30)', () => {
    const rest = (lantern: { x: number; y: number; drift?: { x: number; y: number } }) => [
        lantern.x + (lantern.drift?.x ?? 0),
        lantern.y + (lantern.drift?.y ?? -LANTERN.drift),
    ];

    it("leaves every lantern where the scene's drift ended, in the order they went out", async () => {
        const { ctx, fake } = harness({ still: true });
        await playLanternFestival(ctx, { celebiMet: false });
        const inScene = fake.objects.filter(obj => obj.kind === 'container').map(obj => [obj.x, obj.y]);
        const after = act2AfterglowLanterns(POND, SPRING);
        expect(after.map(rest)).toEqual(inScene);
        expect(after.filter(lantern => lantern.blank)).toHaveLength(2);
    });

    it('keeps every one on the water', () => {
        for (const lantern of act2AfterglowLanterns(POND, SPRING)) expect(rest(lantern)[1]).toBeGreaterThan(landingWaterlineAt(rest(lantern)[0]));
        // With no spring on the map, Manaphy's is still set (from the pier).
        expect(act2AfterglowLanterns(POND, null)).toHaveLength(ACT2_FESTIVAL_CROWD.length + 3);
    });
});
