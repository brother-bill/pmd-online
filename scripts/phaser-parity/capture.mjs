#!/usr/bin/env node
/**
 * Phaser visual-parity frames (doc 47 P4-1): one PNG per scene per device
 * pixel ratio, taken from the BUILT game on a frozen clock, so the Phaser 4
 * upgrade can be judged by pixels rather than by eye. `diff.mjs` compares a
 * run against the committed set in `docs/reference/phaser3/`.
 *
 *   node scripts/phaser-parity/capture.mjs                     # every frame, DPR 1 and 2
 *   node scripts/phaser-parity/capture.mjs --only square,cafe  # some groups
 *   node scripts/phaser-parity/capture.mjs --dpr 1.5           # another ratio
 *   node scripts/phaser-parity/capture.mjs --out docs/reference/phaser3   # re-take the reference
 *
 * This is a script and not an e2e spec on purpose (doc 47 §6): nothing in it
 * asserts. What it produces needs a human's eyes on the diff.
 *
 * ## How a frame is made the same frame twice
 *
 * - The harness is title-capture's (`../title-capture/lib.mjs`): the e2e
 *   build served locally (debug hooks without `?debug`), headless Chromium,
 *   SwiftShader, and `virtual-clock.js` — the page's rAF, timers,
 *   `performance.now()` and `Date.now()` frozen and stepped by hand.
 * - `determinism.js` seeds `Math.random` and starts the wall clock at a
 *   fixed instant (midday, 2026-09-25 UTC), and the context pins the
 *   timezone and locale.
 * - The clock is frozen BEFORE each transition (Play, a road, a door, the
 *   dungeon gate) and stepped by hand from there, 1/60 s a frame. A scene
 *   has ARRIVED when its camera has finished fading in (`cameraEffects`) and
 *   whatever it stages is standing; every frame is counted from that point
 *   (`ARRIVAL_FRAMES`, then `SETTLE_FRAMES` after staging the shot).
 * - Game time never moves while a Phaser loader has work (`advance`,
 *   `loadersIdle`): an atlas that takes 80 ms on one run and 800 ms on the
 *   next lands at the same GAME time on both, so the Pokémon it belongs to
 *   starts its idle loop on the same frame.
 * - A real DPR needs its own BROWSER (`--force-device-scale-factor`), not a
 *   context: in chrome-headless-shell `deviceScaleFactor` changes
 *   `devicePixelRatio` and leaves the canvas's device box at CSS pixels
 *   (`apps/pmd-online/CLAUDE.md`, `ui-scale-probe`'s R22 cases). Each DPR
 *   is one browser; each group is one context in it, closed before the next.
 * - The shot is CDP `Page.captureScreenshot` as PNG, which is the device
 *   box: 1280×720 CSS px at DPR 2 is a 2560×1440 file. `manifest.json`
 *   records the size and fails the run if it is not viewport × DPR.
 *
 * What stays unpinned is what a raw `fetch` or IndexedDB times (a sprite
 * manifest read before its atlas is queued, a save write): the residue is a
 * sprite a frame out of phase. `--repeat` measures exactly that (two passes
 * over the same build, diffed) and writes it to the manifest as `noise`;
 * the budgets `diff.mjs` holds a candidate to are built from it.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import {
    APP_DIR,
    TOP_APP_DIR,
    VIRTUAL_CLOCK,
    loadChromium,
    serveStatic,
    setHudHidden,
    sleep,
    until,
} from '../title-capture/lib.mjs';
import { HERE, budgetsFromNoise, compareDirs } from './compare.mjs';

// ─── fixed parameters (changing any of these invalidates the reference) ───

/** CSS viewport every frame is taken at. DPR multiplies it into the PNG. */
export const VIEWPORT = { width: 1280, height: 720 };
/** One stepped frame. The game's own loop runs at 60. */
const FRAME_MS = 1000 / 60;
/** Frames stepped between staging a shot and taking it (half a second). */
const SETTLE_FRAMES = 30;
/** Frames stepped after a scene has ARRIVED (see `arrived`) before staging starts. */
const ARRIVAL_FRAMES = 60;
/** Consecutive idle-loader checks that count as "everything has landed" (`settleLoads`). */
const QUIET_FRAMES = 20;
/**
 * The page-clock instant (`performance.now()`, ms) every group freezes at.
 * Each freezes within seconds of its page load; two minutes is headroom for a
 * slow box, and `freeze` throws if a group ever gets there late.
 */
