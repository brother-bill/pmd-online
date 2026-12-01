import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * The base camp, the West Road's own plot and the house on a PHONE, upright
 * and on its side (the landscape pass, owner 2026-11-30, an iPhone 13 Pro:
 * "Landscape view is even more unusable, the iphone camera notch blocks some
 * of the UI, the chat bar takes up no height because landscape mode with the
 * browser tabs open gives us little height to work with ... other dialogs
 * may need to pop up in front of things").
 *
 * Three screens: 390x844 upright, 844x390 on its side, and 844x300 on its
 * side with Safari's tab bar. Each has the iPhone's safe-area insets
 * (`Emulation.setSafeAreaInsetsOverride`, what `env(safe-area-inset-*)`
 * reads): the status bar and the home indicator upright, and on its side
 * the notch on the LEFT and then on the RIGHT, with the home indicator under.
 * The touch screen is emulated in place (`Emulation.setTouchEmulationEnabled`),
 * so the page hears `(hover: none) and (pointer: coarse)` as the phone does.
 *
 * What a browser has to say, in numbers:
 * - no two HUD controls overlap, none stands under an inset, and every one
 *   is a 44 px target;
 * - the chat, opened by touch, has a usable height: on its side it is the
 *   side panel, the safe area's full height, its transcript at least
 *   `MIN_LOG_PX` tall, on top where it stands;
 * - decorating in 3D on its side, the browser is the side sheet (about 40%
 *   of the width, the full height), clear of the notch, and the Controls
 *   dialog it opens stands over the sheet, the bar and the toolbar, fits the
 *   screen, and closes by touch and by Escape with focus back on Controls;
 * - decorating in 2D on its side, the browser is the side sheet too, and the
 *   deck's R and face buttons step aside for it;
 * - decorating in 2D held upright (ticket 5245), the browser is a sheet in
 *   the band under the canvas, clear of L / START / R and on top of the
 *   stick and the face buttons, every control 44 px, every tile 64 px and
 *   no text under 12 px; the keyboard's focus stays on screen and ringed;
 * - Kangaskhan Storage on its side (ticket 5245): the dialog inside the safe
 *   area, every control 44 px, and its list at least three rows of tiles at
 *   844x390 (two at 844x300); the keyboard's focus stays visible there too.
 *
 * The arithmetic is unit specs': the chat's side panel and icon
 * (`chat-widget.component.spec.ts`), the side and bottom sheets and the full
 * view's safe area (`home-3d-overlay.component.spec.ts`), the sheet query
 * (`view-3d-phone.spec.ts`), the deck stepping aside
 * (`touch-deck-yield.service.spec.ts`) and the stacking scale
 * (`ui-scale.config.spec.ts`); the upright 2D sheet's gate and sizes
 * (`home-editor.component.spec.ts`) and storage's short layout
 * (`storage-dialog.component.spec.ts`, `item-tile-fit.spec.ts`). Four
 * pictures: landscape idle, landscape decorating, upright 2D decorating and
 * storage at 844x390.
 */

test.describe.configure({ mode: 'serial' });

// NOTE: page.evaluate callbacks serialize into the browser — everything they
// use is defined inside them, never in Node scope.

interface Insets { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }
interface Shape { readonly name: string; readonly width: number; readonly height: number; readonly insets: Insets }

/** An iPhone 13 Pro's insets: 47 px of notch or status bar, 34 / 21 px of home indicator. */
const UPRIGHT: Shape = { name: '390x844 upright', width: 390, height: 844, insets: { top: 47, right: 0, bottom: 34, left: 0 } };
const SIDEWAYS: readonly Shape[] = [
    { name: '844x390 notch left', width: 844, height: 390, insets: { top: 0, right: 0, bottom: 21, left: 47 } },
    { name: '844x390 notch right', width: 844, height: 390, insets: { top: 0, right: 47, bottom: 21, left: 0 } },
    { name: '844x300 notch left', width: 844, height: 300, insets: { top: 0, right: 0, bottom: 21, left: 47 } },
];
const SHAPES: readonly Shape[] = [UPRIGHT, ...SIDEWAYS];

/** The open chat's transcript, the room it has at the least: four lines of the log. */
const MIN_LOG_PX = 96;

interface Box { readonly name: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/**
 * Every visible HUD control over the game, one box each: the dock's, the
 * deck's (the stick's base too), the HUD overlay's, a 3D walk view's and the
 * open chat panel as one box. A control in a full view, or under one, is not
 * the HUD's.
 */
function readHud(page: Page): Promise<Box[]> {
    return page.evaluate(() => {
        const hosts = 'app-hud-dock, app-touch-controls, app-ui-overlay, app-camp-3d-walk-host, app-home-3d-walk-host, app-chat-widget';
        const fullView = document.querySelector('app-full-view');
        const boxes: { name: string; x: number; y: number; w: number; h: number }[] = [];
        const shown = (el: Element) => {
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) return null;
            for (let n: Element | null = el; n; n = n.parentElement) {
                const cs = getComputedStyle(n);
                if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return null;
            }
            return r;
        };
        const panel = document.querySelector('app-chat-widget .chat-panel:not(.resting)');
        for (const host of document.querySelectorAll(hosts)) {
            if (fullView) continue;
            for (const el of host.querySelectorAll('button, input, .stick-base')) {
                if (panel?.contains(el)) continue;
                if (el.closest('[aria-hidden="true"], [inert], .sr-only')) continue;
                const r = shown(el);
                if (!r) continue;
                const name = (el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.className).trim().replace(/\s+/g, ' ').slice(0, 40);
                boxes.push({ name: `${host.tagName.toLowerCase()} "${name}"`, x: r.x, y: r.y, w: r.width, h: r.height });
            }
        }
        const r = panel ? shown(panel) : null;
        if (r) boxes.push({ name: 'the open chat panel', x: r.x, y: r.y, w: r.width, h: r.height });
        return boxes;
    });
}

/** Two equal reads a frame apart: the layout has settled after a resize or a toggle. */
async function settled(page: Page): Promise<Box[]> {
    let last = '';
    let boxes: Box[] = [];
    await expect.poll(async () => {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        boxes = await readHud(page);
        const now = JSON.stringify(boxes.map(b => [b.name, Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)]));
        const same = now === last && boxes.length > 0;
        last = now;
        return same;
    }, { message: 'the HUD settles', timeout: 30_000 }).toBe(true);
    return boxes;
}

