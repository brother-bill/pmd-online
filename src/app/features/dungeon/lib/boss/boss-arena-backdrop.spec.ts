import { prefersReducedMotion, setReducedMotionOverride } from '../../../../shared/lib/motion/reduced-motion';
import type { GameObjects, Scene } from 'phaser';
import { EventEmitter } from 'node:events';
import { BossArenaBackdrop, bossArenaRoom } from './boss-arena-backdrop';
import { buildBossArena } from './boss-arena-builder';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { BOSS_ARENAS } from '../../../../shared/config/maps/boss-arenas.config';
import { BOSS_ARENA_AMBIENCE } from '../../config/boss-arena-ambience.config';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { dungeonActorDepth } from '../../../../shared/lib/pokemon-sprite/dungeon-depth';

function harness(cached = true) {
    const loader = Object.assign(new EventEmitter(), {
        image: vi.fn(), spritesheet: vi.fn(), isLoading: () => false, start: vi.fn(),
    });
    // Geometry setters write back, like Phaser's, so observation() reads what show() applied.
    const sprite = {
        width: 536, height: 480, x: 0, y: 0, scaleX: 1, scaleY: 1, depth: 0, visible: true, name: 'boss painting',
        _crop: undefined as { x: number; y: number; width: number; height: number } | undefined,
        setOrigin: vi.fn().mockReturnThis(),
        setDepth: vi.fn(function (this: { depth: number }, depth: number) { this.depth = depth; return this; }),
        setScale: vi.fn(function (this: { scaleX: number; scaleY: number }, scale: number) {
            this.scaleX = this.scaleY = scale; return this;
        }),
        setPosition: vi.fn(function (this: { x: number; y: number }, x: number, y: number) { this.x = x; this.y = y; return this; }),
        setVisible: vi.fn().mockReturnThis(), stop: vi.fn().mockReturnThis(), setFrame: vi.fn().mockReturnThis(),
        setCrop: vi.fn(function (this: { _crop?: object }, x: number, y: number, width: number, height: number) {
            this._crop = { x, y, width, height }; return this;
        }),
        setTexture: vi.fn().mockReturnThis(), destroy: vi.fn(), play: vi.fn(),
        anims: { create: vi.fn() },
    };
    const tile = (x: number, y: number) => ({ x, y, visible: true, scene: {},
        setVisible: vi.fn(function (this: { visible: boolean }, visible: boolean) { this.visible = visible; return this; }) });
    const floor = tile(96, 72);
    const wall = tile(72, 72);
    const animated = tile(120, 72);
    const roots = [{ list: [floor, wall, animated] }] as unknown as GameObjects.GameObject[];
    const textures = new Set<string>();
    const events = new EventEmitter();
    const children: object[] = [];
    const scene = {
        events, textures: {
            exists: (key: string) => key.startsWith('zone-page:') ? textures.has(key) : cached,
            addAtlas: vi.fn((key: string) => { textures.add(key); return {}; }),
            remove: vi.fn((key: string) => textures.delete(key)),
        }, load: loader, children: { list: children },
        add: { sprite: vi.fn(() => sprite) },
    } as unknown as Scene;
    return { scene, loader, sprite, floor, wall, animated, roots, textures, events, children, backdrop: new BossArenaBackdrop(scene, { sheets: { initFromCache: vi.fn(), get: () => undefined, ensureLoaded: async () => false, frameNames: () => [] } }) };
}

const arena = buildBossArena();
const url = (key: string) => `https://example.test/${key}`;

