/**
 * Boss arena framing captures (owner 2026-11-23: "for the boss dungeon
 * arenas, we use dungeon tiles for the edges that aren't drawn. but they look
 * really ugly"). Scene-level, not a spec: boots a BUILT app, enters each boss
 * arena's floor through the test API (`jumpToFloor(99)`, as `enterBossFloor`
 * in `e2e/helpers/boot.ts`), shoots the boss scene on its first line, reads
 * the intro through, then shoots the fight's resting camera at 16:9, 4:3 and
 * 21:9 (one page, resized live: the game re-fits its width), and the same two
 * shots on a portrait phone (390x844, touch).
 *
 *   pnpm run e2e:build                       # debugHooks: __pmdTestApi
 *   pnpm run e2e:serve &                     # GET and HEAD only, on 4201
 *   node scripts/capture-boss-arenas.cjs http://localhost:4201 docs/review/boss-arena-framing after
 *
 * The third argument is the file prefix (`before` / `after`). One file per
 * arena and shot: `<prefix>-<arena>-<shot>.png`, shots `scene-16x9`,
 * `fight-16x9`, `fight-4x3`, `fight-21x9`, `scene-phone`, `fight-phone`.
 * `PMD_CAPTURE_ONLY=<arena,...>` re-takes some arenas. Each fight shot also
 * logs the camera (`cameraFrame`) and the backdrop's observation (painted
 * rect, padding, tiles still drawn). No assertions: the unit tables
 * (`boss-arena-framing.spec.ts`) are the check; this is for looking.
 *
 * Playwright is a root workspace dep, required by absolute path per the
 * `verify` skill; the boot is `@singularity/pmd-capture`'s (run `pnpm exec
 * turbo run build --filter=@singularity/pmd-capture` once in a fresh
 * checkout). Fleet jobs may run this; they may not run `playwright test`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const { bootToHub, enterDungeon } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || 'docs/review/boss-arena-framing';
const PREFIX = process.argv[4] || 'after';

/** One dungeon per painting (`BOSS_ARENAS`), each with the e2e's boss seed. */
const ARENAS = [
    'mt-thunder', 'mt-blaze', 'mt-faraway', 'northern-range',
    'stormy-sea', 'magma-cavern', 'sky-tower', 'mt-steel',
];
const SEED = 3217;
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

/** 16:9, 4:3 and 21:9 desktop windows; the game is 1080 tall in each. */
const DESKTOP = {
    '16x9': { width: 1600, height: 900 },
    '4x3': { width: 1200, height: 900 },
    '21x9': { width: 2100, height: 900 },
};
const PHONE = { width: 390, height: 844 };

/** A few rendered frames, so a change has reached the canvas. */
async function settle(page, frames = 30) {
    for (let i = 0; i < frames; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

async function shoot(page, arena, shot) {
    await settle(page);
    const file = path.join(OUT, `${PREFIX}-${arena}-${shot}.png`);
    await page.screenshot({ path: file, type: 'png' });
    const facts = await page.evaluate(() => {
        const api = window.__pmdTestApi;
        const arena = api.bossArenaAmbience?.();
        return {
            camera: api.cameraFrame?.() ?? null,
            painted: arena?.painted ?? null,
            padded: arena?.padded ?? null,
            visibleTiles: arena?.visibleTiles ?? null,
            crop: arena?.presentation?.crop ?? null,
        };
    });
    console.log('wrote', file, JSON.stringify(facts));
}

async function newPage(browser, viewport, extra = {}) {
    const context = await browser.newContext({ baseURL: BASE, viewport, ...extra });
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    page.on('crash', () => console.warn('[crash] the renderer died'));
    await bootToHub(page, { beats: BEATS });
    await page.waitForTimeout(2500); // COMMAND: the square's fade-in.
    return page;
}

async function enterBossFloor(page, dungeonId) {
    await enterDungeon(page, dungeonId, { seed: SEED });
    const jumped = await page.evaluate(() => window.__pmdTestApi.jumpToFloor(99));
    if (!jumped) throw new Error(`could not enter the boss floor of ${dungeonId}`);
    await page.waitForFunction(id => window.__pmdTestApi.bossEncounter()?.dungeonId === id, dungeonId, {
        timeout: 60_000,
    });
    await page.locator('app-story-text-dialog').waitFor({ state: 'visible', timeout: 60_000 });
    await page.waitForTimeout(1500); // COMMAND: the boss camera's 700ms ease onto the cast, and the box's entry.
}

/** The fight is live (or the boss let the party pass): no box, input open. */
async function introDone(page) {
    if (await page.locator('app-story-text-dialog').isVisible()) return false;
    return page.evaluate(() => {
        const api = window.__pmdTestApi;
        const input = api.walkerInput();
        const state = api.dungeonState();
        if (!input || input.cutsceneActive || input.uiOpen) return false;
        return state.phase === 'player' || !!state.endReason;
    });
}

/** Read the intro through: Enter on each line, the first option of each choice. */
async function readIntro(page) {
    for (let i = 0; i < 160; i++) {
        if (await introDone(page)) return true;
        const box = page.locator('app-story-text-dialog');
        if (await box.isVisible()) {
            const option = box.locator('.choice-option').first();
            if (await option.isVisible().catch(() => false)) await option.press('Enter');
            else await page.keyboard.press('Enter');
        }
        await page.waitForTimeout(250); // COMMAND: one press a quarter second; a capture, not a test.
    }
    console.warn('[intro] did not finish within 160 presses');
    return false;
}

async function captureDesktop(browser, arena) {
    const page = await newPage(browser, DESKTOP['16x9']);
    try {
        await enterBossFloor(page, arena);
        await shoot(page, arena, 'scene-16x9');
        await readIntro(page);
        await page.waitForTimeout(1500); // COMMAND: the release's 600ms ease back onto the leader.
        for (const [name, viewport] of Object.entries(DESKTOP)) {
            await page.setViewportSize(viewport);
            await page.waitForTimeout(1200); // COMMAND: the resize debounce and the game's re-fit.
            await shoot(page, arena, `fight-${name}`);
        }
    } finally {
        await page.context().close();
    }
}

async function capturePhone(browser, arena) {
    const page = await newPage(browser, PHONE, { isMobile: true, hasTouch: true });
    try {
        await enterBossFloor(page, arena);
        await shoot(page, arena, 'scene-phone');
        await readIntro(page);
        await page.waitForTimeout(1500); // COMMAND: the release's ease back onto the leader.
        await shoot(page, arena, 'fight-phone');
    } finally {
        await page.context().close();
    }
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const only = process.env.PMD_CAPTURE_ONLY?.split(',').filter(Boolean);
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        for (const arena of ARENAS) {
            if (only && !only.includes(arena)) continue;
            for (const capture of [captureDesktop, capturePhone]) {
                try {
                    await capture(browser, arena);
                } catch (error) {
                    console.warn(`[${arena}] ${capture.name} failed:`, error.message);
                }
            }
        }
    } finally {
        await browser.close();
    }
})();
