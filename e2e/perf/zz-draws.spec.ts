import { chromium, test } from '@playwright/test';
import { HOME_TIER_COUNT } from '@pmd-app/shared/config/home.config';
import { HUB_ENTRY_BEATS, bootToHub, enterPlot } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { waitForPlayerControl } from '../helpers/walk';
import { routeWaresStock } from '../helpers/wares-stock';
import { serveWithPacks } from '../helpers/packs';
import { writeFileSync } from 'node:fs';

const PLACE = process.env['PLACE'] ?? 'camp';
const PRESET = process.env['PRESET'] ?? 'auto';
test('draws', async ({ baseURL }) => {
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const context = await browser.newContext({ baseURL, viewport: { width: Number(process.env['W'] ?? 1920), height: Number(process.env['H'] ?? 919) }, deviceScaleFactor: 1 });
    await mirrorAssets(context);
    await serveWithPacks(context, new URL(baseURL!).origin);
    await context.addInitScript(env => {
        const w = window as any;
        if (env.NOAA) { const gc = HTMLCanvasElement.prototype.getContext as any; (HTMLCanvasElement.prototype as any).getContext = function (t: string, o: any) { return gc.call(this, t, o && /webgl/.test(t) ? { ...o, antialias: false } : o); }; } w.__rec = null;
        const px = new Uint8Array(4);
        const p = WebGL2RenderingContext.prototype as any;
        const srcs = new WeakMap(); const ss = p.shaderSource; p.shaderSource = function (s: any, t: string) { 
            for (const v of (env.V || '').split(',')) {
                if (v === 'nosun') t = t.replace('uSunCount > 0 ?', 'false ?');
                if (v === 'nospec') t = t.replace(/reflectedLight\.directSpecular \+= [^;]*;/g, '');
                if (v === 'nolamp') t = t.replace('texture(uLampFrom, lampCell).xyz', 'vec3(0.0)').replace('texture(uLampLight, lampCell)', 'vec4(0.0,0.0,0.0,1.0)');
                if (v === 'nograde') t = t.replace(/vec3 CustomToneMapping\( *vec3 color *\) *\{/, 'vec3 CustomToneMapping(vec3 color) { return color; ');
                if (v === 'flat' && /gl_FragColor/.test(t)) t = t.replace(/void main\(\) \{/, 'void main() { gl_FragColor = vec4(0.5); return;');
            }
            srcs.set(s, t); ss.call(this, s, t); };
        const progs = new WeakMap(); const at = p.attachShader; p.attachShader = function (g: any, s: any) { const l = progs.get(g) ?? []; l.push(s); progs.set(g, l); at.call(this, g, s); };
        const lp = p.linkProgram; p.linkProgram = function (g: any) { lp.call(this, g); setTimeout(() => { if (!this.getProgramParameter(g, this.LINK_STATUS)) console.log('THREE LINK ' + this.getProgramInfoLog(g) + ' ' + (progs.get(g) ?? []).map((x: any) => this.getShaderInfoLog(x)).join(' | ')); }, 0); };
        let cur: any = null; const up = p.useProgram; p.useProgram = function (g: any) { cur = g; up.call(this, g); };
        let fb: any = null; const bf = p.bindFramebuffer; p.bindFramebuffer = function (t: number, f: any) { fb = f; bf.call(this, t, f); };
        const sync = (gl: any) => { if (fb) gl.finish(); else gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
        const wrap = (name: string, n: (a: any[]) => number, m: (a: any[]) => number) => { const o = p[name]; p[name] = function (...a: any[]) {
            if (!w.__rec) return o.apply(this, a);
            sync(this); const t0 = performance.now(); o.apply(this, a); sync(this); const first = performance.now() - t0;
            // The same draw again: only what is nearest passes the depth test (what a depth pre-pass would leave), then with nothing rasterized.
            const again = performance.now(); o.apply(this, a); sync(this); const second = performance.now() - again;
            this.enable(this.CULL_FACE); this.cullFace(this.FRONT_AND_BACK); this.disable(this.CULL_FACE); this.depthFunc(this.NEVER); const n0 = performance.now(); o.apply(this, a); sync(this); const never = performance.now() - n0; this.depthFunc(this.LEQUAL); this.enable(this.CULL_FACE); const v0 = performance.now(); o.apply(this, a); sync(this); const vert = performance.now() - v0; this.cullFace(this.BACK); if (/DOUBLE_SIDED/.test('')) this.disable(this.CULL_FACE);
            const t = performance.now() - first;
            const text = (progs.get(cur) ?? []).map((s: any) => srcs.get(s) ?? '').join('\n');
            const name_ = /SHADER_NAME (\S+)/.exec(text)?.[1] ?? '?';
            const defs = [...new Set([...text.matchAll(/#define ((?:USE_|DOUBLE|FLAT|NUM_)\w+)/g)].map(x => x[1]))].filter(d => !/USE_(INSTANCING_MORPH|FOG)$/.test(d)).slice(0, 14).join(' ');
            w.__rec.push({ never, second, vert, ms: performance.now() - t, tri: n(a) / 3 * m(a), inst: m(a), name: name_, defs, len: text.length, fb: !!fb, lights: /NUM_POINT_LIGHTS (\d+)/.exec(text)?.[1] });
        }; };
        wrap('drawElements', a => a[1], () => 1); wrap('drawArrays', a => a[2], () => 1); wrap('drawElementsInstanced', a => a[1], a => a[4]); wrap('drawArraysInstanced', a => a[2], a => a[3]);
        const raf = window.requestAnimationFrame.bind(window);
        w.__oneFrame = () => new Promise(res => { raf(() => { w.__rec = []; let k = 0; const step = () => { if (!w.__rec.length) { if (k < 200) return raf(step); } const r = w.__rec; w.__rec = null; res(r); }; raf(step); }); });
    }, { NOAA: !!process.env['NOAA'], V: process.env['V'] ?? '' });
    const page = await context.newPage();
    page.on('console', m => { if (/THREE|shader|GL|ERROR/i.test(m.text())) console.log('CONSOLE', m.text().slice(0, 1500)); });
    await routeWaresStock(page);
    await bootToHub(page, { beats: [...HUB_ENTRY_BEATS, 'square.plot', 'home.arrival', 'act1.lugia', 'square.dojo', 'act2.sea-sound'] });
    await page.evaluate(([tier, preset]) => { const api = (window as any).__pmdTestApi; if (preset !== 'auto') localStorage.setItem('x', '1'); return api.arrange(async () => { await api.setHomeTier(tier); await api.pickTerrain('forest'); }); }, [HOME_TIER_COUNT - 1, PRESET] as const);
    await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());
    await enterPlot(page);
    await page.waitForFunction(() => { const s = (window as any).__pmdTestApi.camp3d?.state(); return s?.frames > 3 && !!s.counts?.house && !s.counts.houseHeld; }, undefined, { timeout: 120_000 });
    await waitForPlayerControl(page);
    if (PRESET !== 'auto') await page.evaluate(m => (window as any).__pmdTestApi.camp3d.setPreset(m), PRESET);
    if (PLACE !== 'camp') {
        await page.evaluate(k => (window as any).__pmdTestApi.openDistrictStation(k), PLACE === 'house' ? 'door' : 'wares');
        await page.locator('[data-testid="pack-room-canvas"]').waitFor({ timeout: 60_000 });
        await page.locator('[data-testid="room-loading"]').waitFor({ state: 'detached', timeout: 120_000 });
    }
    await page.waitForTimeout(6000);
    const a = await page.evaluate(() => (window as any).__oneFrame()) as any[];
    const b = await page.evaluate(() => (window as any).__oneFrame()) as any[];
    console.log(PLACE, 'counts', JSON.stringify(await page.evaluate(() => (window as any).__pmdTestApi.camp3d?.state().counts)));
    const total = (r: any[]) => r.reduce((s, d) => s + d.ms, 0);
    console.log(PLACE, 'draws', a.length, b.length, 'total ms', total(a).toFixed(0), total(b).toFixed(0), 'tris', b.reduce((s, d) => s + d.tri, 0).toFixed(0));
    const rows = b.map((d, i) => ({ ...d, i })).sort((x, y) => y.ms - x.ms);
    for (const d of rows.slice(0, Number(process.env['TOP'] ?? 5))) console.log(`${String(d.i).padStart(3)} ${d.ms.toFixed(1).padStart(7)} ms again ${d.second.toFixed(1).padStart(6)} never ${d.never.toFixed(1)} vert ${d.vert.toFixed(1).padStart(6)} tri ${String(Math.round(d.tri)).padStart(7)} x${d.inst} fb${+d.fb} L${d.lights} ${d.name} len${d.len} ${d.defs}`);
    writeFileSync(`/tmp/perf/draws-${PLACE}-${PRESET}.json`, JSON.stringify(b));
    await browser.close();
});