describe('boss arena backdrop', () => {
    it('copies presentation, lifecycle and current live object geometry without exposing sprites', async () => {
        const h = harness();
        expect(h.backdrop.observation()).toMatchObject({ state: 'absent', slug: null, objects: [], ambience: null });
        vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
        await h.backdrop.show('mt-blaze', arena, h.roots, url, false);
        const effect = { name: 'mt-blaze:biome:embers', x: 122, y: 144, scaleX: 3, scaleY: 3, depth: -0.5, visible: true,
            _crop: { x: 1, y: 2, width: 3, height: 4 } };
        h.children.push(effect);
        const observed = h.backdrop.observation();
        expect(observed).toMatchObject({ state: 'loading', slug: 'mt-blaze',
            presentation: { scale: 1, origin: { x: -16, y: -36 }, crop: { x: 0, y: 0, width: 536, height: 480 }, depth: -0.5 },
            painted: { x: -16, y: -36, width: 536, height: 480 }, padded: false, visibleTiles: 0,
            objects: [
                { name: 'boss painting', x: -16, y: -36, scaleX: 1, scaleY: 1, depth: -1, visible: true,
                    crop: { x: 0, y: 0, width: 536, height: 480 } },
                { name: 'mt-blaze:biome:embers', x: 122, y: 144, scaleX: 3, scaleY: 3, depth: -0.5, visible: true,
                    crop: { x: 1, y: 2, width: 3, height: 4 } },
            ], ambience: { state: 'loading' },
        });
        (observed.objects[1].crop as { x: number }).x = 99;
        (observed.presentation!.origin as { x: number }).x = 99;
        expect(h.backdrop.observation().objects[1].crop?.x).toBe(1);
        expect(h.backdrop.observation().presentation?.origin.x).toBe(-16);
        (observed.painted as { x: number }).x = 99;
        expect(h.backdrop.paintedRect()).toEqual({ x: -16, y: -36, width: 536, height: 480 });
        (h.backdrop.paintedRect() as { x: number }).x = 99;
        expect(h.backdrop.paintedRect()?.x).toBe(-16);
        h.backdrop.destroy();
    });

    it('tracks duplicate-named live objects across display-list reordering without exposing identity handles', async () => {
        vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
        const h = harness();
        await h.backdrop.show('mt-blaze', arena, h.roots, url, false);
        const first = { name: 'mt-blaze:biome:shared', x: 122, y: 144, scaleX: 1, scaleY: 1,
            depth: -0.5, visible: true, _crop: { x: 0, y: 0, width: 3, height: 3 } };
        const second = { ...first, x: 188, _crop: { ...first._crop } };
        h.children.push(first, second);
        try {
            const before = h.backdrop.observation();
            const firstId = before.objects[1].objectId;
            const secondId = before.objects[2].objectId;
            expect(Number.isSafeInteger(before.ownerId)).toBe(true);
            expect(Number.isSafeInteger(before.generation)).toBe(true);
            expect(Number.isSafeInteger(firstId)).toBe(true);
            expect(firstId).not.toBe(secondId);
            h.children.reverse();
            first.x = 136;
            const after = h.backdrop.observation();
            expect(after).toMatchObject({ ownerId: before.ownerId, generation: before.generation });
            expect(after.objects[1]).toMatchObject({ objectId: secondId, x: 188 });
            expect(after.objects[2]).toMatchObject({ objectId: firstId, x: 136 });
            (after.objects[2] as { objectId: number }).objectId = 999;
            (after.objects[2].crop as { x: number }).x = 999;
            expect(h.backdrop.observation().objects[2]).toMatchObject({ objectId: firstId, crop: { x: 0 } });
        } finally { h.backdrop.destroy(); vi.unstubAllGlobals(); }
    });

    it('keeps owner identity through replacement, advances its actual generation and never reuses object ids', async () => {
        vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
        const h = harness(), other = harness();
        try {
            const empty = h.backdrop.observation();
            expect(other.backdrop.observation().ownerId).not.toBe(empty.ownerId);
            await h.backdrop.show('mt-blaze', arena, h.roots, url, false);
            const effect = { name: 'mt-blaze:biome:shared', x: 122, y: 144, scaleX: 1, scaleY: 1,
                depth: -0.5, visible: true };
            h.children.push(effect);
            const before = h.backdrop.observation();
            expect(before.generation).toBe(empty.generation + 1);
            const oldId = before.objects[1].objectId;
            h.children.splice(0);
            await h.backdrop.show('mt-blaze', arena, h.roots, url, false);
            h.children.push({ ...effect });
            const replacement = h.backdrop.observation();
            expect(replacement.ownerId).toBe(before.ownerId);
            expect(replacement.generation).toBe(before.generation + 1);
            expect(replacement.objects[1].objectId).toBeGreaterThan(oldId);
            h.backdrop.destroy();
            const retired = h.backdrop.observation();
            expect(retired).toMatchObject({ ownerId: empty.ownerId, generation: replacement.generation + 1,
                state: 'destroyed', objects: [] });
            h.backdrop.destroy();
            expect(h.backdrop.observation().generation).toBe(retired.generation);
        } finally { h.backdrop.destroy(); other.backdrop.destroy(); vi.unstubAllGlobals(); }
    });

    it('keeps the whole painting when an exact-delay paged frame changes', async () => {
        const row = ZONE_REGISTRY.find(entry => entry.slug === 'mt-blaze')!;
        const paged = { frameW: 536, frameH: 480, count: 2,
            pages: [{ image: 'page.png', atlas: 'page.json', width: 536, height: 480 }],
            locations: [{ page: 0, x: 0, y: 0 }, { page: 0, x: 0, y: 0 }], durationsMs: [60, 130] };
        const metadata = { frames: Object.fromEntries([0, 1].map(frame => [String(frame), {
            frame: { x: 0, y: 0, w: 536, h: 480 }, rotated: false, trimmed: false, sourceSize: { w: 536, h: 480 },
        }])) };
        vi.spyOn(ZONE_REGISTRY, 'find').mockReturnValue({ ...row, frames: paged });
        vi.stubGlobal('fetch', vi.fn(async (input: string) => new Response(input.endsWith('.json') ? JSON.stringify(metadata) : 'png')));
        vi.stubGlobal('Image', class {
            naturalWidth = 536; naturalHeight = 480; crossOrigin = '';
            onload: (() => void) | null = null; onerror: (() => void) | null = null;
            set src(value: string) { if (value) queueMicrotask(() => this.onload?.()); }
        });
        const create = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
        const revoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
        Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:boss') });
        Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
        try {
            const h = harness(); await h.backdrop.show('mt-blaze', arena, h.roots, url, false);
            expect(h.sprite.setCrop).toHaveBeenLastCalledWith(0, 0, 536, 480);
            h.events.emit('update', 0, 60);
            expect(h.sprite.setTexture).toHaveBeenCalledWith(expect.stringMatching(/^zone-page:/), '1');
            expect(h.sprite.setCrop).toHaveBeenLastCalledWith(0, 0, 536, 480);
            expect(h.sprite.setPosition).toHaveBeenLastCalledWith(-16, -36);
            h.backdrop.destroy();
            expect(h.textures.size).toBe(0); expect(h.sprite.destroy).toHaveBeenCalledTimes(2);
            expect(h.floor.setVisible).toHaveBeenLastCalledWith(true);
        } finally {
            vi.unstubAllGlobals(); vi.restoreAllMocks();
            if (create) Object.defineProperty(URL, 'createObjectURL', create); else Reflect.deleteProperty(URL, 'createObjectURL');
            if (revoke) Object.defineProperty(URL, 'revokeObjectURL', revoke); else Reflect.deleteProperty(URL, 'revokeObjectURL');
        }
    });

    it('keeps the grid and the room on the same painting pixels, and hides every tile of the floor', async () => {
        expect(arena.tiles).toHaveLength(21);
        expect(arena.tiles[0]).toHaveLength(17);
        expect(bossArenaRoom(arena)).toEqual({ x: 96, y: 72, width: 312, height: 264 });
        const h = harness();
        await h.backdrop.show('mt-blaze', arena, h.roots, url, false);
        expect(h.sprite.setDepth).toHaveBeenCalledWith(-1);
        expect(h.sprite.setScale).toHaveBeenCalledWith(1);
        // The room's top-left (96, 72) still shows painting pixel (112, 108),
        // the old cover crop's corner: nothing a fight stands on moved.
        expect(h.sprite.setPosition).toHaveBeenCalledWith(-16, -36);
        expect(h.sprite.setCrop).toHaveBeenCalledWith(0, 0, 536, 480);
        // Walls too: no hard-edged tile frame round the art (owner 2026-11-23).
        expect(h.floor.setVisible).toHaveBeenCalledWith(false);
        expect(h.animated.setVisible).toHaveBeenCalledWith(false);
        expect(h.wall.setVisible).toHaveBeenCalledWith(false);
        h.backdrop.destroy();
        expect(h.sprite.destroy).toHaveBeenCalledOnce();
        expect(h.floor.setVisible).toHaveBeenLastCalledWith(true);
        expect(h.wall.setVisible).toHaveBeenLastCalledWith(true);
        expect(h.backdrop.paintedRect()).toBeNull();
    });

    // The painting pixel under the room's top-left, one per painting: the
    // corner of the cover crop the boss-arena e2e read off each live boss floor
    // (seed 3216) when the painting was cut to the room. The whole painting is
    // drawn now, on those same pixels, so the dungeon (and its swarm count)
    // cannot move them, and nothing a fight stands on moved either.
    const roomCorners: Readonly<Record<string, { x: number; y: number }>> = {
        'mt-thunder': { x: 60, y: 44 },
        'mt-blaze': { x: 112, y: 108 },
        'mt-faraway': { x: 96, y: 92 },
        'northern-range': { x: 60, y: 8 },
        'stormy-sea': { x: 84, y: 64 },
        'magma-cavern': { x: 60, y: 44 },
        'sky-tower': { x: 108, y: 116 },
        'mt-steel': { x: 64, y: 36 },
    };

    it.each(Object.entries(BOSS_ARENAS))('%s presents the whole %s painting with the room on its old pixels', async (dungeonId, slug) => {
        const corner = roomCorners[slug!];
        expect(corner, `${slug} has an expected room corner`).toBeDefined();
        const { width, height } = BOSS_ARENA_AMBIENCE[slug!]!.painting;
        const crop = { x: 0, y: 0, width, height };
        const bossArena = buildBossArena(getDungeonById(dungeonId)!.boss.count ?? 1);
        expect(bossArenaRoom(bossArena)).toEqual({ x: 96, y: 72, width: 312, height: 264 });
        vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
        const h = harness();
        try {
            await h.backdrop.show(dungeonId, bossArena, h.roots, url, false);
            const observed = h.backdrop.observation();
            expect(observed.slug).toBe(slug);
            const origin = { x: 96 - corner.x, y: 72 - corner.y };
            expect(observed.presentation).toEqual({ scale: 1, origin, crop, depth: -0.5 });
            expect(observed.painted).toEqual({ ...origin, width, height });
            expect(observed.objects[0]).toMatchObject({ ...origin, scaleX: 1, scaleY: 1,
                depth: -1, visible: true, crop });
        } finally { h.backdrop.destroy(); vi.unstubAllGlobals(); }
    });

    // The leader the boss-arena e2e used to measure on mt-thunder's live floor:
    // it spawns on a tile centre inside the painted room and draws above the
    // painting (-1) and its effects (-0.5), on every boss floor.
    it.each(Object.keys(BOSS_ARENAS))('%s spawns the leader inside the painted room, above the painting', dungeonId => {
        const bossArena = buildBossArena(getDungeonById(dungeonId)!.boss.count ?? 1);
        const room = bossArenaRoom(bossArena);
        const leader = { x: tileToWorld(bossArena.playerSpawn.x), y: tileToWorld(bossArena.playerSpawn.y) };
        expect(leader.x).toBeGreaterThanOrEqual(room.x);
        expect(leader.x).toBeLessThan(room.x + room.width);
        expect(leader.y).toBeGreaterThanOrEqual(room.y);
        expect(leader.y).toBeLessThan(room.y + room.height);
        expect(dungeonActorDepth(leader.y)).toBeGreaterThan(-0.5);
    });

    it('leaves tiles alone for an unmapped dungeon or a failed art request', async () => {
        const h = harness(false);
        await h.backdrop.show('tiny-woods', arena, h.roots, url, false);
        expect(h.loader.image).not.toHaveBeenCalled();
        const pending = h.backdrop.show('mt-blaze', arena, h.roots, url, false);
        h.loader.emit('loaderror', { key: 'other-file' });
        expect(h.loader.listenerCount('loaderror')).toBe(1);
        h.loader.emit('loaderror', { key: 'boss-arena:feature/zone/mt-blaze.png' });
        await pending;
        expect(h.scene.add.sprite).not.toHaveBeenCalled();
        expect(h.floor.setVisible).not.toHaveBeenCalled();
        expect(h.loader.listenerCount('loaderror')).toBe(0);
        expect(h.backdrop.observation()).toMatchObject({ state: 'failed', slug: 'mt-blaze', presentation: null, objects: [] });
        // No painting, no bounds: the dungeon camera frames the tiles as on any floor.
        expect(h.backdrop.paintedRect()).toBeNull();
    });

    it('hides tiles only after success and cancels pending work on floor teardown', async () => {
        const h = harness(false);
        const pending = h.backdrop.show('mt-blaze', arena, h.roots, url, false);
        expect(h.floor.setVisible).not.toHaveBeenCalled();
        h.loader.emit('filecomplete-image-boss-arena:feature/zone/mt-blaze.png');
        await pending;
        expect(h.floor.setVisible).toHaveBeenCalledWith(false);
        const next = harness(false);
        const canceled = next.backdrop.show('mt-blaze', arena, next.roots, url, false);
        next.backdrop.destroy();
        await canceled;
        next.loader.emit('filecomplete-image-boss-arena:feature/zone/mt-blaze.png');
        expect(next.scene.add.sprite).not.toHaveBeenCalled();
        expect(next.loader.eventNames()).toEqual([]);
    });

    it('fences a replaced pending base-art generation before allocating sprites or hiding tiles', async () => {
        const h = harness(false);
        const first = h.backdrop.show('mt-blaze', arena, h.roots, url, false);
        const replacement = h.backdrop.show('mt-thunder', arena, h.roots, url, false);
        await first;
        h.loader.emit('filecomplete-image-boss-arena:feature/zone/mt-blaze.png');
        expect(h.scene.add.sprite).not.toHaveBeenCalled();
        h.loader.emit('filecomplete-image-boss-arena:feature/zone/mt-thunder.png');
        await replacement;
        expect(h.scene.add.sprite).toHaveBeenCalledOnce();
        expect(h.sprite.setCrop).toHaveBeenCalledWith(0, 0, 432, 352);
        expect(h.sprite.setPosition).toHaveBeenCalledWith(36, 28);
        h.backdrop.destroy(); h.backdrop.destroy();
        expect(h.sprite.destroy).toHaveBeenCalledOnce();
    });

    it('samples the live choice after sheet loading and responds to both toggle directions', async () => {
        const zone = ZONE_REGISTRY.find(row => row.slug === 'mt-blaze')!;
        const frames = { sheet: 'feature/zone/test-sheet.png', frameW: 536, frameH: 480, count: 3, fps: 8 };
        vi.spyOn(ZONE_REGISTRY, 'find').mockReturnValue({ ...zone, frames });
        setReducedMotionOverride(false);
        const h = harness(false);
        const pending = h.backdrop.show('mt-blaze', arena, h.roots, url, prefersReducedMotion);
        setReducedMotionOverride(true);
        h.loader.emit('filecomplete-spritesheet-boss-arena:feature/zone/test-sheet.png');
        await pending;
        expect(h.sprite.play).not.toHaveBeenCalled(); expect(h.sprite.setFrame).toHaveBeenLastCalledWith(0);
        setReducedMotionOverride(false); expect(h.sprite.play).toHaveBeenCalledOnce();
        setReducedMotionOverride(true); expect(h.sprite.setFrame).toHaveBeenLastCalledWith(0);
        h.backdrop.destroy();
        setReducedMotionOverride(false); expect(h.sprite.play).toHaveBeenCalledOnce();
        vi.restoreAllMocks();
    });

    it.each([false, true])('uses sheet frames, with reduced motion %s', async reducedMotion => {
        const zone = ZONE_REGISTRY.find(row => row.slug === 'mt-blaze')!;
        const frames = { sheet: 'feature/zone/test-sheet.png', frameW: 536, frameH: 480, count: 3, fps: 8 };
        vi.spyOn(ZONE_REGISTRY, 'find').mockReturnValue({ ...zone, frames });
        try {
            const h = harness(false);
            const pending = h.backdrop.show('mt-blaze', arena, h.roots, url, reducedMotion);
            expect(h.loader.spritesheet).toHaveBeenCalledWith(
                'boss-arena:feature/zone/test-sheet.png', url(frames.sheet),
                { frameWidth: 536, frameHeight: 480, endFrame: 2 },
            );
            h.loader.emit('filecomplete-spritesheet-boss-arena:feature/zone/test-sheet.png');
            await pending;
            expect(h.sprite.play).toHaveBeenCalledTimes(reducedMotion ? 0 : 1);
            if (!reducedMotion) expect(h.sprite.anims.create).toHaveBeenCalledWith(expect.objectContaining({
                frameRate: 8, repeat: -1, frames: [0, 1, 2].map(frame => ({ key: 'boss-arena:feature/zone/test-sheet.png', frame })),
            }));
            h.backdrop.destroy();
        } finally {
            vi.restoreAllMocks();
        }
    });
});