/**
 * A finger's tap at a control's middle: a real touch through the emulated
 * screen (`Input.dispatchTouchEvent`), which the page hears as a tap, as it
 * hears the phone's.
 */
async function tap(cdp: CDPSession, target: Locator): Promise<void> {
    await expect(target).toBeVisible();
    const box = (await target.boundingBox())!;
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function setShape(page: Page, cdp: CDPSession, shape: Shape): Promise<void> {
    await page.setViewportSize({ width: shape.width, height: shape.height });
    await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: shape.insets } as never);
    // The override is what env() reads from here on: a probe proves it took.
    await expect.poll(() => page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.cssText = 'position: fixed; left: env(safe-area-inset-left, 0px); top: env(safe-area-inset-top, 0px)';
        document.body.append(probe);
        const r = probe.getBoundingClientRect();
        probe.remove();
        return [r.left, r.top];
    })).toEqual([shape.insets.left, shape.insets.top]);
}

/** What is wrong with these boxes on this screen, in words; empty is right. */
function faults(boxes: readonly Box[], shape: Shape, { size = true } = {}): string[] {
    const { width: vw, height: vh, insets } = shape;
    const out: string[] = [];
    for (const b of boxes) {
        if (b.x < insets.left - 0.5) out.push(`${b.name} is under the left inset (x ${b.x.toFixed(1)})`);
        if (b.x + b.w > vw - insets.right + 0.5) out.push(`${b.name} is under the right inset (right ${(b.x + b.w).toFixed(1)})`);
        if (b.y < insets.top - 0.5) out.push(`${b.name} is under the top inset (y ${b.y.toFixed(1)})`);
        if (b.y + b.h > vh - insets.bottom + 0.5) out.push(`${b.name} is under the bottom inset (bottom ${(b.y + b.h).toFixed(1)})`);
        if (size && b.name !== 'the open chat panel' && Math.min(b.w, b.h) < 44 - 0.5) out.push(`${b.name} is ${b.w.toFixed(0)}x${b.h.toFixed(0)}, under 44 px`);
    }
    for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i], b = boxes[j];
            const across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
            const down = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
            // A shared 1 px hairline (the zoom pair) is not an overlap.
            if (across > 1.5 && down > 1.5) out.push(`${a.name} overlaps ${b.name} by ${across.toFixed(0)}x${down.toFixed(0)}`);
        }
    }
    return out;
}

/** Touch on, the camp under the player, at the first shape. */
async function phoneAtCamp(page: Page, cdp: CDPSession): Promise<void> {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    expect(await page.evaluate(() => matchMedia('(hover: none) and (pointer: coarse)').matches)).toBe(true);
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.setHomeTier(1);
        await api.openPlot();
    });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && !!(window as any).__pmdTestApi.playerPos(), undefined, { timeout: 60_000 });
    await waitForPlayerControl(page);
}

async function phoneOff(page: Page, cdp: CDPSession, restore: { width: number; height: number } | null): Promise<void> {
    await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: 0, right: 0, bottom: 0, left: 0 } } as never).catch(() => undefined);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => undefined);
    await cdp.detach().catch(() => undefined);
    if (restore) await page.setViewportSize(restore);
}

