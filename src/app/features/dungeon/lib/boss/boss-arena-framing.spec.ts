import { arenaFillZoom, paintedRect, viewInsidePainting, wholePaintingPresentation } from './boss-arena-framing';
import { bossArenaRoom } from './boss-arena-backdrop';
import { buildBossArena } from './boss-arena-builder';
import { BOSS_ARENA_AMBIENCE } from '../../config/boss-arena-ambience.config';
import { BOSS_ARENAS } from '../../../../shared/config/maps/boss-arenas.config';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { nativeCoverZoneAmbiencePresentation } from '../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { clampCenterToRoom } from '../../../../shared/lib/rendering/room-camera-bounds';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import { GAME_HEIGHT, MAX_GAME_ASPECT, gameWidthForViewport } from '../../../../core/components/phaser-game/game-aspect';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Owner 2026-11-23: frame the drawn arena so no tile fill shows. Every boss
 * arena, every game shape the app makes, every tile the leader can stand on:
 * the dungeon camera at rest (its fill zoom, bounded to the painting, centred
 * on the leader) sees nothing but the painting.
 */

/** The game's internal size for each screen the brief names (game-aspect.ts). */
const SCREENS = {
    '16:9': { width: gameWidthForViewport(1920, 1080, false), height: GAME_HEIGHT },
    '4:3': { width: gameWidthForViewport(1200, 900, false), height: GAME_HEIGHT },
    '21:9': { width: gameWidthForViewport(2520, 1080, false), height: GAME_HEIGHT },
    'phone portrait': { width: gameWidthForViewport(390, 844, true), height: GAME_HEIGHT },
    'phone landscape': { width: gameWidthForViewport(844, 390, true), height: GAME_HEIGHT },
    // The widest game there is; anything wider gets bars at the sides.
    widest: { width: Math.round((GAME_HEIGHT * MAX_GAME_ASPECT) / 2) * 2, height: GAME_HEIGHT },
} as const;

const SLUGS = [...new Set(Object.values(BOSS_ARENAS))] as string[];

function arenaOf(slug: string) {
    const dungeonId = Object.keys(BOSS_ARENAS).find(id => BOSS_ARENAS[id] === slug)!;
    const arena = buildBossArena(getDungeonById(dungeonId)?.boss.count ?? 1);
    const native = BOSS_ARENA_AMBIENCE[slug]!.painting;
    const room = bossArenaRoom(arena);
    const painted = paintedRect(native, wholePaintingPresentation(native, room));
    const floor = arena.tiles.flatMap((column, x) => column.flatMap((tile, y) =>
        tile.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL ? [{ x, y }] : []));
    return { arena, native, room, painted, floor };
}