const FREEZE_AT_MS = 120_000;
/** Longest a single frame is held for a loader before the clock moves anyway. */
const LOAD_HOLD_MS = 15_000;
/** `Math.random` seed and the instant the page's wall clock starts at. */
export const SEED = 4701;
export const EPOCH = Date.UTC(2026, 8, 25, 12, 0, 0);
/**
 * The title paintings are explicit capture inputs, not values in the seeded
 * random stream. Phaser 4 creates more UUIDs before the preloader than v3,
 * so consuming Math.random here would compare different art rather than
 * renderers. These are the pair used by the committed v3 reference.
 */
export const PAINTINGS = Object.freeze({ menu: 4, title: 1 });
/** The dungeon floor every dungeon frame is taken on (`pinNextRunSeed`). */
const RUN_SEED = 20260925;
/** The starter and team name every group boots with. */
const STARTER = { nature: 'Docile', species: 'Pikachu', team: 'Parity' };
/** The teammate staged beside the walker for a name label (`stagePeer`). */
const PEER = { name: 'Eevee', species: 'Eevee' };

const DETERMINISM = readFileSync(join(HERE, 'determinism.js'), 'utf8');

// ─── cli ─────────────────────────────────────────────────────────────────

function parseArgs(argv) {
    const opt = {
        dprs: [1, 2],
        out: join(TOP_APP_DIR, 'local-assets', 'phaser-parity', 'latest'),
        app: resolve(APP_DIR, '..', '..', 'dist', 'apps', 'pmd-online-e2e', 'browser'),
        url: null,
        only: null,
        repeat: false,
        headed: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const next = () => argv[++i];
        if (a === '--dpr') opt.dprs = next().split(',').map(Number);
        else if (a === '--out') opt.out = resolve(next());
        else if (a === '--app') opt.app = resolve(next());
        else if (a === '--url') opt.url = next();
        else if (a === '--only') opt.only = next().split(',');
        else if (a === '--repeat') opt.repeat = true;
        else if (a === '--headed') opt.headed = true;
        else if (a === 'list') opt.list = true;
        else throw new Error(`unknown argument ${a}`);
    }
    return opt;
}

const log = (...args) => console.log(`[parity ${new Date().toISOString().slice(11, 19)}]`, ...args);

// ─── the clock ───────────────────────────────────────────────────────────

/**
 * Freeze at a FIXED instant of the page's clock, not wherever real time had
 * got to: Phaser hands every scene update the raw frame timestamp, and a
 * picture drawn off it (the Stadium's spotlights sweep on `sin(time)`) is
 * only the same picture twice if that absolute number is.
 */
const freeze = page => page.evaluate(at => window.__tcClock.freeze(at), FREEZE_AT_MS);

/**
 * Advance the frozen clock one frame — but never while a Phaser loader has a
 * file IN FLIGHT or being processed (`loadersBusy`). Game time stands still
 * while an atlas downloads, so a Pokémon that appears when its sprite lands
 * appears at the same GAME time on every run and starts its idle loop on the
 * same frame, however slow the CDN was.
 *
 * Only in flight: a file merely QUEUED has to have the frame. A file added
 * to a loader that is already running waits in `list` for
 * `LoaderPlugin#update` to start it, and that runs on a game step — holding
 * the clock for it holds it forever (every Pokémon a district stages after
 * its first batch is exactly that).
 */
async function advance(page) {
    const started = Date.now();
    const deadline = started + LOAD_HOLD_MS;
    while (Date.now() < deadline) {
        const loading = await page
            .evaluate(() =>
                (window.__pmdTestApi?.loadersBusy?.() ?? []).some(b => b.inflight.length > 0 || b.processing > 0),
            )
            .catch(() => false);
        if (!loading) break;
        await sleep(20);
    }
    if (Date.now() >= deadline) log(`   !! a loader held the clock for ${LOAD_HOLD_MS} ms — moving on`);
    await page.evaluate(ms => window.__tcClock.advance(ms), FRAME_MS);
}

