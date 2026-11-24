/**
 * The furniture material audit's capture (#4820, part 1; owner 2026-11-23:
 * "woods, metals and fabrics do not match across furniture in 3D"). Boots a
 * BUILT app (the e2e configuration, whose `debugHooks` open
 * `__pmdTestApi.materialAudit`) and, for every furniture id with a shipped
 * model, shows its desktop tier on the model viewer's stage set NEUTRAL: a
 * plain grey backdrop, a fixed even light, a fixed 3/4 angle and a front
 * angle, plus an unlit albedo pass (each mesh's map, base color and vertex
 * colors) drawn over black and over white. The page clusters the albedo
 * pixels both passes agree on (k-means in CIELAB) and classifies each
 * cluster wood / fabric / metal / stone / other
 * (`features/dev-tools/lib/material-audit/`).
 *
 * Writes, into <outDir> (default `docs/art/furniture-material-audit-2026-11`):
 *   family-NN-<family>.jpg  each model of the family at both angles, with
 *                           chips of its wood, fabric, metal and stone colors
 *   class-<class>.jpg       every chip of one class side by side, by family
 *   audit.json              one row per model (family, clusters, override)
 * and every shot into the shots directory (PMD_MATERIAL_AUDIT_SHOTS, default
 * `/tmp/pmd-material-audit-shots`), which is not committed.
 *
 *   pnpm run e2e:build
 *   node scripts/e2e-serve.mjs &              # http://127.0.0.1:4201
 *   node scripts/capture-furniture-material-audit.cjs http://127.0.0.1:4201 [outDir] [id,id,...]
 *
 * Resumable: an id whose shots and row are already in the shots directory
 * is not shot again (delete the directory to start over), and a row's
 * `override` in the `audit.json` being replaced is carried into the new one.
 * `SHEETS_ONLY=1` redraws the sheets and the JSON from the shots directory
 * without booting. Boots through `@singularity/pmd-capture`'s automation
 * (run `pnpm run build` in libs/pmd-capture once). Not a spec: nothing is
 * asserted.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);

const BASE = process.argv[2];
const OUT = path.resolve(process.argv[3] || path.join(__dirname, '../docs/art/furniture-material-audit-2026-11'));
const ONLY = process.argv[4] ? new Set(process.argv[4].split(',')) : null;
const SHOTS = path.resolve(process.env.PMD_MATERIAL_AUDIT_SHOTS || path.join(os.tmpdir(), 'pmd-material-audit-shots'));
const SHEETS_ONLY = process.env.SHEETS_ONLY === '1';
/** The classes a model's card shows chips for, and the classes a cross-family sheet is drawn for. */
const CARD_CLASSES = ['wood', 'fabric', 'metal', 'stone'];
const SHEET_CLASSES = ['wood', 'metal', 'fabric', 'stone'];

const ledgerPath = path.join(SHOTS, 'rows.json');
const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback);
const shotFile = (id, kind) => path.join(SHOTS, `${id}-${kind}.png`);
const KINDS = ['34', 'front', 'albedo'];

function git(command) {
    try {
        return execSync(`git ${command}`, { cwd: __dirname, encoding: 'utf8' }).trim();
    } catch {
        return null;
    }
}

async function capture(ledger) {
    if (!BASE) throw new Error('usage: capture-furniture-material-audit.cjs <baseUrl> [outDir] [id,id,...]');
    const auto = require(path.resolve(__dirname, '../../../libs/pmd-capture/dist/automation/index.js'));
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1280, height: 720 } });
    page.on('pageerror', error => console.log('pageerror', error.message));
    // The audit needs the CDN and nothing of api-time: answer every API call at once.
    await page.route('**/api/**', route => route.fulfill({ status: 503, body: '' }));
    await auto.openApp(page);
    const plan = await page.evaluate(() => window.__pmdTestApi.materialAudit.plan());
    if (!plan) throw new Error('__pmdTestApi.materialAudit is closed: serve the e2e build (debugHooks) or the dev server');
    ledger.plan = plan;
    if (!(await page.evaluate(() => window.__pmdTestApi.materialAudit.open()))) throw new Error('materialAudit.open() refused');
    const todo = plan.targets.filter(t => (!ONLY || ONLY.has(t.id)) && !(ledger.rows[t.id]?.ok && KINDS.every(k => fs.existsSync(shotFile(t.id, k)))));
    console.log(`${plan.targets.length} targets, ${todo.length} to shoot into ${SHOTS}`);
    let n = 0;
    for (const target of todo) {
        n += 1;
        const started = Date.now();
        const result = await page.evaluate(id => window.__pmdTestApi.materialAudit.capture(id), target.id);
        if (result.ok) {
            const write = (kind, url) => fs.writeFileSync(shotFile(target.id, kind), Buffer.from(url.split(',')[1], 'base64'));
            write('34', result.images.threeQuarter);
            write('front', result.images.front);
            write('albedo', result.images.albedo);
            ledger.rows[target.id] = { ok: true, row: result.row };
        } else {
            ledger.rows[target.id] = { ok: false, reason: result.reason };
        }
        // Rewritten after every model, so a run cut short keeps what it shot.
        fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 1));
        const clusters = result.ok ? result.row.clusters.map(c => `${c.hex}:${c.class}`).join(' ') : result.reason;
        console.log(`[${n}/${todo.length}] ${target.id} ${Date.now() - started}ms ${clusters}`);
    }
    await page.evaluate(() => window.__pmdTestApi.materialAudit.close());
    await browser.close();
}

