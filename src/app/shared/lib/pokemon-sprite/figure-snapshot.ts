import type { AccessoryFit } from '@singularity/pmd-contracts';
import type Phaser from 'phaser';
import { HUB_NPC_ANIMATIONS } from '../../config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../pokemon-data';
import type { SpriteVariant } from '../sprites/sprite-variant';
import type { Direction8 } from '../../types/grid';
import { withoutStrayTexture } from '../rendering/stray-texture';
import { PMDAnimationDriver } from './pmd-animation-driver';
import type { AccessoryReaches } from './pokemon-accessory-rig';
import type { PokemonLoaderService } from './pokemon-loader.service';

/**
 * A species standing still facing down (or `facing`), wearing what it
 * wears, nudged as it is nudged, as a picture the DOM can show (parent
 * #4541: the player card; parent #7316: the wardrobe preview, one picture
 * per facing).
 *
 * Only Phaser draws accessories (`PokemonAccessoryRig`, hung off a
 * `PMDAnimationDriver` body), so a card that wants a peer's Pokémon in its
 * hat cannot build that out of a portrait. This asks a scene for it: an
 * off-screen driver on Idle facing `down` (or the request's facing), the accessories pushed, body and
 * accessories drawn into a throwaway `DynamicTexture` and exported as a PNG
 * data URL. Every object it made is destroyed before it returns, in the same
 * tick it made them, so none of them ever reaches a camera's frame.
 *
 * `import type Phaser` only: nothing here needs a Phaser runtime value, so
 * the spec drives it on the suite's `phaserModuleMock()` with no additions.
 */

/** What to draw. The caller passes the peer's own fields through their parsers. */
export interface FigureSnapshotRequest {
    /** Species name, as presence carries it. */
    species: string;
    /** The coat: `peerSpriteVariant(peer, 'town')` for a peer. */
    variant?: SpriteVariant;
    /** What it wears: `parseAccessoryIds(peer.accessories)` for a peer. */
    accessories?: readonly string[];
    /** The way it faces on Idle; `down` by default. */
    facing?: Direction8;
    /** The look's player nudges: `parseAccessoryLook(peer.accessories).fit` for a peer. Absent is none. */
    fit?: AccessoryFit;
}

/** A box in body pixels. */
export interface FigureBox {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/**
 * The picture and where it lies, in body pixels from the body's own origin
 * (the point every facing turns about). Each picture is cut to what it shows,
 * so a surface that lays several side by side, or redraws one while a piece
 * moves, places them by these numbers: the same body pixel then stays put.
 */
export interface FigurePicture extends FigureBox {
    readonly url: string;
    /** The pixels it draws, without the clear margin of the body's cell. */
    readonly ink: FigureBox;
    /** How far each worn piece may be nudged in this facing, for a surface that moves one. */
    readonly reaches?: AccessoryReaches;
}

/** Clear pixels around the figure, so a hat's edge is never cut by the export. */
const PAD_PX = 1;

let snapshotSerial = 0;

/** What is drawn into the texture: the body and each accessory image. */
type FigurePart = Phaser.GameObjects.Sprite | Phaser.GameObjects.Image;

/**
 * The box of the pixels an exported picture draws, read from the picture: a
 * sheet's cell has a wide clear margin, and the atlas does not say how wide.
 * Null when it cannot be read (no 2D canvas) or draws nothing.
 */
function drawnBox(image: HTMLImageElement): FigureBox | null {
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    let [left, top, right, bottom] = [width, height, -1, -1];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3] === 0) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = y;
        }
    }
    return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** The whole-pixel box around `boxes`. */
export function figureUnion(boxes: readonly FigureBox[]): FigureBox {
    const x = Math.floor(Math.min(...boxes.map(box => box.x)));
    const y = Math.floor(Math.min(...boxes.map(box => box.y)));
    return {
        x,
        y,
        width: Math.ceil(Math.max(...boxes.map(box => box.x + box.width))) - x,
        height: Math.ceil(Math.max(...boxes.map(box => box.y + box.height))) - y,
    };
}

/** `snapshotFigurePicture`'s PNG alone, for a card that shows one figure. */
export async function snapshotFigure(
    scene: Phaser.Scene,
    loader: PokemonLoaderService,
    request: FigureSnapshotRequest,
): Promise<string | null> {
    return (await snapshotFigurePicture(scene, loader, request))?.url ?? null;
}

