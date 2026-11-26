/**
 * The 3D camps' look review (#4818, owner 2026-11-23): the same shots of
 * every camp, before and after each look ticket, so the owner compares
 * pictures and not descriptions. Evidence only: nothing is asserted and
 * nothing the game draws changes. The review's index is
 * `docs/handoffs/camp-3d-look/README.md`.
 *
 * Boots a BUILT app with the High video preset (`pmd:graphics`) and the camp
 * renderer in 3D (`pmd:camp-renderer-v2`). Each camp gets its own browser
 * context, so its own fresh save and page: it picks the camp
 * (`pickTerrain`), opens the plot (a new player's yard: no tier, no pieces),
 * waits for the camp to draw, the house model to stand, the lawn to grow
 * and the wild flowers to settle, hides the HUD chrome, then shoots the
 * camera's start distance at day, golden hour and night
 * (`camp3d.setTimeOfDay`). `--far` adds the three times again at the
 * farthest zoom, reached by mouse-wheel steps until the camera's distance
 * stops growing.
 *
 * MOTION IS ON, UNDER A FROZEN FILM CLOCK (#4858). The fire's flames, embers
 * and smoke, the water and the wind all move, and the camp animates only
 * off the rAF time `Camp3dScene.draw` is handed. So the page carries the
 * title capture's clock (`scripts/title-capture/virtual-clock.js`, injected
 * before the app's first line and passing straight through until frozen).
 * For each shot the script pins the light, lets the camp draw on in real
 * time, then `__tcClock.freeze(at)`s the page at that shot's own fixed film
 * time (`filmMs`: the same instant of page time on every run, whatever the
 * camp's boot cost), advances `SHOT_FRAMES` frames of 1/30 s, screenshots
 * and thaws. While frozen nothing asks the browser for a frame, so the
 * screenshot is a second or two even under SwiftShader. `--still` is the
 * old mode instead: `reducedMotion: 'reduce'` (flames held, no embers or
 * smoke, still water and grass) and `camp3d.pace` to hold the camp for the
 * screenshot.
 *
 * `--lit` stages a yard first, the way `title-capture/beats-v6.mjs`'s
 * `camp3d` does: the camp in 2D, `setHomeTier(LIT.tier)`, the pieces into
 * the bag, the yard editor placing each (`homeEditor.select/cursor/place`)
 * on the free cell nearest the leader's start, then a reload into 3D. The
 * pieces are every fire and lamp `LIT.pieces` names, so later tickets can
 * show flames, lamp light and the house's chimney.
 *
 *   node ../../scripts/fleet-e2e-bundle.mjs pmd-online   # or: pnpm run e2e:build
 *   pnpm run e2e:serve &                                  # http://localhost:4201
 *   node scripts/capture-camp-3d-look.cjs http://localhost:4201 <outDir> [terrain...] [--lit] [--night | --no-night] [--far] [--still] [--gpu] [--structure=<tent|house|dome|hut|phanpy-tent>] [--time=<day|golden|night>] [--at=x,y] [--preset=<high|low|auto>] [--size=WxH]
 *
 * `--near` shoots the nearest zoom instead of the start distance (wheel
 * steps in until the distance stops shrinking), and `--turn=<n>` turns the
 * camera n azimuth stops first (its `.` key; negative, `,`): with
 * `--at=fire`, which stands the walker a cell and a half west of the camp's
 * own campfire, they are the close shots of a flame on its wood. `--pictures`
 * refuses every model file, so each piece stands as its upright picture.
 * Files carry `-at-fire`, `-turn<n>`, `-pictures` and `-near`.
 *
 * `--piece=<id>[,<id>...]` stages ONE named piece per camp visit, as
 * `--lit` stages its yard (the 2D editor, the free cell nearest the
 * leader's start, a reload into 3D), and stands the walker a cell west of
 * it, so `--near` frames its flame: the lantern and candle rows of
 * `CAMP_3D_PIECE_FLAMES`, which `--lit`'s tier-1 yard had no cell left for
 * (the fire follow-up, 2026-11-25). A piece that sits on another
 * (`PIECE_STAGES`: the candle on a driftwood table) brings it. Each id is
 * its own context, so its own save; files carry `-piece-<id>`.
 *
 * `--at=x,y` stands the walker on that plot px first (`placeWalker`) and
 * waits for the camera to follow, for a subject the start shot does not
 * frame (the Canyon's river: `--at=600,365`; the Forest's west pond, off
 * the camp's west edge: `--at=pond`). Its files carry `-at-x-y` (`-at-pond`).
 *
 * Terrains default to all seven (forest cliff cavestop snow canyon spring
 * garden); a run can be split by terrain to keep each call short.
 * `--structure=<name>` stands a home other than a new player's tent before
 * the camp opens (`STRUCTURES`: the save's tier, its house pick and the
 * hero whose line themes it), so the door's facing can be checked for each
 * structure the 3D camp stands (owner 2026-11-24: the door faced right, off
 * screen). Its name goes into the file name. `--time=<day|golden|night>`
 * shoots that one time only. `--night` shoots the night only, `--no-night`
 * the day and golden hour only. `--gpu` drops the SwiftShader flags for an operator
 * on a real GPU (run headed or with a GPU-backed headless Chromium).
 *
 * Writes `<outDir>/camp-3d-<terrain>[-<structure>][-lit]-<day|golden|night>-<start|far>.jpg`
 * (1920x1080, JPEG quality 90) and prints each shot's counts (grass, wild
 * flowers, foliage, pieces, fires) beside its file, plus `<outDir>/counts.json`,
 * merged with what an earlier run left there.
 */
