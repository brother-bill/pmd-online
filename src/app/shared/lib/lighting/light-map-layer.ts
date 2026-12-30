import Phaser from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { lightFalloff, lightMapAt, lightMapIdle, lightMapKey, lightMapRedrawDue, lightMapRegionCovers, lightMapStructure, quantiseLevel } from './light-map';
import type { LightMapRegion, LightSource, Rgb } from './light-map';
import { withoutStrayTexture } from '../rendering/stray-texture';

/** How the map is drawn on this renderer (`LightMapLayer.mode`). */
export type LightMapMode = 'map' | 'flat' | 'off';

export interface LightMapLayerOptions {
    /** The world the map covers, in world px (the map's own size). */
    readonly width: number;
    readonly height: number;
    /**
     * The map's top-left corner in world px (0, 0 when absent): a room whose
     * art stands above y = 0 (the café's back wall) covers it too. Lights
     * and `sample` stay in world px.
     */
    readonly x?: number;
    readonly y?: number;
    /** Over everything lit, under the world's UI (signposts, prompts, names). */
    readonly depth: number;
    /**
     * Regions held at full bright on every redraw, after the lights (a
     * zone's lava, `ZoneNight`): white in the map, so the art there keeps
     * its own colour at night. They are static for the layer's life. Not
     * drawn by the `flat` fallback, which has no shape to cut.
     */
    readonly fullBright?: readonly LightMapRegion[];
    /**
     * Ground no light reaches (the Landing's open sea, which mirrors a lamp
     * rather than being lit by it): a white picture of it, laid over the
     * lights in the ambient's own colour. A light marked `overWater` goes on
     * after it. WebGL only: the Canvas renderer cannot tint a stamp, so
     * there the lights fall on it too.
     */
    readonly shade?: { readonly texture: string; readonly x: number; readonly y: number };
}

/** What a probe reads back (`__pmdTestApi.squareV5`). */
export interface LightMapReport {
    readonly mode: LightMapMode;
    readonly visible: boolean;
    readonly ambient: number;
    readonly lit: number;
    readonly redraws: number;
    readonly width: number;
    readonly height: number;
    /** How many full-bright regions the map holds (`LightMapLayerOptions.fullBright`). */
    readonly fullBright: number;
}

/**
 * The full-bright regions as one white Graphics, built off the display list
 * for the render texture to draw: each outline cut into triangles around its
 * holes by Phaser's earcut. Null where the scene cannot make one (a spec's
 * fake scene), and the map is then drawn without them.
 */
function fullBrightGraphics(scene: Phaser.Scene, regions: readonly LightMapRegion[]): Phaser.GameObjects.Graphics | null {
    if (regions.length === 0) return null;
    const graphics = scene.make?.graphics?.({}, false);
    if (!graphics) return null;
    graphics.fillStyle(0xffffff, 1);
    const earcut = (Phaser as unknown as { Geom?: { Polygon?: { Earcut?: (data: number[], holes?: number[], dim?: number) => number[] } } })
        .Geom?.Polygon?.Earcut;
    for (const region of regions) {
        const rings = [region.outline, ...(region.holes ?? [])];
        if (!earcut) {
            // No triangulator: the outline whole, holes lit over (never in this build's Phaser).
            graphics.fillPoints(region.outline.map(p => ({ x: p.x, y: p.y })) as Phaser.Math.Vector2[], true);
            continue;
        }
        const data: number[] = [];
        const holes: number[] = [];
        for (const [index, ring] of rings.entries()) {
            if (index > 0) holes.push(data.length / 2);
            for (const p of ring) data.push(p.x, p.y);
        }
        const indices = earcut(data, holes, 2);
        for (let i = 0; i + 2 < indices.length; i += 3) {
            const [a, b, c] = [indices[i] * 2, indices[i + 1] * 2, indices[i + 2] * 2];
            graphics.fillTriangle(data[a], data[a + 1], data[b], data[b + 1], data[c], data[c + 1]);
        }
    }
    return graphics;
}

/**
 * One light's stamp: its colour × smooth radial falloff × strength, baked
 * once per (radius, colour, strength, falloff) and shared by every map in
 * the game. The colour is IN the texels rather than a stamp tint, because the
 * Canvas renderer cannot tint a stamp: baked, the map is the same on both.
 * Drawn at a whole-pixel spot, 1:1 at rest (the map's texels are then the
 * stamp's texels exactly: `lightMapAt` is that maths) and scaled a few
 * percent while a lamp's reach breathes, so it is LINEAR: a scaled smooth
 * gradient, sampled between its texels, stays smooth.
 */
