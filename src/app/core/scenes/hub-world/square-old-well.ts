import type Phaser from 'phaser';
import type { SheetLoaderService } from '../../../shared/lib/dungeon/sheets/sheet-loader.service';
import { objectSheetFor } from '../district/district-props';
import { districtPropDepth } from '../district/district-plumbing';

/**
 * The Old Well in the square (doc 68 §2.2, §2.6, §3.2 item 7): drawn on the
 * crossroads stone's east half, beside the road, with a small footprint for
 * its rim (`oldWellFootprint`), taking no ground from a station (the visitor
 * keeps the north rim, Ampharos the south-west one, Jirachi sleeps at the
 * centre).
 *
 * Its look follows the Charter row (`town-features.ts` 'oldwell'):
 *
 * - hidden until Team Alakazam's map adds the row (`act2.team-alakazam`);
 * - **gray** (the graypatch look, a pre-baked `Well_Old_Gray` sheet) until
 *   Jirachi goes to sleep on day 7 (`act2.jirachi-day-7`);
 * - **remembered** (its colour back) after.
 *
 * Art is the 2026-11-03 PixelLab well (`objects/Well_Old`). A sheet that is
 * not on the CDN draws nothing, and the stone's own narration still plays.
 */
export const OLD_WELL_POINT = { x: 544, y: 298 } as const;

export type OldWellLook = 'hidden' | 'gray' | 'remembered';

export const OLD_WELL_LISTED_BEAT = 'act2.team-alakazam';
export const OLD_WELL_REMEMBERED_BEAT = 'act2.jirachi-day-7';

export function oldWellLook(beats: { listed: boolean; remembered: boolean }): OldWellLook {
    if (beats.remembered) return 'remembered';
    return beats.listed ? 'gray' : 'hidden';
}

/** The rim's footprint, map px: the bottom of the stone ring, not the roof. */
export function oldWellFootprint(artHeight: number): { x: number; y: number; w: number; h: number } {
    const feetY = OLD_WELL_POINT.y + Math.round(artHeight / 2);
    return { x: OLD_WELL_POINT.x - 16, y: feetY - 14, w: 32, h: 12 };
}

export function oldWellSheet(look: Exclude<OldWellLook, 'hidden'>): string {
    return look === 'gray' ? 'Well_Old_Gray' : 'Well_Old';
}

/**
 * Draw the well for `look`, or nothing. Resolves the image (the caller owns
 * and destroys it) or null when hidden, unavailable or the visit ended.
 */
export async function mountOldWell(
    scene: Phaser.Scene,
    loader: SheetLoaderService,
    look: OldWellLook,
    alive: () => boolean,
): Promise<Phaser.GameObjects.Image | null> {
    if (look === 'hidden') return null;
    const key = objectSheetFor(loader, oldWellSheet(look));
    if (!key) return null;
    const ok = await loader.ensureLoaded(scene, 'objects', key);
    if (!ok || !alive()) return null;
    const frame = loader.frameNames('objects', key)[0];
    const image = scene.add.image(OLD_WELL_POINT.x, OLD_WELL_POINT.y, loader.textureKey('objects', key), frame);
    const feetY = OLD_WELL_POINT.y + image.height / 2;
    return image.setDepth(districtPropDepth(feetY));
}