test('the base camp on a phone: no HUD control overlaps another or stands under the notch, upright and on its side', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets();
    const restore = page.viewportSize();
    const cdp = await page.context().newCDPSession(page);
    try {
        await phoneAtCamp(page, cdp);
        for (const shape of SHAPES) {
            await setShape(page, cdp, shape);
            const boxes = await settled(page);
            // The deck and the chat's way in, at least, on every screen.
            expect(boxes.some(b => b.name.startsWith('app-touch-controls')), `the deck is up at ${shape.name}`).toBe(true);
            expect(boxes.some(b => b.name.startsWith('app-hud-dock')), `the dock is up at ${shape.name}`).toBe(true);
            expect(faults(boxes, shape), `the camp's HUD at ${shape.name}`).toEqual([]);
            if (shape === SIDEWAYS[0]) await testInfo.attach('landscape-idle', { body: await page.screenshot(), contentType: 'image/png' });
        }
    } finally {
        await phoneOff(page, cdp, restore);
    }
});

test('the chat opened by touch has a usable height on every screen, as a full-height side panel on its side', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    const restore = page.viewportSize();
    const cdp = await page.context().newCDPSession(page);
    try {
        await phoneAtCamp(page, cdp);
        for (const shape of SHAPES) {
            await setShape(page, cdp, shape);
            await settled(page);
            const sideways = shape !== UPRIGHT;
            // On its side the chat rests as its icon; upright, as the dock's resting panel.
            const wayIn = sideways
                ? page.locator('app-hud-dock button.chat-icon')
                : page.locator('app-hud-dock .chat-panel.resting').locator('.talk-input, .talk-open').first();
            await expect(wayIn, `the chat's way in at ${shape.name}`).toBeVisible();
            await tap(cdp, wayIn);
            const panel = page.locator('app-chat-widget .chat-panel:not(.resting)');
            await expect(panel).toBeVisible();
            await settled(page);
            const read = await panel.evaluate(el => {
                const r = el.getBoundingClientRect();
                const logEl = el.querySelector('.chat-log')!;
                const log = logEl.getBoundingClientRect();
                const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                // The room the transcript has: what it fills now, or what it
                // may grow to, its own cap and the panel's less the chrome
                // around it (an empty or short log is content-sized).
                const cap = (value: string) => (value === 'none' ? Infinity : Number.parseFloat(value));
                const grow = Math.min(cap(getComputedStyle(logEl).maxHeight), cap(getComputedStyle(el).maxHeight) - (r.height - log.height), innerHeight);
                return { x: r.x, y: r.y, w: r.width, h: r.height, log: Math.max(log.height, Number.isFinite(grow) ? grow : log.height), onTop: !!hit && el.contains(hit), side: el.classList.contains('side-panel') };
            });
            const { insets, width, height } = shape;
            expect(read.log, `the open transcript's room at ${shape.name} is ${read.log.toFixed(0)} px`).toBeGreaterThanOrEqual(MIN_LOG_PX);
            expect(read.onTop, `the open chat is on top at ${shape.name}`).toBe(true);
            expect(faults([{ name: 'the open chat panel', ...read }], shape), `the open chat at ${shape.name}`).toEqual([]);
            if (sideways) {
                expect(read.side, `the side panel at ${shape.name}`).toBe(true);
                // The safe area's full height, less its 8 px margins.
                expect(read.h, `the side panel's height at ${shape.name}`).toBeGreaterThanOrEqual(height - insets.top - insets.bottom - 16 - 1);
                expect(read.x + read.w, `the side panel keeps to the right at ${shape.name}`).toBeGreaterThan(width - insets.right - 16);
            }
            // The corner arrow puts it away, by touch, back to the way in.
            await tap(cdp, panel.locator('.log-fold'));
            await expect(panel).toHaveCount(0);
            await expect(wayIn).toBeVisible();
        }
    } finally {
        await phoneOff(page, cdp, restore);
    }
});

