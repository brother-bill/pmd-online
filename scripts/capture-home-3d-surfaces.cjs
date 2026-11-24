/**
 * The 3D home room as it draws every dungeon swatch (#4727, ticket T1: the
 * "before" the surface tickets compare against; owner 2026-11-23, the 3D
 * room's walls and floors are one dungeon tile on a grid). Evidence only,
 * nothing is asserted and nothing the game draws changes.
 *
 * Boots a BUILT app, stands in the tier-2 house (one 12x8 room) with the
 * room emptied, opens the 3D editor and leaves the stage camera at its
 * default framing. For each tileset it puts `swatch_wall_<tileset>` and/or
 * `swatch_floor_<tileset>` in the Bag, applies them with
 * `__pmdTestApi.homeEditor.swatch(id)`, waits for the atlas to arrive and
 * a few drawn frames (`__pmdTestApi.home3d.state().frames`), and
 * screenshots the room.
 *
 * Writes, under OUT (default `docs/art/home-surfaces/before`):
 *   sheet-<section>-NN.jpg   labeled contact sheets, 24 rooms each,
 *                            downscaled JPEG so the folder stays small;
 *   capture.json             per tileset: what each apply returned (a
 *                            refusal is recorded with the editor's
 *                            announcement, never fatal) and the shot.
 * and one full-size PNG per room under SHOTS (default
 * `dist/home-surfaces-shots`, not committed).
 *
 * Resumable: a tileset whose shot is already in SHOTS is not shot again, and
 * capture.json is rewritten after every room, merged with the last run's.
 *
 * The tileset list is `survey.json`'s (registry order), so run
 * `pnpm run survey:home-surfaces` first.
 *
 *   pnpm run e2e:build      # or: node ../../scripts/fleet-e2e-bundle.mjs pmd-online
 *   (cd ../../dist/apps/pmd-online-e2e/browser && python3 -m http.server 4374 --bind 127.0.0.1 &)
 *   node scripts/capture-home-3d-surfaces.cjs http://127.0.0.1:4374 \
 *       [--out <dir>] [--shots <dir>] [--only TinyWoods,MtBlaze] [--section wall|floor|both] [--hold <ms>]
 *       [--title <word>]
 *
 * `--section both` (the default) applies the tileset's wall AND floor and
 * shoots the room once: one sheet set covers both swatches. `wall` or
 * `floor` applies only that one, so the other surface stays the house's own
 * for every shot. `--hold` is the pause after the atlas arrives and a few
 * frames are drawn, before the shot (1500 ms). `--title` is the word the
 * contact sheets' heading starts with (`before`; T3, #4732, wrote `woven`
 * and `kept`).
 *
 * `--styles` (#4727, T5) shoots the structures' OWN surfaces instead: a
 * room with no swatch applied draws its structure's `HOME_STYLES` fallback,
 * woven like any atlas swatch. It stands in `getHouse('dome')` at tier 2 and
 * `getHouse('hut')` at tier 3 (`__pmdTestApi.setHomeHouse`, then the plot's
 * own door), empties the main room and shoots it bare, as
 * `<style>-<label>.jpg` under OUT (default `docs/art/home-surfaces/styles`):
 *
 *   node scripts/capture-home-3d-surfaces.cjs http://127.0.0.1:4374 --styles \
 *       [--only dome,hut] [--label before|after] \
 *       [--try dome:BuriedRelic1/BuriedRelic1,hut:TinyWoods/PitfallValley1]
 *
 * `--try <style>:<wall>/<floor>` also shoots that structure's room wearing
 * those two tilesets' swatches (`<style>-try-<wall>-<floor>.jpg`), which is
 * exactly what the style would draw with them as its fallback: the weave
 * does not tell a swatch from a style's still tile, and the room keeps its
 * structure's ambient and trim. That is how a replacement is judged before
 * `home-style.config.ts` changes. `capture.json` there records each shot's
 * structure, room, light and what each apply returned.
 *
 * The e2e configuration because the production build has no
 * `__pmdTestApi`. Boots through `@singularity/pmd-capture`'s automation
 * (`pnpm exec turbo run build --filter=@singularity/pmd-capture` from the
 * superproject root once). Not a spec: the waits are commands to let a
 * texture land.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const auto = require('@singularity/pmd-capture/automation');

function parseArgs(argv) {
    const args = {
        base: argv[0],
        out: path.resolve(__dirname, '../docs/art/home-surfaces/before'),
        shots: path.resolve(__dirname, '../dist/home-surfaces-shots'),
        only: null,
        section: 'both',
        hold: 1500,
        title: 'before',
        styles: false,
        label: 'before',
        tries: [],
    };
    for (let i = 1; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--out') args.out = path.resolve(argv[++i]);
        else if (arg === '--shots') args.shots = path.resolve(argv[++i]);
        else if (arg === '--only') args.only = new Set(argv[++i].split(',').filter(Boolean));
        else if (arg === '--section') args.section = argv[++i];
        else if (arg === '--hold') args.hold = Number(argv[++i]);
        else if (arg === '--title') args.title = argv[++i];
        else if (arg === '--styles') args.styles = true;
        else if (arg === '--label') args.label = argv[++i];
        else if (arg === '--try') {
            for (const item of argv[++i].split(',').filter(Boolean)) {
                const [style, pair = ''] = item.split(':');
                const [wall, floor] = pair.split('/');
                if (!style || !wall || !floor) {
                    console.error(`--try ${item}: want <style>:<wall tileset>/<floor tileset>`);
                    process.exit(2);
                }
                args.tries.push({ style, wall, floor });
            }
        }
    }
    if (args.styles && !argv.includes('--out')) args.out = path.resolve(__dirname, '../docs/art/home-surfaces/styles');
    if (!args.base || !['wall', 'floor', 'both'].includes(args.section)) {
        console.error('usage: capture-home-3d-surfaces.cjs <base url> [--out <dir>] [--shots <dir>] [--only a,b] [--section wall|floor|both]');
        process.exit(2);
    }
    return args;
}

const ARGS = parseArgs(process.argv.slice(2));
const SURVEY = require(path.resolve(__dirname, '../docs/art/home-surfaces/survey.json'));
const SECTIONS = ARGS.section === 'both' ? ['wall', 'floor'] : [ARGS.section];
const PER_SHEET = 24;
const SHEET_COLUMNS = 4;
const THUMB_W = 440;
const VIEWPORT = { width: 1280, height: 720 };
/** Rooms per page before it is replaced, and how long one room may take. */
const RECYCLE_AFTER = 25;
const ROOM_TIMEOUT_MS = 90000;

