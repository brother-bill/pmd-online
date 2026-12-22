import type Phaser from 'phaser';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LampSchedule } from '../../../../shared/lib/lighting/lamp-lights';
import { nightGlowPresence, type LightSource } from '../../../../shared/lib/lighting/light-map';
import { BLEND_ADD } from '../../../story/scenes/story-lanterns';
import { lanternGlowTexture } from '../../../story/scenes/story-lantern-art';
import { LANTERN_WALL_POINT } from './square-lantern-wall';
import {
    LANTERN_WALL_CAP_ROWS,
    LANTERN_WALL_CELL,
    LANTERN_WALL_CELLS,
    LANTERN_WALL_HOOKS,
    LANTERN_WALL_RIBBON,
    LANTERN_WALL_SHEET,
    lanternSway,
    lanternWallFrameAt,
    type HungLantern,
    type LanternWallCell,
} from './square-lantern-wall-ring';

export interface LanternWallSceneryOptions {
    readonly lanterns: readonly HungLantern[];
    /** The depth of the halos: over the light map, with the street lamps' own. */
    readonly haloDepth: number;
    /** The town's dusk now, 0 day to 1 night. */
    duskMix(): number;
    reducedMotion(): boolean;
}

interface MountedLantern {
    /** Its hook, which it hangs from. */
    readonly hook: { readonly x: number; readonly y: number };
    readonly dx: number;
    readonly lit: Phaser.GameObjects.Image;
    /** Everything that sways with it: the papers and the ribbon. */
    readonly swaying: readonly Phaser.GameObjects.Image[];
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
 * Each lantern also sways a pixel on its hook, day and night, and hangs
 * still under reduced motion.
 */
export class LanternWallScenery {
    private readonly art: Phaser.GameObjects.Image[] = [];
    private readonly mounted: MountedLantern[] = [];
    private readonly schedule: LampSchedule;
    private levels: readonly number[] = [];

    constructor(scene: Phaser.Scene, private readonly opts: LanternWallSceneryOptions) {
        const { frame, texture } = LANTERN_WALL_SHEET;
        const at = lanternWallFrameAt();
        const depth = districtPropDepth(LANTERN_WALL_POINT.y);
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
            const { dx, y } = LANTERN_WALL_HOOKS[index];
            const hook = { x: LANTERN_WALL_POINT.x + dx, y: at.y + y };
            // `h` rows of a cell from its row `from`, hung `below` rows under the hook.
            const hang = (name: LanternWallCell, part: string, from: number, h: number, below: number, lift: number) => {
                const top = LANTERN_WALL_CELLS.indexOf(name) * LANTERN_WALL_CELL.step + from;
                return place(
                    cut(`${name}${part}`, LANTERN_WALL_CELL.x, top, LANTERN_WALL_CELL.w, h),
                    hook.x - LANTERN_WALL_CELL.w / 2,
                    hook.y + below,
                    lift,
                );
            };
            const cap = LANTERN_WALL_CAP_ROWS;
            const paper = lantern.blank ? 'blank' : 'red';
            hang(paper, ':cap', 0, cap, 0, 0.00002);
            const unlit = hang(paper, '', cap, LANTERN_WALL_CELL.h - cap, cap, 0.00002);
            const lit = hang(`${paper}-lit`, '', cap, LANTERN_WALL_CELL.h - cap, cap, 0.00004).setAlpha(0);
            const ribbon = lantern.own ? [hang('ribbon', '', 0, LANTERN_WALL_RIBBON.h, LANTERN_WALL_RIBBON.dy, 0.00006)] : [];
            this.mounted.push({
                hook,
                dx,
                lit,
                swaying: [unlit, lit, ...ribbon],
                halo: glow
                    ? scene.add
                          .image(hook.x, hook.y + LANTERN_WALL_CELL.h / 2, glow)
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
        this.mounted.forEach(({ lit, halo, swaying, hook, dx }, index) => {
            const x = hook.x + (still ? 0 : lanternSway(time, dx, BALANCE.lanternWall.swayPeriodMs));
            for (const image of swaying) image.setX(x - LANTERN_WALL_CELL.w / 2);
            halo?.setX(x);
            const level = this.levels[index] ?? 0;
            // The paper is lit through as soon as its candle is; what it throws waits for the dark.
            lit.setAlpha(Math.min(1, level));
            halo?.setAlpha(Math.min(1, level * shown * BALANCE.lanternWall.halo.alpha));
        });
    }

    /** The wall's lights for the square's light map: one pool for the wall and its ground, and each lantern's own. */
    lights(): LightSource[] {
        const { pool, core } = BALANCE.lanternWall;
        const level = this.levels.length ? this.levels.reduce((sum, value) => sum + value, 0) / this.levels.length : 0;
        const { x, y } = LANTERN_WALL_POINT;
        return [
            { id: 'lantern-wall:pool', x, y: y + pool.dy, radius: pool.radius, colour: pool.colour, level, strength: pool.strength },
            ...this.mounted.map((lantern, index) => ({
                id: `lantern-wall:${index}`,
                x: lantern.hook.x,
                y: lantern.hook.y + LANTERN_WALL_CELL.h / 2,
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
