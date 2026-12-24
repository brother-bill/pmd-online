'use strict';
/**
 * Giratina's inverted arena as it is, and three clearer versions of it, for
 * the owner to choose from (player feedback 2026-12-24, "so bad for
 * visibility"). A capture, not a spec: it asserts nothing. The versions are
 * mock-ups, painted over the live arena from here; the game's own code draws
 * only `now`.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &     # on 4201
 *   node scripts/capture-inverted-arena.cjs http://localhost:4201 <out folder>
 *
 * Boots a desktop (1600x900) and an upright phone (390x844 at 3x, in a
 * browser of its own: a context's deviceScaleFactor does not reach the
 * canvas), each with a full team of three, reads the intro of a second
 * visit, puts Giratina beside the team, and shoots every version at rest,
 * with the Face hold's grid, by the west wall where the door hangs, and with
 * the view turned 90 and 180 degrees. One file a shot:
 * `<device>-<version>[-grid|-wall|-t1|-t2].png`. About a minute in all.
 *
 * It needs the capture library built once:
 * `pnpm --filter @singularity/pmd-capture run build`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const { chromium } = require('playwright');
const { bootToHub, enterDungeon } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || recordsDir('review', 'inverted-arena');
/** `act3.giratina` spent: a second visit's intro is two lines, not fifteen. */
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat', 'square.chat-intro', 'act3.giratina'];

/**
 * The versions. `floor` and `wall` recolor the tiles, and `props` the
 * hanging things (the wall's colors without it): each channel becomes `rgb * (off + k * value)`, `sat` of
 * its color kept; `k: -1, off: 1` is the full negative the arena has today.
 * `edge` is the line round the room, `grid` the Face hold's lines, and
 * `upright` stands every body up on the screen under a turned view.
 */
const LOOKS = {
    now: null,
    a: { floor: { k: -1, off: 1 }, wall: { k: -1, off: 1 }, upright: true },
    b: {
        floor: { k: -0.4, off: 0.78, sat: 0.6, rgb: [0.94, 0.95, 1.06] },
        wall: { k: -0.35, off: 0.36, sat: 0.7 },
        edge: [2, 0xffffff], props: { k: -0.55, off: 0.62, sat: 0.7 }, grid: [0x20204a, 0.45], upright: true,
    },
    c: {
        floor: { k: 0.45, off: 0.33, sat: 0.35, rgb: [0.92, 0.8, 1.3] },
        wall: { k: -0.3, off: 0.3, sat: 0.8 },
        edge: [2, 0xf4e9b0], props: { k: -0.55, off: 0.62, sat: 0.7 }, grid: [0xffffff, 0.35], upright: true,
    },
};
const SHOTS = Object.entries(LOOKS).flatMap(([name, look]) => [
    { name, look },
    { name: `${name}-grid`, look, grid: true },
    { name: `${name}-wall`, look, wall: true },
    { name: `${name}-t1`, look, turns: 1 },
    { name: `${name}-t2`, look, turns: 2 },
]);