/** The structures that draw their style's still fallback (`HOME_STYLES`), at the tier each first stands. */
const STYLE_ROOMS = { dome: { house: 'dome', tier: 2 }, hut: { house: 'hut', tier: 3 } };

const ALL = SURVEY.tilesets.map(t => t.tileset);
const swatchId = (section, tileset) => `swatch_${section}_${tileset.toLowerCase()}`;
const shotFile = tileset => `${tileset}-${ARGS.section}.png`;
const shot = tileset => fs.existsSync(path.join(ARGS.shots, shotFile(tileset)));
const todo = ALL.filter(t => (!ARGS.only || ARGS.only.has(t)) && !shot(t));

/** A few drawn frames past now, then a short hold for the texture upload. */
async function settle(page, ms) {
    const start = await page.evaluate(() => window.__pmdTestApi.home3d?.state().frames ?? 0);
    await page
        .waitForFunction(n => (window.__pmdTestApi.home3d?.state().frames ?? 0) > n + 3, start, { timeout: 30000 })
        .catch(() => undefined);
    await page.waitForTimeout(ms);
}

/** The room's box on screen: its cells, grown up for the back wall's face. */
async function roomClip(page) {
    const corners = await page.evaluate(() => {
        const api = window.__pmdTestApi.home3d;
        const size = api.state().size;
        if (!size) return null;
        return [[-1, -1], [size.w, -1], [-1, size.h], [size.w, size.h]].map(([x, y]) => api.cellToClient(x, y));
    });
    if (!corners || corners.some(p => !p)) return null;
    const xs = corners.map(p => p.x);
    const ys = corners.map(p => p.y);
    const cell = Math.abs(corners[1].x - corners[0].x) / 14;
    const x = Math.max(0, Math.min(...xs) - cell / 2);
    const y = Math.max(0, Math.min(...ys) - 3 * cell);
    // Not past the right corner: the editor's side panel starts there.
    const right = Math.min(VIEWPORT.width, Math.max(...xs));
    const bottom = Math.min(VIEWPORT.height, Math.max(...ys));
    return { x, y, width: right - x, height: bottom - y };
}

