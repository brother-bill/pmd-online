import type Phaser from 'phaser';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS, districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LampSchedule } from '../../../../shared/lib/lighting/lamp-lights';
import { nightGlowPresence, type LightSource } from '../../../../shared/lib/lighting/light-map';
import { BLEND_ADD } from '../../../story/scenes/story-lanterns';
import { lanternGlowTexture } from '../../../story/scenes/story-lantern-art';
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
import { LANDING_SHINE_DEPTH } from './landing-lights';

export interface LanternWallSceneryOptions {
    readonly look: LanternWallLook;
    readonly lanterns: readonly HungLantern[];
    /** The town's dusk now, 0 day to 1 night. */
    duskMix(): number;
    reducedMotion(): boolean;
}

/** What gives light stands over the light map, so neither the night nor its own pool is laid on it. */
const LIT_DEPTH = DISTRICT_LIGHTING_DEPTHS.emissive;
/** The hairs that order a lantern's own layers: the lit paper, its ribbon, its halo. */
const LAYER = 0.002;
const HALO_LAYER = 0.004;
/** On the painting, under everybody's feet. */
const GROUND_DEPTH = DISTRICT_DEPTHS.patch;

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
 * - **What is only lit up** (the frame, the ground under it, the cords, the
 *   unlit papers, the ribbon) stands in the map's light like everything else.
 * - **What gives light** is over the night: the lit paper (a bright core, a
 *   warm edge), a soft halo, and a glimmer on the water below.
 * - **The light it throws** is `lights`, laid in the Landing's light map
 *   (`LandingNight.feed`): one pool for the wall and its ground, one on the
 *   frame, and each lantern's own. So the moon, the grass, the shore and
 *   whoever stands there are lit.
 *
 * Each lantern also sways a pixel on its cord, day and night, and hangs
 * still under reduced motion.
 */
export class LanternWallScenery {
    private readonly art: Phaser.GameObjects.Image[] = [];
    private readonly mounted: MountedLantern[] = [];
    private readonly schedule: LampSchedule;
    private levels: readonly number[] = [];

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
        // Everything only lit up stands on the wall's feet line; the hairs order its own layers.
        const lifted = (name: string, x: number, y: number, lift: number) => image(name, x, y, depth + lift);
        lifted('frame', at.x, at.y, 0);
        image('ground', at.x, LANTERN_WALL_POINT.y - ground.rise, GROUND_DEPTH);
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
            lifted(cutCord(length - swing), x, at.y + y, 0.00002);
            const lower = lifted(cutCord(swing), x, top - swing, 0.00002);
            const papers = [lifted(paper, left, top, 0.00002)];
            const lit = [image(`${paper}-lit`, left, top, LIT_DEPTH).setAlpha(0)];
            if (lantern.own) {
                papers.push(lifted('ribbon', left, top + ribbon.dy, 0.00004));
                lit.push(image('ribbon', left, top + ribbon.dy, LIT_DEPTH + LAYER).setAlpha(0).setTint(BALANCE.lanternWall.ribbonTint));
            }
            const haloImage = light(rest.x, rest.y, halo.size, halo.size, colour, LIT_DEPTH + HALO_LAYER);
            const glimmerImage = light(rest.x, LANTERN_WALL_POINT.y + glimmer.dy, glimmer.width, glimmer.height, colour, LANDING_SHINE_DEPTH);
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

    update(time: number): void {
        const { halo, glimmer, swayPeriodMs } = BALANCE.lanternWall;
        const dusk = this.opts.duskMix();
        const shown = nightGlowPresence(dusk);
        const still = this.opts.reducedMotion();
        this.levels = this.schedule.update(dusk, time, still).map(state => state.level);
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

    /** How lit the wall is as a whole: its lanterns' levels, averaged. */
    private level(): number {
        return this.levels.length ? this.levels.reduce((sum, value) => sum + value, 0) / this.levels.length : 0;
    }

    /** The light the wall throws, before the evening lets it in (`LandingNight`): its ground's spill and pool, the frame's, and each lantern's own. */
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
        for (const image of this.art) image.destroy();
        this.art.length = 0;
        this.mounted.length = 0;
        this.levels = [];
    }
}

/** The wall's two wide lights: the pool, and its faint spill. */
function wideLights(level: number): LightSource[] {
    const { pool, spill } = BALANCE.lanternWall;
    const { x, y } = LANTERN_WALL_POINT;
    return (['spill', 'pool'] as const).map(id => {
        const { colour, dy, radius, strength } = { pool, spill }[id];
        return { id: `lantern-wall:${id}`, x, y: y + dy, radius, colour, level, strength, soft: true };
    });
}