export function lightStampTexture(
    textures: Phaser.Textures.TextureManager,
    radius: number,
    colour: number,
    strength: number,
    soft = false,
): string {
    const r = Math.max(1, Math.round(radius));
    const key = `light-map:${r}:${colour.toString(16)}:${Math.round(strength * 100)}:${soft ? 'soft' : 'smooth'}:${BALANCE.lightMap.falloffPower}:${BALANCE.lightMap.rimFade}`;
    if (textures.exists(key)) return key;
    const size = r * 2;
    const canvas = textures.createCanvas(key, size, size);
    if (!canvas) return key;
    const ctx = canvas.getContext();
    const image = ctx.createImageData(size, size);
    const [cr, cg, cb] = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const k = Math.min(1, lightFalloff(Math.hypot(x + 0.5 - r, y + 0.5 - r), r, soft) * strength);
            // Laid over the ambient by its alpha: dst = dst × (1 − a) + rgb × a.
            image.data.set([cr, cg, cb, Math.round(k * 255)], (y * size + x) * 4);
        }
    }
    ctx.putImageData(image, 0, 0);
    canvas.refresh();
    canvas.setFilter(Phaser.Textures.FilterMode.LINEAR);
    return key;
}

/** The light map each scene draws, while it stands (`worldLightOn`). */
const sceneMaps = new WeakMap<object, LightMapLayer>();

/** What `worldLightOn` reads off a world sprite: where it stands, its depth and its tint. */
export interface LitWorldSprite {
    readonly x: number;
    readonly y: number;
    readonly depth: number;
    readonly tintTopLeft: number;
}

/**
 * The light a world sprite is drawn under now, per channel (1 is untouched):
 * its own tint, which is the outdoor grade `TownLighting` gave it, times the
 * scene's light map at `at` (its feet, say), when the map is drawn over it.
 *
 * Over means a greater depth. At an equal depth the display list decides,
 * which is how a cutscene's cast, spawned after the night, once drew over it
 * (owner 2026-11-06), so a tie counts as NOT covered. Two sprites that
 * resolve equal here look lit alike on screen, short of their own pixels.
 */
export function worldLightOn(scene: object, sprite: LitWorldSprite, at: { x: number; y: number } = sprite): Rgb {
    const tint = sprite.tintTopLeft;
    const own = { r: ((tint >> 16) & 255) / 255, g: ((tint >> 8) & 255) / 255, b: (tint & 255) / 255 };
    const map = sceneMaps.get(scene);
    if (!map?.onScreen() || !(map.depth > sprite.depth)) return own;
    const light = map.sample(at.x, at.y);
    return { r: own.r * light.r, g: own.g * light.g, b: own.b * light.b };
}

/**
 * The light map, drawn (`light-map.ts` is the maths).
 *
 * A world-space `RenderTexture` the size of the map, MULTIPLY-blended over
 * the world at `depth`: each redraw clears it to the ambient colour and lays
 * each lit light's stamp over it at its level. It redraws only when the ambient or a
 * light's quantised level changes, and hides by day with nothing lit.
 *
 * Why a render texture and not a camera filter: a camera filter is
 * screen-space and WebGL-only, and it would light the world's UI with the
 * world (a signpost, a name, a bubble), which this must not; the texture is
 * one more object in the display list, so the depth says what it covers.
 * Not Light2D either: that lights per pixel through a normal-map pipeline
 * every sprite must opt into, and costs a lighting pass every frame where
 * this map redraws only when a light's level moves.
 *
 * Fallbacks, each clean: a renderer that cannot make the texture (`flat`)
 * gets one MULTIPLY rectangle of the ambient — the night as the shipped town
 * has it, the lamps' and windows' own glows still drawn, nothing lit around
 * them; no `add` at all (a spec's fake scene) is `off`.
 */
export class LightMapLayer {
    private rt?: Phaser.GameObjects.RenderTexture;
    private flat?: Phaser.GameObjects.Rectangle;
    private bright?: Phaser.GameObjects.Graphics;
    private drawn: { key: string; structure: string; at: number } | null = null;
    private ambient = 0xffffff;
    private lights: readonly LightSource[] = [];
    private redraws = 0;
    private dead = false;
    readonly mode: LightMapMode;

    /** The map's world origin (`LightMapLayerOptions.x`, `y`). */
    private get ox(): number {
        return this.opts.x ?? 0;
    }
    private get oy(): number {
        return this.opts.y ?? 0;
    }

    constructor(private readonly scene: Phaser.Scene, private readonly opts: LightMapLayerOptions) {
        this.mode = this.build();
        sceneMaps.set(scene, this);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
    }

    private build(): LightMapMode {
        const { width, height, depth } = this.opts;
        try {
            const rt = withoutStrayTexture(this.scene, () => this.scene.add?.renderTexture?.(this.ox, this.oy, Math.ceil(width), Math.ceil(height)));
            if (rt) {
                rt.setOrigin(0, 0).setDepth(depth).setName('light-map').setBlendMode(Phaser.BlendModes.MULTIPLY).setVisible(false);
                // NEAREST, on the art's own pixel grid. The smooth stamps step
                // by under 1/16 a world px, which reads as a gradient at the
                // square's zoom; LINEAR measured ~3-6ms a frame dearer under
                // software GL (2026-10-24) for no visible gain.
                rt.texture?.setFilter?.(Phaser.Textures.FilterMode.NEAREST);
                this.rt = rt;
                this.bright = fullBrightGraphics(this.scene, this.opts.fullBright ?? []) ?? undefined;
                return 'map';
            }
        } catch {
            this.rt?.destroy();
            this.rt = undefined;
        }
        try {
            const flat = this.scene.add?.rectangle?.(this.ox, this.oy, width, height, 0xffffff, 1);
            if (flat) {
                flat.setOrigin(0, 0).setDepth(depth).setName('light-map:flat').setBlendMode(Phaser.BlendModes.MULTIPLY).setVisible(false);
                this.flat = flat;
                return 'flat';
            }
        } catch {
            this.flat = undefined;
        }
        return 'off';
    }

