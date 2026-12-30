import Phaser from 'phaser';
import { DISTRICT_DEPTHS, districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { RustleBody } from '../../lib/ambient/ambient-anims';
import { PlantSwayLayer, type PlantSwayDef } from '../../lib/ambient/plant-sway-layer';
import { LANDING_ART } from './landing-art';
import { LANDING_FRAMES, LANDING_OBJECTS, LANDING_OVER_WATER, type LandingArt, type LandingObject } from './landing-art.generated';

export interface LandingSceneryOptions {
    /** Read every frame: a Settings change applies at once. */
    reducedMotion(): boolean;
    bodies(): readonly RustleBody[];
    /** Is the visit that asked still the live one? */
    current(): boolean;
    /** 0 to 1, for how long a palm rests; the specs' own. */
    random?(): number;
}

/** A plant sways with the square's (`PlantSwayLayer`); everything else is this file's. */
const PLANTS = ['bush', 'flower', 'tuft'] as const;
const isPlant = (object: LandingObject): boolean => (PLANTS as readonly string[]).includes(object.kind);

/** The plants, as the sway layer takes them. */
export const LANDING_PLANTS: readonly PlantSwayDef[] = LANDING_OBJECTS.filter(isPlant).map(object => ({
    id: object.id,
    kind: object.kind as (typeof PLANTS)[number],
    sheet: object.art,
    x: object.x,
    y: object.y,
    pivot: { x: LANDING_FRAMES[object.art][2] / 2, y: object.pivotY ?? LANDING_FRAMES[object.art][3] - 1 },
    seed: object.seed ?? 0,
    footY: object.footY,
}));

/** A frame's name on the sprites' texture. */
export const landingFrame = (art: LandingArt, index = 0): string => `${art}#${index}`;

/** Which frame a flame shows at `ms`. */
export function flameFrame(ms: number, frameMs: number, from: number, frames: number): number {
    return (Math.floor(ms / frameMs) + from) % frames;
}

/**
 * One palm: once through its sway, a rest, and again. Each rest is a length
 * of its own, so two palms that start together are soon apart.
 */
export class PalmSway {
    private startAt: number;

    constructor(private readonly frames: number, private readonly random: () => number, now: number) {
        // Somewhere in a sway or a rest already: they never start as one.
        this.startAt = now - random() * (frames * BALANCE.landingPalms.frameMs + BALANCE.landingPalms.restMs.min);
        this.restMs = this.rest();
    }

    private restMs: number;

    private rest(): number {
        const { min, max } = BALANCE.landingPalms.restMs;
        return min + (max - min) * this.random();
    }

    /** The frame at `now`: 0, its rest, between two sways. */
    frame(now: number): number {
        const swayMs = this.frames * BALANCE.landingPalms.frameMs;
        if (now - this.startAt >= swayMs + this.restMs) {
            this.startAt = now;
            this.restMs = this.rest();
        }
        const at = Math.floor((now - this.startAt) / BALANCE.landingPalms.frameMs);
        return at >= 0 && at < this.frames ? at : 0;
    }
}

interface Moving {
    readonly image: Phaser.GameObjects.Image;
    readonly art: LandingArt;
    frame(now: number): number;
    shown: number;
}

/**
 * Everything that stands on the Landing: the pier and the spring's island
 * flat on the water, and the trees, rocks, ruins, palms, lamps and flowers,
 * each on the row its foot is on, so a walker passes behind what is nearer.
 * One picture holds it all.
 */
export class LandingScenery {
    private readonly images: Phaser.GameObjects.Image[] = [];
    private readonly moving: Moving[] = [];
    private plants?: PlantSwayLayer;
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);

    constructor(private readonly scene: Phaser.Scene, private readonly opts: LandingSceneryOptions) {
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        const { key } = LANDING_ART.sprites;
        if (!scene.textures.exists(key)) return; // The ground and the way are whole without it.
        cutFrames(scene.textures.get(key));
        const random = opts.random ?? Math.random;
        const now = scene.time?.now ?? 0;
        LANDING_OVER_WATER.forEach(({ art, x, y }, index) => this.place(art, x, y, DISTRICT_DEPTHS.patch + index * 0.01, art));
        for (const object of LANDING_OBJECTS) {
            if (isPlant(object)) continue;
            const image = this.place(object.art, object.x, object.y, districtPropDepth(object.footY), object.id);
            const frames = LANDING_FRAMES[object.art][4];
            if (object.kind === 'palm') {
                const sway = new PalmSway(frames, random, now);
                this.moving.push({ image, art: object.art, frame: time => sway.frame(time), shown: 0 });
            } else if (object.flameMs) {
                const { flameMs, flameFrom = 0 } = object;
                this.moving.push({ image, art: object.art, frame: time => flameFrame(time, flameMs, flameFrom, frames), shown: 0 });
            }
        }
        this.update(now);
        void this.growPlants();
    }

    private place(art: LandingArt, x: number, y: number, depth: number, name: string): Phaser.GameObjects.Image {
        const image = this.scene.add.image(x, y, LANDING_ART.sprites.key, landingFrame(art)).setOrigin(0, 0).setDepth(depth).setName(`landing:${name}`);
        this.images.push(image);
        return image;
    }

    private async growPlants(): Promise<void> {
        const { key } = LANDING_ART.sprites;
        const plants = await PlantSwayLayer.mount(this.scene, {
            plants: LANDING_PLANTS,
            url: path => path,
            source: art => ({ key, frame: landingFrame(art as LandingArt) }),
            keyPrefix: 'DistrictSouthScene:v2',
            depthFor: plant => districtPropDepth(plant.footY ?? plant.y),
            reducedMotion: () => this.opts.reducedMotion(),
            bodies: () => this.opts.bodies(),
            current: () => !this.dead && this.opts.current(),
        });
        if (this.dead) plants?.destroy();
        else this.plants = plants ?? undefined;
    }

    private update(time: number): void {
        if (this.dead) return;
        const still = this.opts.reducedMotion();
        for (const row of this.moving) {
            const frame = still ? 0 : row.frame(time);
            if (frame === row.shown) continue;
            row.shown = frame;
            row.image.setFrame(landingFrame(row.art, frame));
        }
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.tick);
        this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.plants?.destroy();
        for (const image of this.images) image.destroy();
        this.images.length = 0;
        this.moving.length = 0;
    };
}

/** Cut the one picture into its frames, once a session. */
function cutFrames(texture: Phaser.Textures.Texture): void {
    for (const art of Object.keys(LANDING_FRAMES) as LandingArt[]) {
        const [x, y, w, h, frames, perRow] = LANDING_FRAMES[art];
        for (let index = 0; index < frames; index++) {
            const name = landingFrame(art, index);
            if (!texture.has(name)) texture.add(name, 0, x + (index % perRow) * w, y + Math.floor(index / perRow) * h, w, h);
        }
    }
}
