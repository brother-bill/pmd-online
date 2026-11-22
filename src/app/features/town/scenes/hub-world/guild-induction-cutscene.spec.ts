import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import LIVE from '../../../../../testing/fixtures/square-v5.json';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { decodePng } from '../../../../shared/lib/wardrobe/wardrobe-art';
import {
    GUILD_INTERIOR_MARKS,
    GUILD_INTERIOR_ROOM,
    GUILD_INTERIOR_SURROUND,
    GUILD_INTERIOR_ZONE,
    buildInterior,
    guildInteriorZoom,
    loadGuildInterior,
} from './guild-induction-cutscene';

const ZONE = ZONE_REGISTRY.find(row => row.slug === GUILD_INTERIOR_ZONE)!;
const RELATIVE = `docs/reference/explorers-backgrounds/staging/${ZONE?.image}`;
const APP_ROOT = ['.', 'apps/pmd-online'].map(base => join(process.cwd(), base)).find(root => existsSync(join(root, RELATIVE)))!;
const PNG_PATH = join(APP_ROOT, RELATIVE);
const IMAGE = decodePng(readFileSync(PNG_PATH), input => new Uint8Array(inflateSync(input)));

const rgb = (x: number, y: number): number => {
    const i = (y * IMAGE.width + x) * 4;
    return (IMAGE.data[i] << 16) | (IMAGE.data[i + 1] << 8) | IMAGE.data[i + 2];
};

/**
 * The hall floor's palette: the grass (three greens) and the cobbled ring
 * in its middle (faces and joints). Walls, boards, the ladder, plants,
 * flowers and the sandy rim under the walls use none of them.
 */
const FLOOR = new Set([
    0xb7c71f, 0xc7d72f, 0xa7b71f, // grass
    0xe7e757, 0xf7e75f, 0xe7df57, 0x9f9737, 0xb7af3f, 0xa7a71f, 0xc7c72f, 0x977737, // cobbles
]);

/** A stand point's footprint: a body's width either side, a few px of ground behind and in front. */
const FOOT = { dx: 6, up: 4, down: 2 };

/** Screens the induction is seen on, in camera px (landscape, ultrawide, a phone held upright, 4K). */
const VIEWS = [
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1080 },
    { width: 3840, height: 2160 },
    { width: 1170, height: 2532 },
    { width: 640, height: 360 },
];

describe('guild induction interior painting', () => {
    it('is the hosted Explorers guild hall, credited in the zone manifest', () => {
        expect(ZONE).toBeDefined();
        expect(ZONE.name).toBe('Guild middle level');
        expect(ZONE.image).toBe('feature/zone/eos/g01p03a-png-878/frame0.png');
        expect([IMAGE.width, IMAGE.height]).toEqual([696, 456]);
        const manual = JSON.parse(readFileSync(join(APP_ROOT, 'public/asset-attribution/manual.json'), 'utf8')) as {
            assets: { path: string; contributors: unknown[] }[];
        };
        expect(manual.assets.find(row => row.path === ZONE.image)?.contributors.length).toBeGreaterThan(0);
    });

    it('measures the room box off the PNG: everything that is not the surround', () => {
        expect(rgb(0, 0)).toBe(GUILD_INTERIOR_SURROUND);
        let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
        for (let y = 0; y < IMAGE.height; y++) {
            for (let x = 0; x < IMAGE.width; x++) {
                if (rgb(x, y) === GUILD_INTERIOR_SURROUND) continue;
                minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            }
        }
        expect(GUILD_INTERIOR_ROOM).toEqual({ x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 });
    });

    for (const [who, mark] of Object.entries(GUILD_INTERIOR_MARKS)) {
        it(`stands the ${who} on floor-coloured pixels`, () => {
            const off: string[] = [];
            for (let dy = -FOOT.up; dy <= FOOT.down; dy++) {
                for (let dx = -FOOT.dx; dx <= FOOT.dx; dx++) {
                    const colour = rgb(mark.x + dx, mark.y + dy);
                    if (!FLOOR.has(colour)) off.push(`${mark.x + dx},${mark.y + dy}=#${colour.toString(16).padStart(6, '0')}`);
                }
            }
            expect(off).toEqual([]);
        });
    }

    it('keeps the cast clear of one another', () => {
        const marks = Object.values(GUILD_INTERIOR_MARKS);
        for (const a of marks) {
            for (const b of marks) {
                if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(24);
            }
        }
    });

    for (const view of VIEWS) {
        it(`shows the whole room and keeps the cast above the story box at ${view.width}x${view.height}`, () => {
            const zoom = guildInteriorZoom(view);
            if (zoom >= 1) expect(Number.isInteger(zoom)).toBe(true);
            const seen = { width: view.width / zoom, height: view.height / zoom };
            expect(seen.width).toBeGreaterThanOrEqual(GUILD_INTERIOR_ROOM.width);
            expect(seen.height).toBeGreaterThanOrEqual(GUILD_INTERIOR_ROOM.height);
            const centreY = GUILD_INTERIOR_ROOM.y + GUILD_INTERIOR_ROOM.height / 2;
            const storyBoxTop = centreY + seen.height / 4;
            for (const mark of Object.values(GUILD_INTERIOR_MARKS)) {
                expect(mark.y + FOOT.down).toBeLessThan(storyBoxTop);
            }
        });
    }
});

