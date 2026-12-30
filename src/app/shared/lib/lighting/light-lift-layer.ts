import Phaser from 'phaser';
import { isCanvasRenderer } from '../rendering/canvas-renderer';
import { LIFT_NEUTRAL, LIFT_TINT, encodeLift, liftGain } from './light-lift';
import { colourOf, lightMapAt, lightMapKey, lightMapRedrawDue, lightMapStructure, quantiseLevel, rgbOf, type LightSource, type Rgb } from './light-map';
import { lightStampTexture } from './light-map-layer';

const modes = new WeakMap<object, number>();
/** Counts the Canvas bakes, so two layers never share a texture's key. */
let bakes = 0;

/**
 * The multiply that can brighten: twice the texture times the picture, the
 * picture's alpha kept. Phaser's own MULTIPLY only darkens. One mode a
 * renderer, appended as `lightingCrossfadeMode` does; null where there is no
 * WebGL.
 */
export function liftBlendMode(scene: Phaser.Scene): number | null {
    const renderer = scene.game?.renderer;
    if (!renderer || !('gl' in renderer)) return null;
    const cached = modes.get(renderer);
    if (cached !== undefined) return cached;
    try {
        const { gl } = renderer;
        const mode = renderer.blendModes.push({
            ...renderer.blendModes[Phaser.BlendModes.NORMAL],
            func: [gl.DST_COLOR, gl.SRC_COLOR, gl.ZERO, gl.ONE],
        }) - 1;
        modes.set(renderer, mode);
        return mode;
    } catch {
        return null;
    }
}

export interface LightLiftLayerOptions {
    /** The world box the lights reach, in whole world px. */
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** Over everything lit, under the world's UI. */
    readonly depth: number;
    /** The night's color a Canvas game bakes its light against (Canvas has no tint to follow the hour with). */
    readonly canvasAmbient: Rgb;
}

/**
 * Lamplight over a map with no light map of its own (`light-lift.ts` is the
 * maths, and why).
 *
 * On WebGL: a render texture the size of the lights' own box, cleared to "no
 * change" and stamped with each light by the light map's own falloff, then
 * drawn twice with `liftBlendMode`. It is redrawn only when a light or the
 * night changes, a flicker no more often than the light map's, and is hidden
 * with nothing lit.
 *
 * On Canvas (`canvas-renderer.ts`): the night there is one MULTIPLY rectangle,
 * and the browser has a brightening blend of its own, color dodge
 * (`picture / (1 - texel)`). So all the lights together, as the light map
 * would hold them over the darkest night, are baked once into two plain
 * images, a dodge for what they raise and a multiply for what they lower,
 * and shown as strongly as the lights are lit.
 */
export class LightLiftLayer {
    private rt?: Phaser.GameObjects.RenderTexture;
    private again?: Phaser.GameObjects.Image;
    private canvas?: readonly Phaser.GameObjects.Image[];
    private baked: string[] = [];
    private readonly mode: number | null;
    private readonly onCanvas: boolean;
    private drawn: { key: string; structure: string; at: number } | null = null;
    private dead = false;

    constructor(private readonly scene: Phaser.Scene, private readonly opts: LightLiftLayerOptions) {
        this.onCanvas = isCanvasRenderer(scene);
        this.mode = this.onCanvas ? null : liftBlendMode(scene);
        scene.events?.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
    }

    /** Lay the lights as they are now over a night of `ambient`, at scene time `now`. */
    update(ambient: Rgb, lights: readonly LightSource[], now = 0): void {
        if (this.dead) return;
        if (this.onCanvas) this.updateCanvas(lights);
        else if (this.mode !== null) this.updateMap(ambient, lights, now);
    }