// ─── the sheets ───

const esc = text => String(text).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const dataUrl = file => (fs.existsSync(file) ? `data:image/png;base64,${fs.readFileSync(file).toString('base64')}` : '');
const pct = share => `${Math.round(share * 100)}%`;

/** A row's class for a cluster, as a reader left it (`effectiveClass` in audit-row.ts). */
function classOf(row, cluster) {
    return row.override?.classes?.[cluster.hex] ?? cluster.class;
}

const STYLE = `
body { margin: 0; background: #1d1f24; color: #e9e9ee; font: 13px/1.35 system-ui, sans-serif; }
header { padding: 14px 18px 6px; }
h1 { font-size: 20px; margin: 0 0 4px; }
.sub { color: #a9adb8; }
.grid { display: grid; grid-template-columns: repeat(4, 392px); gap: 10px; padding: 10px 18px 18px; }
.card { background: #2a2d34; border-radius: 6px; padding: 8px; }
.name { font-weight: 600; margin-bottom: 4px; }
.shots { display: flex; gap: 4px; }
.shots img { width: 186px; height: 186px; border-radius: 3px; display: block; }
.cap { display: flex; gap: 4px; color: #8f94a0; font-size: 11px; }
.cap span { width: 186px; }
.line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 4px; }
.cls { width: 46px; color: #a9adb8; font-size: 11px; text-transform: uppercase; }
.chip { display: inline-flex; align-items: center; gap: 4px; background: #1d1f24; border-radius: 3px; padding: 2px 5px 2px 2px; font: 11px ui-monospace, monospace; }
.chip i { width: 18px; height: 18px; border-radius: 2px; display: inline-block; border: 1px solid #0006; }
.none { color: #5c606b; }
.fail { color: #ff9a8a; }
.family { padding: 8px 18px; border-top: 1px solid #353841; }
.family h2 { font-size: 14px; margin: 0 0 6px; }
.family h2 small { color: #a9adb8; font-weight: 400; margin-left: 8px; }
.swatches { display: flex; flex-wrap: wrap; gap: 6px; }
.sw { width: 92px; font: 10px ui-monospace, monospace; color: #c9ccd4; }
.sw i { display: block; width: 92px; height: 44px; border-radius: 3px; border: 1px solid #0006; margin-bottom: 2px; }
.strip { display: flex; height: 54px; margin: 6px 18px 4px; border-radius: 4px; overflow: hidden; }
.strip i { flex: 1; }
`;

function chips(list) {
    return list.length
        ? list.map(c => `<span class="chip"><i style="background:${c.hex}"></i>${c.hex} ${pct(c.share)}</span>`).join('')
        : '<span class="none">none</span>';
}

function familySheet(family, targets, ledger, config) {
    const angle = a => `${a.azimuthDeg}° round, ${a.elevationDeg}° up`;
    const cards = targets.map(t => {
        const entry = ledger.rows[t.id];
        if (!entry?.ok) return `<div class="card"><div class="name">${esc(t.id)}</div><div class="fail">not shot: ${esc(entry?.reason ?? 'not run')}</div></div>`;
        const row = entry.row;
        const lines = CARD_CLASSES.map(cls => `<div class="line"><span class="cls">${cls}</span>${chips(row.clusters.filter(c => classOf(row, c) === cls))}</div>`).join('');
        return `<div class="card"><div class="name">${esc(t.id)}</div>
<div class="shots"><img src="${dataUrl(shotFile(t.id, '34'))}"><img src="${dataUrl(shotFile(t.id, 'front'))}"></div>
<div class="cap"><span>3/4</span><span>front</span></div>${lines}</div>`;
    }).join('');
    return `<html><head><style>${STYLE}</style></head><body><header>
<h1>Family: ${esc(family)} <span class="sub">${targets.length} model${targets.length === 1 ? '' : 's'}</span></h1>
<div class="sub">${esc(config.tier)} tier on the neutral stage. 3/4: ${angle(config.angles.threeQuarter)}; front: ${angle(config.angles.front)}.
Chips: the albedo's k-means clusters in CIELAB (share of the model, clusters under ${pct(config.sampling.minShare)} dropped), sorted by class.</div>
</header><div class="grid">${cards}</div></body></html>`;
}

