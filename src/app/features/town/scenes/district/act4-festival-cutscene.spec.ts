import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../story/lib/story-script';
import { LANTERN, setLanterns } from '../../../story/scenes/story-lanterns';
import { STORY_LIGHT_DEPTH } from '../../../story/scenes/story-staging';
import { FESTIVAL_HOP } from './act2-festival-cutscene';
import {
    ACT4_CELEBI_GLYPH,
    ACT4_CLOSE_GLYPHS,
    ACT4_FESTIVAL_BANK,
    ACT4_FESTIVAL_LINES,
    ACT4_FESTIVAL_MARKS,
    ACT4_OATH_CHORUS,
    ACT4_OATH_GLYPH,
    ACT4_PARTNER_DANCE,
    act4AfterglowLanterns,
    act4Dance,
    act4FestivalAnimations,
    act4FestivalBank,
    act4FestivalBeats,
    act4FestivalScript,
    act4Lantern,
    act4LanternCount,
    act4OathChorus,
    playAct4Festival,
    type Act4Actor,
    type Act4BankId,
    type Act4FestivalMemory,
} from './act4-festival-cutscene';
import { LANDING_FESTIVAL_POINT, LANDING_FESTIVAL_WHISCASH, landingWaterlineAt } from './landing-stations';
import type { Act2LandingContext } from './act2-landing-cutscenes';
import { TM_KECLEON_COAT } from '../../../../shared/config/shops/kecleon-shop.config';
import { LITTLE_DANCE_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type { StageActor } from '../../../../shared/lib/cutscene-stage/cutscene-stage';

/**
 * A4-4a staged: who stands on the bank for which save, whose lantern goes
 * where, the Partner's lighting brightest, the oath along the row and in
 * one box with every face on stage, what
 * reduced motion turns off, a glyph over every speaker where their block
 * opens, and that the set comes down in a `finally` even when the box fails. Where the cast stands on the real map is
 * `landing-cutscene-ground.spec.ts`.
 */

const HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero', shiny: true };
const PARTNER = { species: 'Eevee', dexNo: 133, name: 'Pal' };
const POND = LANDING_FESTIVAL_POINT;

const FULL: Act4FestivalMemory = { savings: 'refuse', kecleonDinner: true, latias: 'stay', celebiMet: true, lantern: 'song', ribbon: true };
const BARE: Act4FestivalMemory = { savings: null, kecleonDinner: false, latias: null, celebiMet: false, lantern: null, ribbon: false };
const OTHER: Act4FestivalMemory = { savings: 'take', kecleonDinner: false, latias: 'come', celebiMet: false, lantern: 'name', ribbon: false };

interface FakeObject {
    kind: string;
    x: number;
    y: number;
    args: unknown[];
    alpha: number;
    destroy: ReturnType<typeof vi.fn>;
    [method: string]: unknown;
}

/** A Phaser scene that records what was drawn and every tween, finishing each tween at once. */
function fakeScene() {
    const objects: FakeObject[] = [];
    const tweens: Record<string, unknown>[] = [];
    const make = (kind: string) => (x = 0, y = 0, ...args: unknown[]) => {
        const obj: FakeObject = { kind, x, y, args, alpha: 1, destroy: vi.fn() };
        for (const method of ['setScrollFactor', 'setAngle', 'setScale', 'setOrigin']) obj[method] = () => obj;
        obj['setDepth'] = (depth: number) => ((obj['depth'] = depth), obj);
        obj['setAlpha'] = (alpha: number) => ((obj.alpha = alpha), obj);
        obj['setPosition'] = (nx: number, ny: number) => ((obj.x = nx), (obj.y = ny), obj);
        objects.push(obj);
        return obj;
    };
    const camera = { width: 640, height: 360, zoom: 3, stopFollow: vi.fn(), centerOn: vi.fn(), fadeIn: vi.fn() };
    const scene = {
        cameras: { main: camera },
        add: { rectangle: make('rectangle'), circle: make('circle'), ellipse: make('ellipse'), container: make('container') },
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

function harness(opts: { still: boolean; failAtSay?: number } = { still: true }) {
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
    /** Every glyph and every line, in the order the scene played them. */
    const events: ({ emote: { x: number; y: number }; glyph: string } | { line: string })[] = [];
    const director = {
        panTo: vi.fn(async () => undefined),
        emote: vi.fn(async (target: { x: number; y: number }, glyph: string) => {
            events.push({ emote: target, glyph });
        }),
        wait: vi.fn(async () => undefined),
        dance: vi.fn(async (actor: FakeActor, danceOpts: { facing?: string; reducedMotion?: boolean; halfway?: boolean }) => {
            dances.push({ species: actor.species, at: said.at(-1)?.text, ...danceOpts });
            return { hopped: !danceOpts.reducedMotion && !danceOpts.halfway };
        }),
    };
    const dances: { species: string; at: string | undefined; facing?: string; reducedMotion?: boolean; halfway?: boolean }[] = [];
    const said: StoryLine[] = [];
    let calls = 0;
    const ctx = {
        scene: fake.scene,
        director,
        stage,
        script: new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER }),
        speciesName: (species: string) => species,
        say: vi.fn(async (lines: (string | StoryLine)[]) => {
            calls++;
            if (opts.failAtSay === calls) throw new Error('the box failed');
            for (const line of lines as StoryLine[]) {
                said.push(line);
                events.push({ line: line.text });
                // As the real box does, once the line is up.
                line.onShow?.();
            }
            return {};
        }),
        stationAt: (key: string) => (key === 'pond' ? { ...POND } : null),
        playerSprite: { x: 252, y: 12 },
        reducedMotion: () => opts.still,
        restoreCamera: vi.fn(),
        playScoreCue: vi.fn(),
        restoreTheme: vi.fn(),
        fadeOut: vi.fn(async () => undefined),
        setPlayerVisible: vi.fn(),
        faceStation: vi.fn(),
        placeStation: vi.fn(),
        bubbleOver: vi.fn(() => null),
    };
    return { ctx: ctx as unknown as Act2LandingContext, raw: ctx, fake, actors, stage, director, said, events, dances };
}

const mark = (id: keyof typeof ACT4_FESTIVAL_MARKS) => ({ x: POND.x + ACT4_FESTIVAL_MARKS[id].x, y: POND.y + ACT4_FESTIVAL_MARKS[id].y });
const actorAt = (actors: FakeActor[], id: keyof typeof ACT4_FESTIVAL_MARKS) =>
    actors.find(actor => actor.at.x === mark(id).x && actor.at.y === mark(id).y);
const pointOf = (who: Act4Actor) => (who === 'whiscash' ? POND : mark(who));

describe('A4-4a on stage: every remembered choice is someone on the bank', () => {
    it("floats the lanterns under the map's own light where it has a night of its own, and over the night tint where not", async () => {
        const depths = async (own: object) => {
            const { ctx, fake } = harness({ still: true });
            Object.assign(ctx, own);
            await playAct4Festival(ctx, FULL);
            return new Set(fake.objects.filter(obj => obj.kind === 'container').map(obj => obj['depth']));
        };
        expect(await depths({ nightfall: () => ({ destroy: vi.fn() }), floatingLanterns: { depth: 3.5 } })).toEqual(new Set([3.5]));
        expect(await depths({})).toEqual(new Set([STORY_LIGHT_DEPTH + 2]));
    });

    it('stands the whole bank for a save that made every choice, each at its mark, the pair on the pier', async () => {
        const { ctx, actors, raw } = harness({ still: true });
        await playAct4Festival(ctx, FULL);
        const bank = act4FestivalBank(FULL);
        expect(bank).toEqual(Object.keys(ACT4_FESTIVAL_BANK));
        expect(actors.map(actor => actor.species).sort()).toEqual(
            [...bank.map(id => ACT4_FESTIVAL_BANK[id].species), 'Celebi', HERO.species, PARTNER.species].sort(),
        );
        for (const id of bank) {
            const actor = actorAt(actors, id);
            expect(actor?.species, id).toBe(ACT4_FESTIVAL_BANK[id].species);
            expect(actor?.opts['footing'] ?? 'ground', id).toBe(id === 'nib' ? 'air' : 'ground');
        }
        // The TM shop's brother in his purple coat; the hero in theirs.
        expect(actorAt(actors, 'tmshop')?.opts['variant']).toEqual({ variantId: '0001' });
        expect(actorAt(actors, 'hero')?.species).toBe(HERO.species);
        expect(actorAt(actors, 'hero')?.opts['variant']).toMatchObject({ shiny: true });
        expect(actorAt(actors, 'partner')?.species).toBe(PARTNER.species);
        expect(raw.setPlayerVisible).toHaveBeenNthCalledWith(1, false);
        expect(raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
    });

    it('leaves Bidoof, the two Lati and Celebi off the bank when their choice was never made', async () => {
        const { ctx, actors } = harness({ still: true });
        await playAct4Festival(ctx, BARE);
        const species = actors.map(actor => actor.species);
        for (const absent of ['Bidoof', 'Latias', 'Latios', 'Celebi']) expect(species, absent).not.toContain(absent);
        for (const present of ['Sableye', 'Zangoose', 'Shuppet', 'Tyranitar', 'Kecleon', 'Ogerpon', 'Ampharos']) {
            expect(species, present).toContain(present);
        }
        expect(species.filter(name => name === 'Kecleon')).toHaveLength(2);
    });

    it('never stages Whiscash: his keeper is turned and emoted over, and put back at the end', async () => {
        const { ctx, actors, raw, director } = harness({ still: true });
        await playAct4Festival(ctx, FULL);
        expect(actors.map(actor => actor.species)).not.toContain('Whiscash');
        expect(raw.faceStation).toHaveBeenCalledWith('pond', expect.objectContaining({ x: mark('hero').x }));
        expect(director.emote).toHaveBeenCalledWith(LANDING_FESTIVAL_WHISCASH, '♪');
        expect(raw.faceStation).toHaveBeenLastCalledWith('pond', null);
        // Brought up from the end of the pier for it, and put back there.
        expect(raw.placeStation.mock.calls).toEqual([['pond', LANDING_FESTIVAL_WHISCASH], ['pond', null]]);
    });

    it('turns and reacts over every lantern owner as their line plays', async () => {
        const { ctx, actors, director } = harness({ still: true });
        await playAct4Festival(ctx, FULL);
        const reactions = act4FestivalBeats(FULL).flatMap(beat => beat.react ?? []);
        for (const reaction of reactions) {
            if (reaction.who === 'whiscash') continue;
            const actor = actorAt(actors, reaction.who)!;
            expect(actor.faceToward, reaction.who).toHaveBeenCalled();
            expect(director.emote, reaction.who).toHaveBeenCalledWith(actor.sprite, reaction.glyph);
        }
        // Every bank member this save stands has a lantern or a line of its own (Ampharos speaks the oath).
        const owners = new Set(act4FestivalBeats(FULL).flatMap(beat => (beat.lanterns ?? []).flatMap(lantern => lantern.by)));
        for (const id of act4FestivalBank(FULL)) {
            if (id !== 'ampharos') expect(owners.has(id), id).toBe(true);
        }
    });

    it('puts a glyph over every speaker where their block opens, before their first line of it, for every save', async () => {
        const same = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x === b.x && a.y === b.y;
        for (const memory of [FULL, BARE, OTHER]) {
            const { ctx, actors, events } = harness({ still: true });
            await playAct4Festival(ctx, memory);
            const targetOf = (who: string) =>
                who === 'whiscash'
                    ? LANDING_FESTIVAL_WHISCASH
                    : who === 'celebi'
                      ? actors.find(actor => actor.species === 'Celebi')!.sprite
                      : actorAt(actors, who as keyof typeof ACT4_FESTIVAL_MARKS)!.sprite;
            // The block opens after the previous beat's last line.
            let opens = 0;
            for (const beat of act4FestivalBeats(memory)) {
                const lineAt = (key: string) => events.findIndex((event, i) => i >= opens && 'line' in event && event.line === key);
                // A chorus's glyph is the oath's row, run before its box (the oath's own tests below).
                const speakers = [...new Set(beat.lines.map(line => line.who).filter(who => who !== 'narrator' && who !== 'chorus'))];
                for (const who of speakers) {
                    const first = lineAt(beat.lines.find(line => line.who === who)!.key);
                    expect(first, `${beat.id}: ${who}`).toBeGreaterThanOrEqual(opens);
                    const glyphs = events.slice(opens, first).filter(event => 'emote' in event && same(event.emote, targetOf(who)));
                    expect(glyphs.length, `${beat.id}: ${who}`).toBeGreaterThan(0);
                }
                opens = lineAt(beat.lines.at(-1)!.key) + 1;
            }
        }
    });

    it('gives Celebi its glyph as it shows, and the pair theirs as they turn to each other in the close', async () => {
        const { ctx, actors, director } = harness({ still: false });
        await playAct4Festival(ctx, FULL);
        const celebi = actors.find(actor => actor.species === 'Celebi')!;
        expect(director.emote).toHaveBeenCalledWith(celebi.sprite, ACT4_CELEBI_GLYPH);
        const heroActor = actorAt(actors, 'hero')!;
        const partnerActor = actorAt(actors, 'partner')!;
        expect(director.emote).toHaveBeenCalledWith(partnerActor.sprite, ACT4_CLOSE_GLYPHS.partner);
        expect(director.emote).toHaveBeenCalledWith(heroActor.sprite, ACT4_CLOSE_GLYPHS.hero);
        expect(partnerActor.faceToward).toHaveBeenLastCalledWith(heroActor.sprite);
        expect(heroActor.faceToward).toHaveBeenLastCalledWith(partnerActor.sprite);
    });

    it('says every line once, in order, with no text of its own, for every save', async () => {
        for (const memory of [FULL, BARE, OTHER]) {
            const { ctx, said } = harness({ still: true });
            await playAct4Festival(ctx, memory);
            expect(said.map(line => line.text)).toEqual(act4FestivalScript(memory).flat().map(line => line.key));
        }
        // The open, the oath and the close bracket every save; the Partner's lantern is the fallback when unanswered.
        const bare = act4FestivalScript(BARE);
        expect(bare[0]).toBe(ACT4_FESTIVAL_LINES.open);
        expect(bare.at(-2)?.map(line => line.key)).toEqual(ACT4_FESTIVAL_LINES.oath.map(line => line.key));
        expect(bare.at(-1)).toBe(ACT4_FESTIVAL_LINES.close);
        expect(bare).toContain(ACT4_FESTIVAL_LINES.fit);
    });

    it('brings Celebi to the far edge, in the air, only for a team that met it, and fades it before the scene moves on', async () => {
        const { ctx, actors, stage } = harness({ still: false });
        await playAct4Festival(ctx, FULL);
        const celebi = actors.find(actor => actor.species === 'Celebi');
        expect(celebi?.opts['footing']).toBe('air');
        expect(celebi?.at).toEqual(mark('celebi'));
        expect(celebi?.fadeTo).toHaveBeenCalledWith(1, expect.any(Number));
        expect(celebi?.fadeTo).toHaveBeenLastCalledWith(0, expect.any(Number));
        expect(stage.remove).toHaveBeenCalledWith(celebi);
    });

    it('declares Idle and Walk for everyone on stage, Hop for Bidoof and Ogerpon, the little dance for the pair, and only who this save stands', () => {
        const script = new StoryScript({ instant: (key: string) => key }, { hero: HERO, partner: PARTNER });
        const full = act4FestivalAnimations(script, FULL);
        const species = full.map(need => need.species);
        expect(new Set(species).size).toBe(species.length);
        expect(species.sort()).toEqual(
            [...new Set([...act4FestivalBank(FULL).map(id => ACT4_FESTIVAL_BANK[id].species), 'Celebi', HERO.species, PARTNER.species])].sort(),
        );
        for (const need of full) expect(need.animations).toEqual(expect.arrayContaining(['Idle', 'Walk']));
        // R61: the pair dance at the bun stall (`LITTLE_DANCE_ANIMATIONS`, Hop among them); Bidoof and Ogerpon hop.
        expect(full.filter(need => need.animations.includes(FESTIVAL_HOP)).map(need => need.species).sort()).toEqual(['Bidoof', 'Eevee', 'Ogerpon', 'Pikachu']);
        for (const pair of [HERO.species, PARTNER.species]) {
            expect(full.find(need => need.species === pair)?.animations).toEqual(expect.arrayContaining([...LITTLE_DANCE_ANIMATIONS]));
        }
        for (const need of full) expect(new Set(need.animations).size, need.species).toBe(need.animations.length);
        const bare = act4FestivalAnimations(script, BARE).map(need => need.species);
        for (const absent of ['Bidoof', 'Latias', 'Latios', 'Celebi']) expect(bare, absent).not.toContain(absent);
    });
});

describe('A4-4a on stage: the lanterns', () => {
    const launches = (memory: Act4FestivalMemory) => {
        let index = 0;
        return act4FestivalBeats(memory).flatMap(beat =>
            (beat.lanterns ?? []).map(lantern => {
                const set = act4Lantern(lantern, pointOf, POND, index);
                index += set.length;
                return { lantern, set };
            }),
        );
    };

    it('sets as many lanterns on the water as the narrator describes, every one below the bank', () => {
        for (const memory of [FULL, BARE, OTHER]) {
            const all = launches(memory).flatMap(entry => entry.set);
            expect(all).toHaveLength(act4LanternCount(memory));
            for (const lantern of all) {
                expect(lantern.y).toBeGreaterThan(landingWaterlineAt(lantern.x));
                expect(lantern.drift!.y).toBeGreaterThan(0);
            }
        }
        // The gang's one big lantern, Tyranitar, Zangoose, Nib, Whiscash's M, one Kecleon lantern, two tied Lati,
        // Ogerpon, the Partner's two and the hero's.
        expect(act4LanternCount(FULL)).toBe(12);
        expect(act4LanternCount(BARE)).toBe(10);
    });

    it("sets each bank owner's below where they stand, and one carried between several from below their middle", () => {
        for (const { lantern, set } of launches(FULL)) {
            const holders = lantern.by.filter((who): who is Act4BankId => who in ACT4_FESTIVAL_BANK);
            if (holders.length === 0 || lantern.kind === 'tied' || lantern.kind === 'bump') continue;
            expect(set, lantern.by.join('+')).toHaveLength(1);
            const middle = holders.reduce((sum, who) => sum + mark(who).x, 0) / holders.length;
            if (Math.abs(middle - POND.x) >= 34) expect(set[0].x, lantern.by.join('+')).toBeCloseTo(middle);
        }
    });

    it("floats the Partner's two and the hero's off the pier's sides from where each actually stands, not from their marks", async () => {
        const { ctx, stage, fake } = harness({ still: false });
        // The ground moves both off their marks (`StageGround`): the hero 6px
        // west along the boards, the Partner 8px east.
        const moved: Record<string, number> = { [HERO.species]: -6, [PARTNER.species]: 8 };
        const spawn = stage.spawn.getMockImplementation()!;
        stage.spawn.mockImplementation(async (species, at, spawnOpts) => {
            const actor = await spawn(species, at, spawnOpts);
            actor.sprite.x += moved[species] ?? 0;
            return actor;
        });
        await playAct4Festival(ctx, FULL);
        const lanterns = fake.objects.filter(obj => obj.kind === 'container');
        expect(lanterns).toHaveLength(act4LanternCount(FULL));
        // The last three set: the Partner's blank one, the Partner's full one, the hero's.
        const [blank, full, heroLantern] = lanterns.slice(-3);
        const partnerX = POND.x + 54;
        const heroX = POND.x - 54;
        expect([blank.x, blank.y]).toEqual([partnerX, POND.y - 8]);
        expect([full.x, full.y]).toEqual([partnerX, POND.y - 8]);
        expect([heroLantern.x, heroLantern.y]).toEqual([heroX, POND.y - 8]);
    });

    it("rests the Partner's full lantern nearer the pier than the blank one, so the two never sit on each other", () => {
        const at = (who: Act4Actor) => (who === 'partner' ? { x: POND.x + 70, y: POND.y - 34 } : pointOf(who));
        const [blank] = act4Lantern({ by: ['partner'], kind: 'blank' }, at, POND);
        const [full] = act4Lantern({ by: ['partner'], kind: 'bright' }, at, POND);
        expect([blank.x, blank.y]).toEqual([full.x, full.y]);
        const rest = (lantern: typeof blank) => ({ x: lantern.x + lantern.drift!.x, y: lantern.y + lantern.drift!.y });
        expect(rest(full).x).toBe(rest(blank).x);
        expect(rest(blank).y - rest(full).y).toBeGreaterThan(LANTERN.radius * 2 + 1);
        expect(full.x).toBe(POND.x + 70);
        const [heroLantern] = act4Lantern({ by: ['hero'] }, who => (who === 'hero' ? { x: POND.x - 70, y: POND.y } : pointOf(who)), POND);
        expect(heroLantern.x).toBe(POND.x - 70);
    });

    it('ties the Lati pair side by side on `stay`, carries one between them on `come`', () => {
        const tied = launches(FULL).find(entry => entry.lantern.by.includes('latias'))!.set;
        expect(tied).toHaveLength(2);
        expect(tied[0].drift).toEqual(tied[1].drift);
        expect(tied[0].y).toBe(tied[1].y);
        expect(Math.abs(tied[0].x - tied[1].x)).toBeLessThanOrEqual(LANTERN.radius * 2 + 1);
        expect(launches(OTHER).find(entry => entry.lantern.by.includes('latias'))!.set).toHaveLength(1);
    });

    it('floats two Kecleon lanterns that drift into each other without the dinner, one MUM’S SHOP lantern with it', () => {
        const apart = launches(BARE).find(entry => entry.lantern.by.includes('kecleon'))!.set;
        expect(apart).toHaveLength(2);
        const rests = apart.map(lantern => lantern.x + lantern.drift!.x);
        expect(Math.abs(rests[0] - rests[1])).toBeCloseTo(LANTERN.radius * 2);
        expect(launches(FULL).find(entry => entry.lantern.by.includes('kecleon'))!.set).toHaveLength(1);
    });

    it("makes Nib's and the Partner's lantern for Jirachi blank, and the Partner's full one the only bright one", () => {
        for (const memory of [FULL, BARE, OTHER]) {
            const all = launches(memory);
            const blank = all.filter(entry => entry.set.some(lantern => lantern.blank)).map(entry => entry.lantern.by.join('+'));
            expect(blank).toEqual(['nib', 'partner']);
            const bright = all.filter(entry => entry.set.some(lantern => lantern.bright));
            expect(bright.map(entry => entry.lantern.by.join('+'))).toEqual(['partner']);
            expect(bright[0].set[0].blank).toBe(false);
        }
    });

    it('lights the bright lantern with a wider, stronger glow than any other on the water', () => {
        const { scene, objects } = fakeScene();
        const water = setLanterns(scene, { reducedMotion: true });
        void water.launch([{ x: 0, y: 0 }, { x: 20, y: 0, bright: true }]);
        const glows = objects.filter(obj => obj.kind === 'circle');
        expect(glows).toHaveLength(2);
        expect(glows[1].args[0] as number).toBeGreaterThan(glows[0].args[0] as number);
        expect(glows[1].alpha).toBeGreaterThan(glows[0].alpha);
        expect(water.lanterns().map(state => state.bright)).toEqual([false, true]);
        water.destroy();
    });

    it('sets every lantern lit and still, where it rests, under reduced motion', async () => {
        const { ctx, fake } = harness({ still: true });
        await playAct4Festival(ctx, FULL);
        expect(fake.objects.filter(obj => obj.kind === 'container')).toHaveLength(act4LanternCount(FULL));
        expect(fake.tweens).toEqual([]);
    });
});

describe('A4-4a on stage: the Lamp oath', () => {
    it('turns the whole cast to the pond and runs a glyph along the row, west to east, Whiscash last', async () => {
        const { ctx, actors, director, raw } = harness({ still: false });
        await playAct4Festival(ctx, BARE);
        const oathPops = director.emote.mock.calls.filter(call => call[1] === ACT4_OATH_GLYPH).map(call => call[0]);
        const row = [...actors].sort((a, b) => a.sprite.x - b.sprite.x);
        // Every actor's oath glyph, then Whiscash's over the pond.
        const tail = oathPops.slice(-(row.length + 1));
        expect(tail).toEqual([...row.map(actor => actor.sprite), LANDING_FESTIVAL_WHISCASH]);
        for (const actor of actors) expect(actor.faceToward).toHaveBeenCalledWith(POND);
        // Staggered along the row with motion on.
        expect(director.wait).toHaveBeenCalledWith(expect.any(Number));
        expect(raw.faceStation).toHaveBeenCalledWith('pond', actorAt(actors, 'hero')!.sprite);
    });

    it('says the oath in one box, everyone on stage in it, each in their own coat, for every save', async () => {
        for (const memory of [FULL, BARE, OTHER]) {
            const { ctx, said, director } = harness({ still: true });
            await playAct4Festival(ctx, memory);
            const oath = said.filter(line => line.text === 'story.act4.festival.oath.1');
            expect(oath).toHaveLength(1);
            expect(oath[0].speaker).toBeUndefined();
            expect(oath[0].chorus?.map(member => member.who)).toEqual(['hero', 'partner', 'whiscash', ...act4FestivalBank(memory)]);
            expect(oath[0].chorus?.map(member => member.who)).toEqual(act4OathChorus(memory));
            expect(oath[0].chorus?.find(member => member.who === 'hero')?.variant).toEqual({ shiny: true });
            expect(oath[0].chorus?.find(member => member.who === 'tmshop')?.variant).toEqual(TM_KECLEON_COAT);
            expect(oath[0].chorus?.find(member => member.who === 'whiscash')?.species).toBe('Whiscash');
            // The row's glyphs run before the box says it.
            expect(director.emote.mock.calls.some(call => call[1] === ACT4_OATH_GLYPH)).toBe(true);
        }
        // Celebi has gone by the oath; the narrator is nobody's face.
        expect(ACT4_OATH_CHORUS).not.toContain('celebi');
        expect(ACT4_OATH_CHORUS).not.toContain('narrator');
    });

    it('pops every glyph at once under reduced motion', async () => {
        const { ctx, director } = harness({ still: true });
        await playAct4Festival(ctx, BARE);
        expect(director.wait).not.toHaveBeenCalled();
        expect(director.emote.mock.calls.filter(call => call[1] === ACT4_OATH_GLYPH).length).toBeGreaterThan(0);
    });
});

describe('A4-4a on stage: the little dance at the bun stall (R61)', () => {
    it('has the hero dance once on their line, and the Partner badly on theirs: two rounds and a stumble', async () => {
        for (const still of [false, true]) {
            const { ctx, dances } = harness({ still });
            await playAct4Festival(ctx, BARE);
            const round = { reducedMotion: still, facing: 'down' };
            // Each starts as its line shows (the later rounds follow on, while the box reads on).
            expect(dances.map(({ at: _at, ...dance }) => dance)).toEqual([
                { species: HERO.species, ...round },
                ...Array.from({ length: ACT4_PARTNER_DANCE.rounds }, () => ({ species: PARTNER.species, ...round })),
                { species: PARTNER.species, ...round, halfway: true },
            ]);
            expect(dances[0].at).toBe('story.act4.festival.dance.2');
            expect(dances[1].at).toBe('story.act4.festival.dance.6');
        }
    });

    it('turns the pair to each other as the beat opens, each with a ♪', async () => {
        const { ctx, actors, director } = harness({ still: true });
        await playAct4Festival(ctx, BARE);
        const hero = actorAt(actors, 'hero')!;
        const partner = actorAt(actors, 'partner')!;
        expect(hero.faceToward).toHaveBeenCalledWith(partner.sprite);
        expect(partner.faceToward).toHaveBeenCalledWith(hero.sprite);
        expect(director.emote.mock.calls.filter(call => call[1] === '♪').map(call => call[0])).toEqual(expect.arrayContaining([hero.sprite, partner.sprite]));
    });

    it('plays the bad dance as the director plays any dance, round after round', async () => {
        const calls: object[] = [];
        const director = { dance: vi.fn(async (_actor: unknown, opts: object) => (calls.push(opts), { hopped: false })) };
        const actor = { direction: 'left' } as unknown as StageActor;
        await act4Dance(director as never, actor, { reducedMotion: false });
        expect(calls).toEqual([{ facing: 'left', reducedMotion: false }]);
        calls.length = 0;
        await act4Dance(director as never, actor, { reducedMotion: false, badly: true });
        expect(calls).toEqual([
            { facing: 'left', reducedMotion: false },
            { facing: 'left', reducedMotion: false },
            { facing: 'left', reducedMotion: false, halfway: true },
        ]);
    });
});

describe('A4-4a on stage: motion', () => {
    it('dips to black, pans to the pier and back, and hops, with motion on', async () => {
        const { ctx, raw, director, actors, fake } = harness({ still: false });
        await playAct4Festival(ctx, FULL);
        expect(raw.fadeOut).toHaveBeenCalledTimes(2);
        expect(fake.camera.fadeIn).toHaveBeenCalled();
        expect(director.panTo).toHaveBeenCalledTimes(2);
        // Bidoof and Ogerpon hop; the pair's hop stand-in is the little dance now (`director.dance`).
        const hopped = actors.filter(actor => actor.driver.playNamed.mock.calls.some(call => call[0] === FESTIVAL_HOP));
        expect(hopped.map(actor => actor.species).sort()).toEqual(['Bidoof', 'Ogerpon']);
        expect(fake.tweens.some(tween => tween['repeat'] === -1 && tween['yoyo'] === true)).toBe(true);
    });

    it('under reduced motion: no fade, no pan (the camera cuts), no hop', async () => {
        const { ctx, raw, director, actors, fake } = harness({ still: true });
        await playAct4Festival(ctx, FULL);
        expect(raw.fadeOut).not.toHaveBeenCalled();
        expect(director.panTo).not.toHaveBeenCalled();
        expect(fake.camera.centerOn).toHaveBeenCalledTimes(3);
        for (const actor of actors) expect(actor.driver.playNamed).not.toHaveBeenCalled();
        expect(actors.find(actor => actor.species === 'Celebi')?.fadeTo).not.toHaveBeenCalled();
    });
});

describe('A4-4a on stage: teardown', () => {
    it('strikes the set in a finally when the box fails mid-scene: actors, lanterns, light, music, camera, walker', async () => {
        const { ctx, raw, stage, fake } = harness({ still: false, failAtSay: 3 });
        await expect(playAct4Festival(ctx, FULL)).rejects.toThrow('the box failed');
        expect(stage.destroyAll).toHaveBeenCalled();
        expect(fake.objects.length).toBeGreaterThan(0);
        for (const obj of fake.objects) expect(obj.destroy).toHaveBeenCalled();
        expect(raw.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(raw.faceStation).toHaveBeenLastCalledWith('pond', null);
        // Brought up from the end of the pier for it, and put back there.
        expect(raw.placeStation.mock.calls).toEqual([['pond', LANDING_FESTIVAL_WHISCASH], ['pond', null]]);
        expect(raw.restoreTheme).toHaveBeenCalled();
        expect(raw.restoreCamera).toHaveBeenCalled();
        expect(fake.camera.fadeIn).toHaveBeenCalled();
    });

    it('plays as dialogue alone when no sprite loads', async () => {
        const { ctx, stage, said } = harness({ still: true });
        stage.spawn.mockImplementation(async () => null as never);
        await playAct4Festival(ctx, FULL);
        expect(said.map(line => line.text)).toEqual(act4FestivalScript(FULL).flat().map(line => line.key));
        expect(stage.destroyAll).toHaveBeenCalled();
    });
});

describe('A4-4a after the scene: the lanterns stay on the pond (owner, R14 point 30)', () => {
    const rest = (lantern: { x: number; y: number; drift?: { x: number; y: number } }) => [
        lantern.x + (lantern.drift?.x ?? 0),
        lantern.y + (lantern.drift?.y ?? -LANTERN.drift),
    ];

    it("leaves this save's lanterns where the scene's drift ended, for every save", async () => {
        for (const memory of [FULL, BARE, OTHER]) {
            const { ctx, fake } = harness({ still: true });
            await playAct4Festival(ctx, memory);
            const inScene = fake.objects.filter(obj => obj.kind === 'container').map(obj => [obj.x, obj.y]);
            const after = act4AfterglowLanterns(POND, memory);
            expect(after).toHaveLength(act4LanternCount(memory));
            expect(after.map(rest)).toEqual(inScene);
        }
    });
});
