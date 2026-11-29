import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { StoryScript } from '../../../story/lib/story-script';
import { oldWellAnimations, oldWellMark, playOldWell, WELL_REPLY_CHOICE } from './act2-well-cutscene';
import type { OLD_WELL_MARKS, WellReply } from './act2-well-cutscene';
import { aboveFrameY, act4WellAnimations, playWell, WELL_STAGING } from './act4-square-cutscenes';
import type { Act2SquareContext } from './act2-square-cutscenes';
import {
    CRACKED_BELL_HANG,
    mountOldWell,
    OLD_WELL_ART,
    OLD_WELL_POINT,
    OLD_WELL_STAND_IN,
    oldWellFootprint,
    oldWellLook,
    oldWellSheet,
    type OldWellLook,
} from './square-old-well';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { CUTSCENE_WALK_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { BALANCE } from '../../../../shared/config/balance.config';
import { WALKER_FEET_DY } from '../../../../core/scenes/district-kit/district-plumbing';
import { playOnSquare, SQUARE_CASES, squareGrid, squareSceneFaults } from '../../../../../testing/square-stage-cases';
import { onGround } from '../../../../../testing/stage-walk-audit';
import { offViewClearancePx } from '../../../../shared/lib/cutscene-stage/off-view';

/** `Well_Old.None` / `Well_Old_Gray.None`: one 42×52 frame. */
const ART = { w: 42, h: 52 } as const;

describe('the Old Well (doc 68 §3.2 item 7)', () => {
    it('is hidden until the map lists it, gray until day 7, its colour after', () => {
        expect(oldWellLook({ listed: false, remembered: false })).toBe('hidden');
        expect(oldWellLook({ listed: true, remembered: false })).toBe('gray');
        expect(oldWellLook({ listed: true, remembered: true })).toBe('remembered');
        expect(oldWellSheet('gray')).toBe('Well_Old_Gray');
        expect(oldWellSheet('remembered')).toBe('Well_Old');
    });

    it('collides at its rim, under the art', () => {
        const rim = oldWellFootprint(ART.h);
        expect(rim.y + rim.h).toBeLessThanOrEqual(OLD_WELL_POINT.y + ART.h / 2);
        expect(rim.y).toBeGreaterThan(OLD_WELL_POINT.y);
        expect(rim.x).toBeLessThan(OLD_WELL_POINT.x);
        expect(rim.x + rim.w).toBeGreaterThan(OLD_WELL_POINT.x);
        expect(rim.x).toBeGreaterThanOrEqual(OLD_WELL_POINT.x - ART.w / 2);
        expect(rim.x + rim.w).toBeLessThanOrEqual(OLD_WELL_POINT.x + ART.w / 2);
    });

    it("stands in the plaza's bottom-right corner, down and a little right of where it first stood (owner 2026-11-04)", () => {
        // It was (544,298), across the east-west road; `square-v5-reach.spec.ts` walks the roads with it standing.
        expect(OLD_WELL_POINT).toEqual({ x: 547, y: 352 });
    });

    it("hangs the cracked bell on the well's own post, inside its art", () => {
        const x = OLD_WELL_POINT.x + CRACKED_BELL_HANG.dx;
        const y = OLD_WELL_POINT.y + CRACKED_BELL_HANG.dy;
        expect(Math.abs(x - OLD_WELL_POINT.x)).toBeLessThanOrEqual(ART.w / 2);
        expect(Math.abs(y - OLD_WELL_POINT.y)).toBeLessThanOrEqual(ART.h / 2);
    });
});

/** The objects manifest as the square sees it: which sheets it lists, how big, and which of them fail to load. */
function wellLoader(sheets: Record<string, { w: number; h: number }>, failing: readonly string[] = []) {
    const ensureLoaded = vi.fn(async (_scene: unknown, _category: string, key: string) => !failing.includes(key));
    const loader = {
        exists: (_category: string, key: string) => Object.hasOwn(sheets, key),
        ensureLoaded,
        frameNames: (_category: string, key: string) => [`${key}-0`],
        textureKey: (category: string, key: string) => `${category}/${key}`,
    } as unknown as SheetLoaderService;
    /** Every image the scene drew, with what it was told. */
    const images: { texture: string; x: number; y: number; width: number; height: number; origin?: [number, number]; scale: number; tint: number | null; depth?: number }[] = [];
    const scene = {
        add: {
            image: (x: number, y: number, texture: string) => {
                const key = texture.replace(/^objects\//, '');
                const size = sheets[key]!;
                const record: (typeof images)[number] = { texture, x, y, width: size.w, height: size.h, scale: 1, tint: null };
                images.push(record);
                const image = {
                    width: size.w,
                    height: size.h,
                    setOrigin: (ox: number, oy: number) => ((record.origin = [ox, oy]), image),
                    setScale: (scale: number) => ((record.scale = scale), image),
                    setTint: (tint: number) => ((record.tint = tint), image),
                    setDepth: (depth: number) => ((record.depth = depth), image),
                };
                return image;
            },
        },
    } as unknown as Phaser.Scene;
    return { loader, scene, images, ensureLoaded };
}

/** The box an image covers on the map, from what it was told. */
function drawnBox(image: { x: number; y: number; width: number; height: number; origin?: [number, number]; scale: number }) {
    const [ox, oy] = image.origin ?? [0.5, 0.5];
    const w = image.width * image.scale;
    const h = image.height * image.scale;
    return { left: image.x - w * ox, top: image.y - h * oy, right: image.x + w * (1 - ox), bottom: image.y + h * (1 - oy) };
}

describe('the Old Well stands in the square while its own art is unavailable (#5072 R35)', () => {
    const REAL = { 'Well_Old.None': ART, 'Well_Old_Gray.None': ART };
    const STAND_IN = { 'Well_Stone.None': { w: 48, h: 48 } };
    const live = () => true;
    const artBox = {
        left: OLD_WELL_POINT.x - ART.w / 2,
        top: OLD_WELL_POINT.y - ART.h / 2,
        right: OLD_WELL_POINT.x + ART.w / 2,
        bottom: OLD_WELL_POINT.y + ART.h / 2,
    };

    it('reads the art box the rim and the depth are cut from', () => {
        expect(OLD_WELL_ART).toEqual(ART);
        expect(OLD_WELL_STAND_IN.sheet).toBe('Well_Stone');
    });

    it.each<[Exclude<OldWellLook, 'hidden'>, string]>([
        ['gray', 'Well_Old_Gray.None'],
        ['remembered', 'Well_Old.None'],
    ])('draws its own %s sheet, untouched, exactly where the art always stood', async (look, key) => {
        const { loader, scene, images } = wellLoader({ ...REAL, ...STAND_IN });
        expect(await mountOldWell(scene, loader, look, live)).not.toBeNull();
        expect(images).toHaveLength(1);
        expect(images[0]!.texture).toBe(`objects/${key}`);
        expect(images[0]!.scale).toBe(1);
        expect(images[0]!.tint).toBeNull();
        expect(drawnBox(images[0]!)).toEqual(artBox);
        expect(images[0]!.depth).toBe(districtPropDepth(artBox.bottom));
    });

    it.each<[Exclude<OldWellLook, 'hidden'>, number | null]>([
        ['gray', OLD_WELL_STAND_IN.grayTint],
        ['remembered', null],
    ])('stands the stone well in for the %s look when the manifest does not list the sheet', async (look, tint) => {
        const { loader, scene, images } = wellLoader(STAND_IN);
        expect(await mountOldWell(scene, loader, look, live)).not.toBeNull();
        expect(images).toHaveLength(1);
        const image = images[0]!;
        expect(image.texture).toBe('objects/Well_Stone.None');
        expect(image.tint).toBe(tint);
        // Inside the art's box, centered on the point, its feet on the art's bottom row: the same rim stands under it.
        const box = drawnBox(image);
        expect(box.left).toBeGreaterThanOrEqual(artBox.left);
        expect(box.right).toBeLessThanOrEqual(artBox.right);
        expect(box.top).toBeGreaterThanOrEqual(artBox.top);
        expect(box.bottom).toBe(artBox.bottom);
        expect((box.left + box.right) / 2).toBe(OLD_WELL_POINT.x);
        expect(box.right - box.left).toBe(ART.w);
        expect(image.depth).toBe(districtPropDepth(artBox.bottom));
        const rim = oldWellFootprint(OLD_WELL_ART.h);
        expect(rim.y + rim.h).toBeLessThanOrEqual(box.bottom);
        expect(rim.y).toBeGreaterThanOrEqual(box.top);
    });

    it('stands in too when the listed sheet fails to load', async () => {
        const { loader, scene, images, ensureLoaded } = wellLoader({ ...REAL, ...STAND_IN }, ['Well_Old_Gray.None']);
        expect(await mountOldWell(scene, loader, 'gray', live)).not.toBeNull();
        expect(ensureLoaded.mock.calls.map(call => call[2])).toEqual(['Well_Old_Gray.None', 'Well_Stone.None']);
        expect(images.map(image => image.texture)).toEqual(['objects/Well_Stone.None']);
    });

    it('draws nothing while hidden, with neither sheet, or once the visit ended', async () => {
        const all = wellLoader({ ...REAL, ...STAND_IN });
        expect(await mountOldWell(all.scene, all.loader, 'hidden', live)).toBeNull();
        expect(all.ensureLoaded).not.toHaveBeenCalled();
        const none = wellLoader({});
        expect(await mountOldWell(none.scene, none.loader, 'gray', live)).toBeNull();
        const gone = wellLoader({ ...REAL, ...STAND_IN });
        expect(await mountOldWell(gone.scene, gone.loader, 'gray', () => false)).toBeNull();
        expect([...all.images, ...none.images, ...gone.images]).toEqual([]);
    });
});

/** Just enough Phaser for `lightScene`: chainable shapes, instant tweens. */
function fakeScene(shapes: Record<string, unknown>[] = []): Phaser.Scene {
    const shape = () => {
        const obj: Record<string, unknown> = { active: true, alpha: 0 };
        shapes.push(obj);
        for (const method of ['setScrollFactor', 'setDepth', 'setAlpha', 'setY', 'setAngle', 'setPosition', 'setBlendMode', 'setOrigin']) {
            obj[method] = () => obj;
        }
        obj['destroy'] = vi.fn();
        return obj;
    };
    return {
        cameras: { main: { width: 320, height: 180, shake: vi.fn() } },
        add: { rectangle: shape, circle: shape },
        tweens: {
            add: (config: { onComplete?: () => void }) => config.onComplete?.(),
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: (_ms: number, fn: () => void) => fn() },
    } as unknown as Phaser.Scene;
}

/** A stage actor that only remembers what it was told: where it stands, the way it faces, its walks. */
function fakeActor(species: string, at: StagePoint, opts: Record<string, unknown>, log: string[] = []) {
    const actor = {
        species,
        opts,
        sprite: { displayHeight: species === 'Ho-Oh' ? 96 : 40 },
        position: { ...at },
        direction: (opts['facing'] as string | undefined) ?? 'down',
        walks: [] as StagePoint[],
        face: vi.fn((direction: string) => void (actor.direction = direction)),
        faceToward: vi.fn((point: StagePoint) => {
            actor.direction = Math.abs(point.x - actor.position.x) >= Math.abs(point.y - actor.position.y)
                ? (point.x < actor.position.x ? 'left' : 'right')
                : (point.y < actor.position.y ? 'up' : 'down');
        }),
        walkTo: vi.fn(async (point: StagePoint) => {
            log.push(`walk ${species}`);
            actor.walks.push({ ...point });
            actor.position = { ...point };
        }),
        placeAt: vi.fn((point: StagePoint) => void (actor.position = { ...point })),
    };
    return actor;
}
type FakeActor = ReturnType<typeof fakeActor>;

function wellContext(opts: { reply?: WellReply; still?: boolean; missing?: readonly string[] } = {}) {
    const hero = { rosterId: 'hero', dexNo: 25, name: 'Pikachu', species: 'Pikachu' };
    const partner = { rosterId: 'partner', dexNo: 133, name: 'Eevee', species: 'Eevee' };
    /** What happened, in order: spawns, walks, removals, sparkles, and each line block by its first key. */
    const log: string[] = [];
    const panTo = vi.fn(() => Promise.resolve());
    const wait = vi.fn(() => Promise.resolve());
    const sparkle = vi.fn(async () => void log.push('sparkle'));
    const director = new Proxy({ panTo, wait, sparkle } as Record<string, unknown>, {
        get: (target, key: string) => target[key] ?? vi.fn(() => Promise.resolve()),
    });
    const actors: FakeActor[] = [];
    /** Each line block as the box got it, with the way the pair faced when it opened. */
    const blocks: { keys: string[]; partner?: string; hero?: string; hooh?: string; hoohOnStage: boolean }[] = [];
    const byName = (species: string) => actors.find(actor => actor.species === species);
    const removed: FakeActor[] = [];
    const stage = {
        ensureLoaded: vi.fn(async () => void log.push('ensureLoaded')),
        spawn: vi.fn(async (species: string, at: StagePoint, spawnOpts: Record<string, unknown> = {}) => {
            log.push(`spawn ${species}`);
            if (opts.missing?.includes(species)) return null;
            const actor = fakeActor(species, at, spawnOpts, log);
            actors.push(actor);
            return actor;
        }),
        remove: vi.fn((actor: FakeActor) => {
            log.push(`remove ${actor.species}`);
            removed.push(actor);
        }),
        destroyAll: vi.fn(() => void log.push('destroyAll')),
    };
    const say = vi.fn(async (lines: unknown[]) => {
        const hooh = byName('Ho-Oh');
        log.push(`say ${(lines[0] as StoryLine).text}`);
        blocks.push({
            hooh: hooh?.direction,
            hoohOnStage: !!hooh && !removed.includes(hooh),
            // The fake translator answers each key with itself.
            keys: lines.map(line => (line as StoryLine).choice?.id ?? (line as StoryLine).text),
            partner: byName('Eevee')?.direction,
            hero: byName('Pikachu')?.direction,
        });
        return opts.reply ? { [WELL_REPLY_CHOICE.id]: opts.reply } : {};
    });
    /** Every shape the scene drew: the light's grade layers. */
    const shapes: Record<string, unknown>[] = [];
    const ctx = {
        scene: fakeScene(shapes),
        stage,
        director,
        script: new StoryScript({ instant: (key: string) => key } as never, { hero, partner } as never),
        speciesName: (s: string) => s,
        say,
        reducedMotion: () => opts.still ?? true,
        setPlayerVisible: vi.fn((visible: boolean) => void log.push(`walker ${visible ? 'shown' : 'hidden'}`)),
        playScoreCue: vi.fn(),
        restoreTheme: vi.fn(),
        restoreCamera: vi.fn(),
    } as unknown as Act2SquareContext;
    return {
        ctx,
        panTo,
        wait,
        sparkle,
        stage,
        actors,
        blocks,
        log,
        removed,
        shapes,
        partner: () => byName('Eevee')!,
        hero: () => byName('Pikachu')!,
        hooh: () => byName('Ho-Oh'),
    };
}

describe("the well's scenes frame the well where it stands", () => {
    it('A2-5d "The old well" pans to the point it is handed', async () => {
        const { ctx, panTo } = wellContext();
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(panTo).toHaveBeenCalledWith(OLD_WELL_POINT, 0);
        expect(ctx.restoreCamera).toHaveBeenCalled();
    });

    it('A4-7d, Ho-Oh at the well, pans there too', async () => {
        const { ctx, panTo } = wellContext();
        await playWell(ctx, { well: OLD_WELL_POINT });
        expect(panTo).toHaveBeenCalledWith(OLD_WELL_POINT, 0);
        expect(ctx.restoreCamera).toHaveBeenCalled();
    });
});

describe('A2-5d "The old well": the Partner on the rim (CS-4)', () => {
    const seat = (mark: keyof typeof OLD_WELL_MARKS) => oldWellMark(OLD_WELL_POINT, mark);

    it('sits the Partner on the rim as a post, and stands the hero beside the well in place of the hidden walker', async () => {
        const { ctx, actors, partner, hero, stage } = wellContext();
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(actors.map(actor => actor.species).sort()).toEqual(['Eevee', 'Pikachu']);
        expect(stage.spawn).toHaveBeenCalledWith('Eevee', seat('partnerSeat'), expect.objectContaining({ footing: 'post' }));
        expect(stage.spawn).toHaveBeenCalledWith('Pikachu', seat('beside'), expect.objectContaining({ post: seat('heroSeat') }));
        // The hero is a walker (its spawn judged by the ground), with the rim seat as its one step off it.
        expect(hero().opts['footing']).toBeUndefined();
        expect(partner().opts['variant']).toBeDefined();
        expect(hero().opts['variant']).toBeDefined();
        expect(vi.mocked(ctx.setPlayerVisible).mock.calls[0]).toEqual([false]);
    });

    it('turns the Partner up toward the bell for the bell lines, and not before', async () => {
        const { ctx, blocks } = wellContext({ reply: 'met' });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: true });
        const open = blocks.find(block => block.keys[0] === 'story.act2.well.open.1')!;
        const bell = blocks.find(block => block.keys[0] === 'story.act2.well.bell.1')!;
        expect(open.partner).toBe('down');
        expect(open.hero).toBe('right');
        expect(bell.partner).toBe('up');
    });

    // Owner R51, R52: the scene is its own lead-up, whatever the hill heard.
    it.each([
        { kept: true, bell: 'story.act2.well.bell.1' },
        { kept: false, bell: 'story.act2.well.bell.quiet.1' },
    ])('tells every player the town and the wish before the ask (kept the bell promise: $kept)', async ({ kept, bell }) => {
        const { ctx, blocks } = wellContext({ reply: 'met' });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: kept });
        const firsts = blocks.map(block => block.keys[0]);
        expect(firsts.slice(0, 8)).toEqual([
            'story.act2.well.open.1',
            'story.act2.well.lead.1',
            bell,
            'story.act2.well.town.1',
            'story.act2.well.wish.1',
            'story.act2.well.wish.4d',
            'story.act2.well.unwish.1',
            WELL_REPLY_CHOICE.id,
        ]);
        expect(firsts).not.toContain(kept ? 'story.act2.well.bell.quiet.1' : 'story.act2.well.bell.1');
        // The lead and the wish are said to the hero's face (the hero stands west of the rim).
        expect(blocks[1].partner).toBe('left');
        expect(blocks[4].partner).toBe('left');
        expect(blocks[3].keys.at(-1)).toBe('story.act2.well.bell.2');
    });

    // Act 2 review 2026-11-29: the Partner is shocked by the toll, not calm.
    it('lets the toll land: a wrong first reaction, the ties said plainly, a held silence, a broken-off line, and slowly the understanding', async () => {
        const { ctx, blocks, log, wait } = wellContext({ reply: 'met', still: false });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        const wish = blocks.find(block => block.keys[0] === 'story.act2.well.wish.1')!;
        expect(wish.keys.slice(-3)).toEqual(['story.act2.well.wish.4', 'story.act2.well.wish.4b', 'story.act2.well.wish.4c']);
        const shock = blocks.findIndex(block => block.keys[0] === 'story.act2.well.wish.4d');
        expect(blocks[shock].keys).toEqual([
            'story.act2.well.wish.4d',
            'story.act2.well.wish.4e',
            'story.act2.well.wish.4f',
            'story.act2.well.wish.5',
            'story.act2.well.wish.6',
            'story.act2.well.wish.7',
        ]);
        // Between the two, the Partner looks down at the water and nobody speaks.
        expect(blocks[shock].partner).toBe('down');
        expect(wait).toHaveBeenCalledWith(1200);
        expect(log.indexOf('say story.act2.well.wish.4d')).toBeGreaterThan(log.indexOf('say story.act2.well.wish.1'));
        // Then the un-wish, said to the hero's face, and the hero's thought before the reply.
        expect(blocks[shock + 1]).toMatchObject({ keys: ['story.act2.well.unwish.1', 'story.act2.well.unwish.2'], partner: 'left' });
    });

    it("says the hero's two thoughts as thoughts, in the hero's box, and nothing else", async () => {
        const said: StoryLine[] = [];
        const { ctx } = wellContext({ reply: 'met' });
        const say = vi.mocked(ctx.say);
        const inner = say.getMockImplementation()!;
        say.mockImplementation(async lines => {
            said.push(...(lines as StoryLine[]));
            return inner(lines);
        });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        const thoughts = said.filter(line => line.thought);
        expect(thoughts.map(line => line.text)).toEqual(['story.act2.well.wish.4f', 'story.act2.well.unwish.2']);
        for (const line of thoughts) expect(line.speaker).toMatchObject({ who: 'hero', emotion: expect.any(String) });
    });

    it.each([
        { reply: 'unwish', keys: ['story.act2.well.reply.unwish.1'] },
        { reply: 'met', keys: ['story.act2.well.reply.met.1'] },
        { reply: 'sit', keys: ['story.act2.well.reply.sit.1', 'story.act2.well.reply.sit.2'] },
    ] as const)('answers the $reply reply with its own line before the close', async ({ reply, keys }) => {
        const { ctx, blocks } = wellContext({ reply });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        const at = blocks.findIndex(block => block.keys[0] === WELL_REPLY_CHOICE.id);
        expect(blocks[at + 1].keys).toEqual(keys);
        expect(blocks[at + 2].keys[0]).toBe('story.act2.well.close.2');
    });

    it('walks the hero onto the rim beside the Partner on the sit reply, before its line', async () => {
        const { ctx, hero, blocks } = wellContext({ reply: 'sit', still: false });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(hero().walks).toEqual([seat('heroSeat')]);
        expect(hero().placeAt).not.toHaveBeenCalled();
        expect(hero().position).toEqual(seat('heroSeat'));
        expect(blocks.find(block => block.keys[0] === 'story.act2.well.reply.sit.1')).toBeDefined();
    });

    it.each(['unwish', 'met'] as const)('leaves the hero standing beside the well on %s', async reply => {
        const { ctx, hero } = wellContext({ reply, still: false });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(hero().walkTo).not.toHaveBeenCalled();
        expect(hero().position).toEqual(seat('beside'));
    });

    it('under reduced motion, sets the hero down on the rim with no walk', async () => {
        const { ctx, hero, panTo, wait } = wellContext({ reply: 'sit', still: true });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(hero().walkTo).not.toHaveBeenCalled();
        expect(hero().placeAt).toHaveBeenCalledWith(seat('heroSeat'));
        expect(panTo).toHaveBeenCalledWith(OLD_WELL_POINT, 0);
        expect(wait).toHaveBeenLastCalledWith(200);
    });

    it('at the close, the Partner faces the hero, then both look up while the camera holds on the bell', async () => {
        const { ctx, blocks, wait, partner } = wellContext({ reply: 'sit', still: false });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        const close = blocks.find(block => block.keys[0] === 'story.act2.well.close.2')!;
        // The hero sits to the Partner's left.
        expect(close.partner).toBe('left');
        expect(close.keys).toEqual(['story.act2.well.close.2', 'story.act2.well.close.2b', 'story.act2.well.close.3']);
        const last = blocks.at(-1)!;
        expect(last.keys).toEqual(['story.act2.well.close.4']);
        expect(last).toMatchObject({ partner: 'up', hero: 'up' });
        expect(partner().faceToward).toHaveBeenCalled();
        expect(wait).toHaveBeenLastCalledWith(1400);
    });

    it('strikes the pair and gives the walker back, even when the box throws', async () => {
        const { ctx, stage } = wellContext();
        vi.mocked(ctx.say).mockRejectedValueOnce(new Error('box closed'));
        await expect(playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false })).rejects.toThrow('box closed');
        expect(stage.destroyAll).toHaveBeenCalled();
        expect(vi.mocked(ctx.setPlayerVisible).mock.calls.at(-1)).toEqual([true]);
        expect(ctx.restoreCamera).toHaveBeenCalled();
    });

    it('declares the pair, walking and standing', () => {
        const hero = { rosterId: 'hero', dexNo: 25, name: 'Pikachu', species: 'Pikachu' };
        const partner = { rosterId: 'partner', dexNo: 133, name: 'Eevee', species: 'Eevee' };
        const script = new StoryScript({ instant: (key: string) => key } as never, { hero, partner } as never);
        expect(oldWellAnimations(script)).toEqual([
            { species: 'Pikachu', animations: CUTSCENE_WALK_ANIMATIONS },
            { species: 'Eevee', animations: CUTSCENE_WALK_ANIMATIONS },
        ]);
    });

    it("seats both on the rim, drawn in front of the well's ring, a short step from the cobbles beside it", () => {
        const rim = oldWellFootprint(ART.h);
        for (const mark of ['partnerSeat', 'heroSeat'] as const) {
            const at = seat(mark);
            expect(at.x).toBeGreaterThan(rim.x);
            expect(at.x).toBeLessThan(rim.x + rim.w);
            // Feet below the art's foot: the feet sort puts them over the ring, not behind it.
            expect(at.y + WALKER_FEET_DY).toBeGreaterThan(OLD_WELL_POINT.y + ART.h / 2);
        }
        expect(seat('heroSeat').x).toBeLessThan(seat('partnerSeat').x);
        const beside = seat('beside');
        expect(Math.hypot(seat('heroSeat').x - beside.x, seat('heroSeat').y - beside.y)).toBeLessThanOrEqual(BALANCE.walkUpPromptRadiusPx);
    });
});