(async () => {
    fs.mkdirSync(ARGS.out, { recursive: true });
    fs.mkdirSync(ARGS.shots, { recursive: true });
    const ledger = path.join(ARGS.out, 'capture.json');
    const before = fs.existsSync(ledger) ? JSON.parse(fs.readFileSync(ledger, 'utf8')).results : [];
    const results = [];
    const writeLedger = () => {
        const fresh = new Map(results.map(r => [`${r.tileset}:${r.section}`, r]));
        const merged = [...before.filter(r => !fresh.has(`${r.tileset}:${r.section}`)), ...results];
        merged.sort((a, b) => ALL.indexOf(a.tileset) - ALL.indexOf(b.tileset) || a.section.localeCompare(b.section));
        fs.writeFileSync(ledger, JSON.stringify({ base: ARGS.base, date: new Date().toISOString(), results: merged }, null, 1) + '\n');
    };

    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

    /**
     * A fresh page standing in the empty main room, 3D editor open, with these
     * swatches in the Bag: the tier-2 house's by default, or `house` at `tier`.
     * Answers the page and the structure the plot stood (`plotBase().house`).
     */
    async function openRoomIn({ tier = 2, house = null, bag = [] }) {
        const page = await browser.newPage({ baseURL: ARGS.base, viewport: VIEWPORT, deviceScaleFactor: 1 });
        // Reduced motion snaps the camera to its framing (doc 56 §4).
        await page.emulateMedia({ reducedMotion: 'reduce' });
        page.on('pageerror', e => console.log('pageerror', e.message));
        await auto.bootToHub(page);
        await page.evaluate(
            async ({ ids, tier, house }) => {
                await window.__pmdTestApi.setHomeTier(tier);
                if (house) await window.__pmdTestApi.setHomeHouse(house);
                for (const id of ids) await window.__pmdTestApi.addToBag(id, 1);
            },
            { ids: bag, tier, house },
        );
        await auto.enterPlot(page);
        // The plot stands its structure a beat after the scene is up.
        const stood = await page
            .waitForFunction(() => window.__pmdTestApi.plotBase()?.house ?? null, undefined, { timeout: 30000 })
            .then(handle => handle.jsonValue(), () => null);
        for (let i = 0; i < 60; i++) {
            if (await page.evaluate(() => window.__pmdTestApi.openPlotHouse())) break;
            await page.waitForTimeout(1000);
        }
        await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 60000 });
        await page.evaluate(() => window.__pmdTestApi.homeRendererPreference.clear());
        await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
        await page.waitForFunction(() => window.__pmdTestApi.home3dOverlay.isOpen(), undefined, { timeout: 30000 });
        // An empty room: lift whatever the house starts with back to storage.
        await page.evaluate(async () => {
            const e = window.__pmdTestApi.homeEditor;
            e.room(0);
            for (let guard = 0; guard < 4; guard++) {
                const placed = e.state().placed;
                if (!placed.length) break;
                for (const p of [...placed].reverse()) {
                    e.cursor(p.x, p.y);
                    if (await e.lift()) await e.putAway();
                }
            }
            // The cursor in the front corner, out of the back wall's way.
            const size = window.__pmdTestApi.home3d?.state().size;
            e.cursor(0, size ? size.h - 1 : 7);
        });
        await settle(page, 1500);
        return { page, stood };
    }

    async function openRoom(tilesets) {
        const bag = tilesets.flatMap(t => SECTIONS.map(s => swatchId(s, t)));
        return (await openRoomIn({ bag })).page;
    }

    async function shootRoom(page, tileset) {
        // Both halves of the atlas, read to the end: the texture is cut from the PNG once
        // the JSON names the frame. A cached file asks for nothing, hence the timeout.
        // `finished()` is bounded too: with the woven faces (#4727) the JSON is read before
        // the PNG is asked for, and Playwright then never settled one of the two, which held
        // every room to its watchdog. Past the bound the frames and the hold below still wait.
        const arrived = file =>
            page
                .waitForResponse(r => r.url().includes(`/tilesets/${tileset}/${file}`), { timeout: 20000 })
                .then(r => Promise.race([r.finished().then(() => true), new Promise(done => setTimeout(() => done(false), 15000))]))
                .then(ok => ok, () => false);
        const atlas = Promise.all([arrived('dungeon-atlas.json'), arrived('dungeon-atlas.png')]).then(both => both.every(Boolean));
        const applied = {};
        for (const section of SECTIONS) {
            const id = swatchId(section, tileset);
            applied[section] = await page.evaluate(async id => {
                const e = window.__pmdTestApi.homeEditor;
                const ok = await e.swatch(id);
                return ok ? 'applied' : `refused: ${e.state().announcement}`;
            }, id);
        }
        const fetched = await atlas;
        await settle(page, ARGS.hold);
        const result = { tileset, section: ARGS.section, ...applied, atlasFetched: fetched, shot: null };
        const clip = await roomClip(page);
        await page.screenshot({ path: path.join(ARGS.shots, shotFile(tileset)), timeout: 30000, ...(clip ? { clip } : {}) });
        result.shot = shotFile(tileset);
        result.state = await page.evaluate(() => {
            const s = window.__pmdTestApi.home3d.state();
            const e = window.__pmdTestApi.homeEditor.state();
            return { quality: s.quality, wallpaper: e.wallpaper, floor: e.floor };
        });
        console.log(tileset, JSON.stringify(applied), fetched ? '' : '(atlas not fetched: cached or never asked for)');
        return result;
    }

    /** `--styles`: each structure's own room, bare, then each `--try`, one fresh page a structure. */
    async function shootStyles() {
        const styleLedger = path.join(ARGS.out, 'capture.json');
        const prior = fs.existsSync(styleLedger) ? JSON.parse(fs.readFileSync(styleLedger, 'utf8')).results : [];
        const shots = [];
        const save = () => {
            const fresh = new Set(shots.map(r => r.shot));
            const merged = [...prior.filter(r => !fresh.has(r.shot)), ...shots].sort((a, b) => a.shot.localeCompare(b.shot));
            fs.writeFileSync(styleLedger, JSON.stringify({ base: ARGS.base, date: new Date().toISOString(), results: merged }, null, 1) + '\n');
        };
        const styles = Object.keys(STYLE_ROOMS).filter(id => !ARGS.only || ARGS.only.has(id));
        for (const style of styles) {
            const { house, tier } = STYLE_ROOMS[style];
            const tries = ARGS.tries.filter(t => t.style === style);
            const bag = tries.flatMap(t => [swatchId('wall', t.wall), swatchId('floor', t.floor)]);
            const { page, stood } = await withTimeout(openRoomIn({ tier, house, bag }), 180000, `${style} boot`);
            if (stood !== house) throw new Error(`${style}: the plot stood ${stood}, not ${house}`);
            const record = async (file, extra) => {
                await settle(page, ARGS.hold);
                const clip = await roomClip(page);
                const png = path.join(ARGS.shots, file.replace(/\.jpg$/, '.png'));
                await page.screenshot({ path: png, timeout: 30000, ...(clip ? { clip } : {}) });
                await page.screenshot({ path: path.join(ARGS.out, file), timeout: 30000, type: 'jpeg', quality: 90, ...(clip ? { clip } : {}) });
                const state = await page.evaluate(() => {
                    const s = window.__pmdTestApi.home3d.state();
                    const e = window.__pmdTestApi.homeEditor.state();
                    return { roomId: s.roomId, size: s.size, quality: s.quality, tint: s.lighting?.tint ?? null, wallpaper: e.wallpaper ?? null, floor: e.floor ?? null };
                });
                shots.push({ shot: file, style, house: stood, tier, ...extra, state });
                save();
                console.log(file, JSON.stringify(extra));
            };
            await record(`${style}-${ARGS.label}.jpg`, { label: ARGS.label, surfaces: 'style' });
            for (const t of tries) {
                const applied = {};
                for (const [section, tileset] of [['wall', t.wall], ['floor', t.floor]]) {
                    applied[section] = await page.evaluate(async id => {
                        const e = window.__pmdTestApi.homeEditor;
                        return (await e.swatch(id)) ? 'applied' : `refused: ${e.state().announcement}`;
                    }, swatchId(section, tileset));
                }
                await record(`${style}-try-${t.wall}-${t.floor}.jpg`, { label: 'try', surfaces: { wall: t.wall, floor: t.floor }, applied });
            }
            await withTimeout(page.close(), 10000, 'close').catch(() => undefined);
        }
    }

    const withTimeout = (promise, ms, what) =>
        Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`${what}: over ${ms} ms`)), ms))]);

    if (ARGS.styles) {
        await shootStyles();
        await browser.close();
        return;
    }

    // A software-rendered page has wedged mid-run after ~50 rooms (an evaluate that never
    // returns), so every room has a watchdog, a wedged page is replaced and the room tried
    // once more, and the page is replaced every RECYCLE_AFTER rooms anyway.
    let page = null;
    let since = 0;
    const replace = async rest => {
        if (page) await withTimeout(page.close(), 10000, 'close').catch(() => undefined);
        page = await withTimeout(openRoom(rest), 180000, 'boot');
        since = 0;
    };
    for (let i = 0; i < todo.length; i++) {
        const tileset = todo[i];
        let result = null;
        for (let attempt = 0; attempt < 2 && !result; attempt++) {
            try {
                if (!page || since >= RECYCLE_AFTER) await replace(todo.slice(i));
                result = await withTimeout(shootRoom(page, tileset), ROOM_TIMEOUT_MS, tileset);
                since++;
            } catch (error) {
                console.log(`${tileset}: ${error.message}; replacing the page`);
                if (page) await withTimeout(page.close(), 10000, 'close').catch(() => undefined);
                page = null;
            }
        }
        if (!result) result = { tileset, section: ARGS.section, error: 'timed out twice', shot: null };
        results.push(result);
        writeLedger();
    }
    if (page) await withTimeout(page.close(), 10000, 'close').catch(() => undefined);

    // Contact sheets over every room shot so far, in registry order, so they do not depend on the runs.
    const done = JSON.parse(fs.readFileSync(ledger, 'utf8')).results.filter(r => r.section === ARGS.section);
    const byTileset = new Map(done.map(r => [r.tileset, r]));
    const rows = ALL.filter(shot).map(t => ({ tileset: t, result: byTileset.get(t) }));
    const sheetPage = await browser.newPage({ viewport: { width: SHEET_COLUMNS * (THUMB_W + 8) + 8, height: 600 } });
    const verdictText = r => (r ? SECTIONS.map(s => `${s}: ${r[s] ?? '—'}`).join(' · ') : 'no ledger row');
    for (let s = 0; s * PER_SHEET < rows.length; s++) {
        const chunk = rows.slice(s * PER_SHEET, (s + 1) * PER_SHEET);
        const cards = chunk.map(({ tileset, result }) => {
            const b64 = fs.readFileSync(path.join(ARGS.shots, shotFile(tileset))).toString('base64');
            const refused = result && SECTIONS.some(sec => result[sec] !== 'applied');
            return `<figure style="margin:0;background:#2a2a36;padding:4px">
 <img src="data:image/png;base64,${b64}" style="width:${THUMB_W}px;display:block">
 <figcaption style="padding-top:3px"><b>${tileset}</b><br><span style="color:${refused ? '#f88' : '#9a9'}">${verdictText(result)}</span></figcaption>
</figure>`;
        });
        const html = `<html><body style="margin:0;background:#1b1b24;color:#eee;font:12px sans-serif">
<div style="padding:6px 8px">#4727 ${ARGS.title}: 3D room, ${ARGS.section === 'both' ? 'wall and floor' : ARGS.section} swatch per tileset, sheet ${s + 1}</div>
<div style="display:grid;grid-template-columns:repeat(${SHEET_COLUMNS}, ${THUMB_W + 8}px);gap:0 0;padding:0 4px 4px">${cards.join('')}</div></body></html>`;
        await sheetPage.setContent(html, { waitUntil: 'load' });
        await sheetPage.screenshot({
            path: path.join(ARGS.out, `sheet-${ARGS.section}-${String(s + 1).padStart(2, '0')}.jpg`),
            fullPage: true,
            type: 'jpeg',
            quality: 72,
        });
    }
    await browser.close();
    const refused = done.filter(r => SECTIONS.some(sec => r[sec] !== 'applied'));
    console.log(`${rows.length} rooms on ${Math.ceil(rows.length / PER_SHEET)} sheets under ${ARGS.out}; ${refused.length} with a refused apply.`);
})().catch(e => {
    console.error(e);
    process.exit(1);
});