    private updateMap(ambient: Rgb, lights: readonly LightSource[], now: number): void {
        const lit = lights.some(light => quantiseLevel(light.level) > 0);
        if (!lit) {
            this.rt?.setVisible(false);
            this.again?.setVisible(false);
            this.drawn = null;
            return;
        }
        const rt = this.texture();
        if (!rt) return;
        rt.setVisible(true);
        this.again?.setVisible(true);
        const night = colourOf(ambient);
        const next = { key: lightMapKey(night, lights), structure: lightMapStructure(night, lights) };
        if (!lightMapRedrawDue(this.drawn, next, now)) return;
        this.drawn = { ...next, at: now };
        rt.clear();
        rt.fill(LIFT_NEUTRAL, 1);
        for (const light of lights) {
            const level = quantiseLevel(light.level);
            if (!(level > 0)) continue;
            rt.stamp(lightStampTexture(this.scene.textures, light.radius, 0xffffff, light.strength), undefined,
                Math.round(light.x - this.opts.x), Math.round(light.y - this.opts.y),
                { alpha: Math.min(1, level), tint: encodeLift(liftGain(light.colour, ambient)), blendMode: Phaser.BlendModes.NORMAL });
        }
        rt.render();
    }

    /** The texture and its second draw, made with the first light. */
    private texture(): Phaser.GameObjects.RenderTexture | undefined {
        if (this.rt) return this.rt;
        const { x, y, width, height, depth } = this.opts;
        const mode = this.mode ?? Phaser.BlendModes.NORMAL;
        const rt = this.scene.add.renderTexture(x, y, width, height)
            .setOrigin(0, 0).setDepth(depth).setName('light-lift').setTint(LIFT_TINT).setBlendMode(mode);
        rt.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
        this.rt = rt;
        this.again = this.scene.add.image(x, y, rt.texture)
            .setOrigin(0, 0).setDepth(depth).setName('light-lift:again').setTint(LIFT_TINT).setBlendMode(mode);
        return rt;
    }

    private updateCanvas(lights: readonly LightSource[]): void {
        const level = quantiseLevel(Math.min(1, lights.reduce((most, light) => Math.max(most, light.level), 0)));
        if (level > 0) this.canvas ??= this.bakeCanvas(lights);
        for (const image of this.canvas ?? []) image.setAlpha(level).setVisible(level > 0);
    }

    private bakeCanvas(lights: readonly LightSource[]): Phaser.GameObjects.Image[] {
        const { canvasAmbient, depth, height, width, x, y } = this.opts;
        const { textures } = this.scene;
        const full = lights.map(light => ({ ...light, level: 1 }));
        const dark = colourOf(canvasAmbient);
        // In the map's own bytes, so a point no light reaches comes out exactly unchanged.
        const night = rgbOf(dark);
        const bake = (name: string, blend: number, texel: (gain: number) => number) => {
            const key = `light-lift:${bakes++}:${name}`;
            const canvas = textures.createCanvas(key, width, height);
            if (!canvas) return [];
            this.baked.push(key);
            const ctx = canvas.getContext();
            const pixels = ctx.createImageData(width, height);
            for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
                const gain = liftGain(colourOf(lightMapAt(x + px, y + py, dark, full)), night);
                pixels.data.set([texel(gain.r) * 255, texel(gain.g) * 255, texel(gain.b) * 255, 255], (py * width + px) * 4);
            }
            ctx.putImageData(pixels, 0, 0);
            canvas.refresh();
            return [this.scene.add.image(x, y, key).setOrigin(0, 0).setDepth(depth).setBlendMode(blend)];
        };
        return [
            ...bake('lower', Phaser.BlendModes.MULTIPLY, gain => Math.min(1, gain)),
            ...bake('raise', Phaser.BlendModes.COLOR_DODGE, gain => 1 - 1 / Math.max(1, gain)),
        ];
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events?.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.again?.destroy();
        this.rt?.destroy();
        for (const image of this.canvas ?? []) image.destroy();
        for (const key of this.baked) this.scene.textures.remove(key);
        this.canvas = undefined;
        this.baked = [];
        this.again = undefined;
        this.rt = undefined;
    };
}