/** The Phaser game is on no global: note every object that sets `isBooted`, as its constructor does. */
function trapGame() {
    Object.defineProperty(Object.prototype, 'isBooted', {
        configurable: true,
        set(value) {
            Object.defineProperty(this, 'isBooted', { value, writable: true, configurable: true, enumerable: true });
            (window.__booted ??= []).push(this);
        },
        get() { return undefined; },
    });
}
function stage() {
    const g = window.__game = window.__booted.find(b => b.scene?.getScene && b.textures);
    const sc = window.__sc = g.scene.getScene('DungeonScene');
    window.__arena = sc.bossFloorController.invertedArena;
    const at = sc.player.currentGridPosition;
    window.__pmdTestApi.stageEnemy('boss-0', at.x + 2, at.y - 1);
}
/** Everyone at rest on their tiles, facing the fight; `upright` stands each body up on the screen under a turned view. */
function pose({ turns, upright, wall }) {
    const sc = window.__sc, player = sc.player, boss = sc.turnEngine.getAllEnemies()[0];
    const ROSE = ['up', 'up-right', 'right', 'down-right', 'down', 'down-left', 'left', 'up-left'];
    const bodies = [[player, 'right'], [boss, 'left'], ...sc.turnEngine.getAllAllies().map(ally => [ally, 'up-right'])];
    for (const [body, facing] of bodies) {
        const seen = upright ? ROSE[(ROSE.indexOf(facing) + turns * 2) % 8] : facing;
        if (body.__seen !== seen) { body.animationDriver.setIdle(seen); body.__seen = seen; }
    }
    // Five tiles west for the wall shot: the picture moves, the board does not.
    const shift = wall ? -5 * 24 : 0;
    const tiles = bodies.map(([body]) => body.currentGridPosition ?? body.position);
    bodies.forEach(([body], i) => {
        const x = tiles[i].x * 24 + 12 + shift, y = tiles[i].y * 24 + 12;
        const shadow = (body.__shadow ??= sc.children.list.find(c => c.texture?.key === 'pokemon-shadows'
            && c.x === body.sprite.x && c.y === body.sprite.y));
        for (const part of [body.sprite, shadow]) part?.setPosition(x, y).setRotation(upright ? -turns * Math.PI / 2 : 0);
    });
}
/** The grid the leader's Face hold draws; a look may give its lines another color (`grid: [color, alpha]`). */
function setGrid({ on, line }) {
    const p = window.__sc.player;
    if (!on) { p.rotationGrid?.clear(); p.rotationHighlight?.clear(); return; }
    p.currentDirection = 'right';
    p.drawRotationGrid(); p.drawRotationHighlight();
    if (!line) return;
    const g = p.rotationGrid.clear().lineStyle(1, line[0], line[1]);
    for (let x = 4; x <= 17; x++) g.lineBetween(x * 24, 72, x * 24, 336);
    for (let y = 3; y <= 14; y++) g.lineBetween(96, y * 24, 408, y * 24);
}
function setTurn(turns) {
    const arena = window.__arena;
    arena.earned = turns; arena.targetTurns = () => turns; arena.angle = turns * Math.PI / 2;
}
function applyLook(look) {
    const sc = window.__sc, arena = window.__arena, textures = sc.textures;
    const live = arena.colorMatrix.colorMatrix;
    // The camera's own inversion, as shipped, only for the arena as it is.
    arena.applyInversion = () => { live.alpha = look ? 0 : 1; };
    arena.applyInversion();
    /** A recolored copy of a texture, frames and all: every channel is off + k * (its own value, desaturated by sat) * rgb. */
    const toned = (key, tone) => {
        if (!tone) return key;
        const { k, off, sat = 1, rgb = [1, 1, 1] } = tone;
        const id = `${key}|${JSON.stringify([k, off, sat, rgb])}`;
        if (textures.exists(id)) return id;
        const from = textures.get(key), image = from.getSourceImage();
        const canvas = document.createElement('canvas');
        canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0);
        const px = ctx.getImageData(0, 0, canvas.width, canvas.height), d = px.data;
        for (let i = 0; i < d.length; i += 4) {
            const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            for (let c = 0; c < 3; c++) d[i + c] = rgb[c] * (off * 255 + k * (l + (d[i + c] - l) * sat));
        }
        ctx.putImageData(px, 0, 0);
        const to = textures.addCanvas(id, canvas);
        for (const name of from.getFrameNames()) {
            const f = from.frames[name];
            const made = to.add(name, 0, f.cutX, f.cutY, f.cutWidth, f.cutHeight);
            if (f.trimmed) made.setTrim(f.realWidth, f.realHeight, f.x, f.y, f.width, f.height);
        }
        return id;
    };
    const paint = (object, tone) => {
        const frame = object.frame.name;
        object.__key ??= object.texture.key;
        object.setTexture(toned(object.__key, tone), frame);
    };
    for (const [key, tile] of sc.dungeonRenderer.tiles) {
        const [x, y] = key.split(',').map(Number);
        const tone = x >= 4 && x <= 16 && y >= 3 && y <= 13 ? look?.floor : look?.wall;
        paint(tile.base, tone);
    }
    for (const prop of arena.props) { paint(prop.image, look?.props ?? look?.wall); }
    const e = (window.__edge ??= sc.add.graphics().setDepth(1.5)).clear();
    if (look?.edge) e.lineStyle(look.edge[0], look.edge[1], 1).strokeRect(4 * 24 - 1, 3 * 24 - 1, 13 * 24 + 2, 11 * 24 + 2);
    // The floor's own average color, for the contrast figures.
    const some = [...sc.dungeonRenderer.tiles].find(([key]) => key === '10,8')[1].base, f = some.frame;
    const probe = document.createElement('canvas').getContext('2d');
    probe.canvas.width = f.cutWidth; probe.canvas.height = f.cutHeight;
    probe.drawImage(f.source.image, f.cutX, f.cutY, f.cutWidth, f.cutHeight, 0, 0, f.cutWidth, f.cutHeight);
    const d = probe.getImageData(0, 0, f.cutWidth, f.cutHeight).data, sum = [0, 0, 0];
    for (let i = 0; i < d.length; i++) if (i % 4 < 3) sum[i % 4] += d[i];
    return sum.map(v => Math.round(v / (d.length / 4)));
}
async function settle(page, frames = 12) {
    for (let i = 0; i < frames; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}
async function shoot(page, name) {
    for (const shot of SHOTS) {
        const turns = shot.turns ?? 0;
        const floor = await page.evaluate(applyLook, shot.look);
        await page.evaluate(setTurn, turns);
        await page.evaluate(pose, { turns, upright: !!shot.look?.upright, wall: !!shot.wall });
        await page.evaluate(setGrid, { on: !!shot.grid, line: shot.look?.grid });
        await page.evaluate(() => { const { x, y } = window.__sc.player.sprite; window.__sc.cameras.main.centerOn(x, y); });
        await settle(page, 3);
        // The phone's game is the strip at the top of the screen.
        const clip = name === 'phone' ? { clip: { x: 0, y: 0, width: 390, height: 180 } } : {};
        await page.screenshot({ path: path.join(OUT, `${name}-${shot.name}.png`), ...clip });
        console.log(name, shot.name, 'floor', floor.join(','));
    }
}
async function run(browser, name, viewport, extra) {
    const t0 = Date.now(); const log = (...a) => console.log(`[${name} ${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
    const context = await browser.newContext({ baseURL: BASE, viewport, ...extra });
    const page = await context.newPage();
    page.on('pageerror', e => log('pageerror', e.message));
    await page.addInitScript(trapGame);
    await bootToHub(page, { beats: BEATS });
    log('hub');
    log(await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            await api.recruitPartner('Pikachu');
            await api.addToRoster('Dragonite', 50, false);
            await api.resetLevels(60);
        });
        return (await api.getRoster()).map(r => `${r.species}:${r.partySlot}:${r.level}`).join(' ');
    }));
    await enterDungeon(page, 'world-abyss', { seed: 3217 });
    log('floor');
    await page.evaluate(() => window.__pmdTestApi.jumpToFloor(99));
    await page.waitForFunction(() => window.__pmdTestApi.bossEncounter()?.dungeonId === 'world-abyss', null, { timeout: 60000 });
    // One press every 150ms until the fight is on and the leader's.
    for (let i = 0; i < 240; i++) {
        const on = await page.evaluate(() => {
            const api = window.__pmdTestApi, input = api.walkerInput(), s = api.dungeonState();
            return !!input && !input.cutsceneActive && !input.uiOpen && s.phase === 'player' && !document.querySelector('app-story-text-dialog');
        });
        if (on) break;
        // Touch presses the button: a key would put the phone's touch deck away.
        if (extra.hasTouch) await page.evaluate(() => document.querySelector('app-story-text-dialog button')?.click());
        else if (await page.locator('app-story-text-dialog').isVisible()) await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
    }
    log('fight');
    await page.waitForTimeout(1500);
    await page.evaluate(stage);
    return page;
}
const DEVICES = {
    desktop: { viewport: { width: 1600, height: 900 }, args: [], extra: {} },
    phone: { viewport: { width: 390, height: 844 }, args: ['--force-device-scale-factor=3'], extra: { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
};
(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    await Promise.all(Object.entries(DEVICES).map(async ([name, { viewport, args, extra }]) => {
        const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage', ...args] });
        try {
            await shoot(await run(browser, name, viewport, extra), name);
        } catch (error) {
            console.error(`[${name}] failed:`, error.message);
            process.exitCode = 1;
        } finally {
            await browser.close();
        }
    }));
})();