const fs = require('node:fs');
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require('@singularity/pmd-capture/automation');

const ALL_TERRAINS = ['forest', 'cliff', 'cavestop', 'snow', 'canyon', 'spring', 'garden'];
const ALL_TIMES = ['day', 'golden', 'night'];
const DISTANCES = ['start', 'far', 'near'];
const SWIFTSHADER = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const FLAGS = ['--gpu', '--far', '--near', '--pictures', '--lit', '--night', '--no-night', '--still'];

/**
 * `--structure=<name>`: the home the camp stands, each at a tier that stands
 * it (`houseForTier`). A save the test API stamps has no story cast (a hero
 * and no Partner), so `heroStarterTheme` is undefined and the plot stands
 * the PLAIN tent and the plain house whatever the starter
 * (`homeStructureFor`). Eevee, on no starter line, keeps the plain house the
 * plain house if the boot ever records a cast. A row with a `partner`
 * recruits one after the boot (`recruitPartner`), so the cast resolves and
 * the starter's line themes the home: `phanpy-tent` is Phanpy's starter
 * tent, the one camp house whose model has a chimney (`CAMP_HOUSE_CHIMNEYS`,
 * the chimney smoke ticket).
 */
const STRUCTURES = {
    tent: { tier: 0, house: 'house', starter: null },
    house: { tier: 4, house: 'house', starter: { nature: 'Docile', species: 'Eevee' } },
    dome: { tier: 4, house: 'dome', starter: null },
    hut: { tier: 4, house: 'hut', starter: null },
    'phanpy-tent': { tier: 0, house: 'house', starter: { nature: 'Docile', species: 'Phanpy' }, partner: 'Pikachu' },
};

const argv = process.argv.slice(2);
const structureArg = argv.find(a => a.startsWith('--structure='));
const timeArg = argv.find(a => a.startsWith('--time='));
const AT_FLAG = argv.find(a => a.startsWith('--at='));
const TURN_FLAG = argv.find(a => a.startsWith('--turn='));
const PIECE_FLAG = argv.find(a => a.startsWith('--piece='));
const PRESET_FLAG = argv.find(a => a.startsWith('--preset='));
const SIZE_FLAG = argv.find(a => a.startsWith('--size='));
/**
 * `--preset=<high|low|auto|...>`: the video preset stored before boot
 * (default `high`). Under SwiftShader `auto` is the software row (doc 67
 * §9.2), which Auto picks on a software rasterizer. Any preset but `high`
 * goes into the file name.
 */
