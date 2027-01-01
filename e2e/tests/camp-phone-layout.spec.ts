import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { waitForPlayerControl } from '../helpers/walk';
import EN from '../../public/i18n/en.json';
import ES from '../../public/i18n/es.json';
import JA from '../../public/i18n/ja.json';

/**
 * The base camp and the West Road's own plot on a PHONE, upright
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
 *   is a 44 px target, with the longest song name of each language on the
 *   home's song button and with one longer than any, which ends in an
 *   ellipsis (here at 667x375 on its side too);
 * - the chat, opened by touch, has a usable height, its transcript at least
 *   `MIN_LOG_PX` tall (`MIN_LOG_SIDEWAYS_PX` on its side), on top where it
 *   stands; on its side it opens where its icon was, over none of the deck's
 *   buttons (beside L at 844x300, which has no height over it);
 * - the 3D camp's icon row is a carousel of two between 44 px arrows, slid
 *   by a tap and by the focus walk, at rest at once with reduced motion;
 *   real keys walk it (ticket 5258): F6 to its first icon, the arrows along
 *   it with the leader standing still, Escape back out, and Tab reaches it
 *   with no menu opening (Escape is the menu's key);
 * - Kangaskhan Storage on its side (ticket 5245): the dialog inside the safe
 *   area, every control 44 px, and its list at least three rows of tiles at
 *   844x390 (two at 844x300); the keyboard's focus stays visible there too.
 *   The dialog fills the phone there (the frame's fill mode, owner
 *   2026-12-01): only the title and the X are fixed and the rest scrolls as
 *   one column, so a control is in reach when scrolling brings it wholly
 *   into the safe area, clear of the title (`reachFaults`), while sizes and
 *   overlaps are judged where the controls lie. The shelf takes what the
 *   screen has left (`fillBody="rest"`), so the first screen holds those
 *   rows AND "Store or refill", with no scrolling.
 *
 * The arithmetic is unit specs': the chat's side panel and icon
 * (`chat-widget.component.spec.ts`), the stacking scale
 * (`ui-scale.config.spec.ts`), storage's short layout
 * (`storage-dialog.component.spec.ts`, `item-tile-fit.spec.ts`) and the
 * carousel's numbers (`view-3d-camera-tools.component.spec.ts`). Two
 * pictures: landscape idle and storage at 844x390.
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
/** A small phone on its side, where the dock's row has the least room. */
const SMALL_SIDEWAYS: readonly Shape[] = [
    { name: '667x375 notch left', width: 667, height: 375, insets: { top: 0, right: 0, bottom: 21, left: 47 } },
    { name: '667x375 notch right', width: 667, height: 375, insets: { top: 0, right: 47, bottom: 21, left: 0 } },
];

/** Every label the home's song button can have, a list per language, as `HomeSongService.buttonLabel` writes them. */
const SONG_LABELS: readonly (readonly string[])[] = [EN, ES, JA].map(({ story: { home: { song } } }) =>
    [song.title, ...Object.values(song.name).map(name => song.button.replace('{{song}}', name))]);
/** Longer than any song: what the dock does with a label it has no room for. */
const ENDLESS_LABEL = SONG_LABELS[0].join(' ');

/** The open chat's transcript, the room it has at the least: four lines of the log. */
const MIN_LOG_PX = 96;
/** On its side the chat opens over L (owner 2026-12-24), which leaves the transcript nearly three; it scrolls. */
const MIN_LOG_SIDEWAYS_PX = 64;