function fakeScene(options: { joiner?: boolean } = {}) {
    const textures = new Set<string>();
    const handlers = new Map<string, ((file: { key?: string }) => void)[]>();
    const on = (event: string, fn: (file: { key?: string }) => void) => {
        handlers.set(event, [...(handlers.get(event) ?? []), fn]);
    };
    const emit = (event: string, file: { key?: string } = {}) => {
        for (const fn of handlers.get(event) ?? []) fn(file);
    };
    const load = {
        image: vi.fn(),
        once: vi.fn(on),
        on: vi.fn(on),
        off: vi.fn((event: string, fn: unknown) => handlers.set(event, (handlers.get(event) ?? []).filter(h => h !== fn))),
        isLoading: () => false,
        start: vi.fn(),
    };
    const made: { kind: string; x: number; y: number; args: unknown[]; destroyed: boolean; scaled: boolean }[] = [];
    const object = (kind: string, x: number, y: number, args: unknown[]) => {
        const entry = { kind, x, y, args, destroyed: false, scaled: false };
        made.push(entry);
        const self = {
            setDepth: () => self,
            setOrigin: () => self,
            setScale: () => { entry.scaled = true; return self; },
            destroy: () => { entry.destroyed = true; },
        };
        return self;
    };
    const scene = {
        ...(options.joiner === false ? {} : { assetUrl: (path: string) => `https://cdn.test/${path}` }),
        load,
        textures: { exists: (key: string) => textures.has(key) },
        time: { delayedCall: vi.fn() },
        add: {
            rectangle: (x: number, y: number, ...args: unknown[]) => object('rectangle', x, y, args),
            image: (x: number, y: number, ...args: unknown[]) => object('image', x, y, args),
            text: (x: number, y: number, ...args: unknown[]) => object('text', x, y, args),
            graphics: () => object('graphics', 0, 0, []),
        },
    };
    return { scene: scene as unknown as Phaser.Scene, load, textures, emit, made };
}

function fakeCamera(width = 1920, height = 1080) {
    const camera = {
        width, height, zoom: 4, useBounds: true,
        centred: null as { x: number; y: number } | null,
        stopFollow: vi.fn(),
        setZoom(z: number) { camera.zoom = z; return camera; },
        centerOn(x: number, y: number) { camera.centred = { x, y }; return camera; },
    };
    return camera;
}

