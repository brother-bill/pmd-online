import { describe, expect, it } from 'vitest';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import { CELL_PX } from '../../../shared/lib/home/furniture-draw';
import { EXTERIOR_ID, EXTERIOR_SIZE } from '../../../shared/lib/home/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home/placement';
import { AMBIENT_DEPTH } from '../hub-world/hub-ambient-props';
import { buildYardSet, yardWalkerDepth } from './yard-set';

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
 * to add, where, at what size and at what depth. No Phaser at all is loaded
 * (nothing in this path imports it as a value), which is what keeps a render
 * spec a unit spec.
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

function yard(placed: PlacedItem[]): RoomLayout {
    return { id: EXTERIOR_ID, w: EXTERIOR_SIZE.w, h: EXTERIOR_SIZE.h, placed };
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
        text: (x: number, y: number, label: string) =>
            make('text', x, y, [label]) as never,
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
        // Feet-anchored on the bottom of cell (2,1): the whole point of D2.
        expect(sprite!.originX).toBe(0.5);
        expect(sprite!.originY).toBe(1);
        expect(sprite!.x).toBe(ORIGIN.x + 2.5 * CELL_PX);
        expect(sprite!.y).toBe(ORIGIN.y + 2 * CELL_PX);
        // …at its declared art size, not squashed into the one cell it takes.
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

    it('falls back to a labelled primitive for a row with no art yet', () => {
        // Placeholders are a first-class state (doc 22 §8) outdoors too.
        const { added } = build(yard([at('well', 1, 1)]));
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
