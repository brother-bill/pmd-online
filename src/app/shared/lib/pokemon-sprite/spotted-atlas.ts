import type Phaser from 'phaser';
import { accessoryFrame } from '../sprites/accessory-pose';
import type { OffsetData } from '../sprites/accessory-pose';
import { paintSpotFrames, spindaCoat } from '../sprites/spinda-spots/spinda-spots';
import type { SpindaCoat, SpotFrame } from '../sprites/spinda-spots/spinda-spots';
import { copyPacked, repackLayout } from './atlas-repack';
import type { AtlasRect } from './atlas-repack';

/**
 * A spotted Spinda's own copy of an Anim atlas (doc 94 §6.1, approach A):
 * the stock atlas's pixels read back, the seed's spots painted on every frame
 * by the shared painter (`spinda-spots/`), and the frames repacked to their
 * opaque boxes in a canvas texture (`atlas-repack.ts`). `PokemonSpriteManager`
 * makes one per animation for a manager whose coat carries `spots`, one atlas
 * a task (`nextPaintTask`), and the driver plays from it.
 */

const SPOTS_SUFFIX = /:spots:\d+$/;

/** The painted copy's texture key: `<anim key>:spots:<seed>`. */
export function spottedAtlasKey(atlasKey: string, seed: number): string {
    return `${atlasKey}:spots:${seed}`;
}

/** The stock atlas a texture key was painted from, or the key itself when it is not a painted copy. */
export function stockAtlasKey(textureKey: string): string {
    return textureKey.replace(SPOTS_SUFFIX, '');
}

/**
 * The coat a Spinda sheet's pixels are in, read off its manifest variant id:
 * the second segment `0001` is the shiny, a first segment other than `0000`
 * the altcolor look (SpriteCollab's `0002`, `scripts/emit-spinda-spot-map.ts`).
 */
export function spindaCoatOfVariant(variantId: string): SpindaCoat {
    const [form, coat] = variantId.split('/');
    return spindaCoat(coat === '0001', form !== undefined && form !== '0000');
}

/** What `paintSpottedAtlas` needs besides the two keys. */
export interface SpottedAtlasPaint {
    /** The manifest animation the atlas holds (`Walk`): its frames are named `<animation>-Anim_<row>_<index>.png`. */
    animation: string;
    seed: number;
    coat: SpindaCoat;
    /** The animation's `offset_data`, or undefined when it did not arrive: every frame is then the stock art. */
    offsets: OffsetData | undefined;
}

/** The slice of a stock frame the copy reads (Phaser's `Frame`). */
type StockFrame = Pick<Phaser.Textures.Frame,
    'cutX' | 'cutY' | 'cutWidth' | 'cutHeight' | 'trimmed' | 'x' | 'y' | 'realWidth' | 'realHeight' | 'customPivot' | 'pivotX' | 'pivotY'>;

/**
 * Make `to`, the painted copy of the loaded atlas `from`, unless it already
 * exists. True when `to` exists afterwards.
 *
 * The copy is an ordinary trimmed atlas, repacked to each frame's opaque box
 * (doc 94 §6.1: 1.09 MB of RGBA for a dungeon Spinda, where a copy at the
 * stock size held 6.54 MB). Every frame keeps its name, its `sourceSize`,
 * its pivot and where its pixels sit in that box (`spriteSourceSize`), so a
 * sprite, its animations, the accessory rig and `offset_data` see the same
 * frames as on the stock atlas, and every frame draws pixel for pixel what
 * an unrepacked copy drew. The spots are painted on the stock layout first,
 * by the shared painter, and the painted pixels are what get packed.
 *
 * A frame with no head dot (no offsets, or none for that frame) keeps the
 * stock art. A sheet whose pixels cannot be read back is copied whole at the
 * stock size, unpainted: the copy is never blank.
 *
 * Views that draw a frame's cut without its trim (three.js, the DOM) never
 * read this texture: they paint copies of their own (doc 94 §16, §17).
 */
export function paintSpottedAtlas(
    textures: Phaser.Textures.TextureManager,
    from: string,
    to: string,
    paint: SpottedAtlasPaint,
): boolean {
    if (textures.exists(to)) return true;
    if (!textures.exists(from)) return false;
    const stock = textures.get(from);
    const image = stock.getSourceImage() as CanvasImageSource & { width: number; height: number };
    const { width, height } = image;
    const copy = textures.createCanvas(to, width, height);
    if (!copy) return false;
    const context = copy.getContext();
    context.drawImage(image, 0, 0);

    const names: string[] = [];
    const stockFrames: StockFrame[] = [];
    const spotFrames: SpotFrame[] = [];
    for (const name of stock.getFrameNames()) {
        const frame = stock.get(name);
        names.push(name);
        stockFrames.push(frame);
        const spotFrame = spotFrameOf(name, frame, paint, frame.cutX, frame.cutY);
        if (spotFrame) spotFrames.push(spotFrame);
    }

    let pixels: Uint8ClampedArray;
    try {
        pixels = context.getImageData(0, 0, width, height).data;
        if (spotFrames.some(frame => frame.offsets)) paintSpotFrames(pixels, width, spotFrames, paint.seed, paint.coat);
    } catch {
        // A sheet that cannot be read back keeps the stock art drawn above, in the stock layout.
        names.forEach((name, i) => {
            const frame = stockFrames[i];
            addFrame(copy, name, frame, { x: frame.cutX, y: frame.cutY, w: frame.cutWidth, h: frame.cutHeight }, frame.cutX, frame.cutY);
        });
        copy.refresh();
        return true;
    }

    const layout = repackLayout(pixels, width, stockFrames.map(f => ({ x: f.cutX, y: f.cutY, w: f.cutWidth, h: f.cutHeight })));
    copy.setSize(layout.width, layout.height);
    const packed = context.createImageData(layout.width, layout.height);
    copyPacked(pixels, width, layout, packed.data);
    context.putImageData(packed, 0, 0);
    names.forEach((name, i) => {
        const placed = layout.frames[i];
        addFrame(copy, name, stockFrames[i], placed.box, placed.x, placed.y);
    });
    copy.refresh();
    return true;
}