describe('loadGuildInterior', () => {
    it('loads the registry row through the scene joiner and resolves its key', async () => {
        const f = fakeScene();
        const pending = loadGuildInterior(f.scene);
        expect(f.load.image).toHaveBeenCalledWith(`guild-interior:${ZONE.image}`, `https://cdn.test/${ZONE.image}`);
        f.emit(`filecomplete-image-guild-interior:${ZONE.image}`);
        await expect(pending).resolves.toBe(`guild-interior:${ZONE.image}`);
    });

    it('resolves null on a failed load, and with no joiner', async () => {
        const f = fakeScene();
        const pending = loadGuildInterior(f.scene);
        f.emit('loaderror', { key: `guild-interior:${ZONE.image}` });
        await expect(pending).resolves.toBeNull();
        await expect(loadGuildInterior(fakeScene({ joiner: false }).scene)).resolves.toBeNull();
    });

    it('reuses a texture already in the cache', async () => {
        const f = fakeScene();
        f.textures.add(`guild-interior:${ZONE.image}`);
        await expect(loadGuildInterior(f.scene)).resolves.toBe(`guild-interior:${ZONE.image}`);
        expect(f.load.image).not.toHaveBeenCalled();
    });
});

describe('buildInterior', () => {
    const near = { x: 500.4, y: 300.6 };

    it('draws the painting 1:1 on whole px with its room centred on the camera, and no label', () => {
        const f = fakeScene();
        const camera = fakeCamera();
        const interior = buildInterior(f.scene, camera as unknown as Phaser.Cameras.Scene2D.Camera, near, 'guild');

        const image = f.made.find(o => o.kind === 'image')!;
        expect(image.args[0]).toBe('guild');
        expect(image.scaled).toBe(false);
        expect(Number.isInteger(image.x) && Number.isInteger(image.y)).toBe(true);
        expect(camera.zoom).toBe(guildInteriorZoom(camera));
        expect(camera.useBounds).toBe(false);
        expect(camera.centred).toEqual({
            x: image.x + GUILD_INTERIOR_ROOM.x + GUILD_INTERIOR_ROOM.width / 2,
            y: image.y + GUILD_INTERIOR_ROOM.y + GUILD_INTERIOR_ROOM.height / 2,
        });
        expect(interior.at(GUILD_INTERIOR_MARKS.master)).toEqual({
            x: image.x + GUILD_INTERIOR_MARKS.master.x,
            y: image.y + GUILD_INTERIOR_MARKS.master.y,
        });
        expect(f.made.map(o => o.kind).sort()).toEqual(['image', 'rectangle']);
    });

    it("centres the hall on a player at the desk's new home, by the square's south-east edge (owner 2026-11-22)", () => {
        // Ampharos is behind his counter at (760,479) on v5 now, so the
        // player who talks to him stands on its frontage, 184 px from the
        // square's east edge (944): the room (542 wide) runs past it. The
        // bounds are off, so the camera still centres the room rather than
        // the square pulling it west.
        const desk = LIVE.stations.guild;
        expect(desk).toEqual({ x: 760, y: 479 });
        const frontage = { x: desk.x, y: 505 };
        const f = fakeScene();
        const camera = fakeCamera();
        buildInterior(f.scene, camera as unknown as Phaser.Cameras.Scene2D.Camera, frontage, 'guild');
        const image = f.made.find(o => o.kind === 'image')!;
        expect(camera.useBounds).toBe(false);
        expect(camera.centred).toEqual({ x: frontage.x, y: frontage.y });
        expect(image.x + GUILD_INTERIOR_ROOM.x + GUILD_INTERIOR_ROOM.width).toBeGreaterThan(LIVE.size[0]);
    });

    it('falls back to the plain dark fill alone when the painting failed', () => {
        const f = fakeScene();
        buildInterior(f.scene, fakeCamera() as unknown as Phaser.Cameras.Scene2D.Camera, near, null);
        expect(f.made.map(o => o.kind)).toEqual(['rectangle']);
        expect(f.made[0].args[2]).toBe(GUILD_INTERIOR_SURROUND);
    });

    it('gives the camera its zoom and bounds back on destroy', () => {
        const f = fakeScene();
        const camera = fakeCamera();
        const interior = buildInterior(f.scene, camera as unknown as Phaser.Cameras.Scene2D.Camera, near, 'guild');
        interior.destroy();
        expect(camera.zoom).toBe(4);
        expect(camera.useBounds).toBe(true);
        expect(f.made.every(o => o.destroyed)).toBe(true);
    });
});