/** Stand in the tier-1 cabin with the editor open, in `view`. */
async function decorateTheCabin(page: Page, cdp: CDPSession, view: '2d' | '3d'): Promise<void> {
    await expect(async () => {
        expect(await page.evaluate(() => (window as any).__pmdTestApi.openPlotHouse())).toBe(true);
    }).toPass({ timeout: 60_000 });
    await page.evaluate(() => (window as any).__pmdTestApi.home3dOverlay.enable());
    if (!(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().open))) {
        expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.open())).toBe(true);
    }
    const overlay = page.locator('app-home-3d-overlay');
    if (view === '3d') {
        if (!(await page.evaluate(() => (window as any).__pmdTestApi.home3dOverlay.isOpen()))) {
            await tap(cdp, page.locator('app-home-editor').getByRole('button', { name: '3D view', exact: true }).first());
        }
        await expect(overlay.getByRole('img', { name: /in three dimensions/ })).toBeVisible({ timeout: 30_000 });
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d?.state().frames ?? 0)).toBeGreaterThan(1);
    } else {
        await expect(page.getByRole('button', { name: '3D view', exact: true }).first()).toBeAttached();
        if (await page.evaluate(() => (window as any).__pmdTestApi.home3dOverlay.isOpen())) {
            await tap(cdp, overlay.getByRole('button', { name: '2D view', exact: true }));
            await expect(overlay).toBeHidden();
        }
    }
}

test('decorating on its side: the browser is a side sheet clear of the notch, and its Controls dialog stands on top', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets(['objects/Chair_Wood.None.png']);
    const restore = page.viewportSize();
    const cdp = await page.context().newCDPSession(page);
    try {
        await phoneAtCamp(page, cdp);
        await page.evaluate(() => (window as any).__pmdTestApi.addToBag('chair_wood', 1));
        await setShape(page, cdp, SIDEWAYS[0]);
        await decorateTheCabin(page, cdp, '3d');
        const overlay = page.locator('app-home-3d-overlay');
        const tile = overlay.getByRole('button', { name: /^Wooden Chair,/ });
        for (const shape of SIDEWAYS) {
            await setShape(page, cdp, shape);
            await expect(tile).toBeVisible();
            const read = await page.evaluate(() => {
                const rect = (sel: string) => { const r = document.querySelector(sel)!.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
                const buttons = [...document.querySelectorAll('app-home-3d-overlay button')]
                    .map(el => ({ el, r: el.getBoundingClientRect() }))
                    .filter(({ r }) => r.width > 0 && r.height > 0)
                    .map(({ el, r }) => ({ name: (el.getAttribute('aria-label') || (el as HTMLElement).innerText).trim().replace(/\s+/g, ' ').slice(0, 30), x: r.x, y: r.y, w: r.width, h: r.height }));
                return { sheet: rect('app-home-3d-overlay app-home-editor .palette-frame'), bar: rect('app-home-3d-overlay .bar'), tools: rect('app-home-3d-overlay app-view-3d-camera-tools'), buttons };
            });
            const { insets, width, height } = shape;
            const safeW = width - insets.left - insets.right;
            const share = read.sheet.w / safeW;
            expect(share, `the side sheet is ${Math.round(share * 100)}% of the safe width at ${shape.name}`).toBeGreaterThanOrEqual(0.38);
            expect(share).toBeLessThanOrEqual(0.42);
            // Full height: from under its head (the bar) to the safe area's bottom.
            expect(read.sheet.y, `the sheet starts under the bar at ${shape.name}`).toBeGreaterThanOrEqual(read.bar.y + read.bar.h - 1);
            expect(read.sheet.y + read.sheet.h, `the sheet runs to the safe bottom at ${shape.name}`).toBeGreaterThanOrEqual(height - insets.bottom - 2);
            expect(read.bar.y + read.bar.h + read.sheet.h, `bar and sheet are the full height at ${shape.name}`).toBeGreaterThanOrEqual(height - insets.top - insets.bottom - 2);
            // Every button of the surface inside the safe area, none on another, each a finger's.
            const surface = read.buttons.map(b => ({ ...b, name: `the surface's "${b.name}"` }));
            expect(faults(surface, shape), `the decorating surface at ${shape.name}`).toEqual([]);
            // The toolbar is the room's: left of the sheet.
            expect(read.tools.x + read.tools.w, `the camera row is clear of the sheet at ${shape.name}`).toBeLessThanOrEqual(read.sheet.x + 0.5);
            if (shape === SIDEWAYS[0]) await testInfo.attach('landscape-decorating', { body: await page.screenshot(), contentType: 'image/png' });
        }

        // A dialog opened from decorate stands over the sheet, the bar and the toolbar.
        const controls = overlay.getByRole('button', { name: /Controls/ });
        for (const shape of [SIDEWAYS[0], SIDEWAYS[2]]) {
            await setShape(page, cdp, shape);
            await tap(cdp, controls);
            const dialog = page.getByRole('dialog', { name: /controls/i });
            await expect(dialog).toBeVisible();
            const top = await page.evaluate(() => {
                const pane = [...document.querySelectorAll('.cdk-overlay-pane')].at(-1)!;
                const r = pane.getBoundingClientRect();
                const at = (sel: string) => {
                    const el = document.querySelector(sel)!;
                    const b = el.getBoundingClientRect();
                    const hit = document.elementFromPoint(Math.min(innerWidth - 1, b.x + b.width / 2), Math.min(innerHeight - 1, b.y + b.height / 2));
                    return !!hit && pane.contains(hit);
                };
                const z = (el: Element) => Number(getComputedStyle(el).zIndex) || 0;
                return {
                    pane: { x: r.x, y: r.y, w: r.width, h: r.height },
                    overSheet: at('app-home-3d-overlay app-home-editor .palette-frame'),
                    overBar: at('app-home-3d-overlay .bar .done'),
                    container: z(document.querySelector('.cdk-overlay-container')!),
                    fullView: z(document.querySelector('app-full-view')!),
                };
            });
            const { insets, width, height } = shape;
            // Over the surface wherever they meet, by the one scale (CDK's 1000 over --pmd-z-full-view).
            expect(top.container, 'dialogs stack over the full view').toBeGreaterThan(top.fullView);
            expect(top.overSheet || top.pane.x > width / 2 + 1, `the dialog is over the sheet at ${shape.name}`).toBe(true);
            if (top.pane.y < 60) expect(top.overBar, `the dialog is over Done at ${shape.name}`).toBe(true);
            // It fits the screen inside the safe area, and scrolls inside rather than running off.
            expect(top.pane.x, `the dialog's left at ${shape.name}`).toBeGreaterThanOrEqual(insets.left - 0.5);
            expect(top.pane.x + top.pane.w, `the dialog's right at ${shape.name}`).toBeLessThanOrEqual(width - insets.right + 0.5);
            expect(top.pane.y + top.pane.h, `the dialog's bottom at ${shape.name}`).toBeLessThanOrEqual(height - insets.bottom + 0.5);
            // Closed by touch once, by Escape the other time; focus goes back to Controls.
            if (shape === SIDEWAYS[0]) {
                const close = dialog.getByRole('button', { name: 'Close', exact: true });
                await expect(close).toBeVisible();
                // Read once the dialog has finished opening: its box is scaled
                // while it comes in (43.4 px of 44 on a busy frame, 2026-12-01).
                await expect
                    .poll(
                        async () => {
                            const box = await close.boundingBox();
                            return box ? Math.min(box.width, box.height) : 0;
                        },
                        { message: 'the dialog\'s Close is a finger\'s', timeout: 5_000 },
                    )
                    .toBeGreaterThanOrEqual(44 - 0.5);
                await tap(cdp, close);
            } else {
                await page.keyboard.press('Escape');
            }
            await expect(dialog).toBeHidden();
            await expect(controls).toBeFocused();
        }
    } finally {
        await phoneOff(page, cdp, restore);
    }
});

