import type Phaser from 'phaser';
import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS, districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LampSchedule } from '../../../../shared/lib/lighting/lamp-lights';
import { colourOf, lightCover, nightGlowPresence, nightLightPresence, type LightSource, type Rgb } from '../../../../shared/lib/lighting/light-map';
import { TEXTURE_FILTER } from '../../../../shared/lib/lighting/lighting-textures';
import { BLEND_ADD } from '../../../story/scenes/story-lanterns';
import { lanternGlowTexture } from '../../../story/scenes/story-lantern-art';
import { STORY_LIGHT_DEPTH } from '../../../story/scenes/story-staging';
import { LANTERN_WALL_POINT } from './landing-lantern-wall';
import {
    LANTERN_WALL_CELLS,
    lanternSway,
    lanternWallFrameAt,
    swingingRows,
    type HungLantern,
    type LanternWallCell,
    type LanternWallLook,
} from './landing-lantern-wall-looks';

export interface LanternWallSceneryOptions {
    readonly look: LanternWallLook;
    readonly lanterns: readonly HungLantern[];
    /** The town's dusk now, 0 day to 1 night. */
    duskMix(): number;
    reducedMotion(): boolean;
    /**
     * The map's painting, and the night it is under now, for a night that is
     * baked into the art (`bakedAmbient`). Absent on a Canvas game, whose
     * night is laid over the day's art and takes nothing out of it.
     */
    readonly relight?: { readonly painting: string; ambient(): Rgb };
    /** Is a story's own night over the map (`lightScene`)? What gives light is drawn over that too. */
    stagedNight(): boolean;
}

/** What gives light stands over the light it throws (`LightLiftLayer`), so neither the night nor its own pool is laid on it. */
const LIT_DEPTH = DISTRICT_LIGHTING_DEPTHS.emissive;
/** …and over a story's night (`lightScene`), under its bubbles. */
const STAGED_LIT_DEPTH = STORY_LIGHT_DEPTH + 1;
/** The hairs that order a lantern's own layers: the lit paper, its ribbon, its halo. */
const LAYER = 0.002;
const HALO_LAYER = 0.004;
/** On the painting, under everybody's feet. */
const GROUND_DEPTH = DISTRICT_DEPTHS.patch;
/** On the sea, under everything that floats or stands. */
const GLIMMER_DEPTH = DISTRICT_DEPTHS.patch + 0.25;

/** Up to this many lanterns glow in full. */
const FULL_GLOWS = 3;

interface Swaying {
    readonly image: Phaser.GameObjects.Image;
    /** Its left edge (its middle, for a light) at rest. */
    readonly x: number;
}

interface MountedLantern {
    /** The middle of its paper at rest: where its light comes from. */
    readonly rest: MapPoint;
    readonly dx: number;
    /** The lit paper, and the ribbon over it on the player's own, bottom first. */
    readonly lit: readonly Phaser.GameObjects.Image[];
    /** Everything that sways with it. */
    readonly swaying: readonly Swaying[];
    readonly halo: Phaser.GameObjects.Image | null;
    /** Its glimmer on the water below. */
    readonly glimmer: Phaser.GameObjects.Image | null;
}

/**
 * The lantern wall as art: the frame, its paper lanterns, and their light.
 *
 * Each lantern is a lamp of the town's (`LampSchedule`): it comes on at its
 * own moment of the evening, breathes slightly once lit, and holds still
 * under reduced motion. By day there is no light at all.
 *
 * - **What is only lit up** (the frame, the ground under it, the cords, the unlit papers, the
 *   ribbon: `graded`) takes the town's night like the ground it stands on.
 * - **What gives light** is over the night: the lit paper (a bright core, a
 *   warm edge), a soft halo, and a glimmer on the water below.
 * - **The light it throws** is `lights`: one pool for the wall and its ground,
 *   one on the frame, and each lantern's own. The stand lays them on the map
 *   (`LightLiftLayer`), so the moon, the grass, the shore and whoever stands
 *   there are lit.
 *
 * The evening's copy of the art is not only darker, it is fainter: grass
 * loses most of its green (`duskPixels`), and light on it would be light on
 * gray. So under the wall's light the day's own art comes back, as strongly
 * as the light falls there (`relight`): the painting round the wall, the
 * frame, and the ground under it.
 *
 * Each lantern also sways a pixel on its cord, day and night, and hangs
 * still under reduced motion.
 */
