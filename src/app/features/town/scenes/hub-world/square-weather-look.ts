import type Phaser from 'phaser';
import type { SquareWeather } from '../../../story/lib/square-weather';
import { STORY_LIGHT_DEPTH } from '../../../story/scenes/story-staging';
import { RainField } from '../../../dungeon/lib/weather/rain-field';
import { WEATHER_PIXEL_SCALE } from '../../../dungeon/lib/weather/weather-overlay';
import { TEXTURE_FILTER } from '../../../../shared/lib/lighting/lighting-textures';
import {
    SQUARE_WEATHER_LOOK,
    type SquareCloudLook,
    type WeatherTint,
} from '../../config/square-weather.config';

/**
 * Movement 3's two weathers over the square, drawn (doc 68 §2.5 A2-3a,
 * owner R16 point 37). The square mounts it for the day on every entry,
 * and the Two weathers scene mounts the weather its lines describe before
 * the first line. The numbers are `SQUARE_WEATHER_LOOK`'s.
 *
 * - **Rain**: a cool overcast tint, and the dungeon's `RainField` (streaks
 *   with depth, and rings where some land) in a heavier profile. The field
 *   counts in canvas px and is drawn through one `Graphics` at `1 / zoom`,
 *   pinned to the camera's center (the zoom's fixed point), so a streak is
 *   the same size on screen at every zoom; its pixel scale grows with the
 *   canvas, so a 4K canvas gets streaks as thick as a 1080p one's look.
 * - **Heat**: the white haze, and clouds painted in code (no cloud art
 *   exists for the town; `SQUARE_CLOUD_ART_BRIEF`), soft white puffs baked
 *   once per texture manager and tinted per use: each a dark shade on the
 *   ground, which keeps to the map as the camera moves, and a pale
 *   silhouette of it higher up, toward the sun and with a little parallax.
 *   They drift across a loop of sky a little larger than the view, so the
 *   view always has some and none pops in.
 *
 * Under reduced motion both are still sheets: the streaks drawn once where
 * they are, no rings, and the clouds where they stand (the shade still
 * keeps to the ground under a moving camera; it never moves on its own).
 *
 * Every layer has scroll factor 0, sits at the story light's depths (over
 * the map and its actors, under the DOM dialog) and is taken down by
 * `destroy()`. Presentation only: the rain's stream is its own
 * (`Math.random` by default), never the gameplay RNG.
 */

export interface SquareWeatherLook {
    readonly weather: SquareWeather;
    /** The live rain field (the spec and a probe read it); null on a heat day. */
    readonly rain: RainField | null;
    /** How many clouds are up; 0 on a rain day. */
    readonly clouds: number;
    /** Step and redraw: `dtMs` is the scene's delta. */
    update(dtMs: number): void;
    destroy(): void;
}

export interface SquareWeatherOptions {
    reducedMotion: boolean;
    /** The rain's [0, 1) stream. */
    random?: () => number;
}

/** The rain layer, above the tints (`STORY_LIGHT_DEPTH + i`), where `lightScene`'s rain sits. */
export const SQUARE_RAIN_DEPTH = STORY_LIGHT_DEPTH + 5;
/** The clouds' shade over the ground and their silhouettes over it, under the rain's depth. */
export const SQUARE_CLOUD_SHADE_DEPTH = STORY_LIGHT_DEPTH + 3;
export const SQUARE_CLOUD_DEPTH = STORY_LIGHT_DEPTH + 4;

/**
 * ART BRIEF (not made yet; the clouds are drawn in code until it is). Three
 * soft top-down cloud silhouettes for the town, one PNG of three 160x96
 * cells: white and cream puffs, no outline, a feathered edge two px deep,
 * alpha painted in (the shade is the same art tinted 0x1c1a30). Flip
 * `shipped` once the key answers on the CDN, and draw the clouds from it in
 * `square-weather-look.ts` instead of the puffs. Never put it on
 * `PENDING_UPLOAD`.
 */
export const SQUARE_CLOUD_ART_BRIEF = {
    shipped: false,
    file: 'feature/town/clouds-top-down.png',
    cell: { w: 160, h: 96 },
    cells: 3,
} as const;

