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
 * without booting.
 *
 * Color grades (#4820 part 2): every model is shot with its grade
 * (`FURNITURE_MATERIAL_GRADES`), as a player sees it.
 * `PMD_MATERIAL_AUDIT_GRADES=off` shoots the files as they are, which is how
 * part 1's sheets were made. `PMD_MATERIAL_AUDIT_BEFORE=<shots dir>` (a run
 * with grades off) also draws, for every graded model, its before and after
 * side by side (`before-after-NN-<family>.jpg`), and judges each remap
 * (`remap-results.json`, `not-fixed.md`):
 *   landed  the share of the model within ΔE 10 of the target grew by at
 *           least half the share the remap moves;
 *   gone    no cluster within ΔE 6 of the source is left at half its share
 *           or more. Asked only of a remap with no shades: a shade moves by
 *           the source's own shift, so a lighter or darker tone of the part
 *           taking the source's old place is the grade working.
 * A remap that passes both is fixed; any other goes on the re-texture list. Boots through `@singularity/pmd-capture`'s automation
 * (run `pnpm run build` in libs/pmd-shared/pmd-capture once). Not a spec: nothing is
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
const GRADES = process.env.PMD_MATERIAL_AUDIT_GRADES !== 'off';
const BEFORE = process.env.PMD_MATERIAL_AUDIT_BEFORE ? path.resolve(process.env.PMD_MATERIAL_AUDIT_BEFORE) : null;
/** The verdict's numbers (the header above). */
const LANDED_DELTA_E = 10;
const LANDED_SHARE = 0.5;
const GONE_DELTA_E = 6;
const GONE_SHARE = 0.5;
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
    const auto = require(path.resolve(__dirname, '../../../libs/pmd-shared/pmd-capture/dist/automation/index.js'));
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1280, height: 720 } });
    page.on('pageerror', error => console.log('pageerror', error.message));
    // The audit needs the CDN and nothing of api-time: answer every API call at once.
    await page.route('**/api/**', route => route.fulfill({ status: 503, body: '' }));
    await auto.openApp(page);
    const plan = await page.evaluate(() => window.__pmdTestApi.materialAudit.plan());
    if (!plan) throw new Error('__pmdTestApi.materialAudit is closed: serve the e2e build (debugHooks) or the dev server');
    ledger.plan = plan;
    if (!(await page.evaluate(grades => window.__pmdTestApi.materialAudit.open({ grades }), GRADES))) throw new Error('materialAudit.open() refused');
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

// ─── before and after ───

const labDistance = (p, q) => Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);

/** One remap's verdict, from the model's before row and its after row (the header's rule). */
function judgeRemap(remap, before, after) {
    const moved = before.clusters.filter(c => c.hex === remap.source || remap.shades.includes(c.hex));
    const movedShare = moved.reduce((sum, c) => sum + c.share, 0);
    const source = before.clusters.find(c => c.hex === remap.source);
    const nearTarget = row => row.clusters.filter(c => labDistance(c.lab, remap.target.lab) <= LANDED_DELTA_E).reduce((sum, c) => sum + c.share, 0);
    const grew = nearTarget(after) - nearTarget(before);
    const left = after.clusters.filter(c => labDistance(c.lab, source.lab) <= GONE_DELTA_E && c.share >= GONE_SHARE * source.share);
    const nearest = [...after.clusters].sort((p, q) => labDistance(p.lab, remap.target.lab) - labDistance(q.lab, remap.target.lab))[0];
    const landed = grew >= LANDED_SHARE * movedShare;
    const gone = left.length === 0 || remap.shades.length > 0;
    return {
        source: remap.source,
        shades: remap.shades,
        target: remap.target.id,
        targetHex: remap.target.hex,
        movedShare: +movedShare.toFixed(3),
        nearTargetShare: { before: +nearTarget(before).toFixed(3), after: +nearTarget(after).toFixed(3) },
        nearestAfter: nearest ? { hex: nearest.hex, share: nearest.share, deltaE: +labDistance(nearest.lab, remap.target.lab).toFixed(1) } : null,
        sourceLeft: left.map(c => ({ hex: c.hex, share: c.share })),
        landed,
        gone,
        fixed: landed && gone,
    };
}

function compareSheet(family, cards) {
    const body = cards.map(({ id, verdicts }) => {
        const lines = verdicts.map(v => `<div class="line"><span class="chip"><i style="background:${v.source}"></i>${v.source}</span>
${v.shades.map(h => `<span class="chip"><i style="background:${h}"></i>${h}</span>`).join('')}
→ <span class="chip"><i style="background:${v.targetHex}"></i>${esc(v.target)}</span>
<span class="${v.fixed ? 'sub' : 'fail'}">${v.fixed ? 'fixed' : `not fixed (${[v.landed ? null : 'did not land', v.gone ? null : 'source left'].filter(Boolean).join(', ')})`}</span></div>`).join('');
        return `<div class="card"><div class="name">${esc(id)}</div>
<div class="shots"><img src="${dataUrl(path.join(BEFORE, `${id}-34.png`))}"><img src="${dataUrl(shotFile(id, '34'))}"></div>
<div class="cap"><span>before</span><span>after</span></div>${lines}</div>`;
    }).join('');
    return `<html><head><style>${STYLE}</style></head><body><header>
<h1>Before and after: ${esc(family)} <span class="sub">${cards.length} graded model${cards.length === 1 ? '' : 's'}</span></h1>
<div class="sub">3/4 on the neutral stage, the file as shipped (before) and with its color grade (after). Each remap: the source cluster and its shades, the palette entry, and the verdict.</div>
</header><div class="grid">${body}</div></body></html>`;
}

