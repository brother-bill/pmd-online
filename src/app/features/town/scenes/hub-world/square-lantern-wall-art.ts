import type Phaser from 'phaser';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LampSchedule } from '../../../../shared/lib/lighting/lamp-lights';
import { nightGlowPresence, type LightSource } from '../../../../shared/lib/lighting/light-map';
import { BLEND_ADD } from '../../../story/scenes/story-lanterns';
import { lanternGlowTexture } from '../../../story/scenes/story-lantern-art';
import { LANTERN_WALL_POINT } from './square-lantern-wall';
import {
    LANTERN_WALL_CELL,
    LANTERN_WALL_CELLS,
    LANTERN_WALL_CORD,
    LANTERN_WALL_HOOKS,
    LANTERN_WALL_RIBBON,
    LANTERN_WALL_SHEET,
    lanternSway,
    lanternWallFrameAt,
    swingingRows,
    type HungLantern,
    type LanternWallCell,
} from './square-lantern-wall-crescent';

export interface LanternWallSceneryOptions {
    /** Its feet line, centered; `LANTERN_WALL_POINT` when not given. */
    readonly at?: MapPoint;
    readonly lanterns: readonly HungLantern[];
    /** The depth of the halos: over the light map, with the street lamps' own. */
    readonly haloDepth: number;
    /** The town's dusk now, 0 day to 1 night. */
    duskMix(): number;
    reducedMotion(): boolean;
}

interface MountedLantern {
    /** The middle of its paper at rest: where its light comes from. */
    readonly rest: MapPoint;
    readonly dx: number;
    readonly lit: Phaser.GameObjects.Image;
    /** Everything that sways with it (the lower cord, the papers, the ribbon), each with its own left edge at rest. */
    readonly swaying: readonly { readonly image: Phaser.GameObjects.Image; readonly x: number }[];
    readonly halo: Phaser.GameObjects.Image | null;
}

/**
 * The lantern wall as art: the frame, its paper lanterns, and their light.
 *
 * Each lantern is a lamp of the town's (`LampSchedule`): it comes on at its
 * own moment of the evening, breathes slightly once lit, and holds still
 * under reduced motion. Lit, it is three things. The paper itself turns to
 * its lit drawing (a bright core, a warm edge). A soft halo is added over the
 * night. And it is a light in the square's light map (`lights`), so the
 * frame, the ground and whoever stands there are lit: the map multiplies the
 * night over everything under it, which is what turned the first wall's glow
 * into gray-blue discs.
 *
 * Each lantern also sways a pixel on its cord, day and night, and hangs
 * still under reduced motion.
 */
export class LanternWallScenery {
    private readonly art: Phaser.GameObjects.Image[] = [];
    private readonly mounted: MountedLantern[] = [];
    private readonly schedule: LampSchedule;
    private levels: readonly number[] = [];
    private readonly at: MapPoint;

