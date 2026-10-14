/**
 * The perspective audit's capture (owner 2026-10-13: "the driftwood table,
 * crate, and likely other furniture items, don't match the new perspective").
 * Boots a BUILT app, stands in the tier-2 house (one 12x8 room) and, for
 * every standing furniture row, places it alone in the room, opens the 3D
 * editor and screenshots it at the stage camera's two pitches: Stage (1.0
 * rad, the walk mode's only pitch and the editor's default) and Plan (0.6
 * rad), at centre and both yaw stops. Surface items stand on a `table`. Decals are not captured: a rug or
 * a wall piece is flat in both projections.
 *
 * Writes one crop per piece and pitch, then one contact sheet per 24
 * pieces (`sheet-NN.png`: the 2D sheet at native size, Stage, Plan), and
 * `capture.json` with what each placement did.
 *
 *   pnpm exec ng build --configuration e2e --output-path /tmp/pmd-e2e
 *   (cd /tmp/pmd-e2e/browser && python3 -m http.server 4374 --bind 127.0.0.1 &)
 *   node scripts/capture-home-3d-perspective.cjs http://127.0.0.1:4374 <outDir> [id,id,...]
 *
 * PMD_FURNITURE_STAGE=<objects dir> intercepts staged objects and the manifest
 * before publication; unstaged assets keep their live URLs.
 *
 * The e2e configuration because the production build has no
 * `__pmdTestApi`. Boots through `@singularity/pmd-capture`'s automation
 * (run `pnpm run build` in libs/pmd-capture once). Not a spec: the waits
 * are commands to let a texture land, nothing is asserted.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const auto = require(path.resolve(__dirname, '../../../libs/pmd-capture/dist/automation/index.js'));
const BASE = process.argv[2];
const OUT = process.argv[3];
const STAGED = process.env.PMD_FURNITURE_STAGE;
const ONLY = process.argv[4] ? new Set(process.argv[4].split(',')) : null;
const AUDIT = require(path.resolve(__dirname, '../docs/art/furniture-projection-audit.json'));
const CDN = 'https://assets.tahatime.com/objects/';
const ANCHOR = { x: 5, y: 3 };
const HOST = 'table';
const PER_SHEET = 24;

const standing = AUDIT.rows.filter(r => r.layer === 'object' || r.layer === 'surface');
/** Resumable: a piece whose two crops are already in OUT is not shot again. */
const shot = id => ['stage', 'plan', 'stage-left', 'stage-right', 'plan-left', 'plan-right'].every(tag => fs.existsSync(path.join(OUT, `${id}-${tag}.png`)));
const rows = standing.filter(r => (!ONLY || ONLY.has(r.id)) && !shot(r.id));

async function settle(page, ms) {
    const start = await page.evaluate(() => window.__pmdTestApi.home3d?.state().frames ?? 0);
    await page.waitForFunction(n => (window.__pmdTestApi.home3d?.state().frames ?? 0) > n + 3, start, { timeout: 30000 }).catch(() => undefined);
    await page.waitForTimeout(ms);
}

async function camera(page, name) {
    await page.click(`.camera-button[aria-label="${name}"]`);
}

