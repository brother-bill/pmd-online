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
 * Requests go through `scripts/assets/cdn-retry.ts`: a miss counts only when
 * it repeats, a 429 from the CDN's rate limit is waited out, and a file that
 * never got an answer fails as "not checked", never as missing.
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
import { defaultCdnClient, describeAnswer, isUnchecked } from './assets/cdn-retry.ts';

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
        ...Object.values(UI_SFX_ASSETS),
        ...Array.from({ length: MENU_BACKGROUND_COUNT }, (_, i) => menuBackgroundPath(i + 1)),
        titleScreenPosterPath(),
        ...[INTRO_BGM, TITLE_BGM, MENU_BGM].map(musicTrackPath),
        titleIntroVideoPath(),
        titleScreenVideoPath(),
    ]),
];

const cdn = defaultCdnClient();
const answers = await Promise.all(paths.map(async path => ({ path, answer: await cdn.request(`${ASSET_BASE}/${path}`) })));
const absent = answers.filter(({ answer }) => answer.kind === 'absent').map(({ path }) => path);
// A 429 that outlasted every wait, or no answer at all, says nothing about the file.
const unchecked = answers.filter(({ answer }) => isUnchecked(answer));

// A key waiting on the owner's upload (`PENDING_UPLOAD`) is reported, not
// failed: the boot leaves a 404 out at once rather than waiting on it
// (`isMissingFile`), and `audit-asset-refs.ts` fails once one answers, so
// the list only shrinks.
for (const path of absent.filter(key => Object.hasOwn(PENDING_UPLOAD, key))) {
    console.warn(`… ${path}: pending upload (${PENDING_UPLOAD[path]})`);
}
const missing = absent.filter(key => !Object.hasOwn(PENDING_UPLOAD, key));

if (unchecked.length > 0) {
    console.error(`✗ ${unchecked.length} boot asset(s) could not be checked on ${ASSET_BASE} (not missing; run it again):`);
    for (const { path, answer } of unchecked) console.error(`  - ${path}: ${describeAnswer(answer)}`);
}
if (missing.length > 0) {
    console.error(`✗ ${missing.length} boot asset(s) missing on ${ASSET_BASE}:`);
    for (const path of missing) console.error(`  - ${path}`);
    console.error('Upload them (the owner\'s step) or drop the load that asks for them.');
}
if (unchecked.length > 0 || missing.length > 0) process.exit(1);
console.log(`✓ ${paths.length} boot assets on ${ASSET_BASE}`);