/**
 * The ground audit (`hub-cutscene-ground.spec.ts`'s "every staged cast is
 * audited" reads this file's marker in `act2-well-cutscene.ts`): the scene
 * played on a real stage over both squares, from every arrival, with the
 * sit walk taken.
 */
describe('A2-5d "The old well" holds its cast to the square', () => {
    const sit = { say: async () => ({ [WELL_REPLY_CHOICE.id]: 'sit' }), reducedMotion: () => false };
    const play = (ctx: Record<string, unknown>) => playOldWell(ctx as unknown as Act2SquareContext, { well: OLD_WELL_POINT, keptBellPromise: true });

    for (const square of SQUARE_CASES) {
        it(`${square.name}: the pair stand where the walker could, and the hero's one step onto the rim is from the cobbles`, async () => {
            expect(await squareSceneFaults(square, play, sit)).toEqual([]);
            const run = await playOnSquare(square, square.layout.descriptor.spawnDefault, play, sit);
            expect(run.cast.map(actor => actor.species).sort()).toEqual(['Eevee', 'Pikachu']);
            const hero = run.cast.find(actor => actor.species === 'Pikachu')!;
            expect(onGround(squareGrid(square), hero.spawn)).toBe(true);
            expect(hero.walks.at(-1)?.legs.at(-1)).toEqual(oldWellMark(OLD_WELL_POINT, 'heroSeat'));
        });
    }
});