/** The screen box of a footprint's cells, grown up for the art's height. */
async function clipFor(page, row) {
    const fp = row.footprint;
    const pts = await page.evaluate(({ a, fp }) => {
        const out = [];
        for (const [dx, dy] of [[-1, -1], [fp.w, -1], [-1, fp.h], [fp.w, fp.h]]) out.push(window.__pmdTestApi.home3d.cellToClient(a.x + dx, a.y + dy));
        return out;
    }, { a: ANCHOR, fp });
    if (pts.some(p => !p)) return null;
    const xs = pts.map(p => p.x);
    const ys = pts.map(p => p.y);
    const cell = Math.abs(pts[1].x - pts[0].x) / (fp.w + 1);
    const tall = Math.max(row.art.h / 16, fp.h) + 1.5;
    const x = Math.max(0, Math.min(...xs));
    const y = Math.max(0, Math.min(...ys) - tall * cell);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
    if (STAGED) await page.route('https://assets.tahatime.com/objects/**', async route => {
        const file = path.join(STAGED, new URL(route.request().url()).pathname.split('/').pop());
        if (fs.existsSync(file)) await route.fulfill({ path: file, contentType: file.endsWith('.png') ? 'image/png' : 'application/json' });
        else await route.continue();
    });
    // Reduced motion snaps the camera from stop to stop (doc 56 §4).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', e => console.log('pageerror', e.message));
    await auto.bootToHub(page);
    await page.evaluate(async ({ ids, host }) => {
        await window.__pmdTestApi.setHomeTier(2);
        for (const id of ids) await window.__pmdTestApi.addToBag(id, 1);
        await window.__pmdTestApi.addToBag(host, 1);
    }, { ids: rows.map(r => r.id), host: HOST });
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
    // The ledger is rewritten after every piece, so a run cut short keeps what it shot.
    const ledger = path.join(OUT, 'capture.json');
    const before = fs.existsSync(ledger) ? JSON.parse(fs.readFileSync(ledger, 'utf8')).results : [];
    const results = [];
    const writeLedger = () => {
        const merged = [...before.filter(r => !results.some(x => x.id === r.id)), ...results];
        fs.writeFileSync(ledger, JSON.stringify({ base: BASE, date: new Date().toISOString(), results: merged }, null, 1));
    };
    for (const row of rows) {
        const surface = row.layer === 'surface';
        const verdict = await page.evaluate(async ({ id, a, surface, host }) => {
            const e = window.__pmdTestApi.homeEditor;
            e.room(0);
            if (surface) {
                e.select(host); e.cursor(a.x, a.y);
                if (!(await e.place())) return `host refused: ${e.state().announcement}`;
            }
            e.select(id); e.cursor(a.x, a.y);
            const placed = await e.place();
            // The cursor off the piece, so its outline and name chip are not drawn over it.
            e.cursor(0, 7);
            return placed ? 'placed' : `refused: ${e.state().announcement}`;
        }, { id: row.id, a: ANCHOR, surface, host: HOST });
        const result = { id: row.id, kind3d: row.kind3d, verdict, shots: [] };
        if (verdict === 'placed') {
            for (const [tag, button] of [['stage', 'Stage view'], ['plan', 'Plan view']]) {
                await camera(page, button);
                await settle(page, 350);
                const clip = await clipFor(page, surface ? { ...row, footprint: { w: 2, h: 2 }, art: { w: 32, h: 48 } } : row);
                const file = `${row.id}-${tag}.png`;
                if (clip) await page.screenshot({ path: path.join(OUT, file), clip });
                result.shots.push(clip ? file : null);
                for (const [side, look, reset] of [['left', 'Look left', 'Look right'], ['right', 'Look right', 'Look left']]) {
                    await camera(page, look);
                    await settle(page, 350);
                    const yawClip = await clipFor(page, surface ? { ...row, footprint: { w: 2, h: 2 }, art: { w: 32, h: 48 } } : row);
                    const yawFile = `${row.id}-${tag}-${side}.png`;
                    if (yawClip) await page.screenshot({ path: path.join(OUT, yawFile), clip: yawClip });
                    result.shots.push(yawClip ? yawFile : null);
                    await camera(page, reset);
                    await settle(page, 150);
                }
            }
            await camera(page, 'Stage view');
        }
        // Clear the room for the next piece: lift everything back to storage.
        await page.evaluate(async () => {
            const e = window.__pmdTestApi.homeEditor;
            for (let guard = 0; guard < 4; guard++) {
                const placed = e.state().placed;
                if (!placed.length) break;
                for (const p of [...placed].reverse()) {
                    e.cursor(p.x, p.y);
                    if (await e.lift()) await e.putAway();
                }
            }
        });
        console.log(row.id, result.verdict);
        results.push(result);
        writeLedger();
    }

    // Contact sheets: id | 2D sheet (CDN, native x2) | Stage | Plan.
    const sheetPage = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    // Every piece shot so far, in the audit's order, so the sheets do not depend on the runs.
    const captured = standing.filter(r => shot(r.id)).map(r => ({ id: r.id, kind3d: r.kind3d, shots: [`${r.id}-stage.png`, `${r.id}-plan.png`] }));
    for (let s = 0; s * PER_SHEET < captured.length; s++) {
        const chunk = captured.slice(s * PER_SHEET, (s + 1) * PER_SHEET).map(r => {
            const row = standing.find(x => x.id === r.id);
            const b64 = f => (f ? 'data:image/png;base64,' + fs.readFileSync(path.join(OUT, f)).toString('base64') : '');
            return { id: r.id, kind: r.kind3d, art: `${row.art.w}x${row.art.h} on ${row.footprint.w}x${row.footprint.h}`, sheet: STAGED && fs.existsSync(path.join(STAGED, row.sheet + '.png')) ? 'data:image/png;base64,' + fs.readFileSync(path.join(STAGED, row.sheet + '.png')).toString('base64') : CDN + row.sheet + '.png', stage: b64(r.shots[0]), plan: b64(r.shots[1]) };
        });
        const html = `<html><body style="margin:0;background:#1b1b24;color:#eee;font:13px sans-serif">
<div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;padding:6px">${chunk.map(c => `
<div style="background:#2a2a36;padding:4px;display:flex;gap:4px;align-items:flex-end">
 <div style="width:130px"><b>${c.id}</b><br>${c.kind}<br>${c.art}<br><img src="${c.sheet}" style="image-rendering:pixelated;width:auto;max-width:120px;zoom:2"></div>
 <div><div>Stage</div><img src="${c.stage}" style="height:220px"></div>
 <div><div>Plan</div><img src="${c.plan}" style="height:220px"></div>
</div>`).join('')}</div></body></html>`;
        await sheetPage.setContent(html, { waitUntil: 'networkidle' });
        await sheetPage.screenshot({ path: path.join(OUT, `sheet-${String(s + 1).padStart(2, '0')}.png`), fullPage: true });
    }
    await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
