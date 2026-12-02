/**
 * The wiki's pictures, shot from the game itself (README.md in this folder).
 *
 *   pnpm run e2e:build          # once, and after any change to src/
 *   pnpm run wiki:media         # every picture → public/wiki-media/
 *
 * Options: `--only <session|shot>[,…]` (a shot runs its whole session,
 * since a session's shots lean on each other, but only the named ones are
 * written), `--out <dir>` (somewhere else than public/wiki-media),
 * `--raw <dir>` (also keep each shot's PNG and clip for a look), `--build
 * <dir>` (another built app), `--headed`.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
    APP_DIR, launchBrowser, loadChromium, nextFrames, openClient, serveStatic, setHudHidden, sleep, startFilm, until,
} from '../title-capture/lib.mjs';
import { clipFrame, encodeLoop, encodeStill } from './encode.mjs';
import { DUNGEON, FILM_FPS, FLOOR, LOOP_FPS, MAX_SHOTS, SESSIONS, SHOTS, VIEWPORT } from './shots.mjs';

const { values: args } = parseArgs({
    // `pnpm run wiki:media -- --only dungeon` hands the script the `--` too.
    args: process.argv.slice(2).filter(arg => arg !== '--'),
    options: {
        only: { type: 'string' },
        out: { type: 'string', default: join(APP_DIR, 'public', 'wiki-media') },
        raw: { type: 'string' },
        build: { type: 'string', default: join(APP_DIR, 'dist', 'apps', 'pmd-online-e2e', 'browser') },
        headed: { type: 'boolean', default: false },
    },
});

/** The tile a tap of each arrow moves the leader by. */
/** World px a dungeon tile spans (`TILE_SIZE`, `shared/lib/floor-generator/tile-config.ts`). */
const DUNGEON_TILE_PX = 24;

const STEP = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

const started = Date.now();
const log = (...parts) => console.log(`[wiki-media ${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s]`, ...parts);

if (SHOTS.length > MAX_SHOTS) throw new Error(`${SHOTS.length} shots, over the cap of ${MAX_SHOTS}`);

/** What `--only` asks for: shot ids, a session id standing for all of its shots. */
function wanted() {
    if (!args.only) return new Set(SHOTS.map(shot => shot.id));
    const ids = new Set();
    for (const name of args.only.split(',').map(s => s.trim()).filter(Boolean)) {
        const session = SESSIONS.find(s => s.id === name);
        const shot = SHOTS.find(s => s.id === name);
        if (session) session.shots.forEach(s => ids.add(s.id));
        else if (shot) ids.add(shot.id);
        else throw new Error(`--only ${name}: no such session or shot (${[...SESSIONS.map(s => s.id), ...SHOTS.map(s => s.id)].join(', ')})`);
    }
    return ids;
}