const PRESET = PRESET_FLAG ? PRESET_FLAG.slice('--preset='.length) : 'high';
if (!/^[a-z]+$/.test(PRESET)) throw new Error(`--preset wants a preset name, got ${PRESET_FLAG}`);
/** `--size=WxH`: the viewport (default 1920x1080); a smaller one is a cheaper shot under SwiftShader. */
const SIZE = SIZE_FLAG ? SIZE_FLAG.slice('--size='.length).split('x').map(Number) : [1920, 1080];
if (SIZE.length !== 2 || !SIZE.every(n => Number.isInteger(n) && n > 0)) throw new Error(`--size wants WxH, got ${SIZE_FLAG}`);
/** `--piece=<id>[,<id>...]`: each named piece staged alone beside the leader, one visit each. */
const PIECES = PIECE_FLAG ? PIECE_FLAG.slice('--piece='.length).split(',').filter(Boolean) : [];
if (PIECE_FLAG && !PIECES.length) throw new Error(`--piece wants a furniture id, got ${PIECE_FLAG}`);
/** `--turn=<n>`: the camera turned n azimuth stops before the shots ('.' n times; negative, ',' instead). */
const TURN = TURN_FLAG ? Number(TURN_FLAG.slice('--turn='.length)) : 0;
if (!Number.isInteger(TURN)) throw new Error(`--turn wants a whole number of stops, got ${TURN_FLAG}`);
const ONE_TIME = timeArg ? timeArg.slice('--time='.length) : null;
if (ONE_TIME !== null && !ALL_TIMES.includes(ONE_TIME)) throw new Error(`unknown time ${ONE_TIME} (one of ${ALL_TIMES.join(', ')})`);
const STRUCTURE_NAME = structureArg ? structureArg.slice('--structure='.length) : null;
if (STRUCTURE_NAME !== null && !STRUCTURES[STRUCTURE_NAME]) throw new Error(`unknown structure ${STRUCTURE_NAME} (one of ${Object.keys(STRUCTURES).join(', ')})`);
const STRUCTURE = STRUCTURE_NAME ? STRUCTURES[STRUCTURE_NAME] : null;
const flags = new Set(argv.filter(a => a.startsWith('--') && a !== structureArg && a !== timeArg && a !== AT_FLAG && a !== TURN_FLAG && a !== PIECE_FLAG && a !== PRESET_FLAG && a !== SIZE_FLAG));
const positional = argv.filter(a => !a.startsWith('--'));
const BASE = positional[0] || 'http://localhost:4201';
const OUT = path.resolve(positional[1] || '.');
const TERRAINS = positional.length > 2 ? positional.slice(2) : ALL_TERRAINS;
const GPU = flags.has('--gpu');
const FAR = flags.has('--far');
const NEAR = flags.has('--near');
/** `--pictures`: every model file refused, so each piece stands as its upright picture (the owner's flame-anchor finding, 2026-11-24). */
const PICTURES = flags.has('--pictures');
const LIT = flags.has('--lit');
const STILL = flags.has('--still');
if (flags.has('--night') && flags.has('--no-night')) throw new Error('--night and --no-night are opposites: pick one');
const TIMES = ONE_TIME ? [ONE_TIME] : flags.has('--night') ? ['night'] : flags.has('--no-night') ? ['day', 'golden'] : ALL_TIMES;
/**
 * `--at=x,y`: the walker stood on that plot px before the shots
 * (`placeWalker`), e.g. by the Canyon's river. `--at=pond`: by the west pond,
 * which lies off the camp's west edge (`CAMP_3D.world.pond`): on that edge,
 * a little south of the pond's middle, worked out from the painting's size.
 */
const AT_ARG = AT_FLAG ? AT_FLAG.slice('--at='.length) : null;
const AT = AT_ARG === 'pond' || AT_ARG === 'fire' ? AT_ARG : AT_ARG ? AT_ARG.split(',').map(Number) : null;
if (Array.isArray(AT) && (AT.length !== 2 || !AT.every(Number.isFinite))) throw new Error(`--at wants x,y in plot px or pond, got ${AT_FLAG}`);
if (PIECES.length && (AT || LIT || STRUCTURE)) throw new Error('--piece stages its own yard and stands its own walker: not with --at, --lit or --structure');
const AT_NAME = typeof AT === 'string' ? AT : AT ? AT.join('-') : '';
for (const flag of flags) if (!FLAGS.includes(flag)) throw new Error(`unknown flag ${flag} (one of ${FLAGS.join(', ')})`);
for (const t of TERRAINS) if (!ALL_TERRAINS.includes(t)) throw new Error(`unknown terrain ${t} (one of ${ALL_TERRAINS.join(', ')})`);

/**
 * The lit yard: the plain house's tier, and every fire and lamp piece
 * placed in this order (the two-cell sets first, while the cells nearest the
 * leader are still free).
 */
const LIT_YARD = {
    tier: 1,
    pieces: ['campfire_set', 'explorer_campfire_set', 'campfire', 'beach_tiki_torch', 'lantern_stone', 'lantern_paper', 'iron_lantern'],
};
/**
 * `--piece`: what a named piece needs placed first, in order, the piece last.
 * The candle is a `surface` piece: it stands on a table's top or nowhere.
 */
const PIECE_STAGES = { candle: ['driftwood_table', 'candle'] };
/** The yard grid's cell, plot px (the 2D editor's tile). */
const YARD_CELL_PX = 16;