/** Canvas px per art px for the rain on a canvas `height` px tall: never under the dungeon's 2. */
export function rainPixelScale(height: number): number {
    return Math.max(WEATHER_PIXEL_SCALE, height / SQUARE_WEATHER_LOOK.rain.canvasPxPerPixelScale);
}

/** One puff of a cloud: offsets and radius as shares of the cloud's width. */
export interface CloudPuff {
    dx: number;
    dy: number;
    r: number;
}

/**
 * Cloud `i`'s puffs, from a fixed lattice (never `Math.random`: the
 * square looks the same on every screen and in every spec). A flat-ish
 * row of four to six round puffs, the middle ones biggest.
 */
export function cloudPuffs(i: number, heightShare = SQUARE_WEATHER_LOOK.heat.clouds.heightShare): CloudPuff[] {
    const count = 4 + (i % 3);
    const puffs: CloudPuff[] = [];
    for (let k = 0; k < count; k++) {
        const t = count === 1 ? 0.5 : k / (count - 1);
        // Biggest in the middle, small at the ends; a little uneven per cloud.
        const swell = Math.sin(Math.PI * (0.15 + 0.7 * t));
        const jitter = (((i * 7 + k * 13) % 10) / 10 - 0.5) * 0.08;
        const r = (heightShare / 2) * (0.55 + 0.45 * swell) + jitter * heightShare;
        puffs.push({
            dx: (t - 0.5) * (1 - heightShare * 0.6),
            dy: (((i * 5 + k * 3) % 7) / 7 - 0.5) * heightShare * 0.35,
            r: Math.max(0.08, r),
        });
    }
    return puffs;
}

/** Where cloud `i` starts on the unit loop, and how wide it is (world px). */
export function cloudSeat(i: number, look: SquareCloudLook = SQUARE_WEATHER_LOOK.heat.clouds): { u: number; v: number; width: number } {
    const u = (i * 0.61803 + 0.1) % 1;
    const v = (i * 0.41421 + 0.3) % 1;
    const [min, max] = look.width;
    return { u, v, width: min + (max - min) * (((i * 0.7548) % 1 + 1) % 1) };
}

/** `value` wrapped into `[low, low + period)`. */
export function wrapInto(value: number, low: number, period: number): number {
    if (!(period > 0)) return low;
    return low + (((value - low) % period) + period) % period;
}

/**
 * The view in scroll-factor-0 px: a scroll-factor-0 object at `p` is drawn
 * at `(p - width / 2) * zoom + width / 2`, so the screen shows
 * `width / zoom` of them round the middle.
 */
function viewSpan(camera: Phaser.Cameras.Scene2D.Camera): { x: number; y: number; w: number; h: number } {
    const zoom = camera.zoom || 1;
    const w = camera.width / zoom;
    const h = camera.height / zoom;
    return { x: camera.width / 2 - w / 2, y: camera.height / 2 - h / 2, w, h };
}

/**
 * Where a cloud is drawn, in scroll-factor-0 px: its seat on the loop,
 * moved by its drift so far, and by the camera's scroll times its
 * parallax (1 keeps to the ground). The loop is the view plus a cloud's
 * widest reach on every side, so a cloud leaves one edge wholly before it
 * comes back in at the other.
 */
export function cloudScreenPoint(
    seat: { u: number; v: number },
    drifted: { x: number; y: number },
    camera: Pick<Phaser.Cameras.Scene2D.Camera, 'width' | 'height' | 'zoom' | 'scrollX' | 'scrollY'>,
    parallax: number,
    margin: number,
): { x: number; y: number } {
    const view = viewSpan(camera as Phaser.Cameras.Scene2D.Camera);
    const periodX = view.w + 2 * margin;
    const periodY = view.h + 2 * margin;
    return {
        x: wrapInto(view.x - margin + seat.u * periodX + drifted.x - camera.scrollX * parallax, view.x - margin, periodX),
        y: wrapInto(view.y - margin + seat.v * periodY + drifted.y - camera.scrollY * parallax, view.y - margin, periodY),
    };
}

interface Cloud {
    seat: { u: number; v: number; width: number };
    shade: Phaser.GameObjects.Image;
    silhouette: Phaser.GameObjects.Image;
}

