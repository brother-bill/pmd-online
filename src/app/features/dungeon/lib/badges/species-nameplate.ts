import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { addReadableWorldText } from '../../../../shared/lib/canvas-text/screen-text-size';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { overheadStackFor } from '../../../multiplayer/lib/chat/overhead-stack';

/**
 * A species' name over a body drawn as the placeholder (owner R7,
 * 2026-11-28, point 167): "when [a Pokémon has no sprite] it would be nice
 * to at least have the name of the pokemon above the missing sprite so we
 * can at least know who we are up against."
 *
 * A species with no sprite on the CDN (`MISSING_SPRITE_DEX_NOS`: Okidogi,
 * Zarude, Wo-Chien …) is drawn as the Substitute doll (`getPMDSpriteInfo`,
 * substitute-doll.ts). Its name is the only thing on screen that says who
 * it is, so the dungeon writes it over the doll: on a boss's fight body
 * (`EnemyEntity.showNameplate`) and on every display actor a dungeon scene
 * stages (`DungeonScene.spawnCutsceneActor`).
 *
 * The name is the species name the combat log already shows for it
 * (`speciesName`, an English registry name in every pack, as the log's
 * params are), so this adds no string to translate.
 *
 * The label is canvas text a player reads, so it is held to the readable
 * floor at every zoom (`addReadableWorldText`). It takes a slot in the
 * body's overhead stack (`overheadStackFor`), the one the status badges and
 * speech bubbles share, so a badge row or a bubble rises above it rather
 * than over it. It follows the body every `postupdate` (movement is
 * tweened; reading it on `update` lands a frame behind), mirrors its alpha
 * and visibility, and tears itself down when the body is destroyed.
 */

/** Phaser's event names, written out: see `status-badge-rig.ts` for why no value import. */
const POST_UPDATE = 'postupdate';
const DESTROY = 'destroy';

/** The slice of a Phaser sprite a nameplate reads from the body it names. */
export type NameplateAnchor = Pick<
    Phaser.GameObjects.Sprite,
    'x' | 'y' | 'alpha' | 'depth' | 'scene' | 'visible' | 'height' | 'displayOriginY' | 'scaleY' | 'texture'
> & {
    once?(event: string, fn: () => void): unknown;
    off?(event: string, fn: () => void): unknown;
};

/** The name to write over `species`' body: its name when it is drawn as the placeholder, else null. */
export function placeholderNameOf(species: string): string | null {
    const name = species.trim();
    if (!name) return null;
    return getPMDSpriteInfo(name).hasSprite ? null : name;
}

export class SpeciesNameplate {
    readonly label: Phaser.GameObjects.Text;
    private destroyed = false;

    private readonly onPostUpdate = (): void => this.layout();
    private readonly onAnchorDestroyed = (): void => this.destroy();

    constructor(
        private readonly scene: Phaser.Scene,
        readonly anchor: NameplateAnchor,
        readonly name: string,
    ) {
        this.label = addReadableWorldText(
            scene,
            scene.cameras?.main?.zoom ?? BALANCE.dungeonZoom.base,
            Math.round(anchor.x),
            Math.round(anchor.y),
            name,
            BALANCE.speciesNameplateWorldPx,
            {
                color: '#ffffff',
                stroke: '#1d1f3e',
                // The damage number's and the wait marker's weight in the 16px raster grid.
                strokeThickness: 5,
                align: 'center',
            },
        ).setOrigin(0.5, 1);
        this.scene.events.on(POST_UPDATE, this.onPostUpdate);
        anchor.once?.(DESTROY, this.onAnchorDestroyed);
        this.layout();
    }

    get isDestroyed(): boolean {
        return this.destroyed;
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.scene.events.off(POST_UPDATE, this.onPostUpdate);
        this.anchor.off?.(DESTROY, this.onAnchorDestroyed);
        overheadStackFor(this.anchor).remove(this);
        if (this.label.scene) this.label.destroy();
    }

    /** Glue the label to its slot in the body's overhead stack. */
    private layout(): void {
        if (this.destroyed) return;
        if (!this.anchor.scene || !this.label.scene) {
            this.destroy();
            return;
        }
        const visible = this.anchor.visible && this.anchor.alpha > 0;
        const stack = overheadStackFor(this.anchor);
        stack.show(this, this.label.displayHeight, visible);
        const at = stack.position(this);
        this.label
            .setPosition(Math.round(at.x), Math.round(at.y))
            .setAlpha(this.anchor.alpha)
            .setVisible(visible)
            .setDepth(this.anchor.depth + 1);
    }
}

/**
 * A nameplate over `anchor` when `species` is drawn as the placeholder, else
 * nothing. Never throws: a label that cannot be made (a torn-down scene, a
 * spec's stand-in sprite) is no label, never a body that fails to stand.
 */
export function nameplateIfPlaceholder(
    scene: Phaser.Scene,
    anchor: NameplateAnchor | null | undefined,
    species: string,
): SpeciesNameplate | null {
    const name = placeholderNameOf(species);
    return name ? nameplateOver(scene, anchor, name) : null;
}

/** A nameplate over `anchor` whatever it is drawn as (a Pit mini boss, doc 103 §7). Never throws, as above. */
export function nameplateOver(
    scene: Phaser.Scene,
    anchor: NameplateAnchor | null | undefined,
    name: string,
): SpeciesNameplate | null {
    if (!anchor?.scene) return null;
    try {
        return new SpeciesNameplate(scene, anchor, name);
    } catch {
        return null;
    }
}