/** The largest pairwise CIE76 distance among `labs`. */
function spread(labs) {
    let most = 0;
    for (let i = 0; i < labs.length; i++) {
        for (let j = i + 1; j < labs.length; j++) {
            most = Math.max(most, Math.hypot(labs[i].L - labs[j].L, labs[i].a - labs[j].a, labs[i].b - labs[j].b));
        }
    }
    return most;
}

function classSheet(cls, families, targets, ledger) {
    const all = [];
    const sections = families.map(family => {
        const chipsHere = targets
            .filter(t => t.family === family && ledger.rows[t.id]?.ok)
            .flatMap(t => {
                const row = ledger.rows[t.id].row;
                return row.clusters.filter(c => classOf(row, c) === cls).map(c => ({ ...c, id: t.id }));
            })
            .sort((p, q) => p.lab.L - q.lab.L);
        all.push(...chipsHere);
        if (!chipsHere.length) return '';
        const ls = chipsHere.map(c => c.lab.L);
        const body = chipsHere.map(c => `<div class="sw"><i style="background:${c.hex}"></i>${c.hex} ${pct(c.share)}<br>${esc(c.id)}</div>`).join('');
        return `<div class="family"><h2>${esc(family)}<small>${chipsHere.length} chip${chipsHere.length === 1 ? '' : 's'}, L* ${Math.min(...ls).toFixed(0)} to ${Math.max(...ls).toFixed(0)}, widest pair ΔE ${spread(chipsHere.map(c => c.lab)).toFixed(0)}</small></h2><div class="swatches">${body}</div></div>`;
    }).join('');
    const strip = [...all].sort((p, q) => p.lab.L - q.lab.L).map(c => `<i style="background:${c.hex}"></i>`).join('');
    return `<html><head><style>${STYLE} body { width: 1660px; }</style></head><body><header>
<h1>Every ${cls} chip, by family <span class="sub">${all.length} chips</span></h1>
<div class="sub">The strip is every chip of the class, darkest to lightest. Below, each family's chips darkest first, with the hex, the share of its model and the model's id. ΔE is CIE76.</div>
</header><div class="strip">${strip}</div>${sections}</body></html>`;
}

async function drawSheets(ledger) {
    const plan = ledger.plan;
    if (!plan) throw new Error(`no plan in ${ledgerPath}: run a capture first`);
    fs.mkdirSync(OUT, { recursive: true });
    for (const file of fs.readdirSync(OUT)) if (/^(family|class)-.*\.jpg$/.test(file)) fs.rmSync(path.join(OUT, file));
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1660, height: 900 } });
    const shoot = async (html, file) => {
        await page.setContent(html, { waitUntil: 'load' });
        await page.screenshot({ path: path.join(OUT, file), fullPage: true, type: 'jpeg', quality: 84 });
        console.log('sheet', file);
    };
    const families = plan.families.filter(family => plan.targets.some(t => t.family === family));
    for (const [i, family] of families.entries()) {
        await shoot(familySheet(family, plan.targets.filter(t => t.family === family), ledger, plan.config), `family-${String(i + 1).padStart(2, '0')}-${family}.jpg`);
    }
    for (const cls of SHEET_CLASSES) await shoot(classSheet(cls, families, plan.targets, ledger), `class-${cls}.jpg`);
    await browser.close();
}

function writeAudit(ledger) {
    const plan = ledger.plan;
    const previous = readJson(path.join(OUT, 'audit.json'), { rows: [] });
    const overrides = new Map(previous.rows.filter(row => row.override).map(row => [row.id, row.override]));
    const rows = plan.targets.filter(t => ledger.rows[t.id]?.ok).map(t => {
        const row = ledger.rows[t.id].row;
        return { ...row, override: overrides.get(row.id) ?? row.override ?? null };
    });
    const failed = plan.targets.filter(t => !ledger.rows[t.id]?.ok).map(t => ({ id: t.id, reason: ledger.rows[t.id]?.reason ?? 'not run' }));
    const audit = {
        ticket: '#4820 part 1',
        captured: ledger.captured,
        source: ledger.source,
        config: plan.config,
        families: plan.families,
        counts: { targets: plan.targets.length, rows: rows.length, failed: failed.length },
        failed,
        rows,
    };
    fs.writeFileSync(path.join(OUT, 'audit.json'), `${JSON.stringify(audit, null, 2)}\n`);
    console.log(`audit.json: ${rows.length} rows, ${failed.length} failed`);
}

(async () => {
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.mkdirSync(OUT, { recursive: true });
    const ledger = readJson(ledgerPath, { rows: {} });
    if (!SHEETS_ONLY) {
        ledger.captured = new Date().toISOString();
        ledger.source = { commit: git('rev-parse HEAD'), dirty: (git('status --porcelain -- src') ?? '') !== '', base: BASE };
        await capture(ledger);
        fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 1));
    }
    writeAudit(ledger);
    await drawSheets(ledger);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
