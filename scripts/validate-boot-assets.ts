/**
 * Boot-path gate (doc 40 §1, §1.1): HEAD-check every CDN file a player's
 * first load asks for before the main menu, so no boot asset can 404 on
 * every load without CI noticing. The boot wordmark did exactly that from
 * 2026-10-13 until it was caught on 2026-10-28: its fallback (the splash's
 * inline copy) hid it from everything but the browser console.
 *
 * The list is the boot's load sites, read through the same registry
 * functions the app calls, so a re-cut that bumps a version is checked at
 * the new URL:
 *  - BootScene.preload: the wordmark at 1x AND 2x (which one loads depends
 *    on the screen, so both must exist) and the menus' frame
 *  - PreloaderScene.preload: the UI blips, every main-menu painting (one is
 *    picked at random) and the title loop's poster
 *  - PreloaderScene's boot steps: the three title songs, the intro film and
 *    the title loop
 * A new load in either scene goes on this list.
 *
 * Every one of these has a fallback in the app, and that is why this is a
 * gate: a fallback that always fires is a missing asset nobody sees.
 *
 * Run: node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs scripts/validate-boot-assets.ts
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), SKIP_CDN=1 to skip.
 */
import {
    MENU_BACKGROUND_COUNT,
    bootWordmarkPath,
    menuBackgroundPath,
    titleIntroVideoPath,
    titleScreenPosterPath,
    titleScreenVideoPath,
} from '../src/app/shared/config/title-registry.ts';
import { INTRO_BGM, MENU_BGM, TITLE_BGM, musicTrackPath } from '../src/app/shared/config/music-registry.ts';
import { UI_SFX_ASSETS } from '../src/app/shared/config/ui-sfx.config.ts';
import { MENU_BORDER_PATH } from '../src/app/shared/config/menu-border.config.ts';
import { PENDING_UPLOAD } from './assets/asset-refs.ts';
import { assetBase } from './assets/asset-base.ts';

const ASSET_BASE = assetBase();

if (process.env['SKIP_CDN'] === '1') {
    console.log('SKIP_CDN=1 — skipping boot asset HEAD checks');
    process.exit(0);
}

const paths = [
    ...new Set([
        bootWordmarkPath(1),
        bootWordmarkPath(2),
        MENU_BORDER_PATH,
        ...Object.values(UI_SFX_ASSETS).flat(),
        ...Array.from({ length: MENU_BACKGROUND_COUNT }, (_, i) => menuBackgroundPath(i + 1)),
        titleScreenPosterPath(),
        ...[INTRO_BGM, TITLE_BGM, MENU_BGM].map(musicTrackPath),
        titleIntroVideoPath(),
        titleScreenVideoPath(),
    ]),
];

/**
 * HEAD with retries, as validate-dungeon-registry.ts: a single CDN blip
 * must not fail CI, so only a miss that repeats 3× counts.
 */
async function headOk(url: string): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 500 * attempt));
        try {
            const res = await fetch(url, { method: 'HEAD' });
            if (res.ok) return true;
        } catch {
            // network throw → retry
        }
    }
    return false;
}

const absent = (
    await Promise.all(paths.map(async path => ((await headOk(`${ASSET_BASE}/${path}`)) ? null : path)))
).filter((path): path is string => path !== null);

// A key waiting on the owner's upload (`PENDING_UPLOAD`) is reported, not
// failed: a second source the boot falls back to only where the first cannot
// play (as the UI blips' MP3 twins were, until their upload on 2026-12-02),
// and the boot does not wait on its 404.
// `audit-asset-refs.ts` fails once one answers, so the list only shrinks.
for (const path of absent.filter(key => Object.hasOwn(PENDING_UPLOAD, key))) {
    console.warn(`… ${path}: pending upload (${PENDING_UPLOAD[path]})`);
}
const missing = absent.filter(key => !Object.hasOwn(PENDING_UPLOAD, key));

if (missing.length > 0) {
    console.error(`✗ ${missing.length} boot asset(s) missing on ${ASSET_BASE}:`);
    for (const path of missing) console.error(`  - ${path}`);
    console.error('Upload them (the owner\'s step) or drop the load that asks for them.');
    process.exit(1);
}
console.log(`✓ ${paths.length} boot assets on ${ASSET_BASE}`);
