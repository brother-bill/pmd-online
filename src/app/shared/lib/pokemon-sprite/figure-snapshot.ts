import type { AccessoryFit } from '@singularity/pmd-contracts';
import type Phaser from 'phaser';
import { HUB_NPC_ANIMATIONS } from '../../config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../pokemon-data';
import type { SpriteVariant } from '../sprites/sprite-variant';
import type { Direction8 } from '../../types/grid';
import { PMDAnimationDriver } from './pmd-animation-driver';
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

/** Clear pixels around the figure, so a hat's edge is never cut by the export. */
const PAD_PX = 1;

let snapshotSerial = 0;

/** What is drawn into the texture: the body and each accessory image. */
type FigurePart = Phaser.GameObjects.Sprite | Phaser.GameObjects.Image;

/**
 * Resolve to a PNG data URL of `request.species` facing `request.facing`
 * (down by default) in its
 * accessories, or `null` when no picture can be made: the sheet did not load,
 * the scene closed while it loaded, the body has no frame of its own
 * species, or the renderer cannot draw into a texture (a headless game).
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
export async function snapshotFigure(
    scene: Phaser.Scene,
    loader: PokemonLoaderService,
    request: FigureSnapshotRequest,
): Promise<string | null> {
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

    let exported: Promise<string | null> | null = null;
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

        const bounds = parts.map(part => part.getBounds());
        const left = Math.floor(Math.min(...bounds.map(box => box.x))) - PAD_PX;
        const top = Math.floor(Math.min(...bounds.map(box => box.y))) - PAD_PX;
        const right = Math.ceil(Math.max(...bounds.map(box => box.x + box.width))) + PAD_PX;
        const bottom = Math.ceil(Math.max(...bounds.map(box => box.y + box.height))) + PAD_PX;
        const width = right - left;
        const height = bottom - top;
        if (!(width > 0 && height > 0)) return null;

        texture = scene.textures.addDynamicTexture(`pmd-figure-snapshot-${++snapshotSerial}`, width, height, false);
        if (!texture) return null;
        texture.draw(parts, -left, -top).render();
        const target = texture;
        // The pixels are read and encoded inside `snapshot` itself; only the
        // Image that carries them back loads later. So everything above can
        // go in `finally`, before this promise settles.
        exported = new Promise<string | null>(resolve => {
            target.snapshot(image => {
                resolve(image && 'src' in image && image.src ? image.src : null);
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
