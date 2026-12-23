import type { CDPSession, Page } from '@playwright/test';
import { test } from '../helpers/fixtures';
import { enterDungeon, waitForFloor } from '../helpers/boot';
import * as stairs from '../helpers/stairs-prompt';

const state = (page: Page) => page.evaluate(() => {
    const api = (window as any).__pmdTestApi;
    const box = document.querySelector('app-story-text-dialog');
    const r = (el: Element | null | undefined) => { if (!el) return null; const b = el.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
    return {
        input: api.walkerInput(), pos: api.playerPos?.(),
        text: box?.querySelector('.story-line-sizer')?.getAttribute('data-text') ?? null,
        shown: box?.querySelector('.story-line:not(.story-line-sizer)')?.textContent?.trim() ?? null,
        opts: [...(box?.querySelectorAll('.choice-option') ?? [])].map(o => { const b = o.getBoundingClientRect(); const h = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
            return { t: o.textContent?.trim(), r: r(o), hit: h ? `${h.tagName}.${h.className}` : null, focused: document.activeElement === o }; }),
        frame: r(box?.querySelector('.story-box') ?? null), body: r(box?.querySelector('.story-body') ?? null),
        deck: r(document.querySelector('app-touch-controls')), canvas: r(document.querySelector('#game-container canvas')),
        active: document.activeElement ? `${document.activeElement.tagName}.${document.activeElement.className}` : null,
    };
});

test('probe', async ({ game }) => {
    test.setTimeout(300_000);
    await game.skipWithoutAssets();
    const { page } = game;
    page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
    page.on('pageerror', e => console.log('PAGEERR', e.message));
    await page.setViewportSize({ width: 384, height: 667 });
    const cdp: CDPSession = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await page.waitForFunction(() => document.querySelector('app-touch-controls'));
    const down = (x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    const up = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
    const tap = async (x: number, y: number, hold = 40) => { await down(x, y); await sleep(hold); await up(); };
    const mid = (r: number[]) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2] as const;
    const aBtn = async () => mid(await page.evaluate(() => { const b = document.querySelector('.face-a')!.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }));
    const until = async (what: string, ok: (s: any) => boolean, ms = 8000) => {
        const t = Date.now(); let s: any;
        do { s = await state(page); if (ok(s)) return s; await sleep(60); } while (Date.now() - t < ms);
        console.log('STUCK waiting', what, JSON.stringify(s)); return null;
    };
    const free = (s: any) => s.input && !s.input.inputLocked && !s.input.dialogBusy && !s.input.uiOpen && !s.input.cutsceneActive;
    const talk = async () => {
        await page.evaluate(() => { const a = (window as any).__pmdTestApi; a.placeWalker(606, 346); a.snapCamera(); });
        await sleep(400);
        const x = await page.evaluate(() => { const b = document.querySelector('.face-x')!.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; });
        await tap(...mid(x));
        return until('box', s => s.text !== null);
    };
    const readOut = async () => {
        for (let i = 0; i < 12; i++) { const s = await state(page); if (free(s)) break; if (s.text !== null) await tap(...(await aBtn())); await sleep(200); }
        return until('free', free);
    };
    await sleep(1500);
    console.log('START', JSON.stringify(await state(page)));
    const answers: [string, (s: any) => Promise<void>][] = [
        ['touch no', async s => tap(...mid(s.opts[0].r))],
        ['touch yes', async s => tap(...mid(s.opts[1].r))],
        ['deck A', async () => tap(...(await aBtn()))],
        ['double tap option', async s => { await tap(...mid(s.opts[0].r), 20); await sleep(60); await tap(...mid(s.opts[0].r), 20); }],
        ['double tap A', async () => { const a = await aBtn(); await tap(...a, 20); await sleep(40); await tap(...a, 20); }],
        ['hold option', async s => tap(...mid(s.opts[1].r), 1500)],
        ['hold A', async () => tap(...(await aBtn()), 1500)],
        ['turn', async () => { await page.setViewportSize({ width: 667, height: 384 }); await sleep(600); const s = await state(page); console.log('TURNED', JSON.stringify(s)); await tap(...(await aBtn())); await sleep(900); await page.setViewportSize({ width: 384, height: 667 }); }],
        ['slow choose, tap beside first', async s => { const f = s.frame; await tap((f[0] + f[2]) / 2, f[1] + 6); await tap(200, 100); await sleep(300); await tap(...mid(s.opts[0].r)); }],
    ];
    for (const [name, answer] of answers.filter(a => /A$|turn/.test(a[0]))) {
        const t = Date.now();
        const asked = await talk();
        if (!asked) { console.log('NOBOX', name); await page.screenshot({ path: '/tmp/stuck.png' }); break; }
        await tap(...(await aBtn()));
        const s = await until('choices', x => x.opts.length > 0 && x.opts.every((o: any) => o.hit?.startsWith('BUTTON.choice')), 5000);
        if (!s) { await page.screenshot({ path: '/tmp/stuck.png' }); break; }
        if (name === 'touch no') console.log('ASKED', JSON.stringify(s));
        await answer(s);
        const reply = await until('reply or free', x => (x.text !== null && x.opts.length === 0) || free(x));
        console.log(name, 'reply:', reply?.text ?? reply);
        if (!reply) {
            for (const sel of ['.face-a', '.face-b', '.face-x', '.start', '.report', '.stick-base']) {
                const b = await page.evaluate(q => { const r = document.querySelector(q)!.getBoundingClientRect(); const h = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)!; return { r: [r.left, r.top, r.right, r.bottom], hit: h.className }; }, sel);
                await tap(...mid(b.r)); await sleep(250);
                const now = await state(page); console.log('   ', sel, 'hit', b.hit.slice(0, 40), '-> still asking', now.opts.length, now.active);
            }
            await page.screenshot({ path: '/tmp/stuck.png' });
            const o = await state(page); await tap(...mid(o.opts[0].r));
            console.log('    then touch option ->', (await until('reply', x => x.opts.length === 0))?.text);
        }
        const end = await readOut();
        console.log(name, end ? 'FREE' : 'STUCK', Date.now() - t);
        if (!end) { await page.screenshot({ path: '/tmp/stuck.png' }); break; }
        for (let i = 0; i < 2; i++) { const l = await talk(); console.log('  line', l?.text); if (l?.opts.length || !(await readOut())) break; }
    }
    await enterDungeon(page, 'tiny-woods');
    await waitForFloor(page);
    const laid = await stairs.placeStairsBeside(page);
    await stairs.stepToStairsPrompt(page, laid);
    await page.setViewportSize({ width: 667, height: 384 }); await sleep(900); await tap(330, 8); await sleep(600);
    const look = () => page.evaluate(() => ({ prompt: !!document.querySelector('app-confirm-dialog'), active: document.activeElement?.textContent?.trim(), floor: (window as any).__pmdTestApi.dungeonState().floorNumber,
        hit: (() => { const b = document.querySelector('.face-a')?.getBoundingClientRect(); return b ? document.elementsFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2).slice(0, 2).map(e => e.className) : null; })() }));
    console.log('STAIRS', JSON.stringify(await look())); await page.screenshot({ path: '/tmp/stairs.png' });
    await tap(...(await aBtn())); await sleep(4000);
    console.log('STAIRS after A', JSON.stringify(await look()));
});