/** Everything a shot's staging may touch (`shots.mjs` imports nothing). */
function makeKit(page) {
    const api = (fn, arg) => page.evaluate(fn, arg);
    const waitFor = (fn, label, { timeout = 90_000, arg } = {}) => until(page, fn, { timeout, label, arg });
    /** The leader owns the prompt and the engine waits on it. */
    const ready = () =>
        waitFor(() => {
            const a = window.__pmdTestApi;
            const s = a.dungeonState();
            return s.dungeonActive && !!s.player && s.phase === 'player' && a.playerPromptReady();
        }, 'the player prompt');
    const leaderTile = () => api(() => window.__pmdTestApi.dungeonState().player.position);
    const expectTile = async tile => {
        const at = await leaderTile();
        if (at.x !== tile.x || at.y !== tile.y) {
            throw new Error(`the leader is on ${at.x},${at.y}, not ${tile.x},${tile.y}: the floor of seed ${DUNGEON.seed} changed, update FLOOR in shots.mjs`);
        }
    };

    const kit = {
        page,
        log,
        api,
        waitFor,
        ready,
        expectTile,
        /** Shut every dialog through the dialog service. Never Escape: on the square it opens the town menu. */
        async closeDialogs() {
            await api(() => window.__pmdTestApi.closeDialogs());
            await waitFor(() => !window.__pmdTestApi.hasOpenDialogs(), 'the dialogs closed', { timeout: 30_000 });
            await nextFrames(page, 2);
        },
        /** Let the page run `seconds` of real time, then draw. COMMAND: art finishing its fade and first idle frames. */
        async settle(seconds) {
            await sleep(seconds * 1000);
            await nextFrames(page, 4);
        },

        /** Press Down in the open list until the row under the cursor reads `label`. */
        async cursorTo(label, { maxPresses = 12 } = {}) {
            for (let i = 0; i <= maxPresses; i++) {
                const at = await api(() => document.activeElement?.textContent?.trim() ?? '');
                if (at.includes(label)) return;
                await page.keyboard.press('ArrowDown');
                await nextFrames(page, 2);
            }
            throw new Error(`the cursor never reached ${label}`);
        },
        async enterRun() {
            await api(seed => window.__pmdTestApi.pinNextRunSeed(seed), DUNGEON.seed);
            const launched = await api(id => window.__pmdTestApi.enterDungeon(id), DUNGEON.id);
            if (launched !== true) throw new Error(`the square refused to launch ${DUNGEON.id}`);
            await ready();
            await expectTile(FLOOR.start);
        },
        /** Park the dungeon camera centered on a tile (24 world px a tile, `tile-config.ts`). */
        async holdCamera(tile) {
            const at = { x: (tile.x + 0.5) * DUNGEON_TILE_PX, y: (tile.y + 0.5) * DUNGEON_TILE_PX };
            await api(p => window.__pmdTestApi.cameraFly({ fromX: p.x, fromY: p.y, toX: p.x, toY: p.y, ms: 0, refollow: false }), at);
            await nextFrames(page, 2);
        },
        async leaveRun() {
            await kit.closeDialogs();
            if (!(await api(() => window.__pmdTestApi.leaveDungeon()))) throw new Error('could not leave the run');
            await waitFor(() => window.__pmdTestApi.currentScene() === 'HubWorldScene' && !!window.__pmdTestApi.playerPos(), 'back in the square');
            await waitFor(() => window.__pmdTestApi.hubStations()?.promptReady === true, 'the square staged');
            // Leaving parks the expedition, and the next launch would ask to resume it.
            await api(() => window.__pmdTestApi.clearRunState());
        },
        /** Two EXP short of the next level, so the attack's knockout levels the leader up. */
        async leaderNearLevelUp() {
            await api(async () => {
                const api = window.__pmdTestApi;
                const roster = await api.getRoster();
                const leader = roster.find(m => m.partySlot === 0) ?? roster[0];
                await api.updateRosterEntry(leader.id, { xp: (leader.level + 1) ** 3 - 2 });
            });
        },
        /**
         * Walk the leader up to an enemy, off film, until it stands beside it
         * and faces it: the last step is always the one toward it, from two
         * tiles off. `stageEnemy` would be quicker, but it moves only the body
         * on the grid; the sprite follows an enemy's own moves, so a staged
         * one is never drawn where it stands.
         */
        async approach(id, { maxSteps = 80 } = {}) {
            for (let i = 0; i < maxSteps; i++) {
                const next = await api(target => {
                    const t = window.__pmdTestApi;
                    const s = t.dungeonState();
                    const me = s.player.position;
                    const foe = t.dungeonEnemies().find(e => e.id === target);
                    if (!foe) return { error: `${target} is gone` };
                    const dirs = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
                    const facing = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }[s.player.direction];
                    for (const [key, [dx, dy]] of Object.entries(dirs)) {
                        if (me.x + dx === foe.x && me.y + dy === foe.y && key === facing) return { done: true };
                    }
                    const taken = new Set(t.dungeonEnemies().map(e => `${e.x},${e.y}`));
                    const open = (x, y) => !taken.has(`${x},${y}`) && !!t.tileAt(x, y)?.walkableForLeader;
                    // Two tiles off in a line, with the tile between free: the step
                    // from there lands beside the enemy, facing it.
                    const goals = new Map();
                    for (const [key, [dx, dy]] of Object.entries(dirs)) {
                        const mid = [foe.x - dx, foe.y - dy];
                        const from = [foe.x - 2 * dx, foe.y - 2 * dy];
                        if (open(...mid) && (open(...from) || (from[0] === me.x && from[1] === me.y))) goals.set(`${from[0]},${from[1]}`, key);
                    }
                    const here = `${me.x},${me.y}`;
                    if (goals.has(here)) return { key: goals.get(here) };
                    const seen = new Map([[here, null]]);
                    const queue = [[me.x, me.y]];
                    while (queue.length) {
                        const [x, y] = queue.shift();
                        for (const [key, [dx, dy]] of Object.entries(dirs)) {
                            const nx = x + dx, ny = y + dy, k = `${nx},${ny}`;
                            if (seen.has(k) || !open(nx, ny)) continue;
                            seen.set(k, { from: `${x},${y}`, key });
                            if (goals.has(k)) {
                                let at = k;
                                while (seen.get(at).from !== here) at = seen.get(at).from;
                                return { key: seen.get(at).key };
                            }
                            queue.push([nx, ny]);
                        }
                    }
                    return { key: null };
                }, id);
                if (next.error) throw new Error(next.error);
                if (next.done) return;
                const turn = await api(() => window.__pmdTestApi.dungeonState().turnNumber);
                if (next.key) await page.keyboard.press(next.key);
                else await api(() => window.__pmdTestApi.waitTurn());
                await waitFor(n => window.__pmdTestApi.dungeonState().turnNumber > n, 'a turn', { arg: turn, timeout: 30_000 });
                await ready();
            }
            throw new Error(`the leader did not reach ${id} in ${maxSteps} steps`);
        },
        /**
         * Walk the leader: `[[key, tiles], …]`, one key press a tile, each
         * step waited out on the turn engine. With a `film`, every step is
         * rendered on the film's clock.
         */
        async walk(legs, film) {
            for (const [key, tiles] of legs) {
                for (let i = 0; i < tiles; i++) {
                    const step = async () => {
                        const before = await leaderTile();
                        const [dx, dy] = STEP[key];
                        const to = { x: before.x + dx, y: before.y + dy };
                        // A tap, not a hold: the game latches it for one step, where a held
                        // arrow keeps walking for as long as a poll takes to see the first.
                        await page.keyboard.press(key);
                        await waitFor(
                            b => {
                                const p = window.__pmdTestApi.dungeonState().player.position;
                                return p.x !== b.x || p.y !== b.y;
                            },
                            `a step ${key} from ${before.x},${before.y}`,
                            { arg: before, timeout: 30_000 },
                        );
                        await ready();
                        await expectTile(to);
                    };
                    if (film) await film.during(step, { maxSeconds: 4 });
                    else await step();
                }
            }
        },

        /** Others' Pokémon standing around the leader, as party ghosts (`stagePeer`). */
        async stageCrowd(crowd) {
            const at = await api(() => window.__pmdTestApi.playerPos());
            await api(
                ([members, origin]) =>
                    members.forEach((m, i) =>
                        window.__pmdTestApi.stagePeer({
                            name: m.name, peerId: `wiki-${i}`, species: m.species, x: origin.x + m.dx, y: origin.y + m.dy, dir: m.dir,
                        }),
                    ),
                [crowd, at],
            );
            await waitFor(
                count => {
                    const ghosts = window.__pmdTestApi.hubGhosts();
                    return ghosts.length === count && ghosts.every(g => g.anim && !g.walking);
                },
                'the crowd drawn',
                { arg: crowd.length },
            );
        },

        async enterPlot() {
            if (!(await api(() => window.__pmdTestApi.openPlot()))) throw new Error('the square would not open the plot');
            await waitFor(() => window.__pmdTestApi.currentScene() === 'PlotScene' && !!window.__pmdTestApi.playerPos(), 'the plot');
        },
        async placePiece(id, x, y) {
            const result = await api(
                async ([id, x, y]) => {
                    const api = window.__pmdTestApi;
                    await api.addToBag(id, 1);
                    const editor = api.homeEditor;
                    if (!(await editor.open())) return 'the editor refused to open';
                    editor.room(0);
                    editor.select(id);
                    editor.cursor(x, y);
                    const placed = await editor.place();
                    const note = editor.state().announcement;
                    editor.close();
                    return placed ? null : note ?? 'refused';
                },
                [id, x, y],
            );
            if (result) throw new Error(`${id} at ${x},${y}: ${result}`);
        },
        async enterHouse() {
            const deadline = Date.now() + 60_000;
            while (!(await api(() => window.__pmdTestApi.openPlotHouse()))) {
                if (Date.now() > deadline) throw new Error('the house never opened onto a room');
                await sleep(500);
            }
            await waitFor(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', 'the room');
        },
    };
    if (!process.env.WIKI_MEDIA_TRACE) return kit;
    // WIKI_MEDIA_TRACE=1: every staging step logged as it starts, to find the one that hangs.
    return new Proxy(kit, {
        get(target, name) {
            const value = target[name];
            if (typeof value !== 'function' || name === 'log') return value;
            return (...a) => {
                log(`     · ${String(name)}${typeof a[0] === 'string' ? ` ${a[0].slice(0, 40)}` : ''}`);
                return value.apply(target, a);
            };
        },
    });
}