/**
 * Each shot's film time, ms of the page's `performance.now()`: the start
 * shots at 20, 25 and 30 minutes into the page's life, the far ones at 35, 40
 * and 45. Indexed over EVERY shot a camp can take, so `--night` or a
 * call without `--far` freezes a shot at the same instant a full run does.
 * The first must come after a camp's boot and settle (a few minutes under
 * SwiftShader); each gap must outlast one shot's own frames.
 */
const FILM_FIRST_MS = 20 * 60_000;
const FILM_GAP_MS = 5 * 60_000;
const filmMs = (time, distance) => FILM_FIRST_MS + (DISTANCES.indexOf(distance) * ALL_TIMES.length + ALL_TIMES.indexOf(time)) * FILM_GAP_MS;
/** One film frame. */
const FRAME_MS = 1000 / 30;

/**
 * The video preset a player with a GPU gets from Auto, and the camp in 3D
 * (or in 2D for `--lit`'s staging load, which sets `camp-look-renderer` in
 * the tab's sessionStorage and reloads).
 */
const INIT = `try {
    localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: '${PRESET}' }));
    localStorage.setItem('pmd:camp-renderer-v2', sessionStorage.getItem('camp-look-renderer') || '3d');
    localStorage.setItem('pmd:home-renderer', '2d');
} catch {}`;
const VIRTUAL_CLOCK = fs.readFileSync(path.join(__dirname, 'title-capture', 'virtual-clock.js'), 'utf8');

/** The chrome over the camp's canvas: the walk host's buttons, the view's chips and notices, the HUD, chat and banners. */
const HIDE_CHROME = [
    'app-camp-3d-walk-host > *:not(app-camp-3d-view)',
    'app-camp-3d-view .stage-corner, app-camp-3d-view .sign-chip, app-camp-3d-view .name-chip',
    'app-camp-3d-view .prompt-chip, app-camp-3d-view .graphics-notice, app-camp-3d-view .chat-chip',
    'app-toast-host, app-hud-dock, app-chat-widget, app-connection-banner, lib-connection-health-banner',
    '.overlay-wrapper, .cdk-overlay-container',
].join(', ') + ' { visibility: hidden !important; }';

/**
 * How long one step may wait (a camp's frames, a shot's frames, the screenshot): 300 s, or
 * `CAMP_LOOK_WAIT_MS`. On a loaded fleet box (2026-11-24, load 4-5 over a 4-CPU quota) a
 * SwiftShader shot took 811 s, nearly all of it the screenshot waiting for the GPU process
 * to catch up, so a run there sets 1500000.
 */
const LONG = Number(process.env.CAMP_LOOK_WAIT_MS) > 0 ? Number(process.env.CAMP_LOOK_WAIT_MS) : 300_000;
/** How long a camp other than the Snow waits for its first wild flower before shooting without. */
const FLOWER_WAIT = 120_000;
/** Drawn frames after the light is pinned, and film frames advanced at the frozen time, before the shot. */
const SHOT_FRAMES = 4;
/** `--still`: a pace that holds the camp still for the length of a shot (one frame per ~16 minutes). */
const HOLD_FPS = 0.001;
const log = (...parts) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...parts);

const frames = page => page.evaluate(() => window.__pmdTestApi.camp3d?.state()?.frames ?? 0);
/** `count` more frames drawn by the camp. */
async function drawn(page, count) {
    const from = await frames(page);
    await page.waitForFunction(([n, c]) => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) >= n + c, [from, count], { timeout: LONG });
}

const counts = page => page.evaluate(() => {
    const s = window.__pmdTestApi.camp3d?.state();
    const house = window.__pmdTestApi.plotBase()?.house;
    return s ? { counts: s.counts, dist: s.dist, terrain: s.terrain, timeOfDay: s.timeOfDay, gpu: s.gpu, quality: s.quality, preset: s.graphics?.preset, house } : null;
});

/** Wait until `read` gives the same answer `times` polls running, `gapFrames` drawn frames apart. */
async function settled(page, label, read, { times = 3, gapFrames = 2, maxPolls = 60 } = {}) {
    let last;
    let same = 0;
    for (let i = 0; i < maxPolls; i++) {
        const now = JSON.stringify(await read());
        same = now === last ? same + 1 : 0;
        last = now;
        if (same >= times - 1) return JSON.parse(now);
        await drawn(page, gapFrames);
    }
    log(`   ${label} never settled; shooting with ${last}`);
    return last ? JSON.parse(last) : null;
}

/**
 * Freeze the page at `at` (or, if the camp took longer than that to get
 * here, just after now, which no other run will repeat), draw `SHOT_FRAMES`
 * film frames, run `body`, thaw. Returns the instant frozen at and whether
 * it was the shot's own.
 */