/** Step `n` frames on the frozen clock. */
async function step(page, n) {
    for (let i = 0; i < n; i++) await advance(page);
}

/**
 * Step (frozen) until `fn` holds in the page, letting real time pass between
 * frames so a fetch or an IndexedDB write the frame is waiting on can land.
 */
async function stepUntil(page, fn, { label, maxFrames = 900, arg } = {}) {
    for (let i = 0; i < maxFrames; i++) {
        if (await page.evaluate(fn, arg).catch(() => false)) return i;
        await advance(page);
        await sleep(15);
    }
    throw new Error(`stepped ${maxFrames} frames and never saw ${label}`);
}

/**
 * Step until every scene loader has been idle for `QUIET_FRAMES` checks in a
 * row and nothing on the display list is Phaser's missing-texture box. A
 * Pokémon loader can fetch its manifest before it queues anything, hence a
 * quiet WINDOW rather than one idle read; and the window steps frames,
 * because some sprites are only requested from an update (a ghost is spawned
 * by the presence reconcile).
 */
async function settleLoads(page, label) {
    let quiet = 0;
    for (let i = 0; i < 3000; i++) {
        const idle = await page
            .evaluate(() => {
                const api = window.__pmdTestApi;
                return api.loadersIdle() && !api.sceneSprites('__MISSING').some(s => s.visible);
            })
            .catch(() => false);
        quiet = idle ? quiet + 1 : 0;
        if (quiet >= QUIET_FRAMES) return i;
        await advance(page);
        await sleep(30);
    }
    throw new Error(`the loaders never went quiet (${label})`);
}

// ─── a client ────────────────────────────────────────────────────────────

/**
 * A fresh context with the determinism and virtual-clock init scripts,
 * loaded to the point where `__pmdTestApi` exists. The clock is still
 * running; each group freezes it before the transition it cares about.
 */
async function newClient(browser, url, { storage = {}, query = 'title=0' } = {}) {
    const context = await browser.newContext({
        viewport: VIEWPORT,
        // The browser already runs at this DPR (--force-device-scale-factor);
        // this only keeps the context from overriding it back to 1.
        deviceScaleFactor: browser.__parityDpr,
        timezoneId: 'UTC',
        locale: 'en-US',
        reducedMotion: 'no-preference',
        colorScheme: 'dark',
    });
    await context.addInitScript(
        ([seed, epoch, entries, paintings]) => {
            window.__parityConfig = { seed, epoch, paintings };
            // Only on the first document: a reload must not stamp over what
            // the game saved since.
            if (!sessionStorage.getItem('parity-seeded')) {
                for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
                sessionStorage.setItem('parity-seeded', '1');
            }
        },
        [SEED, EPOCH, storage, PAINTINGS],
    );
    await context.addInitScript({ content: DETERMINISM });
    // CSS animations and transitions run on the compositor's clock, which the
    // virtual clock cannot stop — the menu cursor's pulse was the one
    // difference between two runs of the main menu. Every one of them
    // finishes instantly instead, so DOM chrome is always in its end state.
    // The canvas is the subject here; the DOM is only in the frame.
    await context.addInitScript(() => {
        const css =
            '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important;' +
            ' animation-iteration-count: 1 !important; transition-duration: 0s !important;' +
            ' transition-delay: 0s !important; caret-color: transparent !important; }';
        const add = () => {
            const tag = document.createElement('style');
            tag.id = 'parity-no-css-motion';
            tag.textContent = css;
            document.head.appendChild(tag);
        };
        if (document.head) add();
        else document.addEventListener('DOMContentLoaded', add, { once: true });
    });
    await context.addInitScript({ content: VIRTUAL_CLOCK });
    const page = await context.newPage();
    page.on('pageerror', e => log(`   !! ${String(e).slice(0, 200)}`));
    await page.goto(`${url}/?${query}`, { waitUntil: 'load' });
    await until(page, () => !!window.__pmdTestApi, { label: 'test api', timeout: 90_000 });
    return { context, page };
}