describe('A4-7d "The well": Ho-Oh over the cracked bell, at dusk', () => {
    const mark = (key: 'hero' | 'partner' | 'hover'): StagePoint => ({
        x: OLD_WELL_POINT.x + WELL_STAGING[key].x,
        y: OLD_WELL_POINT.y + WELL_STAGING[key].y,
    });
    const bell = { x: OLD_WELL_POINT.x + CRACKED_BELL_HANG.dx, y: OLD_WELL_POINT.y + CRACKED_BELL_HANG.dy };
    /** The fake camera is 320×180 at zoom 1 with no live view: on the well, its frame's top is 90px above it. */
    const frameTop = OLD_WELL_POINT.y - 90;
    const OPEN = 'say story.act4.well.open.1';
    const HOOH = 'say story.act4.well.1';
    const CLOSE = 'say story.act4.well.close.1';

    it('loads what it plays with stage.ensureLoaded before anyone is spawned: Ho-Oh flying, the pair standing', async () => {
        const { ctx, stage, log } = wellContext({ still: false });
        await playWell(ctx, { well: OLD_WELL_POINT });
        expect(stage.ensureLoaded).toHaveBeenCalledWith(act4WellAnimations(ctx.script));
        expect(log.indexOf('ensureLoaded')).toBeLessThan(log.findIndex(entry => entry.startsWith('spawn')));
        expect(act4WellAnimations(ctx.script)).toEqual([
            { species: 'Ho-Oh', animations: CUTSCENE_WALK_ANIMATIONS },
            { species: 'Pikachu', animations: SPRITE_STILL_ANIMATIONS },
            { species: 'Eevee', animations: SPRITE_STILL_ANIMATIONS },
        ]);
    });

    it('keeps the dusk grade up and the pan to the well', async () => {
        const { ctx, panTo, shapes } = wellContext({ still: false });
        await playWell(ctx, { well: OLD_WELL_POINT });
        expect(panTo).toHaveBeenCalledWith(OLD_WELL_POINT, 700);
        expect(shapes.length).toBeGreaterThan(0);
    });

    it('hides the walker and stands the hero and the Partner on the cobbles in front of the well, facing it', async () => {
        const { ctx, stage, hero, partner, log } = wellContext({ still: false });
        await playWell(ctx, { well: OLD_WELL_POINT });
        expect(stage.spawn).toHaveBeenCalledWith('Pikachu', mark('hero'), expect.objectContaining({ facing: 'up' }));
        expect(stage.spawn).toHaveBeenCalledWith('Eevee', mark('partner'), expect.objectContaining({ facing: 'up' }));
        for (const actor of [hero(), partner()]) {
            // Walkers on the ground (judged by it), in their saved coats, and nobody walks.
            expect(actor.opts['footing']).toBeUndefined();
            expect(actor.opts['variant']).toBeDefined();
            expect(actor.walkTo).not.toHaveBeenCalled();
            // Below the art's foot, so the feet sort draws them over its ring; either side of the well.
            expect(actor.position.y + WALKER_FEET_DY).toBeGreaterThan(OLD_WELL_POINT.y + ART.h / 2);
            expect(Math.abs(actor.position.x - OLD_WELL_POINT.x)).toBeLessThanOrEqual(ART.w / 2);
        }
        expect(hero().position.x).toBeLessThan(partner().position.x);
        expect(log.indexOf('walker hidden')).toBeLessThan(log.indexOf(OPEN));
        // They face the well for every line.
        expect(log.filter(entry => entry.startsWith('say'))).toEqual([OPEN, HOOH, CLOSE]);
    });

    it('flies Ho-Oh in from above the frame to hover over the bell, in the air, before the open line', async () => {
        const { ctx, stage, hooh, log } = wellContext({ still: false });
        await playWell(ctx, { well: OLD_WELL_POINT });
        const [, from, spawnOpts] = stage.spawn.mock.calls.find(([species]) => species === 'Ho-Oh')!;
        expect(spawnOpts).toMatchObject({ footing: 'air' });
        expect(from.y).toBeLessThan(frameTop);
        const bird = hooh()!;
        // Placed again for the body it drew (96px tall): wholly above the frame.
        const start = bird.placeAt.mock.calls[0][0];
        expect(start.y + 96 / 2).toBeLessThan(frameTop);
        expect(start.y).toBe(aboveFrameY({ width: 320, height: 180 } as never, OLD_WELL_POINT, 96));
        expect(bird.walks[0]).toEqual(mark('hover'));
        // Over the bell: level with it, its feet above it.
        expect(mark('hover').x).toBe(bell.x);
        expect(mark('hover').y + WALKER_FEET_DY).toBeLessThan(bell.y);
        expect(log.indexOf('walk Ho-Oh')).toBeLessThan(log.indexOf(OPEN));
    });

    it('looks down at the bell for the open line and turns to the pair for its own', async () => {
        const { ctx, blocks, hooh } = wellContext({ still: false });
        await playWell(ctx, { well: OLD_WELL_POINT });
        expect(blocks[0]).toMatchObject({ keys: ['story.act4.well.open.1', 'story.act4.well.open.2'], hooh: 'down', hoohOnStage: true, hero: 'up', partner: 'up' });
        expect(blocks[1]).toMatchObject({ keys: ['story.act4.well.1'], hoohOnStage: true });
        const between = { x: (mark('hero').x + mark('partner').x) / 2, y: (mark('hero').y + mark('partner').y) / 2 };
        expect(hooh()!.faceToward).toHaveBeenCalledWith(between);
    });

    it('sparkles on the bell after its line, then flies off the top of the frame and is struck before the close line', async () => {
        const { ctx, sparkle, hooh, log, removed, blocks } = wellContext({ still: false });
        await playWell(ctx, { well: OLD_WELL_POINT });
        expect(sparkle).toHaveBeenCalledWith(expect.objectContaining(bell), expect.any(Number), expect.any(Number), expect.any(Number));
        const bird = hooh()!;
        expect(bird.walks).toHaveLength(2);
        expect(bird.walks[1].y + 96 / 2).toBeLessThan(frameTop);
        expect(bird.direction).toBe('up');
        expect(removed).toEqual([bird]);
        const order = [HOOH, 'sparkle', 'walk Ho-Oh', 'remove Ho-Oh', CLOSE];
        const at = order.map(entry => log.lastIndexOf(entry));
        expect(at).toEqual([...at].sort((a, b) => a - b));
        // Gone before the close line, and before the grade lifts.
        expect(blocks[2]).toMatchObject({ keys: ['story.act4.well.close.1'], hoohOnStage: false });
        expect(log.lastIndexOf('remove Ho-Oh')).toBeLessThan(log.indexOf('destroyAll'));
    });

    it('under reduced motion sets Ho-Oh over the bell with no flight, and it is gone from there at once', async () => {
        const { ctx, stage, hooh, panTo, removed, sparkle } = wellContext({ still: true });
        await playWell(ctx, { well: OLD_WELL_POINT });
        expect(stage.spawn).toHaveBeenCalledWith('Ho-Oh', mark('hover'), expect.objectContaining({ footing: 'air' }));
        const bird = hooh()!;
        expect(bird.walkTo).not.toHaveBeenCalled();
        expect(bird.placeAt).not.toHaveBeenCalled();
        expect(bird.position).toEqual(mark('hover'));
        expect(removed).toEqual([bird]);
        expect(sparkle).toHaveBeenCalled();
        expect(panTo).toHaveBeenCalledWith(OLD_WELL_POINT, 0);
    });

    it('with no Ho-Oh sprite, stages no body for it and still says every line', async () => {
        const { ctx, actors, sparkle, log } = wellContext({ still: false, missing: ['Ho-Oh'] });
        await playWell(ctx, { well: OLD_WELL_POINT });
        expect(actors.map(actor => actor.species).sort()).toEqual(['Eevee', 'Pikachu']);
        expect(sparkle).not.toHaveBeenCalled();
        expect(log.filter(entry => entry.startsWith('say'))).toEqual([OPEN, HOOH, CLOSE]);
    });

    it('strikes the cast, lifts the grade and gives the walker and camera back, even when the box throws', async () => {
        const { ctx, stage, shapes, log } = wellContext({ still: false });
        vi.mocked(ctx.say).mockRejectedValueOnce(new Error('box closed'));
        await expect(playWell(ctx, { well: OLD_WELL_POINT })).rejects.toThrow('box closed');
        expect(stage.destroyAll).toHaveBeenCalled();
        expect(log.at(-1)).toBe('walker shown');
        expect(log.indexOf('destroyAll')).toBeLessThan(log.indexOf('walker shown'));
        expect(shapes.length).toBeGreaterThan(0);
        for (const shape of shapes) expect(shape['destroy']).toHaveBeenCalled();
        expect(ctx.restoreCamera).toHaveBeenCalled();
    });

    it("reads the frame's top off the live view when a pan the map's bounds stopped short shows more above", () => {
        const camera = { width: 960, height: 540, zoom: 3 };
        // On the well at zoom 3 the frame is 180 tall: its top 90 above the well.
        expect(aboveFrameY(camera as never, OLD_WELL_POINT, 96)).toBe(OLD_WELL_POINT.y - 90 - offViewClearancePx([96]));
        const clamped = { ...camera, worldView: { x: 0, y: OLD_WELL_POINT.y - 140, width: 320, height: 180 } };
        expect(aboveFrameY(clamped as never, OLD_WELL_POINT, 96)).toBe(OLD_WELL_POINT.y - 140 - offViewClearancePx([96]));
        // A sprite not drawn yet is cleared by the floor's width.
        expect(aboveFrameY(camera as never, OLD_WELL_POINT)).toBe(OLD_WELL_POINT.y - 90 - offViewClearancePx());
    });
});