async function atFilmTime(page, at, body) {
    const t0 = Date.now();
    const frozen = await page.evaluate(([want, frameMs]) => {
        const clock = window.__tcClock;
        const now = clock.now();
        const fixed = want > now;
        const t = fixed ? want : Math.ceil(now) + 1;
        clock.freeze(t);
        const before = window.__pmdTestApi.camp3d?.state()?.frames ?? 0;
        // The first frame also runs every timer that fell due in the jump.
        clock.advance(frameMs);
        return { at: t, fixed, before, late: fixed ? 0 : Math.round(now - want) };
    }, [at, FRAME_MS]);
    const t1 = Date.now();
    frozen.drew = await page.evaluate(([frameMs, count, before]) => {
        for (let i = 1; i < count; i++) window.__tcClock.advance(frameMs);
        return (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) - before;
    }, [FRAME_MS, SHOT_FRAMES, frozen.before]);
    const t2 = Date.now();
    try {
        if (!frozen.fixed) log(`   page clock ${Math.round(frozen.late / 1000)}s past this shot's film time: frozen at ${frozen.at} instead, so this shot will not repeat byte for byte`);
        if (frozen.drew !== SHOT_FRAMES) log(`   the camp drew ${frozen.drew} of ${SHOT_FRAMES} film frames`);
        await body();
    } finally {
        await page.evaluate(() => window.__tcClock.thaw());
    }
    frozen.timing = `jump+frame ${((t1 - t0) / 1000).toFixed(1)}s, frames ${((t2 - t1) / 1000).toFixed(1)}s, shot ${((Date.now() - t2) / 1000).toFixed(1)}s`;
    return frozen;
}

async function shoot(page, terrain, time, distance, results, piece = null) {
    const t0 = Date.now();
    await page.evaluate(t => window.__pmdTestApi.camp3d.setTimeOfDay(t), time);
    await drawn(page, SHOT_FRAMES);
    const lightSeconds = ((Date.now() - t0) / 1000).toFixed(1);
    const file = path.join(OUT, `camp-3d-${terrain}${STRUCTURE_NAME ? `-${STRUCTURE_NAME}` : ''}${LIT ? '-lit' : ''}${AT ? `-at-${AT_NAME}` : ''}${piece ? `-piece-${piece}` : ''}${TURN ? `-turn${TURN}` : ''}${PICTURES ? '-pictures' : ''}${PRESET === 'high' ? '' : `-${PRESET}`}-${time}-${distance}.jpg`);
    const screenshot = () => page.screenshot({ path: file, type: 'jpeg', quality: 90, timeout: LONG });
    let state;
    let film = null;
    if (STILL) {
        // Hold the camp still for the shot (`camp3d.pace`): the cap lets one more frame through and
        // then holds for ~16 minutes. Drawing on, a software rasterizer at ~10 s a frame kept the
        // compositor busy and one screenshot took four minutes; held, it is a second or two.
        await page.evaluate(fps => window.__pmdTestApi.camp3d.pace(fps), HOLD_FPS);
        await drawn(page, 1);
        state = await counts(page);
        try {
            await screenshot();
        } finally {
            await page.evaluate(() => window.__pmdTestApi.camp3d.pace(0));
        }
    } else {
        film = await atFilmTime(page, filmMs(time, distance), async () => {
            state = await counts(page);
            await screenshot();
        });
    }
    const c = state?.counts ?? {};
    const row = {
        file: path.basename(file), terrain, structure: STRUCTURE_NAME, house: state?.house, lit: LIT, piece, time, distance,
        motion: STILL ? 'still' : 'frozen', filmMs: film?.at ?? null, filmFixed: film ? film.fixed : null,
        dist: state?.dist, grass: c.grass, groundCover: c.groundCover, wildFlowers: c.wildFlowers, foliage: c.foliage,
        pieces: c.pieces, models: c.models, fires: c.fires, lamps: c.lamps, gpu: state?.gpu, preset: state?.preset,
    };
    results[row.file] = row;
    log(`wrote ${row.file}  grass=${row.grass} groundCover=${row.groundCover} wildFlowers=${row.wildFlowers} pieces=${row.pieces} fires=${row.fires} foliage=${JSON.stringify(row.foliage)} dist=${Number(row.dist).toFixed(2)}${film ? ` film=${film.at}ms` : ''} (${Math.round((Date.now() - t0) / 1000)}s: light ${lightSeconds}s${film ? `, ${film.timing}` : ''})`);
}