/**
 * Has the scene ARRIVED: it is `key`, its camera is fully visible and done
 * fading in, and whatever else `need` names is standing. An arrival fade
 * starts when the map is ready — an async moment — so this, not the scene
 * key, is the frame every group counts from.
 */
function arrived(page, key, need = {}) {
    return stepUntil(
        page,
        ([k, n]) => {
            const api = window.__pmdTestApi;
            if (api.currentScene() !== k) return false;
            const fx = api.cameraEffects();
            if (!fx || fx.fading || fx.alpha < 1) return false;
            if (n.player && !api.playerPos()) return false;
            if (n.player) {
                const w = api.walkerInput();
                if (!w || w.inputLocked || w.cutsceneActive) return false;
            }
            if (n.stations && !(api.districtStations()?.stations?.length > 0)) return false;
            if (n.hub && !(api.hubStations()?.stations?.length > 0)) return false;
            if (n.chat && api.chatBubbleCount() === null) return false;
            if (n.floor) {
                const s = api.dungeonState();
                if (!s.dungeonActive || !s.player || !api.playerPromptReady()) return false;
            }
            return true;
        },
        { label: `${key} to arrive`, maxFrames: 6000, arg: [key, need] },
    ).then(() => settleLoads(page, key));
}

/**
 * Main menu → the square, quiz and entry beats spent (the same stamps as
 * `e2e/helpers/boot.ts`). Play is clicked on the running clock and the
 * clock frozen straight after, so the square's whole staging is stepped.
 */
async function toSquare(page, beats = []) {
    await page.evaluate(
        ([n, s, team]) => {
            const api = window.__pmdTestApi;
            api.completeQuiz(n, s);
            api.setTeamName(team);
        },
        [STARTER.nature, STARTER.species, STARTER.team],
    );
    for (const beat of ['square.pond', 'act1.awakening', ...beats]) {
        await page.evaluate(b => window.__pmdTestApi.markStoryBeat(b), beat);
    }
    await page.getByRole('option', { name: /^play$/i }).click();
    await freeze(page);
    await arrived(page, 'HubWorldScene', { player: true, hub: true, chat: true });
    await step(page, ARRIVAL_FRAMES);
}

/** Take a road out of the square (frozen) and step until the district has arrived. */
async function takeRoad(page, road, sceneKey) {
    await page.evaluate(r => void window.__pmdTestApi.openRoad(r), road);
    await arrived(page, sceneKey, { player: true, stations: true });
    await step(page, ARRIVAL_FRAMES);
}

/**
 * Park the camera on a point at a zoom, follow off. `cameraFly` resolves off
 * a tween, which on a frozen clock resolves on the next step — so it is
 * started, not awaited.
 */
async function parkCamera(page, { x, y, zoom }) {
    await page.evaluate(
        o => void window.__pmdTestApi.cameraFly({ fromX: o.x, fromY: o.y, toX: o.x, toY: o.y, zoom: o.zoom, ms: 0, refollow: false }),
        { x, y, zoom },
    );
    await step(page, 2);
}

/**
 * The weather overlay's texture is fetched on first use, so a frozen step
 * alone never sees it arrive: step with real time between frames until the
 * overlay (a TileSprite — `sceneSprites` finds it by its display texture) is
 * on the display list.
 */
const weatherDrawn = page =>
    stepUntil(page, () => window.__pmdTestApi.sceneSprites('weather:').some(s => s.visible), {
        label: 'the weather overlay',
    }).then(() => settleLoads(page, 'the weather overlay'));

const hideChat = page => setHudHidden(page, true, { hud: false });
const hideHud = page => setHudHidden(page, true);

// ─── the shot ────────────────────────────────────────────────────────────

/**
 * Settle and shoot. The clock must already be frozen and the frame staged.
 * After the PNG, R22's own numbers for every world text in the scene
 * (`worldTextPixelGrid`: device px per texel, sub-pixel corner) — a probe
 * that renders one more frame, which is why it runs after the shot.
 */
