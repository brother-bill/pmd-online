import type Phaser from 'phaser';
import type { CutsceneStage } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { LightingProfile, LightingRegistration, LightingSprite, WindowSeed } from '../../../shared/lib/lighting/lighting.types';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from '../district/district-plumbing';

/** Measured on square.json's 944×704 composition of feature/hub-world/5327.png,
 * inspected 2026-10-03. These are WORLD pixels, not station or tileset anchors.
 * Only the dark apertures, never the surrounding wall, roof or counter. */
export const SQUARE_WINDOW_SEEDS: readonly WindowSeed[] = [
    { x: 359, y: 219, opening: { x: 353, y: 212, width: 15, height: 17 } }, // blue roof, west window
    { x: 416, y: 219, opening: { x: 410, y: 212, width: 15, height: 17 } },
    { x: 387, y: 237, opening: { x: 380, y: 233, width: 16, height: 9 } }, // door transom
    { x: 624, y: 203, opening: { x: 618, y: 196, width: 15, height: 17 } }, // green roof
    { x: 681, y: 202, opening: { x: 674, y: 195, width: 15, height: 17 } },
    { x: 651, y: 222, opening: { x: 644, y: 218, width: 16, height: 9 } },
    { x: 805, y: 236, opening: { x: 798, y: 232, width: 16, height: 9 } }, // northeast door
    { x: 320, y: 396, opening: { x: 313, y: 389, width: 24, height: 18 } }, // storage's divided window
    { x: 322, y: 465, opening: { x: 299, y: 455, width: 51, height: 33 } }, // storage entrance
    { x: 748, y: 453, opening: { x: 741, y: 450, width: 16, height: 9 } }, // southeast door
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
