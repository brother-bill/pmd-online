import { ACCESSORY_PALETTE } from '../../../../shared/config/accessories.config';
import { resolveAccessoryPose } from '../../../../shared/lib/sprites/accessory-pose';
import type { AccessoryDefinition, CosmeticBodyFit, OffsetData } from '../../../../shared/lib/sprites/accessory-pose';
import { accessoryArt } from '../../../../shared/lib/sprites/eyewear-lenses';
import type { AccessoryArt } from '../../../../shared/lib/sprites/eyewear-lenses';
import type { FrameBox } from '../../../../shared/lib/sprites/sheet-image.service';
import { PMD_DIRECTIONS } from '../../../../shared/lib/grid/grid-util';

/** How the eight facings are laid out, each by the sheet row it draws; null is the empty middle. */
export const FACING_LAYOUTS: Readonly<Record<'compass' | 'rows' | 'front', readonly (readonly (number | null)[])[]>> = {
    /** Each facing on the side it looks to, away from the middle. */
    compass: [[5, 4, 3], [6, null, 2], [7, 0, 1]],
    /** Two rows, for a wide and low box: a turn on the spot. */
    rows: [[0, 1, 2, 3], [4, 5, 6, 7]],
    /** From in front alone, for a small box. */
    front: [[0]],
};

/** The piece on one frame: its drawing, and where its pivot goes in frame pixels. */
export interface WornPiece {
    readonly art: AccessoryArt;
    readonly x: number;
    readonly y: number;
    readonly rotation: number;
    readonly behind: boolean;
}

/**
 * The piece on every frame of the standing sheet, `[facing][frame]`, placed
 * by the game's own rule (`resolveAccessoryPose`, `accessoryArt`: what
 * `PokemonAccessoryRig` draws in town). Null where the game hides it.
 */
export function wornPieces(
    definition: AccessoryDefinition,
    frames: number,
    offsets: OffsetData,
    fit: CosmeticBodyFit | undefined,
): (WornPiece | null)[][] {
    return PMD_DIRECTIONS.map((direction, directionIndex) =>
        Array.from({ length: frames }, (_, index) => {
            const pose = resolveAccessoryPose(definition, { animation: 'Idle', direction, directionIndex, index }, offsets, fit);
            return pose && {
                art: accessoryArt(definition, pose.lenses),
                x: pose.x, y: pose.y, rotation: pose.rotation, behind: pose.layer === 'behind',
            };
        }),
    );
}

/** The one box, in frame pixels, that holds the body and the piece in every facing and frame. */
export function wornBox(body: FrameBox, pieces: readonly (readonly (WornPiece | null)[])[]): FrameBox {
    let left = body.x, top = body.y, right = body.x + body.w, bottom = body.y + body.h;
    for (const piece of pieces.flat()) {
        if (!piece) continue;
        const { pixels, pivot } = piece.art;
        const cos = Math.cos(piece.rotation), sin = Math.sin(piece.rotation);
        for (const cx of [-pivot.x, pixels[0].length - pivot.x]) {
            for (const cy of [-pivot.y, pixels.length - pivot.y]) {
                const x = piece.x + cx * cos - cy * sin, y = piece.y + cx * sin + cy * cos;
                left = Math.min(left, x);
                right = Math.max(right, x);
                top = Math.min(top, y);
                bottom = Math.max(bottom, y);
            }
        }
    }
    left = Math.floor(left);
    top = Math.floor(top);
    return { x: left, y: top, w: Math.ceil(right) - left, h: Math.ceil(bottom) - top };
}

const drawings = new WeakMap<AccessoryArt, HTMLCanvasElement>();

/** The piece's pixels as a picture, drawn once: a fraction of a pixel then moves it whole, with no seams. */
function drawingOf(art: AccessoryArt): HTMLCanvasElement {
    let canvas = drawings.get(art);
    if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.width = art.pixels[0].length;
        canvas.height = art.pixels.length;
        const context = canvas.getContext('2d');
        const palette = ACCESSORY_PALETTE as Record<string, string>;
        art.pixels.forEach((row, y) => {
            for (let x = 0; x < row.length; x++) {
                const color = palette[row[x]];
                if (!context || !color) continue;
                context.fillStyle = color;
                context.fillRect(x, y, 1, 1);
            }
        });
        drawings.set(art, canvas);
    }
    return canvas;
}

/** Paint the piece at its pose, in the current frame's own pixels. */
export function paintPiece(context: CanvasRenderingContext2D, piece: WornPiece): void {
    context.save();
    context.translate(piece.x, piece.y);
    context.rotate(piece.rotation);
    context.drawImage(drawingOf(piece.art), -piece.art.pivot.x, -piece.art.pivot.y);
    context.restore();
}
