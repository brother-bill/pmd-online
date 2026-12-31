import { ACCESSORY_FIT_FACINGS, ACCESSORY_FIT_REACH, normalizeAccessorySlotFit } from '@singularity/pmd-contracts';
import type { AccessoryFit, AccessoryFitReach, AccessoryNudge } from '@singularity/pmd-contracts';
import type Phaser from 'phaser';
import { ACCESSORIES, ACCESSORY_PALETTE } from '../../config/accessories.config';
import { registerOutdoorPokemon } from '../lighting/town-lighting';
import type { LightingRegistration } from '../lighting/lighting.types';
import { accessoryFrame, accessoryReach, resolveAccessoryPose } from '../sprites/accessory-pose';
import type { AccessoryCell, AccessoryDefinition, AccessoryFrame, AccessoryPose, AccessorySlot, CosmeticBodyFit, OffsetData } from '../sprites/accessory-pose';
import { cosmeticFitFor } from '../sprites/cosmetic-fit';
import { accessoryArt, accessoryArts } from '../sprites/eyewear-lenses';

const TEXTURE_KEY = 'pmd-accessories-v1';

/** How far each worn slot's piece may be nudged in one facing (`accessoryReach`). */
export type AccessoryReaches = Readonly<Partial<Record<AccessorySlot, AccessoryFitReach>>>;

/**
 * One tiny shared atlas per game; no per-species assets or extra animation clocks.
 * Painted cell by cell onto a canvas texture (Phaser 4 removed
 * `TextureManager#generate`, which did exactly this with a palette). An
 * eyewear piece carries a frame per lens cut too (`accessoryArts`), cut
 * from its own pixels, so a turned head swaps frames rather than art.
 */
function ensureTexture(scene: Phaser.Scene): void {
    if (scene.textures.exists(TEXTURE_KEY)) return;
    const arts = ACCESSORIES.flatMap(def => accessoryArts(def));
    const width = Math.max(...arts.map(art => art.pixels[0].length));
    const rows = arts.flatMap(art => art.pixels);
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
    for (const art of arts) {
        texture.add(art.key, 0, 0, y, art.pixels[0].length, art.pixels.length);
        y += art.pixels.length;
    }
    texture.refresh();
}

/**
 * A look's nudges held to the contract's rules (clamped, snapped, an unknown
 * layer `auto`), slot by slot, each facing's own included; a slot left out
 * stays out. What the parser hands over already is; a caller building one by
 * hand gets the same. Moves are held to all a look can hold, not to one
 * sprite: a look goes from one body to the next (an evolution, a Mega), and
 * each draws it inside its own frame (`accessoryReach`).
 */
export function normalizeAccessoryFit(fit: AccessoryFit | undefined): AccessoryFit {
    const kept: AccessoryFit = {};
    if (!fit) return kept;
    for (const [slot, slotFit] of Object.entries(fit) as [keyof AccessoryFit, AccessoryFit[keyof AccessoryFit]][]) {
        if (slotFit) kept[slot] = normalizeAccessorySlotFit(slotFit, ACCESSORY_FIT_REACH);
    }
    return kept;
}

/**
 * The nudges a look keeps for the pieces it wears: normalized, and a slot
 * with nothing worn in it dropped, as `formatAccessoryLook` drops it.
 */
export function wornAccessoryFit(worn: readonly AccessoryDefinition[], fit: AccessoryFit | undefined): AccessoryFit {
    const kept = normalizeAccessoryFit(fit);
    for (const slot of Object.keys(kept) as (keyof AccessoryFit)[]) {
        if (!worn.some(def => def.slot === slot)) delete kept[slot];
    }
    return kept;
}

/** Whether two nudges are the same one; a missing one matches only a missing one. */
function sameNudge(a: AccessoryNudge | undefined, b: AccessoryNudge | undefined): boolean {
    if (!a || !b) return a === b;
    return a.x === b.x && a.y === b.y && a.rotation === b.rotation && a.layer === b.layer;
}

/**
 * Whether two normalized looks nudge every slot alike, facing by facing. A
 * facing with a nudge of its own never matches one without, even where both
 * would draw the same today.
 */
export function sameAccessoryFit(a: AccessoryFit, b: AccessoryFit): boolean {
    const slots = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof AccessoryFit)[]);
    for (const slot of slots) {
        const x = a[slot];
        const y = b[slot];
        if (x === y) continue;
        if (!sameNudge(x, y)) return false;
        if (!ACCESSORY_FIT_FACINGS.every(facing => sameNudge(x?.facings?.[facing], y?.facings?.[facing]))) return false;
    }
    return true;
}