    constructor(scene: Phaser.Scene, private readonly opts: LanternWallSceneryOptions) {
        const { frame, texture } = LANTERN_WALL_SHEET;
        this.at = opts.at ?? LANTERN_WALL_POINT;
        const at = lanternWallFrameAt(this.at);
        const depth = districtPropDepth(this.at.y);
        const sheet = scene.textures.get(texture);
        const cut = (name: string, x: number, y: number, w: number, h: number): string => {
            if (!sheet.has(name)) sheet.add(name, 0, x, y, w, h);
            return name;
        };
        // Everything stands on the wall's feet line; the hairs only order its own layers.
        const place = (name: string, x: number, y: number, lift: number) => {
            const image = scene.add.image(x, y, texture, name).setOrigin(0, 0).setDepth(depth + lift);
            this.art.push(image);
            return image;
        };
        place(cut('frame', 0, 0, frame.w, frame.h), at.x, at.y, 0);
        const glow = lanternGlowTexture(scene);
        const { halo } = BALANCE.lanternWall;
        opts.lanterns.forEach((lantern, index) => {
            const { dx, y, cord } = LANTERN_WALL_HOOKS[index];
            const x = this.at.x + dx;
            const top = at.y + y + cord;
            const { mid, h } = LANTERN_WALL_CELL;
            // The cord: its upper half stays on the moon, its lower half swings with the lantern.
            const swing = swingingRows(cord);
            const string = (part: string, rows: number, from: number) =>
                place(cut(`cord:${rows}${part}`, LANTERN_WALL_CORD.x, 0, 1, rows), x, from, 0.00002);
            string('', cord - swing, at.y + y);
            // A cell, `below` rows under the end of the cord.
            const hang = (name: LanternWallCell, rows: number, below: number, lift: number) => place(
                cut(name, LANTERN_WALL_CELL.x, LANTERN_WALL_CELLS.indexOf(name) * LANTERN_WALL_CELL.step, LANTERN_WALL_CELL.w, rows),
                x - mid,
                top + below,
                lift,
            );
            const paper = lantern.blank ? 'blank' : 'red';
            const unlit = hang(paper, h, 0, 0.00002);
            const lit = hang(`${paper}-lit`, h, 0, 0.00004).setAlpha(0);
            const ribbon = lantern.own ? [hang('ribbon', LANTERN_WALL_RIBBON.h, LANTERN_WALL_RIBBON.dy, 0.00006)] : [];
            const rest = { x: x + 0.5, y: top + h / 2 };
            this.mounted.push({
                rest,
                dx,
                lit,
                swaying: [
                    { image: string(':swing', swing, top - swing), x },
                    ...[unlit, lit, ...ribbon].map(image => ({ image, x: x - mid })),
                ],
                halo: glow
                    ? scene.add
                          .image(rest.x, rest.y, glow)
                          .setDisplaySize(halo.size, halo.size)
                          .setTint(lantern.blank ? halo.blankColour : halo.colour)
                          .setBlendMode(BLEND_ADD)
                          .setDepth(opts.haloDepth)
                          .setAlpha(0)
                    : null,
            });
        });
        this.schedule = new LampSchedule(opts.lanterns.map((_, index) => ({ id: `lantern-wall:${index}` })), () => BALANCE.lanternWall.candles);
        this.update(scene.time?.now ?? 0);
    }

    /** The frame and the papers, for the town's evening grade (the halos are light, never graded). */
    images(): readonly Phaser.GameObjects.Image[] {
        return this.art;
    }

    update(time: number): void {
        const dusk = this.opts.duskMix();
        const shown = nightGlowPresence(dusk);
        const still = this.opts.reducedMotion();
        this.levels = this.schedule.update(dusk, time, still).map(state => state.level);
        this.mounted.forEach(({ lit, halo, swaying, rest, dx }, index) => {
            const lean = still ? 0 : lanternSway(time, dx, BALANCE.lanternWall.swayPeriodMs);
            for (const { image, x } of swaying) image.setX(x + lean);
            halo?.setX(rest.x + lean);
            const level = this.levels[index] ?? 0;
            // The paper is lit through as soon as its candle is; what it throws waits for the dark.
            lit.setAlpha(Math.min(1, level));
            halo?.setAlpha(Math.min(1, level * shown * BALANCE.lanternWall.halo.alpha));
        });
    }

    /** The wall's lights for the square's light map: one pool for the wall and its ground, one on the crescent, and each lantern's own. */
    lights(): LightSource[] {
        const { pool, moon, core } = BALANCE.lanternWall;
        const level = this.levels.length ? this.levels.reduce((sum, value) => sum + value, 0) / this.levels.length : 0;
        const { x, y } = this.at;
        const frame = lanternWallFrameAt(this.at);
        const { hollow } = LANTERN_WALL_SHEET;
        return [
            { id: 'lantern-wall:pool', x, y: y + pool.dy, radius: pool.radius, colour: pool.colour, level, strength: pool.strength },
            { id: 'lantern-wall:moon', x: frame.x + hollow.x, y: frame.y + hollow.y, radius: moon.radius, colour: moon.colour, level, strength: moon.strength },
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
        for (const { halo } of this.mounted) halo?.destroy();
        this.art.length = 0;
        this.mounted.length = 0;
        this.levels = [];
    }
}