export class LanternWallScenery {
    private readonly art: Phaser.GameObjects.Image[] = [];
    private readonly gradedArt: Phaser.GameObjects.Image[] = [];
    private readonly mounted: MountedLantern[] = [];
    /** The day's art under the light, and how strongly it comes back at full night. */
    private readonly relit: Phaser.GameObjects.Image[] = [];
    private dayFrame?: Phaser.GameObjects.Image;
    private readonly dayFrameDepth = districtPropDepth(LANTERN_WALL_POINT.y) + 0.00001;
    private readonly schedule: LampSchedule;
    private levels: readonly number[] = [];
    private staged = false;

    constructor(scene: Phaser.Scene, private readonly opts: LanternWallSceneryOptions) {
        const { look, lanterns } = opts;
        const { cell, cord, frame, ground, ribbon, texture } = look;
        const at = lanternWallFrameAt(look);
        const depth = districtPropDepth(LANTERN_WALL_POINT.y);
        const sheet = scene.textures.get(texture);
        const cut = (name: string, x: number, y: number, w: number, h: number): string => {
            if (!sheet.has(name)) sheet.add(name, 0, x, y, w, h);
            return name;
        };
        const cutCell = (name: LanternWallCell) =>
            cut(name, cell.x, LANTERN_WALL_CELLS.indexOf(name) * cell.step, cell.w, name === 'ribbon' ? ribbon.h : cell.h);
        const cutCord = (rows: number) => cut(`cord:${rows}`, cord.x, 0, 1, rows);
        // Every piece is cut before any is graded: the night's copy of the
        // sheet is baked once, with the pieces it has then.
        cut('frame', 0, 0, frame.w, frame.h);
        cut('ground', 0, ground.y, frame.w, ground.h);
        for (const name of LANTERN_WALL_CELLS) cutCell(name);
        for (const hook of look.hooks) {
            cutCord(swingingRows(hook.cord));
            cutCord(hook.cord - swingingRows(hook.cord));
        }
        const image = (name: string, x: number, y: number, z: number) => {
            const made = scene.add.image(x, y, texture, name).setOrigin(0, 0).setDepth(z);
            this.art.push(made);
            return made;
        };
        // Everything graded stands on the wall's feet line; the hairs only order its own layers.
        const graded = (name: string, x: number, y: number, lift: number) => {
            const made = image(name, x, y, depth + lift);
            this.gradedArt.push(made);
            return made;
        };
        graded('frame', at.x, at.y, 0);
        const groundY = LANTERN_WALL_POINT.y - ground.rise;
        graded('ground', at.x, groundY, 0).setDepth(GROUND_DEPTH);
        if (opts.relight) {
            const painting = dayUnderLight(scene, opts.relight.painting);
            const box = lanternWallLightBox();
            if (painting) this.relit.push(scene.add.image(box.x, box.y, painting).setOrigin(0, 0).setDepth(DISTRICT_DEPTHS.below + 0.5));
            this.dayFrame = image('frame', at.x, at.y, this.dayFrameDepth).setAlpha(0);
            this.relit.push(image('ground', at.x, groundY, GROUND_DEPTH + 0.001));
            for (const day of this.relit) day.setAlpha(0);
        }
        const glow = lanternGlowTexture(scene);
        const { halo, glimmer } = BALANCE.lanternWall;
        const light = (x: number, y: number, w: number, h: number, colour: number, z: number) => {
            if (!glow) return null;
            const made = scene.add.image(x, y, glow).setDisplaySize(w, h).setTint(colour).setBlendMode(BLEND_ADD).setDepth(z).setAlpha(0);
            this.art.push(made);
            return made;
        };
        lanterns.slice(0, look.hooks.length).forEach((lantern, index) => {
            const { dx, y, cord: length } = look.hooks[index];
            const x = LANTERN_WALL_POINT.x + dx;
            const left = x - cell.mid;
            const top = at.y + y + length;
            const swing = swingingRows(length);
            const paper = lantern.blank ? 'blank' : 'red';
            const colour = lantern.blank ? halo.blankColour : halo.colour;
            const rest = { x: x + 0.5, y: top + cell.h / 2 };
            // The cord: its upper half stays on the frame, its lower half swings with the lantern.
            graded(cutCord(length - swing), x, at.y + y, 0.00002);
            const lower = graded(cutCord(swing), x, top - swing, 0.00002);
            const papers = [graded(paper, left, top, 0.00002)];
            const lit = [image(`${paper}-lit`, left, top, LIT_DEPTH).setAlpha(0)];
            if (lantern.own) {
                papers.push(graded('ribbon', left, top + ribbon.dy, 0.00004));
                lit.push(image('ribbon', left, top + ribbon.dy, LIT_DEPTH + LAYER).setAlpha(0).setTint(BALANCE.lanternWall.ribbonTint));
            }
            const haloImage = light(rest.x, rest.y, halo.size, halo.size, colour, LIT_DEPTH + HALO_LAYER);
            const glimmerImage = light(rest.x, LANTERN_WALL_POINT.y + glimmer.dy, glimmer.width, glimmer.height, colour, GLIMMER_DEPTH);
            this.mounted.push({
                rest,
                dx,
                lit,
                swaying: [
                    { image: lower, x },
                    ...[...papers, ...lit].map(entry => ({ image: entry, x: left })),
                    ...(haloImage ? [{ image: haloImage, x: rest.x }] : []),
                    ...(glimmerImage ? [{ image: glimmerImage, x: rest.x }] : []),
                ],
                halo: haloImage,
                glimmer: glimmerImage,
            });
        });
        this.schedule = new LampSchedule(this.mounted.map((_, index) => ({ id: `lantern-wall:${index}` })), () => BALANCE.lanternWall.candles);
        this.update(scene.time?.now ?? 0);
    }

