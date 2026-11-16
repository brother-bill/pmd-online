import type Phaser from 'phaser';
import { dishTexture, getDish } from '../../../../shared/config/recipes.config';
import { createSpeechBubble } from '../../../../shared/lib/canvas-text/speech-bubble';
import type { SpeechBubble } from '../../../../shared/lib/canvas-text/speech-bubble';
import type { BubbleAnchorSprite } from '../../../../features/multiplayer/lib/chat/bubble-anchor';
import { overheadStackFor, type OverheadStack } from '../../../../features/multiplayer/lib/chat/overhead-stack';
import type { AssetService } from '../../../services/asset.service';
import { DISTRICT_DEPTHS } from '../../../../features/town/scenes/district/district-plumbing';
import { KITCHEN_TEXT_PX } from '../kitchen-text';

/**
 * A customer's bubble — the order with its dish icon, the wave, a remark —
 * for the shift's customers (`CustomerLayer`) and the idle café's guests
 * (`CafeCrowdLayer`) alike, so the two read as one café.
 */

/**
 * Bubble text, world px — snapped by `worldTextRaster`; ×4 on a desktop room.
 * The café's floor (`kitchen-text.ts`): the 6 this was rastered to 8 at zoom
 * 4 but to 6 on a denser canvas.
 */
const BUBBLE_TEXT_PX = KITCHEN_TEXT_PX.label;
const BUBBLE_MAX_W = 64;
/** A dish icon beside its order bubble, world px. */
const ICON_PX = 10;
const ICON_GAP = 1;
/** Over every body (the actor band sorts inside 25–30), under the walk-up prompt. */
export const BUBBLE_DEPTH = DISTRICT_DEPTHS.stationLabel + 4;

interface BubbleView {
    signature: string;
    bubble: SpeechBubble;
    stack: OverheadStack;
    /** Order bubbles: the dish's item texture, once it is in the scene. */
    iconKey?: string;
    icon?: Phaser.GameObjects.Image;
}

/** What one bubble says: a signature that changes when it must pop again, its text, and an icon. */
export interface BubbleContent {
    signature: string;
    /** Read only when the bubble is (re)made, never once a frame. */
    text: () => string;
    iconKey?: string;
}

/** A dish's icon as an item texture key — the ticket's icon (§2.5). */
export function dishIconKey(dishId: string): string | undefined {
    const dish = getDish(dishId);
    return dish ? (dishTexture(dish) ?? undefined) : undefined;
}

/** Queue the menu's dish icons: small item textures. A missing one leaves the bubble as its name alone. */
export function loadDishIcons(scene: Phaser.Scene, assets: AssetService | undefined, menu: readonly string[]): void {
    if (!assets) return;
    let queued = false;
    for (const id of menu) {
        const key = dishIconKey(id);
        if (!key || scene.textures.exists(key)) continue;
        scene.load.image(key, assets.getAssetUrl(`item/${key}.png`));
        queued = true;
    }
    if (queued) scene.load.start();
}

export class CustomerBubbles {
    private readonly views = new Map<string, BubbleView>();

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly opts: { zoom: () => number; reducedMotion: boolean },
    ) {}

    /** Show (or keep, and re-place) `key`'s bubble over `sprite`. */
    show(key: string, content: BubbleContent, sprite: BubbleAnchorSprite): void {
        let view = this.views.get(key);
        if (view && view.signature !== content.signature) {
            // A changed order (a picky eater, a sold-out re-order) is a NEW
            // bubble, so it pops again rather than quietly swapping text.
            this.drop(key);
            view = undefined;
        }
        if (!view) {
            view = this.create(content, sprite);
            this.views.set(key, view);
        }
        view.stack.show(view.bubble, view.bubble.extent().height);
        const { x, y } = view.stack.position(view.bubble);
        view.bubble.setPosition(x, y);
        if (view.iconKey && !view.icon && this.scene.textures.exists(view.iconKey)) {
            view.icon = this.scene.add
                .image(0, 0, view.iconKey)
                .setDisplaySize(ICON_PX, ICON_PX)
                .setOrigin(1, 0.5)
                .setDepth(BUBBLE_DEPTH + 0.5);
        }
        if (view.icon) {
            const box = view.bubble.metrics();
            view.icon.setPosition(Math.floor(box.x - box.boxW / 2 - ICON_GAP), Math.floor(box.y - 4 - box.boxH / 2));
        }
    }

    /** Drop every bubble whose key is not in `live`. */
    sweep(live: ReadonlySet<string>): void {
        for (const key of [...this.views.keys()]) {
            if (!live.has(key)) this.drop(key);
        }
    }

    drop(key: string): void {
        const view = this.views.get(key);
        if (!view) return;
        this.views.delete(key);
        view.stack.remove(view.bubble);
        view.bubble.destroy();
        view.icon?.destroy();
    }

    destroy(): void {
        for (const key of [...this.views.keys()]) this.drop(key);
    }

    private create(content: BubbleContent, sprite: BubbleAnchorSprite): BubbleView {
        const bubble = createSpeechBubble(this.scene, content.text(), {
            zoom: this.opts.zoom(),
            textSizeWorldPx: BUBBLE_TEXT_PX,
            maxWidthPx: BUBBLE_MAX_W,
            depth: BUBBLE_DEPTH,
            reducedMotion: this.opts.reducedMotion,
        });
        return { signature: content.signature, bubble, stack: overheadStackFor(sprite), iconKey: content.iconKey };
    }
}
