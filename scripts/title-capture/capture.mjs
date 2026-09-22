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

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
    APP_DIR,
    HERE,
    closeDialogs,
    nextFrames,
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
const VALUE_FLAGS = new Set(['--out', '--app', '--url', '--retakes', '--only']);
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
 *
 * Stills are PLAIN screenshots (no stepped clock): nothing moves in one.
 * The leader holds Farsight Specs, the item that unlocks the dungeon camera —
 * without it the scene pins the zoom back to ×5 every frame, and ×5 shows a
 * room, not a map. `--only a,b` re-shoots just those ids.
 */
const BLANK_STILL_BYTES = 25_000;

async function dungeons({ browser, url }) {
    const shot = EDIT.shots.dungeons;
    const dir = join(CAPTURE, 'dungeons');
    mkdirSync(dir, { recursive: true });
    const { page } = await openClient(browser, url, { starter: 'Pikachu', name: 'Pikachu', log });
    const roster = await page.evaluate(() => window.__pmdTestApi.getRoster());
    for (const member of roster.filter(m => m.partySlot >= 0)) {
        await page.evaluate(
            ([id, item]) => window.__pmdTestApi.updateRosterEntry(id, { heldItem: item }),
            [member.id, 'farsight_specs'],
        );
    }
    const list = (await page.evaluate(() => window.__pmdTestApi.titleNumbers())).dungeonList;
    const only = opt('only', '').split(',').filter(Boolean);
    const shots = [];
    for (const [i, d] of list.entries()) {
        if (only.length && !only.includes(d.id)) continue;
        const file = join(dir, `${String(i + 1).padStart(3, '0')}-${d.id}.jpg`);
        const started = Date.now();
        await until(page, () => window.__pmdTestApi.currentScene() === 'HubWorldScene', {
            label: 'the square', timeout: 90_000,
        });
        if (!(await page.evaluate(id => window.__pmdTestApi.enterDungeon(id), d.id))) {
            throw new Error(`enterDungeon refused ${d.id}`);
        }
        await until(
            page,
            () => {
                const s = window.__pmdTestApi.dungeonState();
                return s.dungeonActive && !!s.player && window.__pmdTestApi.playerPromptReady();
            },
            { label: `${d.id} floor`, timeout: 90_000 },
        );
        await setHudHidden(page, true);
        // The floor fades in and the enemies' sheets arrive after the tiles.
        await sleep(shot.settleMs);
        const [x, y] = await dungeonFraming(page, shot.zoom);
        await page.evaluate(
            ([cx, cy, zoom]) =>
                window.__pmdTestApi.cameraFly({ fromX: cx, fromY: cy, toX: cx, toY: cy, zoom, ms: 0, refollow: false }),
            [x, y, shot.zoom],
        );
        await nextFrames(page, 3);
        await page.screenshot({ path: file, type: 'jpeg', quality: 95 });
        // A floor whose tiles have not painted yet is one flat colour, and a
        // flat 1080p JPEG is a few KB where a real floor is 150+. Wait and
        // shoot again rather than put a blank page in the flip-book.
        for (let retry = 0; retry < 4 && statSync(file).size < BLANK_STILL_BYTES; retry++) {
            log(`   ${d.id}: still looks blank (${statSync(file).size} B), waiting`);
            await sleep(2000);
            await nextFrames(page, 3);
            await page.screenshot({ path: file, type: 'jpeg', quality: 95 });
        }
        await setHudHidden(page, false);
        await page.evaluate(() => window.__pmdTestApi.leaveDungeon());
        shots.push({ id: d.id, name: d.name, file });
        log(`   ${String(i + 1).padStart(3)} ${d.id} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
    }
    // An `--only` re-shoot merges into the manifest instead of replacing it.
    const manifest = join(dir, 'stills.json');
    const previous = only.length && existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : [];
    const merged = [...previous.filter(p => !shots.some(s => s.id === p.id)), ...shots].sort((a, b) =>
        a.file.localeCompare(b.file),
    );
    writeFileSync(manifest, `${JSON.stringify(merged, null, 2)}\n`);
    return { stills: shots.length };
}

/**
 * Where to point a zoomed-out dungeon camera: on the leader, but slid back
 * inside the map, so a spawn near the edge does not frame the black beyond
 * it. The map's size is walked off `tileAt` (null past the last column/row),
 * because floors range from 56×32 to 136×78 tiles.
 */
async function dungeonFraming(page, zoom) {
    return page.evaluate(z => {
        const api = window.__pmdTestApi;
        const TILE = 24;
        let w = 0;
        while (w < 400 && api.tileAt(w, 0)) w++;
        let h = 0;
        while (h < 400 && api.tileAt(0, h)) h++;
        const me = api.cameraSample();
        const fit = (v, size, view) =>
            size * TILE <= view ? (size * TILE) / 2 : Math.min(Math.max(v, view / 2), size * TILE - view / 2);
        return [fit(me.x, w, innerWidth / z), fit(me.y, h, innerHeight / z)];
    }, zoom);
}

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