    /** What the town's night grades like the ground it stands on. */
    graded(): readonly Phaser.GameObjects.Image[] {
        return this.gradedArt;
    }

    update(time: number): void {
        const { halo, glimmer, swayPeriodMs } = BALANCE.lanternWall;
        const dusk = this.opts.duskMix();
        const shown = nightGlowPresence(dusk);
        const still = this.opts.reducedMotion();
        this.raise(this.opts.stagedNight());
        this.levels = this.schedule.update(dusk, time, still).map(state => state.level);
        if (this.relit.length > 0 && this.opts.relight) {
            const tint = colourOf(this.opts.relight.ambient());
            const lit = Math.min(1, this.level() * nightLightPresence(dusk));
            for (const day of this.relit) day.setTint(tint).setAlpha(lit);
            // Over a story's night no light reaches it from below, so it is drawn in the light's own color.
            const { stagedAlpha, stagedTint } = BALANCE.lanternWall.moon;
            this.dayFrame?.setTint(this.staged ? stagedTint : tint).setAlpha(this.staged ? lit * stagedAlpha : lit);
        }
        // Each lantern of a full wall adds its glow to its neighbors', so each gives less.
        const share = Math.min(1, FULL_GLOWS / Math.max(1, this.mounted.length));
        this.mounted.forEach((lantern, index) => {
            const lean = still ? 0 : lanternSway(time, lantern.dx, swayPeriodMs);
            for (const { image, x } of lantern.swaying) image.setX(x + lean);
            const level = this.levels[index] ?? 0;
            // The paper is lit through as soon as its candle is; what it throws waits for the dark.
            for (const image of lantern.lit) image.setAlpha(Math.min(1, level));
            lantern.halo?.setAlpha(Math.min(1, level * shown * share * halo.alpha));
            // The water breaks it up, slowly, each lantern's on its own beat.
            const ripple = still ? 1 : 1 + glimmer.ripple * Math.sin((time / glimmer.rippleMs + index * 0.37) * Math.PI * 2);
            lantern.glimmer?.setAlpha(Math.min(1, level * shown * share * glimmer.alpha * ripple));
        });
    }

    /** Lift what gives light over a story's night, with the frame it lights, or set it back. */
    private raise(staged: boolean): void {
        if (staged === this.staged) return;
        this.staged = staged;
        const depth = staged ? STAGED_LIT_DEPTH : LIT_DEPTH;
        this.dayFrame?.setDepth(staged ? STAGED_LIT_DEPTH - LAYER : this.dayFrameDepth);
        for (const { lit, halo } of this.mounted) {
            lit.forEach((image, index) => image.setDepth(depth + index * LAYER));
            halo?.setDepth(depth + HALO_LAYER);
        }
    }