async function shoot(ctx, page, name, notes = {}) {
    await step(page, SETTLE_FRAMES);
    const cdp = await page.context().newCDPSession(page);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await cdp.detach();
    const file = `${name}@dpr${ctx.dpr}.png`;
    const png = Buffer.from(data, 'base64');
    writeFileSync(join(ctx.out, file), png);
    const size = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
    const want = { width: Math.round(VIEWPORT.width * ctx.dpr), height: Math.round(VIEWPORT.height * ctx.dpr) };
    if (size.width !== want.width || size.height !== want.height) {
        throw new Error(`${file} is ${size.width}×${size.height}, not the device box ${want.width}×${want.height} — the DPR did not take`);
    }
    const missing = await page.evaluate(
        () => window.__pmdTestApi.sceneSprites?.('__MISSING')?.filter(s => s.visible).length ?? 0,
    );
    if (missing > 0) log(`   !! ${file}: ${missing} object(s) drawn with the missing texture`);
    const textGrid = await probeTextGrid(page);
    ctx.frames.push({
        file,
        name,
        dpr: ctx.dpr,
        size,
        scene: await page.evaluate(() => window.__pmdTestApi.currentScene()),
        camera: await page.evaluate(() => {
            const s = window.__pmdTestApi.cameraSample?.();
            return s ? { scrollX: s.scrollX, scrollY: s.scrollY, zoom: s.zoom } : null;
        }),
        missingTextures: missing,
        textGrid,
        ...notes,
    });
    log(`   ${file} (${size.width}×${size.height}, ${(png.length / 1024).toFixed(0)} KB)`);
}

/** `worldTextPixelGrid` needs a postrender, so step frames until it answers. */
async function probeTextGrid(page) {
    let done = false;
    let value = null;
    const p = page
        .evaluate(() => window.__pmdTestApi.worldTextPixelGrid())
        .then(v => (value = v), () => null)
        .finally(() => (done = true));
    for (let i = 0; i < 60 && !done; i++) {
        await page.evaluate(ms => window.__tcClock.advance(ms), FRAME_MS).catch(() => {});
        await sleep(20);
    }
    await Promise.race([p, sleep(0)]);
    if (!value) return null;
    return {
        dpr: value.dpr,
        device: value.device,
        backing: value.backing,
        texts: value.texts.map(t => ({
            text: t.text.slice(0, 40),
            resting: t.resting,
            texelToDevice: [round4(t.texelToDeviceX), round4(t.texelToDeviceY)],
            offset: [round4(t.offsetX), round4(t.offsetY)],
        })),
    };
}
const round4 = v => Math.round(v * 1e4) / 1e4;

// ─── the groups ──────────────────────────────────────────────────────────

/**
 * One group = one fresh context. Each names what it is FOR — the Phaser
 * surface doc 47 says the upgrade touches — because that is what a reviewer
 * of a red diff needs to know first.
 */
