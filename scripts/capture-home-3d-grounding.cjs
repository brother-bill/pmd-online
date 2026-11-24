/**
 * The grounding capture (owner 2026-11-23, on the title film's 3D home room:
 * "some plants / pot floats in the air it seems"). Boots a BUILT app,
 * stands in the tier-2 house and, in the 3D editor:
 *
 *  1. furnishes the room with the title capture's `home` beat
 *     (`scripts/title-capture/edit.json`, `shots.home.pieces`) and shoots it;
 *  2. places every plant and pot row on the floor, and every surface row on
 *     a `table`, a room at a time, and shoots each room.
 *
 * After each room it reads `__pmdTestApi.home3d.modelSupports()`: every
 * standing model's lowest point against what it rests on (the floor, or its
 * host's top), and writes them to `grounding.json` with the gap of each.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-home-3d-grounding.cjs http://127.0.0.1:4201 <outDir>
 *
 * The e2e configuration because the production build has no
 * `__pmdTestApi`. Boots through `@singularity/pmd-capture`'s automation
 * (run `pnpm exec turbo run build --filter=@singularity/pmd-capture` once).
 * Not a spec: the waits are commands to let a model land, nothing is asserted.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const auto = require('@singularity/pmd-capture/automation');
const BASE = process.argv[2];
const OUT = process.argv[3];
const EDIT = require(path.resolve(__dirname, 'title-capture/edit.json'));
const AUDIT = require(path.resolve(__dirname, '../docs/art/furniture-projection-audit.json'));
const HOST = 'table';

/** The plant and pot rows: what the owner saw float. */
const PLANTISH = /plant|pot|fern|succulent|cactus|bonsai|shroom|sunflower|pine|hedge|vase|planter/;
const plants = AUDIT.rows.filter(r => r.layer === 'object' && PLANTISH.test(r.id));
const surfaces = AUDIT.rows.filter(r => r.layer === 'surface');

async function settle(page, ms) {
    const start = await page.evaluate(() => window.__pmdTestApi.home3d?.state().frames ?? 0);
    await page.waitForFunction(n => (window.__pmdTestApi.home3d?.state().frames ?? 0) > n + 3, start, { timeout: 30000 }).catch(() => undefined);
    await page.waitForTimeout(ms);
}

async function clearRoom(page) {
    await page.evaluate(async () => {
        const e = window.__pmdTestApi.homeEditor;
        for (let guard = 0; guard < 6; guard++) {
            const placed = e.state().placed;
            if (!placed.length) break;
            for (const p of [...placed].reverse()) {
                e.cursor(p.x, p.y);
                if (await e.lift()) await e.putAway();
            }
        }
    });
}

async function place(page, pieces) {
    return page.evaluate(async list => {
        const e = window.__pmdTestApi.homeEditor;
        e.room(0);
        const out = [];
        for (const p of list) {
            e.select(p.id);
            e.cursor(p.x, p.y);
            out.push({ ...p, placed: await e.place() });
        }
        e.cursor(0, 7);
        return out;
    }, pieces);
}

async function supports(page) {
    const placed = await page.evaluate(() => window.__pmdTestApi.homeEditor.state().placed);
    const rows = await page.evaluate(() => window.__pmdTestApi.home3d.modelSupports());
    return rows.map(r => ({ ...r, furnitureId: placed.find(p => p.instanceId === r.instanceId)?.furnitureId ?? null, gap: Math.round((r.base - r.support) * 1000) / 1000 }));
}

async function shoot(page, name, pieces, ledger) {
    await clearRoom(page);
    const placed = await place(page, pieces);
    // Long enough for every model in the room to land and be seated.
    await settle(page, 4000);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    const measured = await supports(page);
    ledger.push({ name, placed: placed.filter(p => !p.placed).map(p => `${p.id} refused`), supports: measured });
    const floating = measured.filter(m => Math.abs(m.gap) > 0.01);
    console.log(name, `${measured.length} models,`, floating.length ? `off their support: ${floating.map(f => `${f.furnitureId} ${f.gap}`).join(', ')}` : 'all on their support');
}

/** Lay `ids` out on a 12x8 room's floor, `step` cells apart, a room at a time. */
function grid(ids, step, withHost) {
    const rooms = [];
    let room = [];
    let x = 1;
    let y = 1;
    for (const id of ids) {
        if (withHost) room.push({ id: HOST, x, y }, { id, x, y });
        else room.push({ id, x, y });
        x += step;
        if (x > 10) { x = 1; y += 3; }
        if (y > 6) { rooms.push(room); room = []; x = 1; y = 1; }
    }
    if (room.length) rooms.push(room);
    return rooms;
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1600, height: 900 } });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', e => console.log('pageerror', e.message));
    await auto.bootToHub(page);
    const ids = [...new Set([...EDIT.shots.home.pieces.map(p => p.id), ...plants.map(r => r.id), ...surfaces.map(r => r.id)])];
    await page.evaluate(async ({ ids, host }) => {
        await window.__pmdTestApi.setHomeTier(2);
        for (const id of ids) await window.__pmdTestApi.addToBag(id, 2);
        await window.__pmdTestApi.addToBag(host, 30);
    }, { ids, host: HOST });
    await auto.enterPlot(page);
    for (let i = 0; i < 60; i++) {
        if (await page.evaluate(() => window.__pmdTestApi.openPlotHouse())) break;
        await page.waitForTimeout(1000);
    }
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 60000 });
    await page.evaluate(() => window.__pmdTestApi.homeRendererPreference.clear());
    await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
    await page.waitForFunction(() => window.__pmdTestApi.home3dOverlay.isOpen(), undefined, { timeout: 30000 });
    await settle(page, 1500);

    const ledger = [];
    await shoot(page, 'title-home', EDIT.shots.home.pieces, ledger);
    for (const [i, room] of grid(plants.map(r => r.id), 2, false).entries()) await shoot(page, `plants-${i + 1}`, room, ledger);
    for (const [i, room] of grid(surfaces.map(r => r.id), 2, true).entries()) await shoot(page, `surfaces-${i + 1}`, room, ledger);
    fs.writeFileSync(path.join(OUT, 'grounding.json'), JSON.stringify({ base: BASE, date: new Date().toISOString(), rooms: ledger }, null, 1));
    await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
