import type Phaser from 'phaser';
import type { CutsceneStage } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { LightingProfile, LightingRegistration, LightingSprite, WindowSeed } from '../../../shared/lib/lighting/lighting.types';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from '../district/district-plumbing';

/** Pixel-selection palette from town-r3/core.js windowBlobs/litCanvas. This is
 * source-art metadata: two dim rings catch the light without painting bright walls. */
const SQUARE_WINDOW_PALETTE = {
    darkLuminance: 0.2,
    rims: [
        { luminance: 0.42, colour: 0xd9853c, alpha: 0.78 },
        { luminance: 0.3, colour: 0xb8642a, alpha: 0.4 },
    ],
} as const;

/** All BUILDINGS openings from the title film, in world/painting pixels.
 * Three seeds resolve to a nearby dark pixel in the film's radius-four search;
 * keep those resolved points explicitly rather than searching unrelated art at runtime.
 * Bounds include both rim rings and stop at the film's building boundary. */
export const SQUARE_WINDOW_SEEDS: readonly WindowSeed[] = [
    { x: 361, y: 217, opening: { x: 356, y: 211, width: 12, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // teal: film seed [361, 217]
    { x: 416, y: 217, opening: { x: 410, y: 211, width: 12, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // teal: film seed [416, 217]
    { x: 388, y: 238, opening: { x: 381, y: 233, width: 16, height: 10 }, ...SQUARE_WINDOW_PALETTE }, // teal: film seed [388, 238]
    { x: 320, y: 395, opening: { x: 315, y: 388, width: 11, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // storage: film seed [320, 395]
    { x: 330, y: 395, opening: { x: 324, y: 388, width: 11, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // storage: film seed [330, 395]
    { x: 320, y: 402, opening: { x: 314, y: 398, width: 12, height: 9 }, ...SQUARE_WINDOW_PALETTE }, // storage: film seed [320, 402]
    { x: 330, y: 402, opening: { x: 324, y: 398, width: 12, height: 9 }, ...SQUARE_WINDOW_PALETTE }, // storage: film seed [330, 402]
    { x: 325, y: 462, opening: { x: 297, y: 449, width: 56, height: 42 }, ...SQUARE_WINDOW_PALETTE }, // storage: film seed [325, 462]
    { x: 632, y: 388, opening: { x: 624, y: 374, width: 15, height: 24 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [632, 388]
    { x: 640, y: 391, opening: { x: 636, y: 379, width: 18, height: 20 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [640, 391]
    { x: 650, y: 389, opening: { x: 636, y: 379, width: 19, height: 20 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [652, 391]
    { x: 664, y: 391, opening: { x: 652, y: 379, width: 18, height: 20 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [664, 391]
    { x: 675, y: 390, opening: { x: 667, y: 374, width: 15, height: 24 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [676, 391]
    { x: 652, y: 432, opening: { x: 644, y: 423, width: 18, height: 23 }, ...SQUARE_WINDOW_PALETTE }, // dome: film seed [652, 432]
    { x: 625, y: 200, opening: { x: 619, y: 194, width: 13, height: 13 }, ...SQUARE_WINDOW_PALETTE }, // green: film seed [625, 200]
    { x: 680, y: 200, opening: { x: 674, y: 194, width: 13, height: 13 }, ...SQUARE_WINDOW_PALETTE }, // green: film seed [680, 200]
    { x: 652, y: 222, opening: { x: 645, y: 217, width: 16, height: 10 }, ...SQUARE_WINDOW_PALETTE }, // green: film seed [652, 222]
    { x: 721, y: 408, opening: { x: 716, y: 403, width: 12, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // orangeSE: film seed [721, 408]
    { x: 779, y: 406, opening: { x: 770, y: 403, width: 14, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // orangeSE: film seed [781, 408]
    { x: 748, y: 455, opening: { x: 741, y: 449, width: 16, height: 10 }, ...SQUARE_WINDOW_PALETTE }, // orangeSE: film seed [748, 455]
    { x: 778, y: 192, opening: { x: 772, y: 187, width: 12, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // orangeNE: film seed [778, 192]
    { x: 832, y: 192, opening: { x: 826, y: 187, width: 12, height: 12 }, ...SQUARE_WINDOW_PALETTE }, // orangeNE: film seed [832, 192]
    { x: 805, y: 238, opening: { x: 797, y: 233, width: 16, height: 10 }, ...SQUARE_WINDOW_PALETTE }, // orangeNE: film seed [805, 238]
];

/** Pools sit on the painted doorsteps. Footprints trace the base of the buildings,
 * excluding hedges/counters; neither table follows a keeper when they swap places. */
export const SQUARE_LIGHTING: LightingProfile = {
    pools: [
        { x: 387, y: 265, width: 38, height: 14, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
        { x: 651, y: 241, width: 32, height: 10, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
        { x: 805, y: 264, width: 32, height: 14, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
        { x: 326, y: 513, width: 48, height: 16, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
        { x: 748, y: 481, width: 32, height: 14, depth: DISTRICT_LIGHTING_DEPTHS.groundLight },
    ],
    buildingShadows: [
        { points: [{ x: 347, y: 223 }, { x: 365, y: 246 }, { x: 410, y: 246 }, { x: 433, y: 223 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 610, y: 209 }, { x: 628, y: 231 }, { x: 674, y: 231 }, { x: 696, y: 209 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 763, y: 214 }, { x: 786, y: 242 }, { x: 827, y: 242 }, { x: 848, y: 214 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 275, y: 435 }, { x: 292, y: 458 }, { x: 359, y: 458 }, { x: 376, y: 435 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 619, y: 424 }, { x: 634, y: 447 }, { x: 674, y: 447 }, { x: 686, y: 424 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
        { points: [{ x: 706, y: 421 }, { x: 727, y: 447 }, { x: 770, y: 447 }, { x: 793, y: 421 }], height: 1, depth: DISTRICT_LIGHTING_DEPTHS.groundShadow },
    ],
};

/** The current painting lives in World (Collide); keep it below pools/shadows.
 * An above-player tile remains above actors even if today's layer is empty. */
export function squareLightingLayers(layers: readonly Phaser.Tilemaps.TilemapLayer[]): Phaser.Tilemaps.TilemapLayer[] {
    for (const layer of layers) layer.setDepth(layer.layer.name === 'Above Player' ? DISTRICT_DEPTHS.above : DISTRICT_DEPTHS.below);
    return layers.filter(layer => layer.layer.name !== 'Above Player');
}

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
