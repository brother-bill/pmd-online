import type Phaser from 'phaser';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { UI_PHONE_MAX_SHORT_SIDE_PX } from '../../../../shared/config/ui-scale.config';
import { HUD_BANDS, ROOM_CELL_PX, WALL_ROWS_ABOVE } from '../restaurant-map';
import type { RestaurantLayout } from '../restaurant-map';

/**
 * The café's camera (doc 45 §4.4; the owner on phones, 2026-11-06: "not sure
 * how the art will look on mobile, will probably be hard to see most
 * things, need to consolidate there").
 *
 * - **The room** wherever the whole of it is legible: every launch layout at
 *   its integer zoom (×4 on 1920×1080), placed between the HUD's bars
 *   (`HUD_BANDS`). That is any desktop window and a tablet.
 * - **Close** on a small screen, where the room whole would draw an art
 *   pixel under `ROOM_MIN_ART_CSS_PX` CSS px (a phone either way up: ~0.7 px
 *   upright, ~1.6 px on its side): the camera follows the local chef at the
 *   smallest integer zoom that draws an art pixel at least
 *   `CLOSE_ART_CSS_PX` CSS px, the chef held in the part of the view the
 *   compact HUD bar does not cover. **Glance** (the HUD's eye button) shows
 *   the whole room again while it is on, at whatever zoom fits it.
 *
 * Integer zooms only, so every art pixel is a whole number of screen pixels
 * and nothing shimmers as the camera moves. Decided again whenever the
 * canvas changes size (a phone turned round, a window resized).
 */

/** Below this many CSS px an art pixel is too small to read a dish by: go close. */
export const ROOM_MIN_ART_CSS_PX = 2;
/** The close camera's floor: an art pixel at least this many CSS px (the brief's ≥ 2.5). */
export const CLOSE_ART_CSS_PX = 2.5;
/**
 * The compact HUD bar's height in CSS px (the phone HUD), which the close
 * camera keeps the chef under: one row on a phone on its side, and on a
 * narrow one the orders have a row of their own under the clock.
 */
export const COMPACT_BAR = { oneRow: 56, twoRows: 104, twoRowsUpTo: UI_PHONE_MAX_SHORT_SIDE_PX } as const;
export function compactBarCssPx(cssWidth: number): number {
    return cssWidth <= COMPACT_BAR.twoRowsUpTo ? COMPACT_BAR.twoRows : COMPACT_BAR.oneRow;
}
/** How much of the way to its target the close camera moves each frame. */
const FOLLOW_LERP = 0.18;

export interface CafeFrameInput {
    /** The canvas on screen, CSS px. */
    cssW: number;
    cssH: number;
    /** The game's internal size (1080 tall, `game-aspect.ts`). */
    gameW: number;
    gameH: number;
    /** The layout's integer room zoom (`roomZoom`). */
    roomZoom: number;
    cols: number;
    rows: number;
}

export interface CafeFrame {
    mode: 'room' | 'close';
    /** The zoom the camera uses in this mode. */
    zoom: number;
    /** The zoom that fits the whole room in the canvas (what Glance shows when close). */
    fitZoom: number;
    /** CSS px per art px at `zoom`. */
    artCssPx: number;
}

/** Room or close, and at what zoom. Pure, so a spec can sweep every phone. */
export function cafeFrame(input: CafeFrameInput): CafeFrame {
    const cssPerGame = input.cssH > 0 ? input.cssH / input.gameH : 1;
    const roomArt = input.roomZoom * cssPerGame;
    const drawnH = (input.rows + WALL_ROWS_ABOVE) * ROOM_CELL_PX;
    const fitZoom = Math.max(1, Math.floor(Math.min(input.gameW / (input.cols * ROOM_CELL_PX), input.gameH / drawnH)));
    // The room whole needs its zoom to fit the game's WIDTH too: an upright
    // tablet's portrait fill (game-aspect.ts) is narrower than 16:9, and the
    // layout's zoom is sized for the 1920-wide design canvas.
    const fitsWide = input.cols * ROOM_CELL_PX * input.roomZoom <= input.gameW;
    if (roomArt >= ROOM_MIN_ART_CSS_PX && fitsWide) return { mode: 'room', zoom: input.roomZoom, fitZoom, artCssPx: roomArt };
    const zoom = Math.max(input.roomZoom, Math.ceil(CLOSE_ART_CSS_PX / cssPerGame - 1e-9));
    return { mode: 'close', zoom, fitZoom, artCssPx: zoom * cssPerGame };
}

/**
 * Where the close camera centres to keep the chef in view: the target,
 * lifted by half the compact bar (so the chef sits in the middle of what the
 * bar leaves), clamped so the view never runs past the room — and a room
 * narrower or shorter than the view is centred on that axis.
 */