interface Box { readonly name: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/**
 * Every visible HUD control over the game, one box each: the dock's, the
 * deck's (the stick's base too), the HUD overlay's, a 3D walk view's and the
 * open chat panel as one box. A control in a full view, or under one, is not
 * the HUD's.
 */
function readHud(page: Page): Promise<Box[]> {
    return page.evaluate(() => {
        const hosts = 'app-hud-dock, app-touch-controls, app-ui-overlay, app-camp-3d-walk-host, app-chat-widget';
        const fullView = document.querySelector('app-full-view');
        const boxes: { name: string; x: number; y: number; w: number; h: number }[] = [];
        const shown = (el: Element) => {
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) return null;
            for (let n: Element | null = el; n; n = n.parentElement) {
                const cs = getComputedStyle(n);
                if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return null;
                // Scrolled out of a clipping box (the 3D row's carousel): not on screen.
                if (n !== el && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible')) {
                    const c = n.getBoundingClientRect();
                    if (r.right <= c.left + 1 || r.left >= c.right - 1 || r.bottom <= c.top + 1 || r.top >= c.bottom - 1) return null;
                }
            }
            return r;
        };
        const panel = document.querySelector('.chat-panel:not(.resting)');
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
    // A finger lands where it is put, on whatever is drawn there: a target
    // scrolled under a pinned title, or out of the screen, is not tapped,
    // something else is (a backdrop's tap closes its dialog). Say so here
    // rather than three steps later.
    const lands = await target.evaluate((el, at) => {
        const hit = document.elementFromPoint(at.x, at.y);
        return !!hit && (hit === el || el.contains(hit)) ? '' : (hit ? `${hit.tagName.toLowerCase()}.${hit.className}` : 'nothing (off the screen)');
    }, point);
    expect(lands, `a tap at ${point.x.toFixed(0)},${point.y.toFixed(0)} lands on its target`).toBe('');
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

/**
 * The HUD with the widest of `labels` on the song button, and how the button
 * wears it. Which song plays goes by the hour and the player's choice, and a
 * language is a boot, so the words are put in the button here: it is their
 * width that is measured (nightly 2026-12-30). Written again until they hold,
 * since a song that starts meanwhile writes its own.
 */
async function withWidestSong(page: Page, labels: readonly string[]): Promise<{ boxes: Box[]; label: string; height: number; cut: boolean }> {
    const song = page.getByTestId('home-song');
    let boxes: Box[] = [];
    let label = '';
    await expect.poll(async () => {
        label = await song.evaluate((button, words) => {
            const node = [...button.childNodes].find(n => n.nodeType === Node.TEXT_NODE)!;
            const range = document.createRange();
            const widths = words.map(text => {
                node.textContent = text;
                range.selectNodeContents(node);
                return range.getBoundingClientRect().width;
            });
            return node.textContent = words[widths.indexOf(Math.max(...widths))];
        }, labels);
        boxes = await settled(page);
        return (await song.textContent()) === label;
    }, { message: 'the song button wears the widest label' }).toBe(true);
    const worn = await song.evaluate(button => ({
        height: button.getBoundingClientRect().height,
        cut: button.scrollWidth > button.clientWidth && getComputedStyle(button).textOverflow === 'ellipsis',
    }));
    return { boxes, label, ...worn };
}

/** What is wrong with these boxes on this screen, in words; empty is right. */
function faults(boxes: readonly Box[], shape: Shape, { size = true, place = true } = {}): string[] {
    const { width: vw, height: vh, insets } = shape;
    const out: string[] = [];
    for (const b of boxes) {
        if (!place) {
            if (size && b.name !== 'the open chat panel' && Math.min(b.w, b.h) < 44 - 0.5) out.push(`${b.name} is ${b.w.toFixed(0)}x${b.h.toFixed(0)}, under 44 px`);
            continue;
        }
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
        for (const shape of [...SHAPES, ...SMALL_SIDEWAYS]) {
            await setShape(page, cdp, shape);
            const boxes = await settled(page);
            // The deck and the chat's way in, at least, on every screen.
            expect(boxes.some(b => b.name.startsWith('app-touch-controls')), `the deck is up at ${shape.name}`).toBe(true);
            expect(boxes.some(b => b.name.startsWith('app-hud-dock')), `the dock is up at ${shape.name}`).toBe(true);
            if (shape === SIDEWAYS[0]) await testInfo.attach('landscape-idle', { body: await page.screenshot(), contentType: 'image/png' });
            for (const labels of [...SONG_LABELS, [ENDLESS_LABEL]]) {
                const { boxes: worn, label, height, cut } = await withWidestSong(page, labels);
                expect(faults(worn, shape), `the camp's HUD at ${shape.name} with "${label}"`).toEqual([]);
                await expect(page.getByRole('button', { name: label, exact: true }), 'the whole label is the button\'s name').toBeVisible();
                expect(height, `"${label}" is on one line at ${shape.name}`).toBeLessThan(44 + 1);
                expect(cut, `"${label}" ends in an ellipsis at ${shape.name}`).toBe(label === ENDLESS_LABEL);
            }
        }
    } finally {
        await phoneOff(page, cdp, restore);
    }
});

test('the chat opened by touch has a usable height on every screen, clear of the deck on its side', async ({ game }) => {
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
            const panel = page.locator('.chat-panel:not(.resting)');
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
                return { x: r.x, y: r.y, w: r.width, h: r.height, log: Math.max(log.height, Number.isFinite(grow) ? grow : log.height), onTop: !!hit && el.contains(hit) };
            });
            const { insets, height } = shape;
            expect(read.log, `the open transcript's room at ${shape.name} is ${read.log.toFixed(0)} px`).toBeGreaterThanOrEqual(sideways ? MIN_LOG_SIDEWAYS_PX : MIN_LOG_PX);
            expect(read.onTop, `the open chat is on top at ${shape.name}`).toBe(true);
            expect(faults([{ name: 'the open chat panel', ...read }], shape), `the open chat at ${shape.name}`).toEqual([]);
            if (sideways) {
                const deck = (await readHud(page)).filter(b => b.name.startsWith('app-touch-controls'));
                expect(deck.length, `the deck is up at ${shape.name}`).toBeGreaterThan(0);
                const covered = deck.filter(b => b.x < read.x + read.w && read.x < b.x + b.w && b.y < read.y + read.h && read.y < b.y + b.h);
                expect(covered.map(b => b.name), `the deck's buttons under the open chat at ${shape.name}`).toEqual([]);
                if (height > 300) expect(read.x, `the open chat starts where its icon was at ${shape.name}`).toBeCloseTo(insets.left + 12, 0);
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

/**
 * The 3D camp's icon row on a phone (owner 2026-12-01: "showing 6 icons
 * horizontally blocks a lot of the top of the screen, maybe we should only
 * allow 2 at a time with scrolling/arrows to slide between"): two icons at
 * a time between two 44 px arrows, slid by a tap on an arrow and by the
 * focus walk (Tab), the focused icon always whole in view and ringed, and with reduced motion a
 * slide lands at once. The HUD around it is still clear of itself and the
 * notch. The numbers are `view-3d-camera-tools.component.spec.ts`'s.
 */
test('the 3D camp\'s icon row on a phone is a carousel of two, slid by touch and walked by real keys', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    const restore = page.viewportSize();
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await setShape(page, cdp, UPRIGHT);
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            api.pickTerrain('forest');
            api.home3dOverlay.enable();
            await api.setHomeTier(1);
            await api.openPlot();
        });
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && !!(window as any).__pmdTestApi.playerPos(), undefined, { timeout: 60_000 });
        await waitForPlayerControl(page);
        // The camp in 3D, by the dock's own button, as a player asks for it.
        await tap(cdp, page.locator('app-hud-dock').getByRole('button', { name: '3D view', exact: true }));
        const row = page.locator('app-camp-3d-walk-host app-view-3d-camera-tools');
        await expect(row).toBeVisible({ timeout: 30_000 });
        await page.waitForFunction(() => ((window as any).__pmdTestApi.camp3d?.state()?.frames ?? 0) > 1, undefined, { timeout: 30_000 });
        const readRow = () => row.evaluate(host => {
            const vp = host.querySelector('.lib-game-scroll-strip__viewport')!;
            const v = vp.getBoundingClientRect();
            const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
            const tools = [...host.querySelectorAll<HTMLElement>('button[data-command]')];
            return {
                row: box(host),
                scroll: vp.scrollLeft,
                arrows: [...host.querySelectorAll('.lib-game-scroll-strip__arrow')].filter(a => !(a as HTMLElement).hidden).map(box),
                shown: tools.filter(t => { const r = t.getBoundingClientRect(); return r.left >= v.left - 0.5 && r.right <= v.right + 0.5; }).map(t => t.dataset['command']!),
                count: tools.length,
            };
        });
        for (const shape of [UPRIGHT, SIDEWAYS[0], SIDEWAYS[2]]) {
            await setShape(page, cdp, shape);
            const boxes = await settled(page);
            await page.evaluate(() => document.querySelector('app-camp-3d-walk-host .lib-game-scroll-strip__viewport')!.scrollLeft = 0);
            await expect.poll(async () => (await readRow()).shown.length, { message: `two icons show at ${shape.name}` }).toBe(2);
            const before = await readRow();
            expect(before.count, 'the camp has more icons than the two it shows').toBeGreaterThan(2);
            expect(before.row.w, `the row is the carousel's width at ${shape.name}`).toBeLessThanOrEqual(196 + 1);
            expect(before.arrows.length, `two arrows at ${shape.name}`).toBe(2);
            for (const a of before.arrows) expect(Math.min(a.w, a.h), `an arrow is a finger's at ${shape.name}`).toBeGreaterThanOrEqual(44 - 0.5);
            // The HUD with the carousel in it: clear of itself and the notch, every target 44 px.
            expect(faults(boxes, shape), `the camp's 3D HUD at ${shape.name}`).toEqual([]);
            // A tap on the forward arrow slides on: two other icons show.
            await tap(cdp, row.locator('[data-lib-scroll-strip-next]'));
            await expect.poll(async () => {
                const now = await readRow();
                return now.shown.length === 2 && now.shown[0] !== before.shown[0];
            }, { message: `the arrow slides the row at ${shape.name}` }).toBe(true);
        }
        // The keyboard's way along the row, with real keys (ticket 5258).
        // Tab is the browser's (the town menu is Esc / START) and the row is
        // on its way like any control (F6 has no part in it since 2026-12-26):
        // the first icon, then Tab again for each of the rest, slid whole into
        // view and ringed. Each icon has a key and a pad button of its own as
        // well (`CAMP_3D_CAMERA_COMMANDS`).
        const count = (await readRow()).count;
        const focusAt = () => row.evaluate(host => {
            const el = document.activeElement as HTMLElement;
            const v = host.querySelector('.lib-game-scroll-strip__viewport')!.getBoundingClientRect();
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return {
                inRow: host.contains(el),
                command: el.dataset['command'] ?? '',
                whole: r.left >= v.left - 0.5 && r.right <= v.right + 0.5,
                ringed: (cs.outlineStyle !== 'none' && Number.parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none',
            };
        });
        const start = await page.evaluate(() => (window as any).__pmdTestApi.playerPos());
        for (let i = 0; i < 40 && !(await focusAt()).command; i++) await page.keyboard.press('Tab');
        const seen: string[] = [];
        for (let i = 0; i < count; i++) {
            if (i > 0) await page.keyboard.press('Tab');
            const at = await focusAt();
            expect(at.inRow, `Tab ${i} × past the first icon stays in the row`).toBe(true);
            expect(at.command, `focus ${i} is on an icon`).not.toBe('');
            expect(at.whole && at.ringed, `the focused "${at.command}" is whole in view and ringed`).toBe(true);
            seen.push(at.command);
        }
        expect(new Set(seen).size, 'Tab reached every icon in the row').toBe(count);
        // The leader stood still, and no menu opened.
        expect(await page.evaluate(() => (window as any).__pmdTestApi.playerPos())).toEqual(start);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.hubMenu().open)).toBe(false);
        // Escape is the menu's key: it opens the town menu, and closes it.
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.keyboard.press('Escape');
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.hubMenu().open), { message: 'Escape opens the town menu' }).toBe(true);
        await page.keyboard.press('Escape');
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.hubMenu().open)).toBe(false);
        // Reduced motion: a slide lands at once, no animation between.
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.evaluate(() => document.querySelector('app-camp-3d-walk-host .lib-game-scroll-strip__viewport')!.scrollLeft = 0);
        await expect.poll(async () => (await readRow()).scroll).toBe(0);
        await tap(cdp, row.locator('[data-lib-scroll-strip-next]'));
        const landed = (await readRow()).scroll;
        expect(landed, 'the row slid').toBeGreaterThan(0);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        expect((await readRow()).scroll, 'and was already at rest').toBe(landed);
    } finally {
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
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

/**
 * Where a dialog fills a phone's screen (`PmdDialogFrameComponent`'s fill
 * mode, owner 2026-12-01), only the title and the X stay put and everything
 * else scrolls as one column. So a control there is IN REACH when scrolling
 * brings it wholly inside the safe area, clear of the pinned title, and a
 * finger at its middle lands on it; the title and the X are on screen in the
 * safe area however far the column is scrolled. Each control in `root` is
 * scrolled into view in turn (every scroller around it, the column and the
 * detail pane's own) and read there; the X is read where it stands. Every
 * scroller is put back where it was. What is wrong, in words; empty is right.
 */
function reachFaults(page: Page, root: string, shape: Shape): Promise<string[]> {
    return page.evaluate(({ sel, insets }) => {
        const host = document.querySelector(sel)!;
        const frame = host.querySelector<HTMLElement>('app-pmd-dialog-frame')!;
        const safe = { left: insets.left, top: insets.top, right: innerWidth - insets.right, bottom: innerHeight - insets.bottom };
        const out: string[] = [];
        const name = (el: Element) => (el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.className).trim().replace(/\s+/g, ' ').slice(0, 40);
        const box = (r: DOMRect) => `${r.left.toFixed(1)},${r.top.toFixed(1)} to ${r.right.toFixed(1)},${r.bottom.toFixed(1)}`;
        const inside = (r: DOMRect) => r.left >= safe.left - 0.5 && r.top >= safe.top - 0.5 && r.right <= safe.right + 0.5 && r.bottom <= safe.bottom + 0.5;
        const lands = (el: Element, r: DOMRect) => {
            const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            return !!hit && (hit === el || el.contains(hit));
        };
        const shown = (el: Element) => {
            for (let n: Element | null = el; n; n = n.parentElement) {
                const cs = getComputedStyle(n);
                if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
            }
            return true;
        };
        // The pinned title: the row the frame makes sticky (the heading, or the row holding it).
        const title = [...frame.querySelectorAll<HTMLElement>('.frame-head *')].find(el => getComputedStyle(el).position === 'sticky');
        const close = frame.querySelector<HTMLElement>('[data-pmd-frame-close]');
        if (!title) out.push('no pinned title');
        if (!close) out.push('no X');
        const scrollers = [...frame.querySelectorAll<HTMLElement>('*')].filter(el => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
        const kept = scrollers.map(el => [el, el.scrollTop, el.scrollLeft] as const);
        const controls = [...frame.querySelectorAll<HTMLElement>('button, select, input, [role="tab"], [role="spinbutton"]')].filter(el => {
            const r = el.getBoundingClientRect();
            return r.width >= 1 && r.height >= 1 && shown(el) && !el.closest('.sr-only') && el !== close;
        });
        const fixed = () => {
            for (const [what, el] of [['the title', title], ['the X', close]] as const) {
                if (!el) continue;
                const r = el.getBoundingClientRect();
                if (!inside(r)) return `${what} at ${box(r)} has left the safe area`;
                if (el === close && !lands(el, r)) return 'a tap on the X lands on something else';
            }
            return '';
        };
        for (const el of controls) {
            el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
            const r = el.getBoundingClientRect();
            const under = title ? title.getBoundingClientRect().bottom : safe.top;
            const what = `"${name(el)}" scrolled into view`;
            if (!inside(r)) out.push(`${what} at ${box(r)} is not wholly inside the safe area`);
            else if (r.top < under - 0.5) out.push(`${what} at ${box(r)} is under the pinned title (bottom ${under.toFixed(1)})`);
            else if (!lands(el, r)) out.push(`${what}: a tap at its middle lands on something else`);
            const pinned = fixed();
            if (pinned) out.push(`with "${name(el)}" in view, ${pinned}`);
        }
        if (close && !inside(close.getBoundingClientRect())) out.push(`the X at ${box(close.getBoundingClientRect())} is not inside the safe area`);
        for (const [el, top, left] of kept) {
            el.scrollTop = top;
            el.scrollLeft = left;
        }
        return out;
    }, { sel: root, insets: shape.insets });
}

/**
 * The first screen, the column at its top: the rows of tiles wholly inside
 * the safe area and clear of the pinned title, and whether the
 * "Store or refill" button is wholly there too, a tap at its middle landing on it.
 */
function readFirstScreen(page: Page, shape: Shape): Promise<{ scrolled: number; rows: number; pack: string }> {
    return page.evaluate(insets => {
        const frame = document.querySelector<HTMLElement>('app-storage-dialog app-pmd-dialog-frame')!;
        const column = frame.querySelector<HTMLElement>('.frame-column')!;
        const title = [...frame.querySelectorAll<HTMLElement>('.frame-head *')].find(el => getComputedStyle(el).position === 'sticky');
        const top = Math.max(insets.top, title?.getBoundingClientRect().bottom ?? 0);
        const bottom = innerHeight - insets.bottom;
        const grid = frame.querySelector('[data-pmd-icon-window]')!.getBoundingClientRect();
        const rows = [...frame.querySelectorAll('[data-pmd-icon-window] .grid-row')].filter(row => {
            const r = row.getBoundingClientRect();
            return r.height > 0 && r.top >= Math.max(top, grid.top) - 0.5 && r.bottom <= Math.min(bottom, grid.bottom) + 0.5;
        }).length;
        const button = frame.querySelector<HTMLElement>('.pack-bag');
        let pack = 'missing';
        if (button) {
            const r = button.getBoundingClientRect();
            const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            pack = r.top < top - 0.5 || r.bottom > bottom + 0.5 || r.left < insets.left - 0.5 || r.right > innerWidth - insets.right + 0.5
                ? `at ${r.top.toFixed(1)} to ${r.bottom.toFixed(1)}, the first screen is ${top.toFixed(1)} to ${bottom.toFixed(1)}`
                : !!hit && button.contains(hit) ? 'in view' : 'covered';
        }
        return { scrolled: column.scrollTop, rows, pack };
    }, shape.insets);
}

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
            // Sizes and overlaps where the controls lie; the safe area for
            // each where scrolling the column brings it (reachFaults).
            expect(faults(surface.controls, shape, { place: false }), `storage's controls at ${shape.name}`).toEqual([]);
            expect(await reachFaults(page, root, shape), `storage's controls in reach at ${shape.name}`).toEqual([]);
            const want = shape.height >= 390 ? 3 : 2;
            expect(bagRows, `rows of tiles on the bag's shelf at ${shape.name}`).toBeGreaterThanOrEqual(want);
            // The first screen, as the dialog opens: those rows AND the
            // "Store or refill" button, with no scrolling (the shelf takes what the
            // screen has left, the frame's fillBody="rest").
            const first = await readFirstScreen(page, shape);
            expect(first.scrolled, `the column opens at its top at ${shape.name}`).toBe(0);
            expect(first.rows, `rows of tiles on the first screen at ${shape.name}`).toBeGreaterThanOrEqual(want);
            expect(first.pack, `"Store or refill" on the first screen at ${shape.name}`).toBe('in view');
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