/**
 * A stock frame as the painter reads it, its pixels at (`x`, `y`), or null
 * for a frame that is not one of `paint.animation`'s.
 */
function spotFrameOf(
    name: string,
    frame: StockFrame,
    paint: Pick<SpottedAtlasPaint, 'animation' | 'offsets'>,
    x: number,
    y: number,
): SpotFrame | null {
    const at = accessoryFrame(name);
    if (!at || at.animation !== paint.animation) return null;
    return {
        x,
        y,
        w: frame.cutWidth,
        h: frame.cutHeight,
        row: at.directionIndex,
        offsets: paint.offsets?.find(row => row.direction === at.directionIndex)?.frames[at.index],
        sourceX: frame.trimmed ? frame.x : 0,
        sourceY: frame.trimmed ? frame.y : 0,
        animation: paint.animation,
        index: at.index,
    };
}

/** One frame's pixels, painted from a seed: RGBA, row by row. */
export interface SpottedStill {
    readonly seed: number;
    readonly width: number;
    readonly height: number;
    readonly pixels: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * One frame (`frameName`) of the loaded atlas `from`, painted once per seed:
 * the sprite viewer's gallery, which shows many Spinda without an atlas for
 * each. The frame is read back once, through a canvas texture that is removed
 * before this returns, so nothing stays in the registry. Empty when the atlas
 * or the frame is not there, or its pixels cannot be read back.
 */
export function paintSpottedStills(
    textures: Phaser.Textures.TextureManager,
    from: string,
    frameName: string,
    paint: Omit<SpottedAtlasPaint, 'seed'>,
    seeds: readonly number[],
): SpottedStill[] {
    if (!textures.exists(from)) return [];
    const stock = textures.get(from);
    if (!stock.getFrameNames().includes(frameName)) return [];
    const frame: StockFrame = stock.get(frameName);
    const { cutWidth: width, cutHeight: height } = frame;
    const spotFrame = spotFrameOf(frameName, frame, paint, 0, 0);
    const scratchKey = `${from}:still`;
    const scratch = textures.createCanvas(scratchKey, width, height);
    if (!scratch) return [];
    try {
        const context = scratch.getContext();
        context.drawImage(stock.getSourceImage() as CanvasImageSource, -frame.cutX, -frame.cutY);
        const plain = context.getImageData(0, 0, width, height).data;
        return seeds.map(seed => {
            const pixels = new Uint8ClampedArray(plain);
            if (spotFrame) paintSpotFrames(pixels, width, [spotFrame], seed, paint.coat);
            return { seed, width, height, pixels };
        });
    } catch {
        return [];
    } finally {
        textures.remove(scratchKey);
    }
}

/**
 * Register `name` on the copy: `box` (a rectangle of the stock frame's cut,
 * in the stock atlas's pixels) drawn from (`x`, `y`) in the copy, trimmed so
 * it lands where it sat in the stock frame's source box.
 */
function addFrame(copy: Phaser.Textures.CanvasTexture, name: string, frame: StockFrame, box: AtlasRect, x: number, y: number): void {
    const added = copy.add(name, 0, x, y, box.w, box.h);
    if (!added) return;
    const sourceX = (frame.trimmed ? frame.x : 0) + box.x - frame.cutX;
    const sourceY = (frame.trimmed ? frame.y : 0) + box.y - frame.cutY;
    const sameAsStock = box.w === frame.cutWidth && box.h === frame.cutHeight && box.x === frame.cutX && box.y === frame.cutY;
    if (frame.trimmed || !sameAsStock) added.setTrim(frame.realWidth, frame.realHeight, sourceX, sourceY, box.w, box.h);
    if (frame.customPivot) {
        added.customPivot = true;
        added.pivotX = frame.pivotX;
        added.pivotY = frame.pivotY;
    }
}

/**
 * Wait for the next task, so the next atlas paints in a task of its own
 * (doc 94 §12: one atlas at most 6.4 ms at 4x CPU, a pass's eight 28.4 ms).
 * `scheduler.yield` where the browser has it (the continuation keeps its
 * place ahead of other tasks), a zero timeout elsewhere.
 */
export function nextPaintTask(): Promise<void> {
    const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
    if (typeof scheduler?.yield === 'function') return scheduler.yield();
    return new Promise(resolve => setTimeout(resolve, 0));
}