test('decorating in 2D on its side: the browser is a side sheet, and the deck\'s R and face buttons step aside for it', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets(['objects/Chair_Wood.None.png']);
    const restore = page.viewportSize();
    const cdp = await page.context().newCDPSession(page);
    try {
        await phoneAtCamp(page, cdp);
        await page.evaluate(() => (window as any).__pmdTestApi.addToBag('chair_wood', 1));
        await setShape(page, cdp, SIDEWAYS[0]);
        await decorateTheCabin(page, cdp, '2d');
        const sheet = page.locator('app-ui-overlay app-home-editor .palette-frame');
        await expect(sheet).toBeVisible();
        for (const shape of SIDEWAYS) {
            await setShape(page, cdp, shape);
            const boxes = await settled(page);
            const s = (await sheet.boundingBox())!;
            const { insets, width, height } = shape;
            const share = s.width / (width - insets.left - insets.right);
            expect(share, `the 2D side sheet is ${Math.round(share * 100)}% of the safe width at ${shape.name}`).toBeGreaterThanOrEqual(0.38);
            expect(share).toBeLessThanOrEqual(0.42);
            expect(s.x + s.width, `the sheet keeps clear of the right inset at ${shape.name}`).toBeLessThanOrEqual(width - insets.right + 0.5);
            expect(s.y + s.height, `the sheet runs to the safe bottom at ${shape.name}`).toBeGreaterThanOrEqual(height - insets.bottom - 2);
            // R and the diamond are aside: nothing of the deck or the dock on the sheet.
            const onSheet = boxes.filter(b => b.x + b.w > s.x + 1 && b.x < s.x + s.width - 1 && b.y + b.h > s.y + 1 && b.y < s.y + s.height - 1);
            expect(onSheet.filter(b => !b.name.startsWith('app-ui-overlay')).map(b => b.name), `nothing of the HUD on the 2D sheet at ${shape.name}`).toEqual([]);
            expect(boxes.some(b => /A button/.test(b.name)), `A has stepped aside at ${shape.name}`).toBe(false);
            // The HUD outside the sheet is still clear of the notch and of itself.
            expect(faults(boxes.filter(b => !b.name.startsWith('app-ui-overlay')), shape), `the HUD beside the 2D sheet at ${shape.name}`).toEqual([]);
            // The sheet's own targets are a finger's.
            const tile = (await page.locator('app-ui-overlay').getByRole('button', { name: /^Wooden Chair,/ }).boundingBox())!;
            expect(tile.height, `a 2D tile is a finger's at ${shape.name}`).toBeGreaterThanOrEqual(44 - 0.5);
        }
        // Done puts the sheet away, and the deck's buttons come back.
        await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.close());
        await expect(sheet).toBeHidden();
        await expect(page.locator('app-touch-controls').getByRole('button', { name: /^A button/ })).toBeVisible();
    } finally {
        await phoneOff(page, cdp, restore);
    }
});

