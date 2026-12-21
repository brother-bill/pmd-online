import type Phaser from 'phaser';
import type { CutsceneStage } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type {
    BuildingShadow, GroundPool, LightingProfile, LightingRegistration, LightingSprite, Point, WindowSeed,
} from '../../../../shared/lib/lighting/lighting.types';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import type { SquareStationKey } from './square-stations';

/** Pixel-selection palette from town-r3/core.js windowBlobs/litCanvas. This is
 * source-art metadata: two dim rings catch the light without painting bright walls. */
export const SQUARE_WINDOW_PALETTE = {
    darkLuminance: 0.2,
    rims: [
        { luminance: 0.42, colour: 0xd9853c, alpha: 0.78 },
        { luminance: 0.3, colour: 0xb8642a, alpha: 0.4 },
    ],
} as const;

const groundLight = DISTRICT_LIGHTING_DEPTHS.groundLight;
const groundShadow = DISTRICT_LIGHTING_DEPTHS.groundShadow;

/** A building on the square, and everything the evening does to it. */
export interface SquareBuilding {
    readonly id: string;
    /** Who keeps a counter at it (`SQUARE_STATIONS` keys), for the coverage spec. */
    readonly stations: readonly SquareStationKey[];
    /** The painted way in: a door, an arch, or a stall's open counter. */
    readonly door: Point;
    /** Lit openings. Empty only with `noOpenings` saying why. */
    readonly windows: readonly WindowSeed[];
    readonly noOpenings?: string;
    /** The light the way in spills onto the ground. */
    readonly pool: GroundPool;
    /**
     * The sun shadow's footprint: the building's own silhouette from its
     * widest row down to where its walls meet the ground (traced off
     * 5327.png, 2026-10-06). The shadow is cast from it and kept OFF it, so
     * it falls on the ground beside the building and never greys the wall.
     */
    readonly footprint?: BuildingShadow;
}

/**
 * Every building on the square. Openings are the title film's (town-r3
 * BUILDINGS, in world/painting pixels); three seeds resolve to a nearby dark
 * pixel in the film's radius-four search, kept as resolved points rather than
 * searching unrelated art at runtime. Bounds include both rim rings and stop
 * at the film's building boundary. Kecleon's stall and Xatu's dome had no pool
 * in the film's port (#1453): the stall had one in the film and lost it, the
 * dome never had one. `square-lighting.spec.ts` now fails on a building, or a
 * counter keeper, without its light.
 */
