import type Phaser from 'phaser';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import type { ArenaTone, InvertedArenaRow } from '../../config/inverted-arena.config';

/**
 * The inverted arena's own colors, painted (`inverted-arena.ts`): one picture
 * of the whole floor from the tiles it is drawn with, and a dimmed copy of
 * each hanging prop's art.
 *
 * Painted once into canvas textures rather than filtered on the camera, so
 * the fighters and their shadows, the grid and the damage numbers over it
 * keep their own colors (owner 2026-12-24), and no pass runs each frame.
 */

/** One drawn cell of the floor (`SimpleDungeonRenderer.drawnCells`). */
export interface ArenaCell {
    readonly x: number;
    readonly y: number;
    /** Open floor, as against wall. */
    readonly floor: boolean;
    readonly frame: Pick<Phaser.Textures.Frame, 'cutX' | 'cutY' | 'cutWidth' | 'cutHeight' | 'source'>;
}

/** The slice of the floor's renderer the picture is painted from and laid on. */
export interface ArenaTiles {
    drawnCells(): readonly ArenaCell[];
    layOver(picture: Phaser.GameObjects.Image): void;
}

/** The painted floor's texture. One arena stands at a time, and its picture takes the texture with it. */
export const ARENA_FLOOR_TEXTURE = 'inverted-arena-floor';

/** The open floor's tiles, edges included, or null with none. */
export function floorRect(cells: readonly ArenaCell[]): { left: number; top: number; right: number; bottom: number } | null {
    const open = cells.filter(cell => cell.floor);
    if (open.length === 0) return null;
    const xs = open.map(cell => cell.x);
    const ys = open.map(cell => cell.y);
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

/** Recolor an RGBA block in place (`ArenaTone`); alpha is kept. */
export function tonePixels(data: Uint8ClampedArray, tone: ArenaTone): void {
    const { scale, offset, saturation, rgb } = tone;
    for (let i = 0; i < data.length; i += 4) {
        const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        for (let c = 0; c < 3; c++) {
            data[i + c] = rgb[c] * (offset * 255 + scale * (gray + (data[i + c] - gray) * saturation));
        }
    }
}

/**
 * Paint the floor in the row's colors and lay it over the tiles. Null, and
 * nothing laid, when this renderer or this art cannot be painted.
 */
export function paintArena(
    scene: Phaser.Scene,
    tiles: ArenaTiles,
    row: Pick<InvertedArenaRow, 'floor' | 'wall' | 'edge'>,
): Phaser.GameObjects.Image | null {
    const cells = tiles.drawnCells();
    const rect = floorRect(cells);
    if (!rect) return null;
    const size = DungeonConfig.TILE.TILE_SIZE;
    const width = (Math.max(...cells.map(cell => cell.x)) + 1) * size;
    const height = (Math.max(...cells.map(cell => cell.y)) + 1) * size;
    if (scene.textures.exists(ARENA_FLOOR_TEXTURE)) scene.textures.remove(ARENA_FLOOR_TEXTURE);
    const texture = scene.textures.createCanvas?.(ARENA_FLOOR_TEXTURE, width, height);
    if (!texture) return null;
    try {
        const context = texture.getContext();
        for (const { x, y, floor, frame } of cells) {
            const { cutX, cutY, cutWidth, cutHeight, source } = frame;
            context.drawImage(source.image as CanvasImageSource, cutX, cutY, cutWidth, cutHeight, x * size, y * size, size, size);
            const block = context.getImageData(x * size, y * size, size, size);
            tonePixels(block.data, floor ? row.floor : row.wall);
            context.putImageData(block, x * size, y * size);
        }
        const [left, top] = [rect.left * size, rect.top * size];
        const [wide, tall] = [(rect.right + 1) * size - left, (rect.bottom + 1) * size - top];
        const { color, width: line } = row.edge;
        context.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
        context.fillRect(left - line, top - line, wide + 2 * line, line);
        context.fillRect(left - line, top + tall, wide + 2 * line, line);
        context.fillRect(left - line, top, line, tall);
        context.fillRect(left + wide, top, line, tall);
    } catch {
        // Art that cannot be read back: the plain floor is a floor too.
        scene.textures.remove(ARENA_FLOOR_TEXTURE);
        return null;
    }
    texture.refresh();
    const picture = scene.add.image(0, 0, ARENA_FLOOR_TEXTURE).setOrigin(0);
    // After its last frame: the texture must outlive the image that draws it.
    picture.once('destroy', () => scene.textures.remove(ARENA_FLOOR_TEXTURE));
    tiles.layOver(picture);
    return picture;
}

/** The key of `key`'s copy in `tone`, painted on first use; `key` itself when it cannot be. */
export function paintProp(scene: Phaser.Scene, key: string, tone: ArenaTone): string {
    const to = `${key}:hanging`;
    if (scene.textures.exists(to)) return to;
    try {
        const image = scene.textures.get(key).getSourceImage() as HTMLImageElement;
        const copy = scene.textures.createCanvas(to, image.width, image.height);
        if (!copy) return key;
        const context = copy.getContext();
        context.drawImage(image, 0, 0);
        const block = context.getImageData(0, 0, image.width, image.height);
        tonePixels(block.data, tone);
        context.putImageData(block, 0, 0);
        copy.refresh();
        return to;
    } catch {
        if (scene.textures.exists(to)) scene.textures.remove(to);
        return key;
    }
}
