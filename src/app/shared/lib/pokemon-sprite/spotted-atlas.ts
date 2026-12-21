import type Phaser from 'phaser';
import { accessoryFrame } from '../sprites/accessory-pose';
import type { OffsetData } from '../sprites/accessory-pose';
import { paintSpotFrames, spindaCoat } from '../sprites/spinda-spots/spinda-spots';
import type { SpindaCoat, SpotFrame } from '../sprites/spinda-spots/spinda-spots';

/**
 * A spotted Spinda's own copy of an Anim atlas (doc 94 §6.1, approach A):
 * the stock atlas drawn into a canvas texture, its frames copied, and the
 * seed's spots painted on every frame by the shared painter
 * (`spinda-spots/`). `PokemonSpriteManager` makes one per animation for a
 * manager whose coat carries `spots`, and the driver plays from it.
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

/**
 * Make `to`, the painted copy of the loaded atlas `from`, unless it already
 * exists. True when `to` exists afterwards. Every frame of the stock atlas is
 * copied under its own name, size, trim and pivot, so the animations, the
 * accessory rig's frame reads and `offset_data` see the same frames as on
 * the stock atlas. A frame with no head dot (no offsets, or none for that
 * frame), and the whole sheet if its pixels cannot be read back, keep the
 * stock art: the copy is never blank.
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

    const frames: SpotFrame[] = [];
    for (const name of stock.getFrameNames()) {
        const frame = stock.get(name);
        const added = copy.add(name, 0, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight);
        if (!added) continue;
        if (frame.trimmed) added.setTrim(frame.realWidth, frame.realHeight, frame.x, frame.y, frame.cutWidth, frame.cutHeight);
        if (frame.customPivot) {
            added.customPivot = true;
            added.pivotX = frame.pivotX;
            added.pivotY = frame.pivotY;
        }
        const at = accessoryFrame(name);
        if (!at || at.animation !== paint.animation) continue;
        frames.push({
            x: frame.cutX,
            y: frame.cutY,
            w: frame.cutWidth,
            h: frame.cutHeight,
            row: at.directionIndex,
            offsets: paint.offsets?.find(row => row.direction === at.directionIndex)?.frames[at.index],
            sourceX: frame.trimmed ? frame.x : 0,
            sourceY: frame.trimmed ? frame.y : 0,
            animation: paint.animation,
            index: at.index,
        });
    }

    if (frames.some(frame => frame.offsets)) {
        try {
            const pixels = context.getImageData(0, 0, width, height);
            paintSpotFrames(pixels.data, width, frames, paint.seed, paint.coat);
            context.putImageData(pixels, 0, 0);
        } catch {
            // A sheet that cannot be read back keeps the stock art drawn above.
        }
    }
    copy.refresh();
    return true;
}