/**
 * Resolve to a PNG data URL of `request.species` facing `request.facing`
 * (down by default) in its accessories, and where it lies (`FigurePicture`),
 * or `null` when no picture can be made: the sheet did not load, the scene
 * closed while it loaded, the body has no frame of its own species, or the renderer cannot draw into a texture (a headless game).
 * The caller then shows `loadSpeciesPortraitUrl` instead.
 *
 * The sheet is asked for with `HUB_NPC_ANIMATIONS` and the same coat a town
 * ghost uses, which is the ghost's own cache key: when the peer is standing
 * in this scene, `loadPokemon` hands back the manager its ghost already
 * holds and nothing is downloaded. That manager belongs to the loader's
 * cache (the scene's shutdown, or the next `unloadAllExcept`, frees it), so
 * this never destroys it: destroying it would pull the atlas out from under
 * the ghost.
 *
 * A data URL rather than a blob URL: Phaser's snapshot already produces one,
 * and a caller has nothing to revoke.
 */
export async function snapshotFigurePicture(
    scene: Phaser.Scene,
    loader: PokemonLoaderService,
    request: FigureSnapshotRequest,
): Promise<FigurePicture | null> {
    const { spriteId } = getPMDSpriteInfo(request.species);
    let manager: Awaited<ReturnType<PokemonLoaderService['loadPokemon']>>;
    try {
        manager = await loader.loadPokemon(scene, spriteId, request.species, {
            ...request.variant,
            animations: HUB_NPC_ANIMATIONS,
        });
    } catch {
        return null;
    }
    if (!manager) return null;

    let exported: Promise<FigurePicture | null> | null = null;
    const driver = new PMDAnimationDriver(scene, manager, spriteId);
    const { sprite, shadow } = driver.initSprites(0, 0);
    let texture: Phaser.Textures.DynamicTexture | null = null;
    try {
        driver.setIdle(request.facing ?? 'down');
        // A substitute or a placeholder is not this species: the portrait
        // fallback is the truer picture.
        if (!driver.hasIntendedFrame()) return null;
        // Top-left on whole pixels, so the atlas is sampled 1:1 rather than
        // half a texel off on a sheet with an odd frame width.
        sprite.setPosition(sprite.displayOriginX, sprite.displayOriginY);
        // Dressed after the move: the rig places each piece as it mounts.
        driver.setAccessories(request.accessories ?? [], request.fit);
        const parts: FigurePart[] = [sprite, ...driver.accessoryImages().filter(image => image.visible)];
        // A card is drawn in daylight, whatever hour the town is at: the
        // town lighting tints the body and each piece the moment they register.
        for (const part of parts) part.clearTint();
        // Painter's order is the draw order here, not the display list's: a
        // piece worn behind the body (its depth one ulp below) goes first.
        parts.sort((a, b) => a.depth - b.depth);

        const drawn = figureUnion(parts.map(part => part.getBounds()));
        const left = drawn.x - PAD_PX;
        const top = drawn.y - PAD_PX;
        const width = drawn.width + 2 * PAD_PX;
        const height = drawn.height + 2 * PAD_PX;
        if (!(width > 0 && height > 0)) return null;

        texture = withoutStrayTexture(scene, () => scene.textures.addDynamicTexture(`pmd-figure-snapshot-${++snapshotSerial}`, width, height, false));
        if (!texture) return null;
        texture.draw(parts, -left, -top).render();
        const target = texture;
        const reaches = driver.accessoryReaches();
        const place = { x: left - sprite.x, y: top - sprite.y, width, height };
        // The pixels are read and encoded inside `snapshot` itself; only the
        // Image that carries them back loads later. So everything above can
        // go in `finally`, before this promise settles.
        exported = new Promise<FigurePicture | null>(resolve => {
            target.snapshot(image => {
                if (!image || !('src' in image) || !image.src) {
                    resolve(null);
                    return;
                }
                const ink = drawnBox(image) ?? { x: 0, y: 0, width, height };
                resolve({ url: image.src, ...place, ink: { ...ink, x: place.x + ink.x, y: place.y + ink.y }, reaches });
            });
        });
    } catch {
        return null;
    } finally {
        sprite.destroy();
        shadow.destroy();
        if (texture) scene.textures.remove(texture);
    }
    return exported;
}