export const SQUARE_BUILDINGS: readonly SquareBuilding[] = [
    {
        id: 'teal', stations: ['party'], door: { x: 388, y: 250 },
        windows: [
            { x: 361, y: 217, opening: { x: 356, y: 211, width: 12, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // teal: film seed [361, 217]
            { x: 416, y: 217, opening: { x: 410, y: 211, width: 12, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // teal: film seed [416, 217]
            { x: 388, y: 238, opening: { x: 381, y: 233, width: 16, height: 10 }, ...SQUARE_WINDOW_PALETTE }, // teal: film seed [388, 238]
        ],
        pool: { x: 387, y: 265, width: 38, height: 14, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 346, y: 224 }, { x: 433, y: 224 }, { x: 431, y: 232 }, { x: 427, y: 240 }, { x: 418, y: 246 }, { x: 409, y: 249 },
            { x: 408, y: 254 }, { x: 369, y: 254 }, { x: 368, y: 249 }, { x: 358, y: 246 }, { x: 350, y: 240 }, { x: 347, y: 232 },
        ] },
    },
    {
        id: 'storage', stations: ['storage'], door: { x: 325, y: 488 },
        windows: [
            { x: 320, y: 395, opening: { x: 315, y: 388, width: 11, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // storage: film seed [320, 395]
            { x: 330, y: 395, opening: { x: 324, y: 388, width: 11, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // storage: film seed [330, 395]
            { x: 320, y: 402, opening: { x: 314, y: 398, width: 12, height: 9 }, ...SQUARE_WINDOW_PALETTE }, // storage: film seed [320, 402]
            { x: 330, y: 402, opening: { x: 324, y: 398, width: 12, height: 9 }, ...SQUARE_WINDOW_PALETTE }, // storage: film seed [330, 402]
            { x: 325, y: 462, opening: { x: 297, y: 449, width: 56, height: 42 }, ...SQUARE_WINDOW_PALETTE }, // storage: film seed [325, 462]
        ],
        pool: { x: 326, y: 513, width: 48, height: 16, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 268, y: 440 }, { x: 384, y: 440 }, { x: 383, y: 452 }, { x: 376, y: 460 }, { x: 364, y: 462 },
            { x: 362, y: 490 }, { x: 290, y: 490 }, { x: 288, y: 462 }, { x: 276, y: 460 }, { x: 269, y: 452 },
        ] },
    },
    {
        // Xatu's red dome (the appraisal counter): the arcade and the arched door.
        id: 'dome', stations: ['appraisal'], door: { x: 652, y: 440 },
        windows: [
            { x: 632, y: 388, opening: { x: 624, y: 374, width: 15, height: 24 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [632, 388]
            { x: 640, y: 391, opening: { x: 636, y: 379, width: 18, height: 20 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [640, 391]
            { x: 650, y: 389, opening: { x: 636, y: 379, width: 19, height: 20 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [652, 391]
            { x: 664, y: 391, opening: { x: 652, y: 379, width: 18, height: 20 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [664, 391]
            { x: 675, y: 390, opening: { x: 667, y: 374, width: 15, height: 24 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [676, 391]
            { x: 652, y: 432, opening: { x: 644, y: 423, width: 18, height: 23 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [652, 432]
        ],
        pool: { x: 652, y: 452, width: 40, height: 12, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 617, y: 400 }, { x: 689, y: 400 }, { x: 689, y: 432 }, { x: 684, y: 440 },
            { x: 676, y: 446 }, { x: 632, y: 446 }, { x: 623, y: 440 }, { x: 617, y: 432 },
        ] },
    },
    {
        id: 'green', stations: ['bank'], door: { x: 652, y: 232 },
        windows: [
            { x: 625, y: 200, opening: { x: 619, y: 194, width: 13, height: 13 }, ...SQUARE_WINDOW_PALETTE }, // green: film seed [625, 200]
            { x: 680, y: 200, opening: { x: 674, y: 194, width: 13, height: 13 }, ...SQUARE_WINDOW_PALETTE }, // green: film seed [680, 200]
            { x: 652, y: 222, opening: { x: 645, y: 217, width: 16, height: 10 }, ...SQUARE_WINDOW_PALETTE }, // green: film seed [652, 222]
        ],
        pool: { x: 651, y: 241, width: 32, height: 10, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 609, y: 208 }, { x: 697, y: 208 }, { x: 695, y: 216 }, { x: 691, y: 222 }, { x: 684, y: 227 }, { x: 673, y: 231 },
            { x: 672, y: 238 }, { x: 633, y: 238 }, { x: 632, y: 231 }, { x: 622, y: 227 }, { x: 615, y: 222 }, { x: 611, y: 216 },
        ] },
    },
    {
        // The house behind the south-east fence: Ampharos's guild desk is on
        // its doorstep (owner 2026-11-22; v5 draws this house as his guild).
        id: 'orangeSE', stations: ['guild'], door: { x: 748, y: 465 },
        windows: [
            { x: 721, y: 408, opening: { x: 716, y: 403, width: 12, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // orangeSE: film seed [721, 408]
            { x: 779, y: 406, opening: { x: 770, y: 403, width: 14, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // orangeSE: film seed [781, 408]
            { x: 748, y: 455, opening: { x: 741, y: 449, width: 16, height: 10 }, ...SQUARE_WINDOW_PALETTE }, // orangeSE: film seed [748, 455]
        ],
        pool: { x: 748, y: 481, width: 32, height: 14, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 705, y: 420 }, { x: 793, y: 420 }, { x: 791, y: 428 }, { x: 782, y: 436 }, { x: 769, y: 440 },
            { x: 769, y: 470 }, { x: 729, y: 470 }, { x: 729, y: 440 }, { x: 716, y: 436 }, { x: 708, y: 428 },
        ] },
    },
    {
        id: 'orangeNE', stations: ['team'], door: { x: 805, y: 250 },
        windows: [
            { x: 778, y: 192, opening: { x: 772, y: 187, width: 12, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // orangeNE: film seed [778, 192]
            { x: 832, y: 192, opening: { x: 826, y: 187, width: 12, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // orangeNE: film seed [832, 192]
            { x: 805, y: 238, opening: { x: 797, y: 233, width: 16, height: 10 }, ...SQUARE_WINDOW_PALETTE }, // orangeNE: film seed [805, 238]
        ],
        pool: { x: 805, y: 264, width: 32, height: 14, depth: groundLight },
        footprint: { height: 1, depth: groundShadow, points: [
            { x: 761, y: 205 }, { x: 848, y: 205 }, { x: 846, y: 213 }, { x: 840, y: 219 }, { x: 830, y: 224 }, { x: 824, y: 226 },
            { x: 824, y: 255 }, { x: 785, y: 255 }, { x: 785, y: 226 }, { x: 778, y: 224 }, { x: 768, y: 219 }, { x: 763, y: 213 },
        ] },
    },
    {
        // The Kecleon brothers' stall: an open counter under no roof, so nothing
        // to cast a sun shadow and no painted pane to light, but a lamp-lit
        // carpet a shopper walks up to (the film's pool [293, 232]).
        id: 'kecleon', stations: ['shop', 'tmshop'], door: { x: 293, y: 240 },
        windows: [], noOpenings: 'an open counter: the painting has no pane or door in it',
        pool: { x: 293, y: 234, width: 44, height: 16, depth: groundLight },
    },
];

/** Counters out in the open, belonging to no building. A new station has to be
 * listed here or in a building, or `square-lighting.spec.ts` fails. Sudowoodo
 * (`wareshop`) was the fifth until his stall moved to the player's base
 * (owner playtest 2026-11-21). The guild was open air too, out on the
 * crossroads, until Ampharos moved to his own house (owner 2026-11-22,
 * `orangeSE`). The guild's stairs are a hole in the open grass, lit only by
 * their own two lanterns (`square-v5-station-lights.ts`, doc 87 §3.5.5).
 * Croagunk's Swap Shop stands on open grass with no counter on either
 * square (doc 88 §5, `square-swap-shop.ts`), lit by the lamps near him. */
export const OPEN_AIR_SQUARE_STATIONS: readonly SquareStationKey[] = ['gate', 'board', 'plot', 'stairs', 'swapshop'];

/** The film's 23 openings, in its order (`square-night.spec.ts` pins it). */
export const SQUARE_WINDOW_SEEDS: readonly WindowSeed[] = SQUARE_BUILDINGS.flatMap(building => building.windows);

/** Pools sit on the painted doorsteps; neither table follows a keeper when they swap places.
 * The openings ride on the square's painting (`DistrictLighting.mount`), which is
 * the art they were measured on. */
export const SQUARE_LIGHTING: LightingProfile = {
    pools: SQUARE_BUILDINGS.map(building => building.pool),
    buildingShadows: SQUARE_BUILDINGS.flatMap(building => building.footprint ? [building.footprint] : []),
    windows: SQUARE_WINDOW_SEEDS,
};

/** One invisible, zero-size light anchor: Pokémon already register their own
 * grade/shadow in PMDAnimationDriver. Registering them again would double-grade.
 * The anchor borrows only the current actor's position, visibility and alpha. */
export class SquareGuildLight {
    private readonly anchor: Phaser.GameObjects.Image;
    private readonly registration?: LightingRegistration;
    private readonly staged = new Set<LightingSprite>();
    private readonly destroyed = new WeakSet<LightingSprite>();
    private readonly releases: (() => void)[] = [];
    private dead = false;
    private readonly tick = (): void => {
        const visible = (sprite: LightingSprite | undefined): sprite is LightingSprite =>
            !!sprite && !this.destroyed.has(sprite) && sprite.visible && sprite.alpha > 0;
        const actor = [...this.staged].reverse().find(visible) ?? this.keeper();
        this.anchor.setVisible(visible(actor));
        if (visible(actor)) {
            this.watch(actor);
            this.anchor.setPosition(actor.x, actor.y).setAlpha(actor.alpha);
        }
        // The district's postupdate ran before this listener. Refresh the one
        // anchor now so movement/hide/replacement is reflected in THIS draw.
        this.registration?.setBaseTint(0xffffff);
    };
    private readonly watched = new WeakSet<LightingSprite>();

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly keeper: () => LightingSprite | undefined,
        register: (sprite: Phaser.GameObjects.Image) => LightingRegistration | undefined,
    ) {
        this.anchor = scene.add.image(0, 0, '__WHITE', '__BASE').setScale(0).setVisible(false);
        this.registration = register(this.anchor);
        scene.events.on('postupdate', this.tick);
        scene.events.once('shutdown', this.destroy, this);
        scene.events.once('destroy', this.destroy, this);
        this.tick();
    }

    /**
     * Where the guildmaster's light is now and how much of him shows, or
     * null while nobody carries it (no keeper, hidden, faded out). v5 lays
     * it into its light map (`v5GuildGlowLight`), which owns the night
     * there and draws no emissive bloom.
     */
    light(): { x: number; y: number; alpha: number } | null {
        if (this.dead || !this.anchor.visible || !(this.anchor.alpha > 0)) return null;
        return { x: this.anchor.x, y: this.anchor.y, alpha: this.anchor.alpha };
    }

    private watch(sprite: LightingSprite): void {
        if (this.watched.has(sprite)) return;
        this.watched.add(sprite);
        const gone = (): void => { this.destroyed.add(sprite); this.staged.delete(sprite); this.tick(); };
        sprite.once('destroy', gone);
        this.releases.push(() => sprite.off('destroy', gone));
    }

    /** Observe this visit's explicit story stage, never scan the display list
     * (which also contains party members, labels and speech bubbles). Owned
     * story stand-ins pass a variant, including the plain coat; they are not
     * the guildmaster even when the player leads as Ampharos. */
    followStage(stage: CutsceneStage): () => void {
        const spawn = stage.spawn;
        const actors = new Set<LightingSprite>();
        let current = true;
        stage.spawn = async (...args) => {
            const actor = await spawn.apply(stage, args);
            if (current && !this.dead && args[0] === 'Ampharos' && args[2]?.variant === undefined && actor) {
                actors.add(actor.sprite);
                this.staged.add(actor.sprite);
                this.watch(actor.sprite);
                this.tick();
            }
            return actor;
        };
        return () => {
            current = false;
            stage.spawn = spawn;
            for (const actor of actors) this.staged.delete(actor);
            if (!this.dead) this.tick();
        };
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off('postupdate', this.tick);
        this.scene.events.off('shutdown', this.destroy, this);
        this.scene.events.off('destroy', this.destroy, this);
        for (const release of this.releases) release();
        this.staged.clear();
        this.registration?.destroy();
        this.anchor.destroy();
    };
}