export function closeCentre(
    target: MapPoint,
    view: { w: number; h: number },
    room: { x: number; y: number; w: number; h: number },
    barWorld: number,
): MapPoint {
    const axis = (want: number, size: number, lo: number, span: number) =>
        span <= size ? lo + span / 2 : Math.min(Math.max(want, lo + size / 2), lo + span - size / 2);
    // Vertically the view is what the bar leaves: its middle sits half a bar below the camera's.
    return {
        x: axis(target.x, view.w, room.x, room.w),
        y: axis(target.y, view.h - barWorld, room.y, room.h) - barWorld / 2,
    };
}

export interface CafeCameraHost {
    scene: Phaser.Scene;
    layout: RestaurantLayout;
    /** The local chef (or the lobby walker); null = nobody to follow. */
    target: () => MapPoint | null;
    /** The HUD's Glance is on. */
    glance: () => boolean;
    /** The zoom changed: world text re-rasters at it. */
    onZoom: (zoom: number) => void;
    /** The HUD's layout follows the camera's: the compact bar while close. */
    onCompact: (compact: boolean) => void;
}

export class CafeCamera {
    private frame?: CafeFrame;
    private size = '';
    private zoom = 0;
    private placed = false;

    constructor(private readonly host: CafeCameraHost) {}

    /** The room's drawn rect, world px: the grid and the wall row above it. */
    private room(): { x: number; y: number; w: number; h: number } {
        const { w, h } = this.host.layout;
        return { x: 0, y: -WALL_ROWS_ABOVE * ROOM_CELL_PX, w: w * ROOM_CELL_PX, h: (h + WALL_ROWS_ABOVE) * ROOM_CELL_PX };
    }

    /** Decide the mode again (the canvas changed size, or a new room). */
    reframe(): void {
        const { scene, layout } = this.host;
        const display = scene.scale.displaySize;
        this.size = `${display.width}x${display.height}x${scene.scale.width}`;
        this.frame = cafeFrame({
            cssW: display.width,
            cssH: display.height,
            gameW: scene.scale.width,
            gameH: scene.scale.height,
            roomZoom: layout.zoom,
            cols: layout.w,
            rows: layout.h,
        });
        this.host.onCompact(this.frame.mode === 'close');
        this.placed = false;
        this.update();
    }

    /** Once a frame. */
    update(): void {
        const { scene } = this.host;
        const display = scene.scale.displaySize;
        if (`${display.width}x${display.height}x${scene.scale.width}` !== this.size) {
            this.reframe();
            return;
        }
        const frame = this.frame;
        if (!frame) return;
        const camera = scene.cameras.main;
        const room = this.room();
        const close = frame.mode === 'close' && !this.host.glance();
        const zoom = close ? frame.zoom : frame.mode === 'close' ? frame.fitZoom : frame.zoom;
        if (zoom !== this.zoom) {
            this.zoom = zoom;
            camera.stopFollow();
            camera.removeBounds();
            camera.setZoom(zoom);
            camera.roundPixels = true;
            this.host.onZoom(zoom);
            this.placed = false;
        }
        let centre: MapPoint;
        if (close) {
            const target = this.host.target();
            const bar = (compactBarCssPx(display.width) * (scene.scale.height / Math.max(1, display.height))) / zoom;
            centre = closeCentre(target ?? { x: room.x + room.w / 2, y: room.y + room.h / 2 }, {
                w: camera.width / zoom,
                h: camera.height / zoom,
            }, room, bar);
        } else if (frame.mode === 'room') {
            // Between the bars: the free band's middle is (top + (H − bottom)) / 2 on screen.
            const lift = (HUD_BANDS.top - HUD_BANDS.bottom) / 2 / zoom;
            centre = { x: room.x + room.w / 2, y: room.y + room.h / 2 - lift };
        } else {
            centre = { x: room.x + room.w / 2, y: room.y + room.h / 2 };
        }
        // Phaser zooms about the camera's middle, so the scroll that centres a point is that point less half the camera.
        const sx = centre.x - camera.width / 2;
        const sy = centre.y - camera.height / 2;
        if (!this.placed || !close || prefersReducedMotion()) {
            camera.setScroll(sx, sy);
            this.placed = true;
            return;
        }
        camera.setScroll(camera.scrollX + (sx - camera.scrollX) * FOLLOW_LERP, camera.scrollY + (sy - camera.scrollY) * FOLLOW_LERP);
    }

    /** The mode in force (for `__pmdTestApi` and the HUD). */
    get current(): CafeFrame | undefined {
        return this.frame;
    }
}