/**
 * What the keyboard's focus looks like where it is: on screen, inside `root`,
 * and ringed (the game focus ring is an outline, ngx-ui's game-focus).
 */
async function focusShown(page: Page, root: string): Promise<{ inside: boolean; onScreen: boolean; ringed: boolean; name: string }> {
    return page.evaluate(sel => {
        const el = document.activeElement as HTMLElement | null;
        const host = document.querySelector(sel);
        if (!el || !host) return { inside: false, onScreen: false, ringed: false, name: String(el?.tagName) };
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        // The ring's drawn width: a zoomed pane reports it in authored px.
        const zoom = el.offsetHeight > 0 ? r.height / el.offsetHeight : 1;
        const ringed = (cs.outlineStyle !== 'none' && Number.parseFloat(cs.outlineWidth) * zoom >= 1.9) || cs.boxShadow !== 'none';
        return {
            inside: host.contains(el),
            onScreen: r.width > 0 && r.height > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
            ringed,
            name: `${(el.getAttribute('aria-label') || el.innerText || el.className).trim().replace(/\s+/g, ' ').slice(0, 30)} [${cs.outlineStyle} ${cs.outlineWidth}]`,
        };
    }, root);
}

/**
 * Every visible control under `root` (buttons, tabs, selects, the quantity
 * spinbutton) as boxes, and the smallest text drawn there in CSS px: the used
 * font size times what the zoom or transform above `root` does to it (read
 * off `root`'s own box, which is large enough that layout rounding is lost).
 */
function readSurface(page: Page, root: string): Promise<{ controls: Box[]; minText: number; minTextWhat: string }> {
    return page.evaluate(sel => {
        const controls: { name: string; x: number; y: number; w: number; h: number }[] = [];
        const shown = (el: Element) => {
            for (let n: Element | null = el; n; n = n.parentElement) {
                const cs = getComputedStyle(n);
                if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
            }
            return true;
        };
        let minText = Infinity;
        let minTextWhat = '';
        for (const host of document.querySelectorAll<HTMLElement>(sel)) {
            const scale = host.offsetHeight > 0 ? host.getBoundingClientRect().height / host.offsetHeight : 1;
            for (const el of host.querySelectorAll('button, select, input, [role="tab"], [role="spinbutton"]')) {
                const r = el.getBoundingClientRect();
                if (r.width < 1 || r.height < 1 || !shown(el) || el.closest('.sr-only')) continue;
                const name = (el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.className).trim().replace(/\s+/g, ' ').slice(0, 40);
                controls.push({ name: `"${name}"`, x: r.x, y: r.y, w: r.width, h: r.height });
            }
            const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                const text = n.textContent?.trim();
                const el = n.parentElement;
                if (!text || !el || el.closest('.sr-only, [hidden]') || !shown(el)) continue;
                const range = document.createRange();
                range.selectNodeContents(n);
                const box = range.getBoundingClientRect();
                if (box.width < 1 || box.height < 1) continue;
                const px = Number.parseFloat(getComputedStyle(el).fontSize) * scale;
                if (px < minText) {
                    minText = px;
                    minTextWhat = text.slice(0, 30);
                }
            }
        }
        return { controls, minText, minTextWhat };
    }, root);
}