export const GROUPS = {
    /** Title (BitmapMask shine, gradient world text) and the main menu. */
    front: {
        frames: ['title', 'main-menu'],
        async run(ctx, browser, url) {
            const { context, page } = await newClient(browser, url, { query: 'title=1' });
            // Frozen from the loading screen on, so the title's create — and
            // every tween it starts — lands on a frame this script counted.
            await freeze(page);
            await stepUntil(
                page,
                () => ['IntroScene', 'TitleScene'].includes(window.__pmdTestApi.currentScene()),
                { label: 'the intro or the title', maxFrames: 6000 },
            );
            if ((await page.evaluate(() => window.__pmdTestApi.currentScene())) === 'IntroScene') {
                await step(page, 2);
                await page.keyboard.press('Enter');
            }
            // Counted from create, not from the fade: whether the title fades
            // in from white (after the film) or black (no film) changes the
            // fade, not the shine — which starts 900 ms after create and
            // takes 750 ms to cross (title.scene.ts). Frame 77 is its middle.
            await stepUntil(page, () => window.__pmdTestApi.currentScene() === 'TitleScene', {
                label: 'the title',
            });
            await step(page, 77 - SETTLE_FRAMES);
            await shoot(ctx, page, 'title', { what: 'TitleScene — BitmapMask shine, extruded world text, drifting painting' });

            await page.keyboard.press('Enter');
            await arrived(page, 'MainMenuScene');
            await shoot(ctx, page, 'main-menu', { what: 'MainMenuScene with the Angular menu over it' });
            await context.close();
        },
    },

    /**
     * The square at the three zooms (4 is the map's own): the walker in a
     * hat with a chat bubble over it, a teammate's ghost with its name label.
     */
    square: {
        frames: ['square-z4', 'square-z2', 'square-z1'],
        async run(ctx, browser, url) {
            const { context, page } = await newClient(browser, url);
            await toSquare(page);
            await hideHud(page);
            const me = await page.evaluate(() => window.__pmdTestApi.playerPos());
            await page.evaluate(
                ([peer, at]) => window.__pmdTestApi.stagePeer({ ...peer, x: at.x + 36, y: at.y + 4, dir: 'left' }),
                [PEER, me],
            );
            await page.evaluate(() => window.__pmdTestApi.previewAccessories(['straw-hat']));
            await stepUntil(page, () => window.__pmdTestApi.hubGhosts().length > 0, { label: 'the staged ghost' });
            await settleLoads(page, 'the ghost and the hat');
            await step(page, ARRIVAL_FRAMES);
            for (const zoom of [4, 2, 1]) {
                await parkCamera(page, { x: me.x + 18, y: me.y - 8, zoom });
                // Sent at this zoom: a bubble rasterises for the camera it is
                // born under (hub-world.scene.ts CHAT_BUBBLE).
                await page.evaluate(() => window.__pmdTestApi.sendChat('Parity check at the pond!'));
                await shoot(ctx, page, `square-z${zoom}`, {
                    what: `HubWorldScene at camera zoom ${zoom} — R22 world text (sign, ghost label, chat bubble), NineSlice bubble, accessory rig`,
                });
                // The bubble has to be gone before the next one, or the next
                // frame carries two.
                await stepUntil(
                    page,
                    () => window.__pmdTestApi.chatBubbleCount() === 0 && window.__pmdTestApi.chatReady(),
                    { label: 'the bubble to expire', maxFrames: 3000 },
                );
            }
            await context.close();
        },
    },

    /** An outdoor district mid-walk: the fixed-zoom lerp camera following a moving walker. */
    district: {
        frames: ['north-walk'],
        async run(ctx, browser, url) {
            const { context, page } = await newClient(browser, url);
            await toSquare(page);
            await takeRoad(page, 'north', 'DistrictNorthScene');
            await hideHud(page);
            await page.keyboard.down('ArrowUp');
            await step(page, 20);
            await page.keyboard.down('ArrowRight');
            // shoot() steps SETTLE_FRAMES more with both keys held: the shot
            // is mid-stride, the camera still catching up.
            await shoot(ctx, page, 'north-walk', { what: 'DistrictNorthScene — lerp camera mid-walk, district world text' });
            await page.keyboard.up('ArrowRight');
            await page.keyboard.up('ArrowUp');
            await context.close();
        },
    },

    /** Spinda's Café: DTEF walls, furniture, the café's title card dismissed. */
    cafe: {
        frames: ['cafe'],
        async run(ctx, browser, url) {
            const { context, page } = await newClient(browser, url);
            await toSquare(page, ['square.restaurant']);
            await takeRoad(page, 'north', 'DistrictNorthScene');
            await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('restaurant'));
            await arrived(page, 'RestaurantScene', { player: true });
            // Walking in is the café's title card; a player looks around first.
            await stepUntil(page, () => !!document.querySelector('app-restaurant-title button'), {
                label: 'the café title card',
            });
            await page.locator('app-restaurant-title').getByRole('button', { name: 'Look around', exact: true }).click();
            await stepUntil(page, () => !document.querySelector('app-restaurant-title button'), {
                label: 'the title card to close',
            });
            await hideChat(page);
            await step(page, ARRIVAL_FRAMES);
            await shoot(ctx, page, 'cafe', { what: 'RestaurantScene — DTEF walls, furniture, the café HUD' });
            await context.close();
        },
    },

    /** The Stadium: ADD blends, the one particle emitter, the marquee. */
    club: {
        frames: ['club'],
        async run(ctx, browser, url) {
            const { context, page } = await newClient(browser, url);
            await toSquare(page);
            await takeRoad(page, 'north', 'DistrictNorthScene');
            await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('stadium'));
            await arrived(page, 'ClubScene', { player: true });
            await hideHud(page);
            await step(page, ARRIVAL_FRAMES);
            await shoot(ctx, page, 'club', { what: 'ClubScene — ADD-blend lights, particles, world text' });
            await context.close();
        },
    },

    /** A dungeon floor: the darkness layer + fog, and a rain overlay (TileSprite). */
    dungeon: {
        frames: ['dungeon-fog-dark', 'dungeon-rain'],
        async run(ctx, browser, url) {
            const { context, page } = await newClient(browser, url);
            await toSquare(page);
            await page.evaluate(s => window.__pmdTestApi.pinNextRunSeed(s), RUN_SEED);
            if (!(await page.evaluate(() => window.__pmdTestApi.enterDungeon('tiny-woods')))) {
                throw new Error('the square refused to launch tiny-woods');
            }
            await arrived(page, 'DungeonScene', { floor: true });
            await hideChat(page);
            await step(page, ARRIVAL_FRAMES);

            await page.evaluate(() => {
                const api = window.__pmdTestApi;
                api.setFloorDarkness('dark');
                api.setWeather('fog');
            });
            await weatherDrawn(page);
            await shoot(ctx, page, 'dungeon-fog-dark', { what: 'DungeonScene — darkness layer, fog overlay + vignette, HUD' });

            await page.evaluate(() => {
                const api = window.__pmdTestApi;
                api.setFloorDarkness('none');
                api.setWeather('rain');
            });
            await weatherDrawn(page);
            await shoot(ctx, page, 'dungeon-rain', { what: 'DungeonScene — rain TileSprite overlay, HUD' });
            await context.close();
        },
    },

    /** The Lakeside 3D tab: three.js on its own canvas over the parked Phaser game. */
    lake: {
        frames: ['lakeside-3d'],
        async run(ctx, browser, url) {
            const { context, page } = await newClient(browser, url);
            await toSquare(page);
            await hideChat(page);
            await page.evaluate(() => window.__pmdTestApi.openHubStation('pond'));
            await stepUntil(page, () => !!document.querySelector('[role=dialog] [role=tab]'), { label: 'the pond dialog' });
            const pond = page.getByRole('dialog', { name: 'Whiscash Pond' });
            await pond.getByRole('tab', { name: 'Lakeside 3D' }).click();
            // The hook is installed after the lake's first render; `bench()`
            // would wait on a clock this script is holding.
            await stepUntil(page, () => !!window.__pmdTestApi.lakeside, { label: 'the lake to draw', maxFrames: 3000 });
            await step(page, ARRIVAL_FRAMES);
            await shoot(ctx, page, 'lakeside-3d', { what: 'Pond dialog, Lakeside 3D tab — three.js canvas beside the parked Phaser game' });
            await context.close();
        },
    },

    /** A dialog at the 200 % text-size preference (SC 1.4.4) over the square. */
    dialog: {
        frames: ['dialog-200'],
        async run(ctx, browser, url) {
            const { context, page } = await newClient(browser, url, {
                storage: { 'pmd:ui-settings': JSON.stringify({ scale: 2 }) },
            });
            await toSquare(page);
            await hideChat(page);
            await page.evaluate(() => window.__pmdTestApi.openHubStation('shop'));
            await stepUntil(page, () => !!document.querySelector('[role=dialog]'), { label: 'the shop dialog' });
            await step(page, ARRIVAL_FRAMES);
            await shoot(ctx, page, 'dialog-200', { what: 'Kecleon Shop dialog at the 200 % UI size, over the square' });
            await context.close();
        },
    },
};