async function openPlot(page) {
    await page.evaluate(() => window.__pmdTestApi.openPlot());
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene' && !!window.__pmdTestApi.playerPos(), undefined, { timeout: 90_000 });
}

/**
 * `--lit`'s yard, in the 2D editor: the tier, the pieces in the bag, each
 * placed on the free cell nearest the leader's start. Returns the cells.
 */
/** The structure's Partner, so the story cast resolves and the hero's line themes the home (`STRUCTURES`). */
async function recruitPartner(page) {
    if (STRUCTURE?.partner) await page.evaluate(species => window.__pmdTestApi.recruitPartner(species), STRUCTURE.partner);
}

async function stageLitYard(page, terrain, pieces = LIT_YARD.pieces) {
    await page.evaluate(async ({ terrain: t, tier, pieces, house }) => {
        const api = window.__pmdTestApi;
        api.pickTerrain(t);
        await api.setHomeTier(tier);
        if (house) await api.setHomeHouse(house);
        for (const id of pieces) await api.addToBag(id, 1);
    }, { terrain, ...LIT_YARD, pieces, ...(STRUCTURE ? { tier: STRUCTURE.tier, house: STRUCTURE.house } : {}) });
    await openPlot(page);
    // Decorate from the yard walks in and opens the editor on the Yard. The
    // plot can take its first keys before it listens under SwiftShader, so
    // press again until the editor is up.
    const editorUp = () => {
        const s = window.__pmdTestApi.homeEditor.state();
        return s.open && s.roomId === 'yard';
    };
    for (let tries = 0; ; tries++) {
        await page.keyboard.press('f');
        const up = await page.waitForFunction(editorUp, undefined, { timeout: 15_000 }).then(() => true, () => false);
        if (up) break;
        if (tries >= 3) throw new Error(`${terrain}: F did not open the yard editor`);
    }
    const placed = await page.evaluate(async ({ pieces, cellPx }) => {
        const api = window.__pmdTestApi;
        const { spawn, yard } = api.plotBase();
        const at = { x: (spawn.x - yard.origin.x) / cellPx, y: (spawn.y - yard.origin.y) / cellPx };
        const cells = [];
        for (let y = 0; y < yard.h; y++) for (let x = 0; x < yard.w; x++) cells.push({ x, y, d: Math.hypot(x + 0.5 - at.x, y + 0.5 - at.y) });
        cells.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
        const out = [];
        for (const id of pieces) {
            let where = null;
            for (const cell of cells) {
                api.homeEditor.select(id);
                api.homeEditor.cursor(cell.x, cell.y);
                if (await api.homeEditor.place()) {
                    where = { x: cell.x, y: cell.y };
                    break;
                }
            }
            out.push({ id, at: where });
        }
        return out;
    }, { pieces, cellPx: YARD_CELL_PX });
    for (const p of placed) if (!p.at) log(`   ${terrain}: could not place ${p.id} anywhere in the yard`);
    log(`   ${terrain}: lit yard ${placed.filter(p => p.at).map(p => `${p.id}@${p.at.x},${p.at.y}`).join(' ')}`);
    await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
    const want = placed.filter(p => p.at).length;
    await page.waitForFunction(n => !window.__pmdTestApi.homeEditor.state().open && window.__pmdTestApi.plotBase().yard.placed >= n, want, { timeout: 60_000 });
    // The editor's save lands asynchronously; give it a moment before the reload drops the page.
    await page.waitForTimeout(2500);
    return placed;
}