async function runSession(browser, url, session, ids, outDir, rawDir) {
    log(`session ${session.id}: booting`);
    const { context, page } = await openClient(browser, url, {
        starter: session.starter,
        beats: session.beats,
        width: VIEWPORT.width,
        height: VIEWPORT.height,
        initScript: session.initScript ? { content: session.initScript } : undefined,
        log,
    });
    const written = [];
    /** Each loop's clip, kept until the session ends for a still cut from it (`fromClip`). */
    const clips = new Map();
    const clipDir = mkdtempSync(join(tmpdir(), 'wiki-media-clip-'));
    try {
        // Never in a picture: the chat pill and a slow-link banner (a capture box is always slow).
        await setHudHidden(page, true, { hud: false });
        // Town pictures by day, whatever the hour on this box: the lighting runs on the game clock.
        if (session.hour !== undefined) await page.evaluate(hour => window.__pmdLighting.setHour(hour), session.hour);
        const kit = makeKit(page);
        for (const shot of session.shots) {
            const t0 = Date.now();
            await shot.stage(kit);
            const keep = ids.has(shot.id);
            if (shot.kind === 'still') {
                if (keep) {
                    const from = shot.fromClip && clips.get(shot.fromClip.shot);
                    if (shot.fromClip && !from) throw new Error(`${shot.id} is cut from ${shot.fromClip.shot}, which has not been filmed`);
                    const png = from
                        ? await clipFrame(from.clip, Math.max(0, from.seconds - shot.fromClip.beforeEnd), VIEWPORT)
                        : await page.screenshot({ type: 'png' });
                    const bytes = await encodeStill(png, join(outDir, `${shot.id}.webp`), VIEWPORT);
                    if (rawDir) writeFileSync(join(rawDir, `${shot.id}.png`), png);
                    written.push({ file: `${shot.id}.webp`, bytes });
                }
            } else {
                const film = await startFilm(page, { fps: FILM_FPS });
                const clip = join(clipDir, `${shot.id}.mp4`);
                let stats;
                try {
                    await shot.film(kit, film);
                } finally {
                    stats = await film.end(clip);
                }
                clips.set(shot.id, { clip, seconds: stats.seconds });
                if (stats.offBeat.length > 0) log(`   ${shot.id}: ${stats.offBeat.length} frame(s) off the film's beat`);
                if (keep) {
                    const loop = await encodeLoop(clip, join(outDir, `${shot.id}.loop.webp`), { ...VIEWPORT, fps: LOOP_FPS, viewport: VIEWPORT });
                    const poster = await clipFrame(clip, shot.posterAt, VIEWPORT);
                    const bytes = await encodeStill(poster, join(outDir, `${shot.id}.webp`), VIEWPORT);
                    if (rawDir) copyFileSync(clip, join(rawDir, `${shot.id}.mp4`));
                    written.push({ file: `${shot.id}.loop.webp`, bytes: loop.bytes, note: `${stats.seconds.toFixed(1)} s, quality ${loop.quality}` });
                    written.push({ file: `${shot.id}.webp`, bytes, note: `poster at ${shot.posterAt} s` });
                }
            }
            log(`   ${shot.id} (${shot.kind}) ${keep ? 'written' : 'staged'} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
        }
    } finally {
        await context.close();
        rmSync(clipDir, { recursive: true, force: true });
    }
    return written;
}

const ids = wanted();
mkdirSync(args.out, { recursive: true });
if (args.raw) mkdirSync(args.raw, { recursive: true });
const chromium = await loadChromium();
const browser = await launchBrowser(chromium, { headed: args.headed });
const server = await serveStatic(args.build);
const written = [];
try {
    for (const session of SESSIONS) {
        if (!session.shots.some(shot => ids.has(shot.id))) continue;
        written.push(...(await runSession(browser, server.url, session, ids, args.out, args.raw)));
    }
} finally {
    await browser.close();
    server.close();
}
for (const { file, bytes, note } of written) log(`${file.padEnd(28)} ${String(Math.round(bytes / 1024)).padStart(4)} KB${note ? `  (${note})` : ''}`);
log(`done: ${written.length} file(s) in ${args.out}`);