const depthBits = new DataView(new ArrayBuffer(8));

/**
 * Where an accessory sorts: the very next depth a JS number can hold on its
 * side of the body (one ulp in front for `front`, one behind for `behind`).
 *
 * It used to be `body.depth ± offset`, and the offset was a room's call: the
 * dungeon's 0.1, and a y-sorted room had to ask for a smaller one. Most
 * never did. A town spends 0.01 of depth per 16px row, so 0.1 is ten rows:
 * a hat sorted over every tree and roof whose foot stood less than ten rows
 * south of its wearer, floating there while the body was hidden behind it
 * (owner 2026-10-28). No offset is small enough for every room, and an ulp
 * needs none: nothing can sort strictly between a depth and its neighbour,
 * so whatever covers the body covers what it wears, in every room alike.
 * (Phaser compares depths as JS numbers, so one ulp is a real order.)
 */
export function accessoryDepth(bodyDepth: number, layer: 'front' | 'behind'): number {
    if (!Number.isFinite(bodyDepth)) return bodyDepth;
    const up = layer === 'front';
    if (bodyDepth === 0) return up ? Number.MIN_VALUE : -Number.MIN_VALUE;
    depthBits.setFloat64(0, bodyDepth);
    // A float's bits count up with its magnitude, so a step away from zero is
    // +1 on them, carried across the two 32-bit halves.
    let high = depthBits.getUint32(0);
    let low = depthBits.getUint32(4);
    if (up === bodyDepth > 0) {
        low = (low + 1) >>> 0;
        if (low === 0) high += 1;
    } else {
        if (low === 0) high -= 1;
        low = (low - 1) >>> 0;
    }
    depthBits.setUint32(0, high);
    depthBits.setUint32(4, low);
    return depthBits.getFloat64(0);
}