test('decorating in 2D held upright: the browser is a sheet under the canvas, every control and tile a finger\'s, focus on screen', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets(['objects/Chair_Wood.None.png']);
    const restore = page.viewportSize();
    const cdp = await page.context().newCDPSession(page);
    try {
        await phoneAtCamp(page, cdp);
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            for (const id of ['chair_wood', 'table', 'bed', 'bookshelf', 'lamp', 'crate']) await api.addToBag(id, 1);
        });
        await setShape(page, cdp, UPRIGHT);
        await decorateTheCabin(page, cdp, '2d');
        const root = '.cdk-overlay-container .palette-frame.band-sheet';
        const sheet = page.locator('.cdk-overlay-container .palette-frame.band-sheet');
        await expect(sheet, 'the 2D browser is the band sheet, out of the canvas strip').toBeVisible();
        await expect(page.locator('app-ui-overlay .palette-frame')).toHaveCount(0);
        // A finger's tap on the room's line, which is no control: the input
        // device is touch from here, as the phone's is, so no key cue is drawn
        // (and the header row, its cues gone, settles to its touch width).
        await tap(cdp, sheet.locator('.status'));
        await settled(page);
        await expect(sheet).not.toHaveClass(/bag-shut/);
        const s = (await sheet.boundingBox())!;
        const { insets, width, height } = UPRIGHT;
        // Under the deck's shoulder row, inside the safe area.
        const shoulder = await page.locator('app-touch-controls').getByRole('button', { name: /^(L|R|Start) button/ }).evaluateAll(els => Math.max(...els.map(el => el.getBoundingClientRect().bottom)));
        expect(s.y, 'the sheet keeps L / START / R uncovered').toBeGreaterThanOrEqual(shoulder - 0.5);
        expect(s.x).toBeGreaterThanOrEqual(insets.left - 0.5);
        expect(s.x + s.width).toBeLessThanOrEqual(width - insets.right + 0.5);
        expect(s.y + s.height, 'the sheet stops at the home indicator').toBeLessThanOrEqual(height - insets.bottom + 0.5);
        expect(s.y + s.height, 'and runs down to it').toBeGreaterThanOrEqual(height - insets.bottom - 2);
        // On top of the stick and the face buttons it covers: a tap there is the sheet's.
        const onTop = await page.evaluate(() => {
            const a = document.querySelector('app-touch-controls [aria-label^="A button"]')!.getBoundingClientRect();
            return !!document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2)?.closest('.palette-frame');
        });
        expect(onTop, 'the sheet is over the face buttons').toBe(true);
        const surface = await readSurface(page, root);
        expect(surface.controls.length, 'the sheet has its controls').toBeGreaterThan(8);
        expect(faults(surface.controls, UPRIGHT).filter(f => !f.includes('overlaps')), 'every control in the 2D sheet').toEqual([]);
        expect(faults(surface.controls, UPRIGHT, { size: false }), 'no two controls overlap').toEqual([]);
        expect(surface.minText, `the smallest text in the sheet ("${surface.minTextWhat}")`).toBeGreaterThanOrEqual(12 - 0.05);
        const tiles = await sheet.locator('.row-button').evaluateAll(els => els.map(el => el.getBoundingClientRect().height));
        expect(tiles.length, 'the list shows at least three tiles').toBeGreaterThanOrEqual(3);
        for (const h of tiles) expect(h, 'a 2D tile is 64 px').toBeGreaterThanOrEqual(64 - 0.5);
        await testInfo.attach('upright-decorating-2d', { body: await page.screenshot(), contentType: 'image/png' });

        // The keyboard walk: Tab from the tab strip through the sheet, the
        // focus always inside it, on screen and ringed.
        await sheet.getByRole('tab', { name: /Furniture/ }).focus();
        for (let i = 0; i < 6; i++) {
            const at = await focusShown(page, '.cdk-overlay-container .palette-frame.band-sheet');
            expect(at.inside && at.onScreen && at.ringed, `focus at step ${i} ("${at.name}") is in the sheet, on screen and ringed`).toBe(true);
            await page.keyboard.press('Tab');
            if (!(await focusShown(page, '.cdk-overlay-container .palette-frame.band-sheet')).inside) break;
        }

        // A piece taken: the Bag shuts to the header row, content-sized under
        // the shoulder row, and the stick and the face buttons are free again.
        // (The keys made the device a keyboard again: a touch on the room's
        // line first, so the cues the keys brought back go before the tap;
        // the walk may have moved the strip on, so Furniture again.)
        await tap(cdp, sheet.locator('.status'));
        await settled(page);
        await tap(cdp, sheet.getByRole('tab', { name: /Furniture/ }));
        await expect(sheet.getByRole('tab', { name: /Furniture/ })).toHaveAttribute('aria-selected', 'true');
        await tap(cdp, sheet.locator('.row-button').first());
        await expect(sheet).toHaveClass(/bag-shut/);
        const shut = (await sheet.boundingBox())!;
        const a = (await page.locator('app-touch-controls').getByRole('button', { name: /^A button/ }).boundingBox())!;
        expect(shut.y + shut.height, 'the shut Bag stands clear of the face buttons').toBeLessThanOrEqual(a.y);
        const header = await readSurface(page, '.cdk-overlay-container .palette-frame.band-sheet');
        expect(faults(header.controls, UPRIGHT), 'the shut Bag\'s header row').toEqual([]);
    } finally {
        await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.close()).catch(() => undefined);
        await phoneOff(page, cdp, restore);
    }
    // A desktop is untouched: the panel is back over the canvas, no sheet.
    await expect(async () => {
        expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.open())).toBe(true);
    }).toPass({ timeout: 30_000 });
    await expect(page.locator('app-ui-overlay app-home-editor .palette-frame')).toBeVisible();
    await expect(page.locator('.cdk-overlay-container .palette-frame')).toHaveCount(0);
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.close());
});