async function drawComparison(ledger, beforeLedger) {
    if (!beforeLedger?.rows) throw new Error(`no rows.json in ${BEFORE}: run a capture with PMD_MATERIAL_AUDIT_GRADES=off into it first`);
    const plan = ledger.plan;
    const grades = plan.grades ?? {};
    for (const file of fs.readdirSync(OUT)) if (/^before-after-.*\.jpg$/.test(file)) fs.rmSync(path.join(OUT, file));
    const results = [];
    const byFamily = new Map();
    for (const target of plan.targets) {
        const remaps = grades[target.id];
        if (!remaps) continue;
        const before = beforeLedger.rows[target.id];
        const after = ledger.rows[target.id];
        if (!before?.ok || !after?.ok) {
            results.push({ id: target.id, family: target.family, error: `not shot: ${before?.ok ? 'after' : 'before'}` });
            continue;
        }
        const verdicts = remaps.map(remap => judgeRemap(remap, before.row, after.row));
        results.push({ id: target.id, family: target.family, fixed: verdicts.every(v => v.fixed), remaps: verdicts });
        if (!byFamily.has(target.family)) byFamily.set(target.family, []);
        byFamily.get(target.family).push({ id: target.id, verdicts });
    }
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1660, height: 900 } });
    let n = 0;
    for (const family of plan.families) {
        const cards = byFamily.get(family);
        if (!cards) continue;
        n += 1;
        const file = `before-after-${String(n).padStart(2, '0')}-${family}.jpg`;
        await page.setContent(compareSheet(family, cards), { waitUntil: 'load' });
        await page.screenshot({ path: path.join(OUT, file), fullPage: true, type: 'jpeg', quality: 84 });
        console.log('sheet', file);
    }
    await browser.close();
    const fixed = results.filter(r => r.fixed).length;
    const summary = { graded: results.length, fixed, notFixed: results.length - fixed, rule: { LANDED_DELTA_E, LANDED_SHARE, GONE_DELTA_E, GONE_SHARE } };
    fs.writeFileSync(path.join(OUT, 'remap-results.json'), `${JSON.stringify({ summary, results }, null, 2)}\n`);
    const why = v => [v.landed ? null : `did not land (${v.nearTargetShare.before * 100 | 0}% → ${v.nearTargetShare.after * 100 | 0}% of the model within ΔE ${LANDED_DELTA_E} of the target; nearest ${v.nearestAfter?.hex} at ΔE ${v.nearestAfter?.deltaE})`, v.gone ? null : `source left (${v.sourceLeft.map(c => `${c.hex} ${Math.round(c.share * 100)}%`).join(', ')})`].filter(Boolean).join('; ');
    const rows = results.filter(r => !r.fixed).map(r => r.error
        ? `| \`${r.id}\` | ${r.family} | — | ${r.error} |`
        : r.remaps.filter(v => !v.fixed).map(v => `| \`${r.id}\` | ${r.family} | ${v.source} → ${v.target} | ${why(v)} |`).join('\n'));
    const md = `# Remaps the color grade could not fix\n\nWritten by \`scripts/capture-furniture-material-audit.cjs\` from the after capture (grades on) and the before capture (grades off). ${fixed} of ${results.length} graded models are fixed by the rule in the script's header; these are not, and go to the operator's Tripo re-texture with the proposal's own re-texture and replace rows.\n\n| Model | Family | Remap | Why |\n|---|---|---|---|\n${rows.join('\n')}\n`;
    const proposal = '\n## Also for the re-texture\n\nThe proposal (`docs/art/furniture-sets-2026-11/README.md`, "Fates for every audited model") gives these no remap at all: re-texture `kotatsu`, `wardrobe_closet`, `plank_table`, `statue_piplup`, `statue_cyndaquil` and `statue_groudon`; replace `stump_table_indoors`, `trunk_small` and `trunk_large`.\n';
    fs.writeFileSync(path.join(OUT, 'not-fixed.md'), md + proposal);
    console.log(`remaps: ${fixed} of ${results.length} graded models fixed`);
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
        ticket: ledger.grades === false ? '#4820 part 1' : '#4820 part 2',
        grades: ledger.grades === false ? 'off' : 'on',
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
        ledger.grades = GRADES;
        ledger.source = { commit: git('rev-parse HEAD'), dirty: (git('status --porcelain -- src') ?? '') !== '', base: BASE };
        await capture(ledger);
        fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 1));
    }
    writeAudit(ledger);
    await drawSheets(ledger);
    if (BEFORE) await drawComparison(ledger, readJson(path.join(BEFORE, 'rows.json'), null));
})().catch(error => {
    console.error(error);
    process.exit(1);
});