/** Only equipped bodies own a rig. Images follow the body's rendered frame and transforms. */
export class PokemonAccessoryRig {
    private readonly attachments: {
        definition: AccessoryDefinition;
        image: Phaser.GameObjects.Image;
        pose: AccessoryPose | null;
        /** The atlas frame the image shows: the piece's id, or a lens cut's (`accessoryArt`). */
        artKey: string;
    }[];
    private readonly lighting: LightingRegistration[];
    private lastFrame?: Phaser.Textures.Frame;
    private frame: AccessoryFrame | null = null;
    private lastOffsets?: OffsetData;
    private lastFit?: CosmeticBodyFit;
    private lastCell?: AccessoryCell;
    /** The look's player nudges (`resolveAccessoryPose`'s `nudge`), normalized. */
    private nudge: AccessoryFit;
    /** Set when the nudge changed, so the next update re-resolves every pose. */
    private nudgeChanged = false;
    private destroyed = false;
    private readonly sync = () => this.update();
    private readonly dispose = () => this.destroy();

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly body: Phaser.GameObjects.Sprite,
        definitions: readonly AccessoryDefinition[],
        private readonly offsetsFor: (animation: string, texture: string) => OffsetData | undefined,
        /**
         * The body's measured seats for a texture (`cosmetic-fit.ts`): the
         * loaded table by default, so every body that wears anything is placed
         * by the same table; a spec passes its own.
         */
        private readonly fitFor: (texture: string) => CosmeticBodyFit | undefined = cosmeticFitFor,
        /**
         * The look's player nudges (pmd-contracts `accessory-fit.ts`), one per
         * slot and any facing's own, applied on top of each facing's seat.
         * Absent is no nudge. `setFit` changes it on a live rig.
         */
        fit?: AccessoryFit,
        /** The body's resting frame, once loaded (`accessoryReach`). Until then a nudge draws within ±6 and ±8. */
        private readonly restCell: () => AccessoryCell | undefined = () => undefined,
    ) {
        this.nudge = normalizeAccessoryFit(fit);
        ensureTexture(scene);
        this.attachments = definitions.map(definition => ({
            definition,
            image: scene.add.image(body.x, body.y, TEXTURE_KEY, definition.id)
                .setName(`accessory:${definition.id}`)
                .setOrigin(definition.pivot.x / definition.pixels[0].length,
                    definition.pivot.y / definition.pixels.length)
                .setVisible(false),
            pose: null,
            artKey: definition.id,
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

    /** The nudges this rig draws, normalized. */
    get fit(): AccessoryFit {
        return { ...this.nudge };
    }

    /** How far each piece may be nudged in the facing on screen; empty until the resting frame is loaded. */
    get reaches(): AccessoryReaches {
        const cell = this.restCell();
        const direction = this.frame?.direction;
        if (!cell || !direction) return {};
        return Object.fromEntries(this.attachments.map(({ definition }) =>
            [definition.slot, accessoryReach(definition, direction, cell, this.lastFit)]));
    }

    /**
     * Draw the look with other nudges (absent: none). Every pose is resolved
     * again at once, on the frame it already shows; the same nudges again do
     * nothing.
     */
    setFit(fit: AccessoryFit | undefined): void {
        const next = normalizeAccessoryFit(fit);
        if (sameAccessoryFit(next, this.nudge)) return;
        this.nudge = next;
        this.nudgeChanged = true;
        this.update();
    }

    private update(): void {
        if (this.destroyed) return;
        const body = this.body;
        // A body Phaser has already taken apart: its `destroy` event never
        // reached this rig (its listeners were removed first, or the scene
        // was torn down around it), and a destroyed game object has no scene
        // and, a step later, no texture. Reading `body.texture.key` then
        // threw on EVERY postupdate of the scene, which is a scene that
        // never finishes loading: a party member back in the square after a
        // dungeon stayed on the loading screen (crash report 2026-12-01,
        // PMD-ONLINE-J). The rig goes with its body.
        if (!body.scene) {
            this.destroy();
            return;
        }
        // Between textures (a sheet evicted or swapped under a live body)
        // there is nothing to anchor to this frame: hide, and read again on
        // the next one.
        if (!body.texture || !body.frame) {
            for (const { image } of this.attachments) image.setVisible(false);
            return;
        }
        const changed = body.frame !== this.lastFrame;
        // Frame parsing/anchor resolution only on frame changes (or an on-demand JSON arrival).
        if (changed) this.frame = accessoryFrame(body.frame.name);
        const frame = this.frame;
        const offsets = frame ? this.offsetsFor(frame.animation, body.texture.key) : undefined;
        // The fit table is a lazy chunk: a body drawn before it arrived is re-seated the frame it does.
        const fit = this.fitFor(body.texture.key);
        // Only a nudge is held to the resting frame, so a look without one never asks for it.
        const cell = Object.keys(this.nudge).length > 0 ? this.restCell() : undefined;
        if (changed || offsets !== this.lastOffsets || fit !== this.lastFit || cell !== this.lastCell || this.nudgeChanged) {
            this.lastFrame = body.frame;
            this.lastOffsets = offsets;
            this.lastFit = fit;
            this.lastCell = cell;
            this.nudgeChanged = false;
            for (const attachment of this.attachments) {
                attachment.pose = frame ? resolveAccessoryPose(attachment.definition, frame, offsets, fit, this.nudge, cell) : null;
            }
        }
        const cos = Math.cos(body.rotation);
        const sin = Math.sin(body.rotation);
        for (const attachment of this.attachments) {
            const { image, pose, definition } = attachment;
            // Scene-root bodies only. A parent container needs local sibling ordering, not world depth.
            image.setVisible(!!pose && body.visible && body.active && !body.parentContainer);
            if (!pose) continue;
            const x = ((body.flipX ? body.width - pose.x : pose.x) - body.displayOriginX) * body.scaleX;
            const y = ((body.flipY ? body.height - pose.y : pose.y) - body.displayOriginY) * body.scaleY;
            image.setPosition(body.x + x * cos - y * sin, body.y + x * sin + y * cos);
            // The drawing this facing shows: the piece as authored, or its lens cut.
            const art = accessoryArt(definition, pose.lenses);
            if (attachment.artKey !== art.key) {
                attachment.artKey = art.key;
                image.setFrame(art.key);
            }
            // Phaser flips around the texture centre. Mirror the origin too so
            // the authored pivot (usually the hat's bottom edge) stays attached.
            const originX = art.pivot.x / art.pixels[0].length;
            const originY = art.pivot.y / art.pixels.length;
            image.setOrigin(body.flipX ? 1 - originX : originX, body.flipY ? 1 - originY : originY);
            image.setScale(body.scaleX, body.scaleY).setFlip(body.flipX, body.flipY);
            image.setRotation(body.rotation + pose.rotation * (body.flipX !== body.flipY ? -1 : 1));
            const depth = accessoryDepth(body.depth, pose.layer);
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