test('Kangaskhan Storage on its side: inside the safe area, 44 px controls, three rows of tiles at 844x390, focus on screen', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets();
    const restore = page.viewportSize();
    const cdp = await page.context().newCDPSession(page);
    const dialog = page.getByRole('dialog', { name: 'Kangaskhan Storage' });
    const root = 'app-storage-dialog';
    try {
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            for (const id of ['oran_berry', 'pecha_berry', 'big_apple', 'reviver_seed', 'escape_orb', 'blast_seed', 'sleep_seed', 'heal_seed']) await api.addToBag(id, 2);
        });
        /** The shelf's rows wholly inside its window, once the window has settled. */
        const rowsShown = async (): Promise<number> => {
            const grid = dialog.locator('[data-pmd-icon-window]:visible');
            await expect(grid.locator('.pmd-item-tile').first()).toBeVisible();
            let rows = 0;
            let last = '';
            await expect.poll(async () => {
                await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
                const read = await grid.evaluate(el => {
                    const box = el.getBoundingClientRect();
                    const whole = [...el.querySelectorAll('.grid-row')].filter(row => {
                        const r = row.getBoundingClientRect();
                        return r.height > 0 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
                    }).length;
                    return { whole, window: el.getAttribute('data-pmd-icon-window'), cols: el.getAttribute('data-pmd-tile-cols') };
                });
                rows = read.whole;
                const now = JSON.stringify(read);
                const same = now === last && read.cols !== null && Number(read.window?.split('x')[0]) === Number(read.cols);
                last = now;
                return same;
            }, { message: 'the shelf settles', timeout: 30_000 }).toBe(true);
            return rows;
        };
        for (const shape of SIDEWAYS) {
            await setShape(page, cdp, shape);
            await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('storage'));
            await expect(dialog).toBeVisible();
            // A finger's tap: the input device is touch from here.
            await tap(cdp, dialog.getByRole('tab', { name: 'Your bag' }));
            const bagRows = await rowsShown();
            const surface = await readSurface(page, root);
            const pane = (await page.locator('.cdk-overlay-pane:has(app-storage-dialog)').boundingBox())!;
            const { insets, width, height } = shape;
            expect(pane.x, `the dialog's left at ${shape.name}`).toBeGreaterThanOrEqual(insets.left - 0.5);
            expect(pane.x + pane.width, `the dialog's right at ${shape.name}`).toBeLessThanOrEqual(width - insets.right + 0.5);
            expect(pane.y + pane.height, `the dialog's bottom at ${shape.name}`).toBeLessThanOrEqual(height - insets.bottom + 0.5);
            expect(faults(surface.controls, shape), `storage's controls at ${shape.name}`).toEqual([]);
            const want = shape.height >= 390 ? 3 : 2;
            expect(bagRows, `rows of tiles on the bag's shelf at ${shape.name}`).toBeGreaterThanOrEqual(want);
            const tile = (await dialog.locator('.pmd-item-tile').first().boundingBox())!;
            expect(tile.height, `a tile is a finger's at ${shape.name}`).toBeGreaterThanOrEqual(44 - 0.5);
            testInfo.annotations.push({ type: 'storage rows', description: `${shape.name}: ${bagRows} rows of tiles on the bag's shelf` });
            if (shape === SIDEWAYS[0]) await testInfo.attach('storage-844x390', { body: await page.screenshot(), contentType: 'image/png' });
            if (shape === SIDEWAYS[2]) {
                // The keyboard walk: Tab round the dialog, the focus always
                // inside it, on screen and ringed.
                await dialog.getByRole('tab', { name: 'Your bag' }).focus();
                for (let i = 0; i < 12; i++) {
                    const at = await focusShown(page, '.cdk-overlay-pane:has(app-storage-dialog)');
                    expect(at.inside && at.onScreen && at.ringed, `focus at step ${i} ("${at.name}") at ${shape.name}`).toBe(true);
                    await page.keyboard.press('Tab');
                }
                // A touch on the counters (no control) first: the keys
                // brought the key cues back, and a touch takes them away.
                await tap(cdp, dialog.locator('.section').first());
                await rowsShown();
            }
            // Closed by touch, on its own X.
            await tap(cdp, dialog.getByRole('button', { name: 'Close', exact: true }));
            await expect(dialog).toHaveCount(0);
        }
    } finally {
        await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs()).catch(() => undefined);
        await phoneOff(page, cdp, restore);
    }
});
