import { test } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';
test('opening', async ({ game }) => {
    test.setTimeout(420_000);
    await game.skipWithoutAssets();
    await game.freshSave(async page => {
        page.on('pageerror', e => console.log('PAGEERR', e.message));
        await page.setViewportSize({ width: 384, height: 667 });
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
        const tap = async (x: number, y: number) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(40); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
        const look = () => page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            const pane = [...document.querySelectorAll('cdk-dialog-container')].at(-1);
            const quiz = document.querySelector('app-personality-quiz-overlay');
            const box = pane?.querySelector('app-story-text-dialog');
            const a = document.querySelector('.face-a')?.getBoundingClientRect();
            const hit = a ? document.elementsFromPoint((a.left + a.right) / 2, (a.top + a.bottom) / 2).slice(0, 3).map(e => `${e.tagName}.${String(e.className).slice(0, 30)}`) : null;
            const opts = [...(box ?? quiz ?? pane ?? document.createElement('i')).querySelectorAll(box ? '.choice-option' : quiz ? '[role=option]' : 'button')].map(o => o.textContent?.trim().slice(0, 30));
            return { scene: api.currentScene(), kind: box ? 'story' : pane ? pane.firstElementChild?.tagName : quiz ? 'quiz' : null,
                text: (box ? box.querySelector('.story-line-sizer')?.getAttribute('data-text') : quiz && !pane ? quiz.querySelector('.menu-overlay-description')?.textContent : pane?.querySelector('h2')?.textContent)?.trim().slice(0, 90) ?? null,
                opts, active: document.activeElement?.textContent?.trim().slice(0, 30), a: a ? [Math.round((a.left + a.right) / 2), Math.round((a.top + a.bottom) / 2)] : null, hit };
        });
        let last = '', same = 0, reloaded = false; const t0 = Date.now();
        while (Date.now() - t0 < 330_000) {
            const s = await look();
            const key = JSON.stringify([s.scene, s.kind, s.text, s.opts.length]);
            if (key !== last) { console.log(Math.round((Date.now() - t0) / 1000), JSON.stringify(s)); last = key; same = 0; } else same++;
            if (s.scene === 'DungeonScene' && s.kind === null && same > 6) break;
            if (s.kind === 'story' && s.opts.length && !reloaded) {
                reloaded = true; console.log('RELOAD at', s.text); await openApp(page); last = ''; continue;
            }
            if (s.scene === 'MainMenuScene' && !s.kind) {
                const b = await page.getByRole('option', { name: /^play$/i }).boundingBox().catch(() => null);
                if (b) await tap(b.x + b.width / 2, b.y + b.height / 2);
                await sleep(1200); continue;
            }
            if (same === 25) { console.log('A DOES NOTHING HERE', JSON.stringify(s)); await page.screenshot({ path: `/tmp/dead-${Math.round((Date.now() - t0) / 1000)}.png` }); }
            if (same >= 25 && same % 4 === 0 && (s.opts.length || s.kind)) {
                // Touch the first real control instead.
                const p = await page.evaluate(() => { const pane = [...document.querySelectorAll('cdk-dialog-container')].at(-1) ?? document.querySelector('app-personality-quiz-overlay');
                    const c = [...(pane?.querySelectorAll('button:not([disabled]),[role=option],input') ?? [])].filter(e => (e as HTMLElement).offsetParent); const e = c[Number((window as any).__n = ((window as any).__n ?? -1) + 1) % Math.max(1, c.length)]; if (!e) return null; const r = e.getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, t: e.textContent?.trim().slice(0, 40) }; });
                console.log('  touch', JSON.stringify(p)); if (p) await tap(p.x, p.y);
            } else if (s.a) await tap(s.a[0], s.a[1]);
            await sleep(250);
        }
        console.log('END', JSON.stringify(await look()));
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    });
});
