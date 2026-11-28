import type Phaser from 'phaser';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { objectSheetFor } from '../district/object-sheet';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';

/**
 * The Old Well in the square (doc 68 §2.2, §2.6, §3.2 item 7): drawn in the
 * plaza's bottom-right corner, south of the east-west road and east of the
 * south road, with a small footprint for its rim (`oldWellFootprint`),
 * taking no ground from a station (the visitor keeps the crossroads' north
 * rim, the guild its south-west one, Jirachi sleeps at the centre).
 *
 * Owner 2026-11-04: it first stood at (544,298), on the crossroads' east
 * rim, and its rim sat across the east-west road "which has a lot of foot
 * traffic", so it moved down and a little right, into the corner. The art
 * (42×52) ends on the plaza's south edge (row 379) and its east one (x 568);
 * `square-v5-reach.spec.ts` walks every road row and column and every
 * station with the rim standing. Every scene that frames the well reads this
 * point (`act2-well-cutscene.ts`, `act4-square-cutscenes.ts` `playWell`, the
 * cracked bell below), never a copy of it.
 *
 * Its look follows the Charter row (`town-features.ts` 'oldwell'):
 *
 * - hidden until Team Alakazam's map adds the row (`act2.team-alakazam`);
 * - **gray** (the graypatch look, a pre-baked `Well_Old_Gray` sheet) until
 *   Jirachi goes to sleep on day 7 (`act2.jirachi-day-7`);
 * - **remembered** (its colour back) after.
 *
 * Art is the 2026-11-03 PixelLab well (`objects/Well_Old`, uploaded in art
 * pass 2). While its sheet is unavailable (not in the objects manifest yet,
 * or the load failed), the CDN's own stone well (`OLD_WELL_STAND_IN`) stands
 * in at the same point with the same rim, so the scenes that talk about a
 * well never frame an empty corner (owner, #5072 R35). The real sheet takes
 * over on the next square entry that finds it.
 */
export const OLD_WELL_POINT = { x: 547, y: 352 } as const;

/** `Well_Old.None` / `Well_Old_Gray.None`: one 42×52 frame. The rim and the depth are this box's. */
export const OLD_WELL_ART = { w: 42, h: 52 } as const;

/**
 * What stands in while the well's own sheet is unavailable: `Well_Stone`, a
 * 48×48 stone well already on the CDN, scaled into the art's box and standing
 * on its feet line. The gray look is a cool gray tint (the stand-in has no
 * pre-baked gray copy).
 */
export const OLD_WELL_STAND_IN = { sheet: 'Well_Stone', grayTint: 0x9ca3ab } as const;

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

/** How a sheet is drawn in the well's box: the real art as it is, the stand-in scaled to fit and maybe tinted. */
export function oldWellDraw(
    look: Exclude<OldWellLook, 'hidden'>,
    sheet: string,
    size: { w: number; h: number },
): { scale: number; tint: number | null } {
    if (sheet === oldWellSheet(look)) return { scale: 1, tint: null };
    return {
        scale: Math.min(1, OLD_WELL_ART.w / size.w, OLD_WELL_ART.h / size.h),
        tint: look === 'gray' ? OLD_WELL_STAND_IN.grayTint : null,
    };
}

/**
 * Draw the well for `look`: its own sheet, else the stand-in, else nothing.
 * Resolves the image (the caller owns and destroys it) or null when hidden,
 * neither sheet is available or the visit ended. Either way the image stands
 * centered on `OLD_WELL_POINT.x` with its feet on the art's bottom row, so the
 * rim (`oldWellFootprint(OLD_WELL_ART.h)`) is the same under both.
 */
export async function mountOldWell(
    scene: Phaser.Scene,
    loader: SheetLoaderService,
    look: OldWellLook,
    alive: () => boolean,
): Promise<Phaser.GameObjects.Image | null> {
    if (look === 'hidden') return null;
    const feetY = OLD_WELL_POINT.y + OLD_WELL_ART.h / 2;
    for (const sheet of [oldWellSheet(look), OLD_WELL_STAND_IN.sheet]) {
        const key = objectSheetFor(loader, sheet);
        if (!key) continue;
        const ok = await loader.ensureLoaded(scene, 'objects', key);
        if (!alive()) return null;
        if (!ok) continue;
        const frame = loader.frameNames('objects', key)[0];
        const image = scene.add.image(OLD_WELL_POINT.x, feetY, loader.textureKey('objects', key), frame).setOrigin(0.5, 1);
        const draw = oldWellDraw(look, sheet, { w: image.width, h: image.height });
        image.setScale(draw.scale);
        if (draw.tint !== null) image.setTint(draw.tint);
        return image.setDepth(districtPropDepth(feetY));
    }
    return null;
}

/**
 * Ho-Oh's cracked bell on the well's rope post (doc 71 A4-4b, A4-7d): the
 * Partner hangs it there on the walk to the gate when the team took it
 * (`faraway-ember` = take), and it stays. Art pass 2 staged it
 * (`objects/Bell_Cracked`); a sheet not on the CDN draws nothing.
 */
export const CRACKED_BELL_BEAT = 'act4.walk';
export const CRACKED_BELL_SHEET = 'Bell_Cracked';
/** Where it hangs, from the well's centre (map px), and how big: half its art, a bell on a post. */
export const CRACKED_BELL_HANG = { dx: 19, dy: -6, scale: 0.5 } as const;

export function crackedBellHangs(state: { walked: boolean; tookEmber: boolean; look: OldWellLook }): boolean {
    return state.walked && state.tookEmber && state.look !== 'hidden';
}

/** Hang the bell, or nothing. Resolves the image (the caller owns it) or null. */
export async function mountCrackedBell(
    scene: Phaser.Scene,
    loader: SheetLoaderService,
    alive: () => boolean,
): Promise<Phaser.GameObjects.Image | null> {
    const key = objectSheetFor(loader, CRACKED_BELL_SHEET);
    if (!key) return null;
    const ok = await loader.ensureLoaded(scene, 'objects', key);
    if (!ok || !alive()) return null;
    const frame = loader.frameNames('objects', key)[0];
    const x = OLD_WELL_POINT.x + CRACKED_BELL_HANG.dx;
    const y = OLD_WELL_POINT.y + CRACKED_BELL_HANG.dy;
    const image = scene.add.image(x, y, loader.textureKey('objects', key), frame).setScale(CRACKED_BELL_HANG.scale);
    // Drawn with the well's front rim: the post it hangs from is the well's own.
    return image.setDepth(districtPropDepth(OLD_WELL_POINT.y + OLD_WELL_ART.h / 2) + 0.01);
}