/** Mount `weather`'s look over `scene`'s main camera. */
export function mountSquareWeather(scene: Phaser.Scene, weather: SquareWeather, opts: SquareWeatherOptions): SquareWeatherLook {
    const still = opts.reducedMotion;
    const parts: Phaser.GameObjects.GameObject[] = [];
    const look = weather === 'rain' ? SQUARE_WEATHER_LOOK.rain : SQUARE_WEATHER_LOOK.heat;
    addTints(scene, look.tints, parts);

    let rainLayer: { field: RainField; graphics: Phaser.GameObjects.Graphics; pixelScale: number } | null = null;
    const clouds: Cloud[] = [];
    const drifted = { x: 0, y: 0 };

    if (weather === 'rain') {
        rainLayer = mountRain(scene, still, opts.random ?? Math.random);
        if (rainLayer) parts.push(rainLayer.graphics);
    } else {
        const cloudLook = SQUARE_WEATHER_LOOK.heat.clouds;
        for (let i = 0; i < cloudLook.count; i++) {
            const seat = cloudSeat(i, cloudLook);
            const puffs = cloudPuffs(i, cloudLook.heightShare);
            const art = cloudTexture(scene, i, puffs, seat.width);
            if (!art) break;
            const shade = cloudImage(scene, art.key, cloudLook.shade, SQUARE_CLOUD_SHADE_DEPTH);
            const silhouette = cloudImage(scene, art.key, cloudLook.silhouette, SQUARE_CLOUD_DEPTH);
            parts.push(shade, silhouette);
            clouds.push({ seat, shade, silhouette });
        }
    }

    const placeClouds = () => {
        const camera = scene.cameras.main;
        const cloudLook = SQUARE_WEATHER_LOOK.heat.clouds;
        const reach = cloudLook.width[1] + Math.hypot(cloudLook.silhouette.offset.x, cloudLook.silhouette.offset.y);
        for (const cloud of clouds) {
            const at = cloudScreenPoint(cloud.seat, drifted, camera, 1, reach);
            cloud.shade.setPosition(at.x, at.y);
            const high = cloudScreenPoint(cloud.seat, drifted, camera, cloudLook.silhouette.parallax, reach);
            cloud.silhouette.setPosition(high.x + cloudLook.silhouette.offset.x, high.y + cloudLook.silhouette.offset.y);
        }
    };
    placeClouds();

    let drawnKey = '';
    return {
        weather,
        rain: rainLayer?.field ?? null,
        clouds: clouds.length,
        update(dtMs: number) {
            if (rainLayer) {
                const camera = scene.cameras.main;
                const key = `${camera.width}x${camera.height}@${camera.zoom}`;
                // A still sheet only redraws when the canvas or the zoom changed.
                if (still && key === drawnKey) return;
                drawnKey = key;
                rainLayer.field.resize(camera.width, camera.height);
                if (!still) rainLayer.field.step(dtMs);
                drawRain(scene, rainLayer.field, rainLayer.graphics, rainLayer.pixelScale);
                return;
            }
            if (!still) {
                const seconds = Math.min(Math.max(0, dtMs), 100) / 1000;
                drifted.x += SQUARE_WEATHER_LOOK.heat.clouds.drift.x * seconds;
                drifted.y += SQUARE_WEATHER_LOOK.heat.clouds.drift.y * seconds;
            }
            placeClouds();
        },
        destroy() {
            for (const part of parts) {
                scene.tweens?.killTweensOf(part);
                part.destroy();
            }
            parts.length = 0;
            clouds.length = 0;
            rainLayer = null;
        },
    };
}

function addTints(scene: Phaser.Scene, tints: readonly WeatherTint[], parts: Phaser.GameObjects.GameObject[]): void {
    const camera = scene.cameras.main;
    tints.forEach((layer, i) =>
        parts.push(
            scene.add
                .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, layer.color)
                .setScrollFactor(0)
                .setDepth(STORY_LIGHT_DEPTH + i)
                .setAlpha(layer.alpha),
        ),
    );
}

