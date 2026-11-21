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
 *   --out <dir>     where `capture/` goes (default: local-assets/video in the
 *                   TOP-LEVEL checkout, even when run from a worktree)
 *   --app <dir>     a built app to serve (default: the e2e build under dist/)
 *   --url <u>       use an already-running app instead of serving one
 *   --headed        show the browser
 *   --retakes <n>   takes allowed per beat when the frame-clock check fails (2)
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { singlePlayerBeats } from './beats.mjs';
import { multiplayerBeats } from './multiplayer.mjs';
import { v6Beats } from './beats-v6.mjs';
import { APP_DIR, HERE, TOP_APP_DIR, launchBrowser, loadChromium, openClient, serveStatic } from './lib.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const VALUE_FLAGS = new Set(['--out', '--app', '--url', '--retakes', '--only', '--mp-players', '--mp-skip']);
const positional = argv.filter((a, i) => !a.startsWith('--') && !VALUE_FLAGS.has(argv[i - 1]));

const EDIT = JSON.parse(readFileSync(join(HERE, 'edit.json'), 'utf8'));
const FPS = EDIT.fps;
const OUT = resolve(opt('out', join(TOP_APP_DIR, 'local-assets', 'video')));
const CAPTURE = join(OUT, 'capture');
const APP_BUILD = resolve(opt('app', join(APP_DIR, '..', '..', 'dist', 'apps', 'pmd-online-e2e', 'browser')));
const RETAKES = Number(opt('retakes', '2'));
const HEADED = argv.includes('--headed');

const t0 = Date.now();
const log = msg => console.log(`+${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${msg}`);

// ─── the frame-clock check ───────────────────────────────────────────────

/**
 * The ticket's gate was "refuse a take that ran under ~50 fps", because a
 * real-time recording on a loaded box stutters. A stepped take cannot run
 * slow — but it CAN stutter in a different way: if the page's loop does not
 * step exactly one film frame per shot (the clock was not installed, a
 * scene restarted its own timer, something drove a native frame behind the
 * clock's back), game time and film time drift apart on screen. `startFilm`
 * reads the loop's raw delta on every frame and lists the ones that were
 * off; a take with more than this many is refused and re-shot. A scene
 * TRANSITION inside a shot legitimately costs a frame or two.
 */
const MAX_OFF_BEAT = 3;

// ─── beats ───────────────────────────────────────────────────────────────
//
// A beat gets `{ browser, url }` and returns `{ film, notes }` after calling
// `film.end()` — or throws. Setup (booting, walking to a station, loading a
// map) happens on the REAL clock; only what is on film is stepped.

const BEATS = {
    ...singlePlayerBeats({ EDIT, FPS, CAPTURE, opt, log, maxOffBeat: MAX_OFF_BEAT }),
    ...multiplayerBeats({ EDIT, FPS, CAPTURE, opt, log, maxOffBeat: MAX_OFF_BEAT }),
    ...v6Beats({ EDIT, FPS, log }),
};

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
            // One browser per take, closed before the next: see launchBrowser.
            const browser = await launchBrowser(chromium, { headed: HEADED });
            try {
                log(`── ${name} (take ${take})`);
                if (name === 'numbers') {
                    await numbers({ browser, url });
                    done = true;
                    continue;
                }
                const shot = await BEATS[name]({ browser, url });
                if (!shot.film) {
                    // A stills beat (the flip-book) has no clip to judge.
                    writeFileSync(join(CAPTURE, `${name}.json`), `${JSON.stringify({ beat: name, take, ...shot }, null, 2)}\n`);
                    done = true;
                    continue;
                }
                const { film, page, notes = {} } = shot;
                const live = await page.evaluate(() => window.__pmdTestApi.frameStats());
                const clip = join(CAPTURE, `${name}.mp4`);
                const stats = await film.end(clip);
                const report = { beat: name, take, clip, fps: FPS, ...stats, liveFrameStats: live, ...notes };
                writeFileSync(join(CAPTURE, `${name}.json`), `${JSON.stringify(report, null, 2)}\n`);
                if (stats.offBeat.length > MAX_OFF_BEAT) {
                    log(`   REFUSED: ${stats.offBeat.length} frame(s) where the game's clock and the film's disagreed`);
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
