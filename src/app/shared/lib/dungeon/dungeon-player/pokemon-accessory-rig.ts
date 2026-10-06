import type Phaser from 'phaser';
import { ACCESSORIES, ACCESSORY_PALETTE } from '../../../config/accessories.config';
import { BALANCE } from '../../../config/balance.config';
import { registerOutdoorPokemon } from '../../lighting/town-lighting';
import type { LightingRegistration } from '../../lighting/lighting.types';
import { accessoryFrame, resolveAccessoryPose } from './accessory-pose';
import type { AccessoryDefinition, AccessoryFrame, AccessoryPose, OffsetData } from './accessory-pose';

const TEXTURE_KEY = 'pmd-accessories-v1';

/**
 * One tiny shared atlas per game; no per-species assets or extra animation clocks.
 * Painted cell by cell onto a canvas texture (Phaser 4 removed
 * `TextureManager#generate`, which did exactly this with a palette).
 */
function ensureTexture(scene: Phaser.Scene): void {
    if (scene.textures.exists(TEXTURE_KEY)) return;
    const width = Math.max(...ACCESSORIES.map(def => def.pixels[0].length));
    const rows = ACCESSORIES.flatMap(def => def.pixels);
    const texture = scene.textures.createCanvas(TEXTURE_KEY, width, rows.length);
    if (!texture) return;
    const context = texture.getContext();
    const palette = ACCESSORY_PALETTE as Record<string, string>;
    rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
            const colour = palette[row[x]];
            if (!colour) continue;
            context.fillStyle = colour;
            context.fillRect(x, y, 1, 1);
        }
    });
    let y = 0;
    for (const def of ACCESSORIES) {
        texture.add(def.id, 0, 0, y, def.pixels[0].length, def.pixels.length);
        y += def.pixels.length;
    }
    texture.refresh();
}

/** Only equipped bodies own a rig. Images follow the body's rendered frame and transforms. */
export class PokemonAccessoryRig {
    private readonly attachments: {
        definition: AccessoryDefinition;
        image: Phaser.GameObjects.Image;
        pose: AccessoryPose | null;
    }[];
    private readonly lighting: LightingRegistration[];
    private lastFrame?: Phaser.Textures.Frame;
    private frame: AccessoryFrame | null = null;
    private lastOffsets?: OffsetData;
    private destroyed = false;
    private readonly sync = () => this.update();
    private readonly dispose = () => this.destroy();

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly body: Phaser.GameObjects.Sprite,
        definitions: readonly AccessoryDefinition[],
        private readonly offsetsFor: (animation: string, texture: string) => OffsetData | undefined,
        /**
         * How far in front of / behind its body an attachment sorts. The
         * dungeon's flat-depth bracket by default; a y-sorted room passes its
         * own, far smaller one (`BALANCE.accessoryDepthOffsetSorted`).
         */
        private readonly depthOffset: number = BALANCE.accessoryDepthOffset,
    ) {
        ensureTexture(scene);
        this.attachments = definitions.map(definition => ({
            definition,
            image: scene.add.image(body.x, body.y, TEXTURE_KEY, definition.id)
                .setName(`accessory:${definition.id}`)
                .setOrigin(definition.pivot.x / definition.pixels[0].length,
                    definition.pivot.y / definition.pixels.length)
                .setVisible(false),
            pose: null,
        }));
        // Lit like the body that wears it. Town lighting is a per-sprite tint
        // (`TownLighting`), and the body registers itself in
        // `PMDAnimationDriver.initSprites`; an image left out of the scene's
        // controller stays day-bright on a night-dark wearer (owner playtest
        // 2026-10-06). Same controller, same 'actor' grade, white base — so
        // the hat's tint is the body's, frame for frame. Inert where a scene
        // has no controller (the dungeon, whose darkness is an overlay drawn
        // over every actor and its accessories alike). A piece that IS a
        // light (`emissive`: the halo) stays out on purpose.
        this.lighting = this.attachments
            .filter(attachment => !attachment.definition.emissive)
            .map(attachment => registerOutdoorPokemon(scene, attachment.image));
        // postupdate follows movement tweens AND sprite preUpdate animation changes.
        scene.events.on('postupdate', this.sync);
        scene.events.once('shutdown', this.dispose);
        body.once('destroy', this.dispose);
        this.update();
    }

    /**
     * The images this rig drives, for a room that has to draw them a SECOND
     * time — the club's polished floor mirrors every body in it, and a hat
     * that is not in the reflection is the tell that the floor is a trick
     * (owner 2026-09-22: wardrobe items on the dance floor).
     *
     * Deliberately the live objects rather than a description of them: the
     * mirror copies texture, frame, pose and visibility off the thing that is
     * actually on screen, exactly as `ClubScene.updateReflections` already
     * does for bodies, so it can never drift a frame out of step with it.
     */
    get images(): readonly Phaser.GameObjects.Image[] {
        return this.attachments.map(attachment => attachment.image);
    }

    private update(): void {
        if (this.destroyed) return;
        const body = this.body;
        const changed = body.frame !== this.lastFrame;
        // Frame parsing/anchor resolution only on frame changes (or an on-demand JSON arrival).
        if (changed) this.frame = accessoryFrame(body.frame.name);
        const frame = this.frame;
        const offsets = frame ? this.offsetsFor(frame.animation, body.texture.key) : undefined;
        if (changed || offsets !== this.lastOffsets) {
            this.lastFrame = body.frame;
            this.lastOffsets = offsets;
            for (const attachment of this.attachments) {
                attachment.pose = frame ? resolveAccessoryPose(attachment.definition, frame, offsets) : null;
            }
        }
        const cos = Math.cos(body.rotation);
        const sin = Math.sin(body.rotation);
        for (const { image, pose, definition } of this.attachments) {
            // Scene-root bodies only. A parent container needs local sibling ordering, not world depth.
            image.setVisible(!!pose && body.visible && body.active && !body.parentContainer);
            if (!pose) continue;
            const x = ((body.flipX ? body.width - pose.x : pose.x) - body.displayOriginX) * body.scaleX;
            const y = ((body.flipY ? body.height - pose.y : pose.y) - body.displayOriginY) * body.scaleY;
            image.setPosition(body.x + x * cos - y * sin, body.y + x * sin + y * cos);
            // Phaser flips around the texture centre. Mirror the origin too so
            // the authored pivot (usually the hat's bottom edge) stays attached.
            const originX = definition.pivot.x / definition.pixels[0].length;
            const originY = definition.pivot.y / definition.pixels.length;
            image.setOrigin(body.flipX ? 1 - originX : originX, body.flipY ? 1 - originY : originY);
            image.setScale(body.scaleX, body.scaleY).setFlip(body.flipX, body.flipY);
            image.setRotation(body.rotation + pose.rotation * (body.flipX !== body.flipY ? -1 : 1));
            const depth = body.depth + (pose.layer === 'front' ? 1 : -1) * this.depthOffset;
            // Phaser queues a scene-wide sort even when setDepth receives the same value.
            if (image.depth !== depth) image.setDepth(depth);
            image.setAlpha(body.alpha);
            image.setScrollFactor(body.scrollFactorX, body.scrollFactorY);
            image.cameraFilter = body.cameraFilter;
        }
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.scene.events.off('postupdate', this.sync);
        this.scene.events.off('shutdown', this.dispose);
        this.body.off('destroy', this.dispose);
        for (const registration of this.lighting) registration.destroy();
        for (const attachment of this.attachments) attachment.image.destroy();
    }
}
