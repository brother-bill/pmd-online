import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { EXTERIOR_ID, exteriorSize } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { AMBIENT_DEPTH } from '../../../core/scenes/hub-props/hub-ambient-props';
import { buildYardSet, yardPieceDepth, yardPropDepth, yardWalkerDepth } from './yard-set';
import type { YardSetOptions } from './yard-set';
import { flowerLook, plantedFlower } from '../../../shared/lib/garden/garden';
import { LightingSpriteFixture, sceneFixture, textureFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import type { TownLightingService } from '../../../core/services/scene-lighting/town-lighting.service';
import { DistrictLighting } from '../../../core/scenes/district-kit/district-lighting';
import { newYorkTime } from '../../../../testing/civil-time';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The yard, drawn on the outdoor map (design doc 31 §2.3, ticket D2).
 *
 * Doc 31 §1: "the yard's placed furniture is not drawn on the outdoor map;
 * only interiors render `placed[]`". A player could arrange a yard and walk
 * out of the house into an empty one, and nothing anywhere said so — the
 * save was correct, the editor was correct, the snapshot carried it to
 * visitors, and the picture was simply missing.
 *
 * So this drives the real builder against a FAKE scene: what it asks Phaser
 * to add, where, at what size and at what depth. Phaser uses the shared mock,
 * while the lighting lifecycle runs against the real controller below.
 */

// ─── the fake scene ───

interface Added {
    kind: 'image' | 'sprite' | 'rectangle' | 'ellipse' | 'text';
    args: unknown[];
    x: number;
    y: number;
    originX?: number;
    originY?: number;
    w?: number;
    h?: number;
    depth?: number;
    alpha?: number;
    flipX?: boolean;
    destroyed: boolean;
}

function fakeScene(existingTextures: string[] = []) {
    const added: Added[] = [];
    const make = (kind: Added['kind'], x: number, y: number, args: unknown[]) => {
        const record: Added = { kind, args, x, y, destroyed: false };
        added.push(record);
        const self = {
            setOrigin(ox: number, oy = ox) {
                record.originX = ox;
                record.originY = oy;
                return self;
            },
            setDisplaySize(w: number, h: number) {
                record.w = w;
                record.h = h;
                return self;
            },
            setDepth(depth: number) {
                record.depth = depth;
                return self;
            },
            setAlpha(alpha: number) {
                record.alpha = alpha;
                return self;
            },
            setFlipX(flip: boolean) {
                record.flipX = flip;
                return self;
            },
            setStrokeStyle() {
                return self;
            },
            /** An un-animated handle holds frame 0 (`playAnimatedProp`). */
            setFrame(frame: string) {
                record.args = [record.args[0], frame];
                return self;
            },
            play() {
                return self;
            },
            destroy() {
                record.destroyed = true;
            },
        };
        return self;
    };
    const scene = {
        make,
        add: {
            image: (x: number, y: number, ...args: unknown[]) => make('image', x, y, args),
            sprite: (x: number, y: number, ...args: unknown[]) => make('sprite', x, y, args),
            rectangle: (x: number, y: number, ...args: unknown[]) =>
                make('rectangle', x, y, args),
            ellipse: (x: number, y: number, ...args: unknown[]) => make('ellipse', x, y, args),
        },
        textures: { exists: (key: string) => existingTextures.includes(key) },
    };
    return { scene: scene as unknown as Phaser.Scene, added, make };
}

let counter = 0;
function at(furnitureId: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): PlacedItem {
    const def = getFurnitureDef(furnitureId)!;
    return {
        instanceId: `${furnitureId}-${++counter}`,
        furnitureId,
        x,
        y,
        rot,
        layer: def.layer,
    };
}

/**
 * A tier-2 yard: 7×7, the door dead centre (doc 33 §3, W5a made the grid a
 * radius around the door rather than a painted 8×4 rectangle).
 */
const YARD_SIZE = exteriorSize(2);

function yard(placed: PlacedItem[]): RoomLayout {
    return { id: EXTERIOR_ID, w: YARD_SIZE.w, h: YARD_SIZE.h, placed };
}

const ORIGIN = { x: 108, y: 360 };

/** The scene's own `propKey`, and the loader's rule for what is drawable. */
const propKey = (def: FurnitureDef) => `furniture-${def.id}`;

function build(
    room: RoomLayout,
    existingTextures: string[] = [],
    overrides: Record<string, unknown> = {},
) {
    const { scene, added, make } = fakeScene(existingTextures);
    const set = buildYardSet({
        scene,
        room,
        originX: ORIGIN.x,
        originY: ORIGIN.y,
        debug: false,
        // Records the STYLE overrides too: the placeholder caption's word
        // wrap is part of what makes it readable on a one-cell footprint.
        text: (x: number, y: number, label: string, size?: number, overrides?: unknown) =>
            make('text', x, y, [label, size, overrides]) as never,
        nameOf: (def: FurnitureDef) => def.label,
        propKey,
        ...overrides,
    });
    return { set, added, scene };
}

describe('the yard draws its placed pieces on the outdoor map (doc 31 §2.3)', () => {
    it('draws the piece the player placed, at the yard origin', () => {
        const { added } = build(yard([at('statue_guild', 2, 1)]), [
            'furniture-statue_guild',
        ]);
        const sprite = added.find(a => a.kind === 'image' && a.args[0] === 'furniture-statue_guild');
        expect(sprite, 'the statue was not drawn at all').toBeDefined();
        // Centered on cells (2,1)–(3,1), with three padding pixels below the feet.
        expect(sprite!.originX).toBe(0.5);
        expect(sprite!.originY).toBe(1);
        expect(sprite!.x).toBe(ORIGIN.x + 3 * CELL_PX);
        expect(sprite!.y).toBe(ORIGIN.y + 2 * CELL_PX + 3);
        // At its declared 32² art size across the two-cell footprint.
        expect({ w: sprite!.w, h: sprite!.h }).toEqual({ w: 32, h: 32 });
    });

    it('sits in the hubs ambient band, sorted by row', () => {
        const { added } = build(
            yard([at('statue_guild', 0, 0), at('statue_dungeon', 4, 3)]),
            ['furniture-statue_guild', 'furniture-statue_dungeon'],
        );
        const sprites = added.filter(a => a.kind === 'image');
        const [back, front] = sprites;
        expect(back.depth).toBe(AMBIENT_DEPTH);
        expect(front.depth!).toBeGreaterThan(back.depth!);
        expect(front.depth!).toBeLessThan(AMBIENT_DEPTH + 1);
    });

    it('stands every object on a shadow, ellipse until the blob art lands', () => {
        const { added } = build(yard([at('statue_guild', 2, 1)]), ['furniture-statue_guild']);
        const shadow = added.find(a => a.kind === 'ellipse');
        expect(shadow, 'no shadow under a standing prop').toBeDefined();
        const sprite = added.find(a => a.kind === 'image')!;
        expect(shadow!.depth!).toBeLessThan(sprite.depth!);
        expect(shadow!.x).toBe(sprite.x);
    });

    it('uses the uploaded blob when the operator has uploaded one', () => {
        const { added } = build(
            yard([at('statue_guild', 2, 1)]),
            ['furniture-statue_guild', 'sheet:objects:Shadow_Blob.None'],
            {
                shadow: {
                    texture: 'sheet:objects:Shadow_Blob.None',
                    frame: 'Shadow_Blob.None_000_000.png',
                },
            },
        );
        expect(added.some(a => a.kind === 'ellipse')).toBe(false);
        expect(
            added.some(a => a.args[0] === 'sheet:objects:Shadow_Blob.None'),
        ).toBe(true);
    });

    it('falls back to a labelled primitive for a piece whose art is not loaded', () => {
        // The stand-in (doc 22 §8) draws outdoors too: no texture is given here.
        const { added } = build(yard([at('floor_tiles', 1, 1)]));
        const box = added.find(a => a.kind === 'rectangle');
        expect(box, 'no placeholder box').toBeDefined();
        // A diagram of where a piece goes: the FOOTPRINT, centred, no shadow.
        expect(box!.x).toBe(ORIGIN.x + 2 * CELL_PX);
        expect(added.some(a => a.kind === 'ellipse')).toBe(false);
    });

    it('draws nothing at all for an empty yard', () => {
        const { added } = build(yard([]));
        expect(added).toEqual([]);
    });

    it('redraws from scratch on refresh — every object destroyed exactly once', () => {
        const { set, added } = build(yard([at('statue_guild', 0, 0)]), [
            'furniture-statue_guild',
        ]);
        const first = added.length;
        expect(first).toBeGreaterThan(0);
        set.refresh(yard([at('statue_guild', 0, 0), at('statue_friend', 5, 2)]));
        expect(added.slice(0, first).every(a => a.destroyed)).toBe(true);
        expect(set.count()).toBe(2);
        set.destroy();
        expect(added.every(a => a.destroyed)).toBe(true);
    });

    it('plays an animated strip from the atlas, phased by its cell', () => {
        const handle = {
            texture: 'sheet:objects:Flowers_Town_1.Flip',
            stillFrame: 'Flowers_Town_1.Flip_000_000.png',
            anim: null,
            frames: 10,
            spec: { fps: 6, loop: true },
        };
        const { added } = build(yard([at('flowers_town_1', 3, 2)]), [], {
            animatedProp: () => handle,
        });
        const sprite = added.find(a => a.kind === 'sprite');
        expect(sprite, 'the flower bed was not drawn from its atlas').toBeDefined();
        expect(sprite!.args[0]).toBe(handle.texture);
        // Flowers are `floor` layer: walkable decoration, and nothing casts a
        // shadow onto the ground it IS.
        expect(added.some(a => a.kind === 'ellipse')).toBe(false);
    });
});

/** Real lighting lifecycle, with only Phaser's display objects replaced. */
function lightingYard() {
    const { scene, events, gameEvents } = sceneFixture();
    const added: { kind: Added['kind']; art: LightingSpriteFixture }[] = [];
    const make = (kind: Added['kind'], x: number, y: number, key: string = kind, frame = '__BASE') => {
        const art = Object.assign(new LightingSpriteFixture(textureFixture(key)), {
            setStrokeStyle() { return this; },
            setName() { return this; },
            setFlipX(this: LightingSpriteFixture, value: boolean) { this.flipX = value; return this; },
            play() { return this; },
        }).setPosition(x, y).setFrame(frame);
        added.push({ kind, art });
        return art;
    };
    Object.assign(scene.add, {
        image: (x: number, y: number, key: string, frame?: string) => make('image', x, y, key, frame),
        sprite: (x: number, y: number, key: string, frame?: string) => make('sprite', x, y, key, frame),
        rectangle: (x: number, y: number) => make('rectangle', x, y),
        ellipse: (x: number, y: number) => make('ellipse', x, y),
    });
    // A watered bed's sparkle runs on a counter (`placed-props.ts`); the lighting specs never step it.
    Object.assign(scene, { tweens: { addCounter: () => ({ remove: () => undefined }) } });
    // Every texture is loaded except floor_tiles', so it draws the labelled
    // stand-in the lighting test needs beside real art, and the flower
    // stage strips (v2), so a flower draws its row's sway sprite: the strip
    // draw path has its own spec (`placed-props-flower-strip.spec.ts`).
    scene.textures.exists = (key: string) => !key.includes('floor_tiles') && !key.startsWith('furniture-strip-');
    const clock = {
        now: () => newYorkTime(2026, 9, 3, 21),
        profile: (profile: object) => profile,
        subscribe: () => () => {},
    } as unknown as TownLightingService;
    const visit = () => DistrictLighting.create(scene, { lighting: {} }, clock)!;
    onTestFinished(() => { events.emit('shutdown'); gameEvents.emit('destroy'); });
    const draw = (room: RoomLayout, options: Partial<YardSetOptions> = {}) => buildYardSet({
        scene, room, originX: ORIGIN.x, originY: ORIGIN.y,
        debug: true, nameOf: def => def.label, propKey,
        text: (x, y) => make('text', x, y) as unknown as Phaser.GameObjects.Text,
        ...options,
    });
    return { added, events, visit, draw };
}

describe('placed yard artwork participates in outdoor lighting', () => {
    it.each([false, true])('lights still art while excluding labels, placeholders and shadows (blob: %s)', blob => {
        const { added, visit, draw, events } = lightingYard();
        const lighting = visit();
        const set = draw(yard([at('statue_guild', 0, 0), at('floor_tiles', 2, 2)]), {
            shadow: blob ? { texture: 'shadow-blob', frame: '__BASE' } : null,
        });
        events.emit('postupdate');
        const sprite = added.find(({ art }) => art.texture.key === 'furniture-statue_guild')!.art;
        expect(sprite.tintTopLeft).not.toBe(0xffffff);
        const excluded = added.filter(({ art }) => art !== sprite);
        expect(excluded.some(({ kind }) => kind === 'text')).toBe(true);
        expect(excluded.some(({ art, kind }) => blob ? art.texture.key === 'shadow-blob' : kind === 'ellipse')).toBe(true);
        for (const { art } of excluded) {
            expect(art.tintTopLeft).toBe(0xffffff);
            expect(art.listenerCount('destroy')).toBe(0);
        }
        lighting.suspend();
        expect(sprite.tintTopLeft).toBe(0xffffff);
        lighting.resume();
        expect(sprite.tintTopLeft).not.toBe(0xffffff);
        set.destroy();
    });

    it.each([false, true])('preserves flower tint and alpha, excluding the watering cue (sparkle: %s)', sparkle => {
        const { added, visit, draw, events } = lightingYard();
        const lighting = visit();
        const day = '2026-10-03';
        const flower = plantedFlower(at('flowers_town_1', 1, 1), day);
        const look = flowerLook(flower, day)!;
        const set = draw(yard([flower]), {
            gardenDay: () => day,
            sparkleArt: () => sparkle ? { texture: 'water-sparkle', frames: ['__BASE', '__BASE', '__BASE', '__BASE'] } : null,
            animatedProp: () => ({ texture: 'flowers', stillFrame: '__BASE', rowFrames: ['__BASE'],
                anim: null, frames: 2, spec: { fps: 6, loop: true } }),
        });
        const sprite = added.find(({ kind }) => kind === 'sprite')!.art;
        const cue = added.find(({ art }) => art !== sprite)!.art;
        const litTint = sprite.tintTopLeft;
        expect(litTint).not.toBe(look.tint);
        expect(sprite.alpha).toBe(look.alpha);
        sprite.setFrame('next');
        events.emit('postupdate');
        expect(sprite.frame.name).toBe('next');
        expect(sprite.tintTopLeft).toBe(litTint);
        expect(cue.tintTopLeft).toBe(0xffffff);
        expect(cue.listenerCount('destroy')).toBe(0);
        lighting.suspend();
        expect(sprite.tintTopLeft).toBe(look.tint);
        lighting.resume();
        expect(sprite.tintTopLeft).toBe(litTint);
        set.destroy();
    });

    it('releases replaced furniture and repeated visits without updating destroyed sprites', () => {
        const { added, visit, draw, events } = lightingYard();
        for (let i = 0; i < 3; i++) {
            const lighting = visit();
            const set = draw(yard([at('statue_guild', 0, 0)]));
            const first = added.at(-1)!.art;
            expect(first.tintTopLeft).not.toBe(0xffffff);
            expect(first.listenerCount('destroy')).toBe(1);
            set.refresh(yard([at('statue_guild', 3, 2)]));
            const replacement = added.at(-1)!.art;
            expect(first.destroy).toHaveBeenCalledOnce();
            expect(first.listenerCount('destroy')).toBe(0);
            expect(replacement.tintTopLeft).not.toBe(0xffffff);
            events.emit('postupdate');
            expect(first.tintTopLeft).toBe(0xffffff);
            set.refresh(yard([]));
            expect(replacement.destroy).toHaveBeenCalledOnce();
            expect(replacement.listenerCount('destroy')).toBe(0);
            set.refresh(yard([at('statue_guild', 1, 1)]));
            const last = added.at(-1)!.art;
            events.emit('shutdown');
            lighting.destroy();
            expect(last.tintTopLeft).toBe(0xffffff);
            expect(last.listenerCount('destroy')).toBe(0);
            expect(events.listenerCount('postupdate')).toBe(0);
            set.destroy();
        }
        expect(added.every(({ art }) => art.destroy.mock.calls.length === 1)).toBe(true);
    });

    it('leaves artwork unchanged without an outdoor controller', () => {
        const { added, draw } = lightingYard();
        const set = draw(yard([at('statue_guild', 0, 0)]));
        for (const { art } of added) {
            expect(art.tintTopLeft).toBe(0xffffff);
            expect(art.listenerCount('destroy')).toBe(0);
        }
        set.destroy();
    });
});

describe('yardWalkerDepth — the leader sorts against the yard', () => {
    /** What `buildYardSet` gives a prop standing on `row`. */
    const propOnRow = (row: number) => AMBIENT_DEPTH + row * 0.01;

    it('is behind the prop below them and in front of the prop above them', () => {
        // Standing in the middle of row 2: a hedge on row 2 has its feet
        // half a cell FURTHER down the screen, so it is in front.
        const inRow2 = yardWalkerDepth(ORIGIN.y, ORIGIN.y + 2.5 * CELL_PX);
        expect(inRow2).toBeLessThan(propOnRow(2));
        expect(inRow2).toBeGreaterThan(propOnRow(1));
    });

    it('breaks a dead tie in the walkers favour', () => {
        // Feet exactly on a prop's feet line: you are standing in front of
        // it, not inside it.
        const level = yardWalkerDepth(ORIGIN.y, ORIGIN.y + 3 * CELL_PX);
        expect(level).toBeGreaterThan(propOnRow(2));
        expect(level).toBeLessThan(propOnRow(2.5));
    });

    it('is continuous, so a step never pops the leader through a prop', () => {
        const a = yardWalkerDepth(ORIGIN.y, ORIGIN.y + 30);
        const b = yardWalkerDepth(ORIGIN.y, ORIGIN.y + 31);
        expect(b).toBeGreaterThan(a);
        expect(b - a).toBeLessThan(0.01);
    });
});

/**
 * W3 / playtest 2026-09-15: the owner "appears underneath flowers" on their
 * own plot.
 *
 * The yard used to sort every piece into ONE band by the row it stands on,
 * which is right for a hedge and wrong for a flowerbed. A flower is
 * `layer: 'floor'`, `walkable: true`, and 2x2: its feet are on its BOTTOM
 * row, so a walker standing anywhere in its TOP row sorted behind it — and a
 * flowerbed is a thing you stand in the middle of. The interior has banded
 * floor and rug under the residents since D2; this is the yard catching up.
 */
describe('yardPieceDepth — a piece on a top sorts on its host (#4859)', () => {
    const host: PlacedItem = { instanceId: 'driftwood_table-1', furnitureId: 'driftwood_table', x: 2, y: 2, rot: 0, layer: 'object' };
    const vase: PlacedItem = { instanceId: 'clay_vase-2', furnitureId: 'clay_vase', x: 2, y: 2, rot: 0, layer: 'surface' };
    const yard: RoomLayout = { id: EXTERIOR_ID, w: 9, h: 9, placed: [host, vase] };
    const vaseDef = getFurnitureDef('clay_vase')!;
    const hostDef = getFurnitureDef('driftwood_table')!;

    it('puts a vase on the back half of a 2×2 table in front of the table, and behind a walker level with both', () => {
        // The vase's own row is 2, the table's bottom row 3: by its own row it would hide behind the table.
        const table = yardPieceDepth(yard, hostDef, host, 3);
        const onTop = yardPieceDepth(yard, vaseDef, vase, 2);
        expect(yardPropDepth(vaseDef, 2)).toBeLessThan(table);
        expect(onTop).toBeGreaterThan(table);
        expect(onTop).toBeLessThan(yardWalkerDepth(ORIGIN.y, ORIGIN.y + 4 * CELL_PX));
    });

    it('sorts the same row by its own row on the ground', () => {
        const floor = { ...vase, x: 6, y: 6, layer: 'object' as const };
        expect(yardPieceDepth(yard, vaseDef, floor, 6)).toBe(yardPropDepth(vaseDef, 6));
    });
});

describe('yardPropDepth — ground is under the walker, standing props sort by row', () => {
    const flower = getFurnitureDef('flowers_town_1')!;
    const hedge = getFurnitureDef('hedge')!;

    /** Feet at the given row's own bottom edge, in world px. */
    const walkerInRow = (row: number, fraction: number) =>
        yardWalkerDepth(ORIGIN.y, ORIGIN.y + (row + fraction) * CELL_PX);

    it('puts a flowerbed under the walker at every point they can stand on it', () => {
        // A 2x2 flower planted at row 3 occupies rows 3 and 4; its depth key
        // is the bottom one. Walk the whole of it, top edge to bottom edge.
        const bed = yardPropDepth(flower, 4);
        for (const fraction of [0, 0.25, 0.5, 0.75, 0.999]) {
            expect(walkerInRow(3, fraction), `row 3 + ${fraction}`).toBeGreaterThan(bed);
            expect(walkerInRow(4, fraction), `row 4 + ${fraction}`).toBeGreaterThan(bed);
        }
    });

    it('still sorts the walker against a STANDING prop by row (D2s rule)', () => {
        // Mid-row 2: a hedge on row 2 has its feet half a cell further down
        // the screen, so the hedge is in front and the walker is behind it.
        const inRow2 = walkerInRow(2, 0.5);
        expect(inRow2).toBeLessThan(yardPropDepth(hedge, 2));
        // …and in front of the one a row above them.
        expect(inRow2).toBeGreaterThan(yardPropDepth(hedge, 1));
    });

    it('keeps the two bands apart for a whole plots worth of rows', () => {
        // The row term is a hundredth a cell (ROW_DEPTH_STEP) and the yard
        // is at most `exteriorSize(4).h` rows, so the deepest possible ground
        // piece must still sort below the shallowest possible standing one.
        const deepestGround = yardPropDepth(flower, exteriorSize(4).h);
        const shallowestStanding = yardPropDepth(hedge, 0);
        expect(deepestGround).toBeLessThan(shallowestStanding);
        // And below the walker wherever they are standing in the yard.
        expect(deepestGround).toBeLessThan(walkerInRow(0, 0));
    });

    it('bands by the flag the rules use, not by a list of ids', () => {
        // `walkable` is what the door-path rule reads too, so a new piece
        // that is ground cannot be ground for placement and furniture for
        // depth.
        expect(flower.walkable).toBe(true);
        expect(hedge.walkable).not.toBe(true);
    });

    it('draws a placed flower at the ground depth it computes', () => {
        const handle = {
            texture: 'sheet:objects:Flowers_Town_1.Flip',
            stillFrame: 'Flowers_Town_1.Flip_000_000.png',
            anim: null,
            frames: 10,
            spec: { fps: 6, loop: true },
        };
        // Planted at row 1, 2 cells tall, so its depth key is row 2.
        const { added } = build(yard([at('flowers_town_1', 2, 1)]), [], {
            animatedProp: () => handle,
        });
        const sprite = added.find(a => a.kind === 'sprite');
        expect(sprite, 'no flower sprite').toBeDefined();
        expect(sprite!.depth).toBe(yardPropDepth(flower, 2));
        expect(sprite!.depth).toBeLessThan(AMBIENT_DEPTH);
    });
});

/**
 * W3 defect 3, the PLOT half. A piece whose art is not in the scene draws a
 * labelled primitive (doc 22 §8), and what that primitive says is the whole
 * of whether the stand-in reads as a stand-in or as a bug. Every registry row
 * has art now, so these place `floor_tiles` without loading its texture.
 */
describe('a stand-in on the plot is a diagram with the piece NAME on it', () => {
    it('writes the name, never a bare art label', () => {
        const { added } = build(yard([at('floor_tiles', 1, 1)]));
        const labels = added.filter(a => a.kind === 'text');
        expect(labels).toHaveLength(1); // the caption; PLACEHOLDER is ?debug
        expect(labels[0].args[0]).toBe(getFurnitureDef('floor_tiles')!.label);
        expect(String(labels[0].args[0]).toLowerCase()).not.toBe('art');
    });

    it('wraps the name to the footprint instead of spilling across neighbours', () => {
        const { added } = build(yard([at('floor_tiles', 1, 1)]));
        const style = added.find(a => a.kind === 'text')!.args[2] as {
            wordWrap?: { width: number };
        };
        expect(style?.wordWrap?.width, 'the caption is unwrapped').toBeGreaterThan(0);
    });

    it('draws a second, inset outline — the thing no real prop has', () => {
        // One box is a squashed sprite; two concentric boxes are a diagram.
        const boxes = build(yard([at('floor_tiles', 1, 1)])).added.filter(a => a.kind === 'rectangle');
        expect(boxes).toHaveLength(2);
        expect(boxes[0].x).toBe(boxes[1].x);
        expect(boxes[0].y).toBe(boxes[1].y);
        // Inset (args are w, h, fill), and above the tinted box so it shows.
        expect(boxes[1].args[0]).toBeLessThan(boxes[0].args[0] as number);
        expect(boxes[1].args[1]).toBeLessThan(boxes[0].args[1] as number);
        expect(boxes[1].depth!).toBeGreaterThan(boxes[0].depth!);
    });

    it('leaves a row with real art as one sprite and no diagram at all', () => {
        const { added } = build(yard([at('statue_guild', 2, 1)]), ['furniture-statue_guild']);
        expect(added.filter(a => a.kind === 'rectangle')).toEqual([]);
        expect(added.filter(a => a.kind === 'text')).toEqual([]);
    });
});
