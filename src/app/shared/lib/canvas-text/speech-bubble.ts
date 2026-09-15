import type Phaser from 'phaser';
import { addCrispText } from './canvas-text';

/**
 * Chat speech bubble (doc 23 §2): rounded rect + tail drawn with Graphics,
 * text via addCrispText, anchored ABOVE a sprite — the container's origin
 * is the tail tip, so setPosition(x, y) glues it where a name label sits.
 *
 * Text follows the outdoor world-text rule (`district-plumbing.ts`
 * addWorldText): the Pokemon-MD face only shapes cleanly at its native 16px
 * grid, so the text rasterises at 16px and SCALES to the wanted world size.
 * Callers pass the raster `resolution` for their camera zoom — the map's own
 * `DistrictDescriptor.zoom` × scale × dpr.
 */
export interface SpeechBubbleOptions {
    /** World-px text size (hub rule: pick sizes where zoom×size/16 is an integer). */
    textSizeWorldPx: number;
    /** Raster density for the camera zoom this bubble lives under. */
    resolution: number;
    /** Wrap width in world px. */
    maxWidthPx?: number;
    depth?: number;
    /** Skip the pop tween (app reduced-motion opt-out). */
    reducedMotion?: boolean;
}

export interface SpeechBubble {
    setPosition(x: number, y: number): void;
    destroy(): void;
    readonly destroyed: boolean;
}

const PADDING_X = 4;
const PADDING_Y = 2.5;
const CORNER_RADIUS = 3;
const TAIL_HEIGHT = 4;
const TAIL_HALF_WIDTH = 3;

export function createSpeechBubble(
    scene: Phaser.Scene,
    text: string,
    options: SpeechBubbleOptions,
): SpeechBubble {
    const scale = options.textSizeWorldPx / 16;
    const label = addCrispText(scene, 0, 0, text, {
        fontSize: '16px',
        resolution: options.resolution,
        color: '#1d1f3e',
        wordWrap: { width: (options.maxWidthPx ?? 110) / scale },
        align: 'center',
    })
        .setScale(scale)
        .setOrigin(0.5, 1);

    const textW = label.width * scale;
    const textH = label.height * scale;
    const boxW = textW + PADDING_X * 2;
    const boxH = textH + PADDING_Y * 2;

    // Origin (0,0) of the container = the tail tip; box floats above it
    const graphics = scene.add.graphics();
    graphics.fillStyle(0xfffbef, 0.95);
    graphics.lineStyle(1, 0x1d1f3e, 1);
    const boxTop = -TAIL_HEIGHT - boxH;
    graphics.fillRoundedRect(-boxW / 2, boxTop, boxW, boxH, CORNER_RADIUS);
    graphics.strokeRoundedRect(-boxW / 2, boxTop, boxW, boxH, CORNER_RADIUS);
    graphics.fillTriangle(-TAIL_HALF_WIDTH, -TAIL_HEIGHT, TAIL_HALF_WIDTH, -TAIL_HEIGHT, 0, 0);
    // Tail outline: the two slanted edges only (the base sits inside the box)
    graphics.lineBetween(-TAIL_HALF_WIDTH, -TAIL_HEIGHT, 0, 0);
    graphics.lineBetween(TAIL_HALF_WIDTH, -TAIL_HEIGHT, 0, 0);

    label.setPosition(0, -TAIL_HEIGHT - PADDING_Y);

    const container = scene.add.container(0, 0, [graphics, label]);
    container.setDepth(options.depth ?? 61);

    if (!options.reducedMotion) {
        container.setScale(0.6);
        scene.tweens.add({
            targets: container,
            scale: 1,
            duration: 120,
            ease: 'Back.easeOut',
        });
    }

    let destroyed = false;
    return {
        setPosition(x: number, y: number): void {
            if (!destroyed) container.setPosition(x, y);
        },
        destroy(): void {
            if (destroyed) return;
            destroyed = true;
            container.destroy(true);
        },
        get destroyed(): boolean {
            return destroyed;
        },
    };
}