async function camp(browser, terrain, results, piece = null) {
    log(`${terrain}: opening the camp${LIT ? ' (lit yard)' : ''}${piece ? ` (${piece} alone)` : ''}`);
    const staging = piece ? PIECE_STAGES[piece] ?? [piece] : LIT ? LIT_YARD.pieces : null;
    const context = await browser.newContext({
        baseURL: BASE,
        viewport: { width: SIZE[0], height: SIZE[1] },
        reducedMotion: STILL ? 'reduce' : 'no-preference',
    });
    try {
        await context.addInitScript({ content: INIT });
        if (PICTURES) await context.route(/\/models\/.+\.glb(\?|$)/, route => route.fulfill({ status: 404, body: '' }));
        if (!STILL) await context.addInitScript({ content: VIRTUAL_CLOCK });
        const page = await context.newPage();
        page.on('pageerror', error => log('pageerror', error.message));
        // A shader that fails to compile is three's console error, not a page error: say so beside the shot.
        page.on('console', message => {
            // The e2e server answers every POST 405 by design (an /api call nobody stubs): not news.
            if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) log('console error', message.text().slice(0, 4000));
        });
        let pieces = 0;
        let walkTo = AT;
        if (staging) {
            // Init scripts run in the order they were added, so `INIT` has
            // already stored 3D for this first load: store 2D here too, or the
            // staging visit opens the 3D camp and F never opens the yard editor.
            await context.addInitScript({ content: `try { if (!sessionStorage.getItem('camp-look-renderer')) { sessionStorage.setItem('camp-look-renderer', '2d'); localStorage.setItem('pmd:camp-renderer-v2', '2d'); } } catch {}` });
            await auto.bootToHub(page, STRUCTURE?.starter ? { starter: STRUCTURE.starter } : {});
            await recruitPartner(page);
            const placed = await stageLitYard(page, terrain, staging);
            pieces = placed.filter(p => p.at).length;
            const subject = piece ? placed[placed.length - 1] : null;
            if (subject && !subject.at) throw new Error(`${terrain}: ${piece} found no cell in the yard`);
            // A cell west of the staged pieces' west edge, level with the subject's cell middle.
            if (subject) walkTo = { piece, west: Math.min(...placed.filter(p => p.at).map(p => p.at.x)), y: subject.at.y };
            // Back in 3D on the same save: the page's clock starts again at 0 here.
            await page.evaluate(() => sessionStorage.setItem('camp-look-renderer', '3d'));
            await auto.openApp(page);
            await auto.playFromMenu(page, { starter: null });
        } else {
            await auto.bootToHub(page, STRUCTURE?.starter ? { starter: STRUCTURE.starter } : {});
            await recruitPartner(page);
            await page.evaluate(async ({ t, structure }) => {
                const api = window.__pmdTestApi;
                api.pickTerrain(t);
                if (structure) {
                    await api.setHomeTier(structure.tier);
                    await api.setHomeHouse(structure.house);
                }
            }, { t: terrain, structure: STRUCTURE });
        }
        await openPlot(page);
        await page.waitForFunction(t => {
            const s = window.__pmdTestApi.camp3d?.state();
            return !!s && s.terrain === t && s.frames > 3;
        }, terrain, { timeout: LONG });
        await page.waitForFunction(() => window.__pmdTestApi.camp3d.state().counts?.houseHeld === false, undefined, { timeout: LONG });
        if (pieces > 0) {
            await page.waitForFunction(n => (window.__pmdTestApi.camp3d.state().counts?.pieces ?? 0) >= n, pieces, { timeout: LONG })
                .catch(() => log(`   ${terrain}: fewer than ${pieces} pieces drawn after ${LONG / 1000}s`));
        }
        // The lawn (none on the Snow, whose ground grows no grass) and the wild flowers, whose files stream in.
        if (terrain !== 'snow') {
            await page.waitForFunction(() => (window.__pmdTestApi.camp3d.state().counts?.grass ?? 0) > 0, undefined, { timeout: LONG })
                .catch(() => log(`   ${terrain}: no grass after ${LONG / 1000}s`));
            // Their files can land after the lawn: a settle read before them counted 0 on the Garden.
            await page.waitForFunction(() => (window.__pmdTestApi.camp3d.state().counts?.wildFlowers ?? 0) > 0, undefined, { timeout: FLOWER_WAIT })
                .catch(() => log(`   ${terrain}: no wild flowers after ${FLOWER_WAIT / 1000}s`));
        }
        const ready = await settled(page, `${terrain} counts`, () => page.evaluate(() => {
            const c = window.__pmdTestApi.camp3d.state().counts;
            return { grass: c.grass, wildFlowers: c.wildFlowers, foliage: c.foliage, houseHeld: c.houseHeld, models: c.models, pieces: c.pieces, fires: c.fires };
        }));
        log(`   ${terrain}: settled ${JSON.stringify(ready)} at page time ${Math.round(await page.evaluate(() => performance.now()) / 1000)}s`);
        await page.evaluate(css => {
            document.getElementById('camp-look-hide-chrome')?.remove();
            const tag = document.createElement('style');
            tag.id = 'camp-look-hide-chrome';
            tag.textContent = css;
            document.head.appendChild(tag);
        }, HIDE_CHROME);
        const atName = piece ? `piece-${piece}` : AT_NAME;
        if (walkTo) {
            const placed = await page.evaluate(([at, cell]) => {
                const api = window.__pmdTestApi;
                // The pond's middle is 2 world units (64 px at 1/32) north of the camp's; stand 40 px south of it.
                // A fire: the camp's own campfire (the door cell plus its dressing offset, 2 and 3 cells), stood
                // a cell and a half west of it, so the camera follows to it and no one stands between.
                const fire = () => {
                    const { yard } = api.plotBase();
                    const cell = 16;
                    return [yard.origin.x + (Math.floor(yard.w / 2) + 2) * cell + cell / 2 - 1.5 * cell, yard.origin.y + (Math.floor(yard.h / 2) + 3) * cell + cell / 2];
                };
                const beside = () => {
                    const { yard } = api.plotBase();
                    return [yard.origin.x + (at.west - 1) * cell, yard.origin.y + (at.y + 0.5) * cell];
                };
                const [x, y] = at === 'pond' ? [24, api.camp3d.state().facts.painting.h / 2 - 24] : at === 'fire' ? fire() : at.piece ? beside() : at;
                return api.placeWalker(x, y);
            }, [walkTo, YARD_CELL_PX]);
            if (!placed) log(`   ${terrain}: no walker body to stand at ${atName}; shooting from the start`);
            // The camera eases after the walker: wait until it stands.
            await settled(page, `${terrain} camera at ${atName}`, () => page.evaluate(() => {
                const c = window.__pmdTestApi.camp3d.state().camera;
                return c ? [c.x.toFixed(2), c.z.toFixed(2)] : null;
            }), { maxPolls: 120 });
        }
        if (TURN) {
            // Turn the camera by its keys, a stop at a time, and wait for it to stand.
            for (let i = 0; i < Math.abs(TURN); i++) {
                await page.keyboard.press(TURN > 0 ? '.' : ',');
                await drawn(page, 2);
            }
            await settled(page, `${terrain} turn ${TURN}`, () => page.evaluate(() => {
                const c = window.__pmdTestApi.camp3d.state().camera;
                return c ? [c.x.toFixed(2), c.z.toFixed(2)] : null;
            }), { maxPolls: 120 });
        }
        if (NEAR) {
            // `--near`: wheel towards the middle of the canvas until the distance stops shrinking (the clamp), and only that.
            await page.mouse.move(960, 540);
            let dist = (await counts(page)).dist;
            for (let i = 0; i < 40; i++) {
                await page.mouse.wheel(0, -240);
                await drawn(page, 2);
                const next = (await counts(page)).dist;
                if (!(next < dist - 1e-3)) break;
                dist = next;
            }
            await settled(page, `${terrain} near zoom`, async () => Number((await counts(page)).dist.toFixed(4)));
            for (const time of TIMES) await shoot(page, terrain, time, 'near', results, piece);
            return;
        }
        for (const time of TIMES) await shoot(page, terrain, time, 'start', results, piece);
        if (FAR) {
            // Wheel away from the middle of the canvas until the distance stops growing (the clamp).
            await page.mouse.move(960, 540);
            let dist = (await counts(page)).dist;
            for (let i = 0; i < 40; i++) {
                await page.mouse.wheel(0, 240);
                await drawn(page, 2);
                const next = (await counts(page)).dist;
                if (!(next > dist + 1e-3)) break;
                dist = next;
            }
            // The zoom eases in when motion is on: wait for it to stand.
            await settled(page, `${terrain} far zoom`, async () => Number((await counts(page)).dist.toFixed(4)));
            for (const time of TIMES) await shoot(page, terrain, time, 'far', results, piece);
        }
    } finally {
        await context.close();
    }
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const started = Date.now();
    const browser = await chromium.launch({ args: [...(GPU ? [] : SWIFTSHADER), '--disable-dev-shm-usage', '--mute-audio'] });
    log(`${BASE} (${GPU ? 'GPU' : 'SwiftShader'}), terrains ${TERRAINS.join(' ')}${STRUCTURE_NAME ? `, structure ${STRUCTURE_NAME}` : ''}, times ${TIMES.join(' ')}${LIT ? ', lit yard' : ''}${FAR ? ', with far shots' : ''}, ${STILL ? 'still (reduced motion)' : 'motion on, frozen film clock'}`);
    const countsFile = path.join(OUT, 'counts.json');
    const results = fs.existsSync(countsFile) ? JSON.parse(fs.readFileSync(countsFile, 'utf8')) : {};
    for (const terrain of TERRAINS) {
        for (const piece of PIECES.length ? PIECES : [null]) {
            await camp(browser, terrain, results, piece);
            fs.writeFileSync(countsFile, JSON.stringify(results, null, 2) + '\n');
        }
    }
    await browser.close();
    log(`done in ${Math.round((Date.now() - started) / 1000)}s`);
})().catch(error => { console.error(error); process.exit(1); });
