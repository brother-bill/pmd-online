#!/usr/bin/env node
/**
 * Capture every beat of the 19-second title intro from the real game.
 *
 *   node scripts/title-capture/capture.mjs all
 *   node scripts/title-capture/capture.mjs hub dungeons      # just these beats
 *   node scripts/title-capture/capture.mjs list
 *
 * Each beat is one sub-command and writes `<out>/capture/<beat>.mp4` (a
 * 1920×1080 H.264 intermediate at the edit's frame rate) plus
 * `<out>/capture/<beat>.json` (what was shot, and the frame-clock check).
 * Re-running one beat replaces only that beat's files. `stitch.sh` turns the
 * set into the film according to `edit.json`.
 *
 * Frames are RENDERED, not recorded: see `virtual-clock.js` for why a
 * real-time recording on a software-GL box is a slideshow.
 *
 * Flags:
 *   --out <dir>     where `capture/` goes (default: <app>/local-assets/video)
 *   --app <dir>     a built app to serve (default: the e2e build under dist/)
 *   --url <u>       use an already-running app instead of serving one
 *   --headed        show the browser
 *   --retakes <n>   takes allowed per beat when the frame-clock check fails (2)
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
    APP_DIR,
    HERE,
    closeDialogs,
    loadChromium,
    openClient,
    serveStatic,
    setHudHidden,
    sleep,
    startFilm,
    until,
} from './lib.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const VALUE_FLAGS = new Set(['--out', '--app', '--url', '--retakes']);
const positional = argv.filter((a, i) => !a.startsWith('--') && !VALUE_FLAGS.has(argv[i - 1]));

const EDIT = JSON.parse(readFileSync(join(HERE, 'edit.json'), 'utf8'));
const FPS = EDIT.fps;
const OUT = resolve(opt('out', join(APP_DIR, 'local-assets', 'video')));
const CAPTURE = join(OUT, 'capture');
const APP_BUILD = resolve(opt('app', join(APP_DIR, '..', '..', 'dist', 'apps', 'pmd-online-e2e', 'browser')));
const RETAKES = Number(opt('retakes', '2'));
const HEADED = argv.includes('--headed');

const t0 = Date.now();
const log = msg => console.log(`+${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${msg}`);

// ─── beats ───────────────────────────────────────────────────────────────
//
// A beat gets `{ browser, url }` and returns `{ film, notes }` after calling
// `film.end()` — or throws. Setup (booting, walking to a station, loading a
// map) happens on the REAL clock; only what is on film is stepped.

const BEATS = {
    hub,
    dungeons,
};

/**
 * 0–3 s: the sky over the square. A camera flight from high over the
 * painting's north-west down onto the fountain, with the HUD hidden so it is
 * just the town — NPCs wandering and the map's own animations playing.
 */
async function hub({ browser, url }) {
    const { page } = await openClient(browser, url, { starter: 'Pikachu', name: 'Pikachu', log });
    await setHudHidden(page, true);
    // The square fades in from black on arrival; let that finish off camera.
    await sleep(2500);
    const shot = EDIT.shots.hub;
    const film = await startFilm(page, { fps: FPS });
    await film.during(() => page.evaluate(o => window.__pmdTestApi.cameraFly(o), { ...shot.flight, refollow: false }));
    await film.frames(Math.round((shot.tailSeconds ?? 0) * FPS));
    return { film, page };
}

/**
 * 3–8 s: every dungeon in the registry, first floor, one still each. The
 * flip-book itself is assembled by `stitch.sh` from `edit.json`, so which
 * dungeons are held longer is an edit decision, not a re-capture.
 */
async function dungeons() {
    throw new Error('not yet');
}

// ─── the frame-clock check ───────────────────────────────────────────────

/**
 * A stepped take is good when the GAME's clock agreed with the film's on
 * every frame: the loop's raw delta must equal one film frame. This is the
 * stepped equivalent of "refuse a take that ran under 50 fps" — the thing
 * that makes a take stutter is the game's time and the film's time drifting
 * apart, and that is what this measures.
 */
async function clockCheck(page) {
    const stats = await page.evaluate(() => window.__pmdTestApi.frameStats());
    return stats;
}

// ─── driver ──────────────────────────────────────────────────────────────

async function numbers({ browser, url }) {
    const { page } = await openClient(browser, url, { starter: 'Pikachu', name: 'Pikachu', log });
    const n = await page.evaluate(() => window.__pmdTestApi.titleNumbers());
    writeFileSync(join(CAPTURE, 'numbers.json'), `${JSON.stringify(n, null, 2)}\n`);
    log(`numbers: ${n.dungeons} dungeons · ${n.pokemon} Pokémon · ${n.moves} moves · ${n.items} items`);
    return n;
}

async function main() {
    const names = positional.length ? positional : ['list'];
    if (names[0] === 'list') {
        console.log(['numbers', ...Object.keys(BEATS)].join('\n'));
        return;
    }
    const wanted = names[0] === 'all' ? ['numbers', ...Object.keys(BEATS)] : names;
    for (const name of wanted) {
        if (name !== 'numbers' && !BEATS[name]) throw new Error(`unknown beat "${name}" — try \`list\``);
    }
    mkdirSync(CAPTURE, { recursive: true });

    const server = opt('url') ? null : await serveStatic(APP_BUILD);
    const url = opt('url', server?.url);
    log(`app: ${url}${server ? ` (serving ${APP_BUILD})` : ''}`);
    log(`out: ${CAPTURE}`);
    const chromium = await loadChromium();

    const failed = [];
    for (const name of wanted) {
        let done = false;
        for (let take = 1; take <= RETAKES + 1 && !done; take++) {
            const browser = await chromium.launch({
                headless: !HEADED,
                args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
            });
            try {
                log(`── ${name} (take ${take})`);
                if (name === 'numbers') {
                    await numbers({ browser, url });
                    done = true;
                    continue;
                }
                const { film, page, notes = {} } = await BEATS[name]({ browser, url });
                const clock = await clockCheck(page);
                const clip = join(CAPTURE, `${name}.mp4`);
                const stats = await film.end(clip);
                const report = { beat: name, take, clip, fps: FPS, ...stats, clock, ...notes };
                writeFileSync(join(CAPTURE, `${name}.json`), `${JSON.stringify(report, null, 2)}\n`);
                const drift = Math.abs(clock.rawDelta - 1000 / FPS);
                if (drift > 2) {
                    log(`   REFUSED: game clock stepped ${clock.rawDelta}ms, film ${Math.round(1000 / FPS)}ms`);
                    continue;
                }
                log(`   ${stats.frames} frames (${stats.seconds.toFixed(2)}s of film) in ${stats.wallSeconds.toFixed(0)}s`);
                done = true;
            } catch (e) {
                log(`   FAILED: ${e.stack ?? e}`);
            } finally {
                await browser.close().catch(() => {});
            }
        }
        if (!done) failed.push(name);
    }
    server?.close();
    if (failed.length) {
        log(`failed: ${failed.join(', ')}`);
        process.exit(1);
    }
    log('done');
}

await main();