// ─── driver ──────────────────────────────────────────────────────────────

async function launch(chromium, dpr, headed) {
    const browser = await chromium.launch({
        headless: !headed,
        args: [
            '--autoplay-policy=no-user-gesture-required',
            '--mute-audio',
            '--disable-dev-shm-usage',
            // Software GL everywhere, so a box WITH a GPU renders the same
            // pixels as the fleet box and a CI runner.
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--force-color-profile=srgb',
            '--hide-scrollbars',
            '--font-render-hinting=none',
            `--force-device-scale-factor=${dpr}`,
        ],
    });
    browser.__parityDpr = dpr;
    return browser;
}

function describeBuild() {
    const pkg = JSON.parse(readFileSync(join(APP_DIR, 'package.json'), 'utf8'));
    let commit = null;
    try {
        commit = execSync('git rev-parse --short HEAD', { cwd: APP_DIR }).toString().trim();
    } catch {
        /* not a checkout */
    }
    let phaser = null;
    try {
        phaser = createRequire(join(APP_DIR, 'package.json'))('phaser/package.json').version;
    } catch {
        /* not installed where this app can see it */
    }
    return {
        // The INSTALLED version — the range in package.json does not say
        // which Phaser drew these frames.
        phaser,
        phaserRange: pkg.dependencies?.phaser ?? null,
        commit,
    };
}