/**
 * The ground audit for A4-7d (`hub-cutscene-ground.spec.ts`'s "every staged
 * cast is audited" reads this file's marker in `act4-square-cutscenes.ts`):
 * the scene played on a real stage over both squares, from every arrival,
 * with Ho-Oh's flight taken.
 */
describe('A4-7d "The well" holds its cast to the square', () => {
    const flying = { reducedMotion: () => false };
    const play = (ctx: Record<string, unknown>) => playWell(ctx as unknown as Act2SquareContext, { well: OLD_WELL_POINT });
    const mark = (key: 'hero' | 'partner' | 'hover'): StagePoint => ({
        x: OLD_WELL_POINT.x + WELL_STAGING[key].x,
        y: OLD_WELL_POINT.y + WELL_STAGING[key].y,
    });

    for (const square of SQUARE_CASES) {
        it(`${square.name}: the pair stand on their marks, ground the walker could reach, and Ho-Oh flies in and out over it`, async () => {
            expect(await squareSceneFaults(square, play, flying)).toEqual([]);
            const run = await playOnSquare(square, square.layout.descriptor.spawnDefault, play, flying);
            expect(run.cast.map(actor => actor.species).sort()).toEqual(['Eevee', 'Ho-Oh', 'Pikachu']);
            for (const [species, key] of [['Pikachu', 'hero'], ['Eevee', 'partner']] as const) {
                const actor = run.cast.find(member => member.species === species)!;
                expect(actor.footing).toBe('ground');
                // On the mark itself: the stage did not have to move it to find ground.
                expect(actor.spawn).toEqual(mark(key));
                expect(onGround(squareGrid(square), actor.spawn)).toBe(true);
                expect(actor.walks).toEqual([]);
            }
            const hooh = run.cast.find(member => member.species === 'Ho-Oh')!;
            expect(hooh.footing).toBe('air');
            expect(hooh.walks).toHaveLength(2);
            const [arrive, leave] = hooh.walks;
            expect(arrive.legs).toEqual([mark('hover')]);
            expect(arrive.from.y).toBeLessThan(mark('hover').y);
            expect(leave.from).toEqual(mark('hover'));
            expect(leave.legs).toHaveLength(1);
            expect(leave.legs[0].y).toBe(arrive.from.y);
        });
    }

    for (const square of SQUARE_CASES) {
        it(`${square.name}: under reduced motion nobody moves`, async () => {
            const run = await playOnSquare(square, square.layout.descriptor.spawnDefault, play);
            expect(run.cast.map(actor => actor.species).sort()).toEqual(['Eevee', 'Ho-Oh', 'Pikachu']);
            expect(run.cast.flatMap(actor => actor.walks)).toEqual([]);
            expect(run.cast.find(member => member.species === 'Ho-Oh')!.spawn).toEqual(mark('hover'));
        });
    }
});