function mountRain(
    scene: Phaser.Scene,
    still: boolean,
    random: () => number,
): { field: RainField; graphics: Phaser.GameObjects.Graphics; pixelScale: number } {
    const camera = scene.cameras.main;
    const look = SQUARE_WEATHER_LOOK.rain;
    const pixelScale = rainPixelScale(camera.height);
    // The look's velocity is for the dungeon's pixel scale; a bigger canvas falls as far in a second.
    const speedUp = pixelScale / WEATHER_PIXEL_SCALE;
    const field = new RainField({
        profile: look.profile,
        velocity: { x: look.velocity.x * speedUp, y: look.velocity.y * speedUp },
        pixelScale,
        random,
        reducedMotion: still,
    });
    const graphics = scene.add
        .graphics()
        .setScrollFactor(0)
        .setDepth(SQUARE_RAIN_DEPTH)
        .setAlpha(look.alpha)
        .setName('square-weather:rain');
    field.resize(camera.width, camera.height);
    drawRain(scene, field, graphics, pixelScale);
    return { field, graphics, pixelScale };
}

/** The field in canvas px: the graphics sits at the camera's center at `1 / zoom` (the dungeon layer's idiom). */
function drawRain(scene: Phaser.Scene, field: RainField, graphics: Phaser.GameObjects.Graphics, pixelScale: number): void {
    const camera = scene.cameras.main;
    const zoom = camera.zoom || 1;
    graphics.setPosition(camera.width / 2, camera.height / 2).setScale(1 / zoom);
    const ox = camera.width / 2;
    const oy = camera.height / 2;
    const { color, thickness } = SQUARE_WEATHER_LOOK.rain.profile;
    const width = thickness * pixelScale;
    graphics.clear();
    for (const drop of field.drops) {
        const alpha = field.dropAlpha(drop);
        if (alpha <= 0) continue;
        const tail = field.tail(drop);
        graphics.lineStyle(width, color, alpha);
        graphics.lineBetween(tail.x - ox, tail.y - oy, drop.x - ox, drop.y - oy);
    }
    for (const splash of field.splashes) {
        const { radius, alpha } = field.splashShape(splash);
        if (alpha <= 0) continue;
        graphics.lineStyle(width, color, alpha * 0.8);
        // Flat: the cobbles are seen from above at a slant.
        graphics.strokeEllipse(splash.x - ox, splash.y - oy, radius * 2, radius);
    }
}

/** The texture key of cloud `i`'s puffs, white (each use tints it). */
export function cloudTextureKey(i: number): string {
    return `square-weather:cloud:${i}`;
}

/**
 * Bake cloud `i` once per texture manager: its puffs as soft white radial
 * falloffs on one canvas, so where puffs overlap the cloud gets denser but
 * the drawn object's alpha is still one flat alpha over the whole of it.
 * Linear, so its edge stays soft at the square's zoom. Null when there is
 * no canvas to paint (a spec's scene double): the day keeps its tint only.
 */
function cloudTexture(scene: Phaser.Scene, i: number, puffs: readonly CloudPuff[], width: number): { key: string; w: number; h: number } | null {
    const key = cloudTextureKey(i);
    const textures = scene.textures;
    if (!textures || typeof document === 'undefined') return null;
    // Room for the widest puff's rim on every side.
    const reach = Math.max(...puffs.map(puff => Math.max(Math.abs(puff.dx) * width + puff.r * width, Math.abs(puff.dy) * width + puff.r * width)));
    const w = Math.ceil(2 * reach) + 2;
    const h = w;
    if (textures.exists(key)) return { key, w, h };
    try {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        for (const puff of puffs) {
            const x = w / 2 + puff.dx * width;
            const y = h / 2 + puff.dy * width;
            const r = puff.r * width;
            const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
            gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
            gradient.addColorStop(0.6, 'rgba(255,255,255,0.7)');
            gradient.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = gradient;
            ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
        }
        const texture = textures.addCanvas(key, canvas);
        if (!texture) return null;
        texture.setFilter(TEXTURE_FILTER.linear);
        return { key, w, h };
    } catch {
        return null;
    }
}

/** One use of a cloud's art: tinted, at its alpha, pinned like every layer here. */
function cloudImage(scene: Phaser.Scene, key: string, tint: WeatherTint, depth: number): Phaser.GameObjects.Image {
    return scene.add.image(0, 0, key).setScrollFactor(0).setDepth(depth).setTint(tint.color).setAlpha(tint.alpha);
}