async function captureAll(opt, out, chromium, url) {
    mkdirSync(out, { recursive: true });
    const names = opt.only ?? Object.keys(GROUPS);
    const frames = [];
    for (const dpr of opt.dprs) {
        const browser = await launch(chromium, dpr, opt.headed);
        const ctx = { dpr, out, frames };
        try {
            log(`DPR ${dpr} — ${browser.version()}`);
            for (const name of names) {
                const group = GROUPS[name];
                if (!group) throw new Error(`no group ${name} (${Object.keys(GROUPS).join(', ')})`);
                log(` ${name}`);
                const started = Date.now();
                await group.run(ctx, browser, url);
                log(`   (${((Date.now() - started) / 1000).toFixed(0)}s)`);
            }
            ctx.browser = browser.version();
        } finally {
            await browser.close();
        }
        frames.browser = ctx.browser;
    }
    return frames;
}

async function main() {
    const opt = parseArgs(process.argv.slice(2));
    if (opt.list) {
        for (const [name, g] of Object.entries(GROUPS)) console.log(`${name.padEnd(10)} ${g.frames.join(', ')}`);
        return;
    }
    const chromium = await loadChromium();
    const server = opt.url ? null : await serveStatic(opt.app);
    const url = opt.url ?? server.url;
    log(`serving ${opt.url ?? opt.app} → ${opt.out}`);
    try {
        const frames = await captureAll(opt, opt.out, chromium, url);
        const manifest = {
            doc: 'docs/design/47-phaser-4-upgrade.md §6 (P4-1)',
            takenAt: new Date().toISOString(),
            build: describeBuild(),
            browser: frames.browser,
            renderer: 'SwiftShader (--use-angle=swiftshader)',
            viewport: VIEWPORT,
            settleFrames: SETTLE_FRAMES,
            frameMs: FRAME_MS,
            seed: SEED,
            epoch: new Date(EPOCH).toISOString(),
            paintings: PAINTINGS,
            runSeed: RUN_SEED,
            frames: frames.map(f => ({ ...f })),
        };
        if (opt.repeat) {
            // The same build again, into a sibling dir, and diffed: what is
            // left over is what the network timed, not what the renderer did.
            const again = `${opt.out}.repeat`;
            log(`repeat pass → ${again}`);
            await captureAll(opt, again, chromium, url);
            const report = await compareDirs(opt.out, again, { diffDir: `${again}.diff`, budgets: null });
            manifest.noise = Object.fromEntries(report.rows.map(r => [r.file, r.diffPixels]));
            for (const r of report.rows) log(`   noise ${r.file}: ${r.diffPixels} px (${r.percent.toFixed(3)} %)`);
        }
        manifest.budget = budgetsFromNoise(manifest.noise, frames);
        writeFileSync(join(opt.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
        log(`done — ${frames.length} frames in ${opt.out}`);
    } finally {
        server?.close();
    }
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