    /** Draw this frame's map: `ambient` (0xrrggbb) and the lights as they are now, at scene time `now`. */
    update(ambient: number, lights: readonly LightSource[], now = 0): void {
        if (this.dead) return;
        this.ambient = ambient & 0xffffff;
        this.lights = lights;
        const idle = lightMapIdle(this.ambient, lights);
        if (this.flat) {
            this.flat.setVisible(!idle).setFillStyle(this.ambient, 1);
            return;
        }
        const rt = this.rt;
        if (!rt) return;
        rt.setVisible(!idle);
        if (idle) return;
        const next = { key: lightMapKey(this.ambient, lights), structure: lightMapStructure(this.ambient, lights) };
        if (!lightMapRedrawDue(this.drawn, next, now)) return;
        this.drawn = { ...next, at: now };
        this.redraws++;
        rt.clear();
        rt.fill(this.ambient, 1);
        const shade = this.opts.shade && this.canShade() ? this.opts.shade : undefined;
        const ordered = shade ? [...lights.filter(light => !light.overWater), null, ...lights.filter(light => light.overWater)] : lights;
        for (const light of ordered) {
            if (!light) {
                rt.stamp(shade!.texture, undefined, shade!.x - this.ox, shade!.y - this.oy, { tint: this.ambient, originX: 0, originY: 0 });
                continue;
            }
            const level = quantiseLevel(light.level);
            if (!(level > 0) || !(light.radius > 0)) continue;
            // One stamp per light at its BASE radius, drawn scaled to the
            // radius it has this frame: a lamp's pool breathes a few percent
            // with its flame (`BALANCE.lampLights.flickerReach`), and a
            // texture per quarter pixel of that would be a bake per redraw.
            const base = light.baseRadius ?? light.radius;
            const stamp = lightStampTexture(this.scene.textures, base, light.colour, light.strength, light.soft);
            const scale = light.radius / Math.max(1, Math.round(base));
            rt.stamp(stamp, undefined, Math.round(light.x - this.ox), Math.round(light.y - this.oy), {
                alpha: Math.min(1, level),
                blendMode: Phaser.BlendModes.NORMAL,
                originX: 0.5,
                originY: 0.5,
                ...(Math.abs(scale - 1) > 1e-6 ? { scale } : {}),
            });
        }
        // Last, so no light's colour is laid over it: what gives light is
        // never in the dark, and never tinted by its own pool either.
        if (this.bright && (this.ox !== 0 || this.oy !== 0)) rt.draw(this.bright, -this.ox, -this.oy);
        else if (this.bright) rt.draw(this.bright);
        rt.render();
    }

    private canShade(): boolean {
        const gl = (this.scene.game?.renderer as { gl?: unknown } | undefined)?.gl;
        return !!gl && this.scene.textures.exists(this.opts.shade!.texture);
    }

    /** What the map holds at world `x, y` now (the maths, not a GPU read). */
    sample(x: number, y: number): Rgb {
        if (this.mode === 'off' || lightMapIdle(this.ambient, this.lights)) return { r: 1, g: 1, b: 1 };
        if (this.bright && lightMapRegionCovers(x, y, this.opts.fullBright ?? [])) return { r: 1, g: 1, b: 1 };
        return this.mode === 'flat' ? lightMapAt(x, y, this.ambient, []) : lightMapAt(x, y, this.ambient, this.lights);
    }

    /** Where the map draws: everything under this depth is in its light. */
    get depth(): number {
        return this.opts.depth;
    }

    /** Is the map on screen now (false by day, and while hidden)? */
    onScreen(): boolean {
        return Boolean(this.rt?.visible ?? this.flat?.visible);
    }

    report(): LightMapReport {
        return {
            mode: this.mode,
            visible: this.onScreen(),
            ambient: this.ambient,
            lit: this.lights.filter(light => light.level > 0).length,
            redraws: this.redraws,
            width: this.opts.width,
            height: this.opts.height,
            fullBright: this.bright ? (this.opts.fullBright ?? []).length : 0,
        };
    }

    /** Hide (a cutscene that wants the day art, a suspended scene). */
    setVisible(visible: boolean): void {
        if (!visible) {
            this.rt?.setVisible(false);
            this.flat?.setVisible(false);
            this.drawn = null;
        }
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        if (sceneMaps.get(this.scene) === this) sceneMaps.delete(this.scene);
        this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.rt?.destroy();
        this.flat?.destroy();
        this.bright?.destroy();
        this.rt = undefined;
        this.flat = undefined;
        this.bright = undefined;
    };
}