    /** How lit the wall is as a whole: its lanterns' levels, averaged. */
    private level(): number {
        return this.levels.length ? this.levels.reduce((sum, value) => sum + value, 0) / this.levels.length : 0;
    }

    /** The light the wall throws, before the evening lets it in (`presentLights`): its ground's spill and pool, the frame's, and each lantern's own. */
    lights(): LightSource[] {
        const { moon, core } = BALANCE.lanternWall;
        const { look } = this.opts;
        const level = this.level();
        const frame = lanternWallFrameAt(look);
        return [
            ...wideLights(level),
            { id: 'lantern-wall:moon', x: frame.x + look.hollow.x, y: frame.y + look.hollow.y, radius: moon.radius, colour: moon.colour, level, strength: moon.strength },
            ...this.mounted.map((lantern, index) => ({
                id: `lantern-wall:${index}`,
                x: lantern.rest.x,
                y: lantern.rest.y,
                radius: core.radius,
                colour: core.colour,
                level: this.levels[index] ?? 0,
                strength: core.strength,
            })),
        ];
    }

    destroy(): void {
        for (const image of [...this.art, ...this.relit]) image.destroy();
        this.art.length = 0;
        this.relit.length = 0;
        this.gradedArt.length = 0;
        this.mounted.length = 0;
        this.levels = [];
    }
}

/** The box the wall's light can reach, whole map px: what its `LightLiftLayer` covers. */
export function lanternWallLightBox(): MapRect {
    const { dy, radius } = BALANCE.lanternWall.spill;
    return { x: LANTERN_WALL_POINT.x - radius, y: LANTERN_WALL_POINT.y + dy - radius, w: radius * 2, h: radius * 2 };
}

/** The wall's two wide lights: the pool, and its faint spill. */
function wideLights(level: number): LightSource[] {
    const { pool, spill } = BALANCE.lanternWall;
    const { x, y } = LANTERN_WALL_POINT;
    return (['spill', 'pool'] as const).map(id => {
        const { colour, dy, radius, strength } = { pool, spill }[id];
        return { id: `lantern-wall:${id}`, x, y: y + dy, radius, colour, level, strength };
    });
}

/** How strongly the day's art comes back where the wide lights are strongest. */
const RELIT = 0.95;

/** 0..1: how much of the day's art the wall's light brings back at a point of the map. */
export function relitAt(x: number, y: number): number {
    const dark = wideLights(1).reduce((left, light) => left * (1 - lightCover(light, Math.hypot(x - light.x, y - light.y))), 1);
    const strongest = 1 - (1 - BALANCE.lanternWall.pool.strength) * (1 - BALANCE.lanternWall.spill.strength);
    return Math.min(1, (1 - dark) / strongest) * RELIT;
}

/**
 * The painting round the wall as it is by day, as solid at each pixel as the
 * light that falls there. Made once a game; null where the painting cannot be
 * read back, and the light then falls on the evening's art alone.
 */
function dayUnderLight(scene: Phaser.Scene, painting: string): string | null {
    const key = `lantern-wall:day:${painting}`;
    const { textures } = scene;
    if (textures.exists(key)) return key;
    const { x, y, w, h } = lanternWallLightBox();
    const canvas = textures.createCanvas(key, w, h);
    if (!canvas) return null;
    try {
        const ctx = canvas.getContext();
        ctx.drawImage(textures.get(painting).getSourceImage() as CanvasImageSource, x, y, w, h, 0, 0, w, h);
        const pixels = ctx.getImageData(0, 0, w, h);
        for (let i = 0; i < pixels.data.length; i += 4) {
            const [px, py] = [(i / 4) % w, Math.floor(i / 4 / w)];
            pixels.data[i + 3] = Math.round(pixels.data[i + 3] * relitAt(x + px + 0.5, y + py + 0.5));
        }
        ctx.putImageData(pixels, 0, 0);
        canvas.refresh();
        canvas.setFilter(TEXTURE_FILTER.nearest);
        return key;
    } catch {
        textures.remove(key);
        return null;
    }
}