describe('boss arena framing', () => {
    it('covers every mapped arena', () => {
        expect(SLUGS.sort()).toEqual(Object.keys(BOSS_ARENA_AMBIENCE).sort());
    });

    it.each(SLUGS)('%s: the whole painting keeps the room on the pixels the cover crop put there', slug => {
        const { native, room, painted } = arenaOf(slug);
        const cover = nativeCoverZoneAmbiencePresentation(native, room);
        const whole = wholePaintingPresentation(native, room, -0.5);
        expect(whole.scale).toBe(cover.scale);
        expect(whole.crop).toEqual({ x: 0, y: 0, width: native.width, height: native.height });
        expect(whole.depth).toBe(-0.5);
        // The painting pixel under the room's top-left is the cover crop's corner.
        expect((room.x - whole.origin.x) / whole.scale).toBe(cover.crop!.x);
        expect((room.y - whole.origin.y) / whole.scale).toBe(cover.crop!.y);
        // …so the room is inside the painting, which reaches past it.
        expect(painted.x).toBeLessThanOrEqual(room.x);
        expect(painted.y).toBeLessThanOrEqual(room.y);
        expect(painted.x + painted.width).toBeGreaterThanOrEqual(room.x + room.width);
        expect(painted.y + painted.height).toBeGreaterThanOrEqual(room.y + room.height);
    });

    // THE acceptance check for "no arena shows fill tiles at 16:9": every
    // tile hidden (boss-arena-backdrop.spec.ts) and, here, no view past the art.
    it.each(SLUGS)('%s: at 16:9 the resting view never leaves the painting, at the base zoom', slug => {
        const { painted, floor } = arenaOf(slug);
        const screen = SCREENS['16:9'];
        const zoom = arenaFillZoom(painted, screen);
        expect(zoom).toBe(BALANCE.dungeonZoom.base);
        for (const tile of floor) {
            const leader = { x: tileToWorld(tile.x), y: tileToWorld(tile.y) };
            const center = clampCenterToRoom(leader, painted, { ...screen, zoom });
            expect(viewInsidePainting(center, painted, { ...screen, zoom }), `${slug} leader on ${tile.x},${tile.y}`).toBe(true);
        }
    });

    describe.each(Object.entries(SCREENS))('on %s', (_name, screen) => {
        it.each(SLUGS)('%s fills the view, keeps the leader in it, and stays within the zoom cap', slug => {
            const { painted, floor } = arenaOf(slug);
            const zoom = arenaFillZoom(painted, screen);
            expect(zoom).toBeGreaterThanOrEqual(BALANCE.dungeonZoom.base);
            expect(zoom).toBeLessThanOrEqual(BALANCE.bossArenaFrame.maxFillZoom);
            const halfW = screen.width / zoom / 2;
            const halfH = screen.height / zoom / 2;
            for (const tile of floor) {
                const leader = { x: tileToWorld(tile.x), y: tileToWorld(tile.y) };
                const center = clampCenterToRoom(leader, painted, { ...screen, zoom });
                expect(viewInsidePainting(center, painted, { ...screen, zoom }), `${slug} leader on ${tile.x},${tile.y}`).toBe(true);
                // The bound never pushes the leader (or the entrance they spawn on) off screen.
                expect(Math.abs(leader.x - center.x)).toBeLessThanOrEqual(halfW);
                expect(Math.abs(leader.y - center.y)).toBeLessThanOrEqual(halfH);
            }
        });
    });

    it('stays at the base zoom when the painting already fills the view', () => {
        expect(arenaFillZoom({ x: 0, y: 0, width: 432, height: 352 }, { width: 1920, height: 1080 })).toBe(5);
        expect(arenaFillZoom({ x: 0, y: 0, width: 384, height: 216 }, { width: 1920, height: 1080 })).toBe(5);
    });

    it('rises in half steps only as far as the painting needs, and never past the cap', () => {
        // 2520 / 432 = 5.83 → 6; 2338 / 480 = 4.87 → base; 2640 / 432 = 6.11 → 6.5.
        expect(arenaFillZoom({ x: 0, y: 0, width: 432, height: 352 }, { width: 2520, height: 1080 })).toBe(6);
        expect(arenaFillZoom({ x: 0, y: 0, width: 480, height: 392 }, { width: 2338, height: 1080 })).toBe(5);
        expect(arenaFillZoom({ x: 0, y: 0, width: 432, height: 352 }, { width: 2640, height: 1080 })).toBe(6.5);
        expect(arenaFillZoom({ x: 0, y: 0, width: 440, height: 352 }, { width: 2640, height: 1080 })).toBe(6);
        // A painting the cap cannot fill takes the cap and the padding.
        expect(arenaFillZoom({ x: 0, y: 0, width: 200, height: 200 }, { width: 2640, height: 1080 })).toBe(6.5);
        // Height counts too.
        expect(arenaFillZoom({ x: 0, y: 0, width: 600, height: 180 }, { width: 1920, height: 1080 })).toBe(6);
    });

    it('falls back to the base zoom on a degenerate painting or view', () => {
        expect(arenaFillZoom({ x: 0, y: 0, width: 0, height: 352 }, { width: 1920, height: 1080 })).toBe(5);
        expect(arenaFillZoom({ x: 0, y: 0, width: 432, height: 352 }, { width: 0, height: 0 })).toBe(5);
    });
});
