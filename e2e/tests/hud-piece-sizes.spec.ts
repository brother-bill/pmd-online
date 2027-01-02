import type { Page } from '@playwright/test';
import { BALANCE } from '@pmd-app/shared/config/balance.config';
import { UI_TARGET_MIN_PX } from '@pmd-app/shared/config/ui-scale.config';
import { DUNGEON_ASSETS, enterDungeon, openApp, playFromMenu, waitForHub } from '../helpers/boot';
import { takeTurn, waitForPointerReady } from '../helpers/dungeon-turn';
import { expect, test } from '../helpers/fixtures';
import { installVirtualPad, pressPadButton, restoreVirtualPad } from '../helpers/kitchen-input';

/**
 * The dungeon's log and move bar made narrow by the player (owner 2026-12-31):
 * by the mouse on a small laptop, where the log then leaves its line over the
 * bar for the corner beside it, and by the pad and the keyboard at 1920x1080. A move left
 * out of sight still works, the sizes outlive a reload, and Settings puts both
 * back.
 *
 * It needs a browser: the pointer's capture, the CSS that lays the cards and
 * the log's rows out at those widths, and the two pieces measuring each other.
 * Each step of the widths is `bar-size.spec.ts` and `panel-corner.spec.ts`.
 */
const SETTINGS = 'pmd:ui-settings';
const LAPTOP = { width: 1366, height: 768 };
const DESKTOP = { width: 1920, height: 1080 };
const MOVES = ['Thunderbolt', 'Double-Edge', 'Quick Attack', 'Thunder Wave'];
const PIECES = {
    party: '.side-wrap', vitals: '.vitals', floor: 'app-dungeon-floor-pill .pill', map: '.minimap-plate',
    requests: '.tracker', face: '.toolbar', bar: '.bottom-bar', log: '.chat-panel',
};

test.describe.configure({ mode: 'serial' });

/** The HUD's boxes once three frames agree, and what is wrong with them in words. */
function read(page: Page) {
    return page.evaluate(async ({ pieces, floor }) => {
        const all = () => Object.values(pieces).map(selector => document.querySelector(selector)?.getBoundingClientRect());
        const key = () => [...document.querySelectorAll('.bottom-bar *, .chat-panel, .side-wrap')].map(el => {
            const r = el.getBoundingClientRect();
            return [r.left, r.top, r.width, r.height].map(Math.round).join();
        }).join(';');
        for (let last = '', same = 0; same < 3; ) {
            await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
            const now = key();
            same = now === last ? same + 1 : 0;
            last = now;
        }
        const wrong: string[] = [];
        const names = Object.keys(pieces);
        const boxes = all();
        boxes.forEach((a, i) => {
            if (!a || a.width === 0) return void wrong.push(`${names[i]} is not drawn`);
            if (a.left < -0.5 || a.top < -0.5 || a.right > innerWidth + 0.5 || a.bottom > innerHeight + 0.5) wrong.push(`${names[i]} is off the screen`);
            boxes.slice(i + 1).forEach((b, j) => {
                if (b && Math.min(a.right - b.left, b.right - a.left, a.bottom - b.top, b.bottom - a.top) > 1) wrong.push(`${names[i]} is over ${names[i + 1 + j]}`);
            });
        });
        const controls = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
            .map(el => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 0);
        const held = [
            ...controls('.chat-panel button:not(.line), .chat-panel input').map(each => ({ ...each, box: boxes[7]! })),
            ...controls('.bottom-bar button:not(.bar-handle), .bottom-bar .card').map(each => ({ ...each, box: boxes[6]! })),
        ];
        for (const { el, r, box } of held) {
            if (r.width < floor - 0.1 || r.height < floor - 0.1) wrong.push(`${el.className} is ${r.width}x${r.height}`);
            if (r.left < box.left - 1 || r.right > box.right + 1) wrong.push(`${el.className} is outside its panel`);
        }
        held.forEach(({ el, r }, i) => held.slice(i + 1).forEach(({ el: other, r: o }) => {
            if (Math.min(r.right - o.left, o.right - r.left, r.bottom - o.top, o.bottom - r.top) > 1) wrong.push(`${el.className} is over ${other.className}`);
        }));
        const footer = controls('.chat-panel .input-row :is(button, input)').map(({ r }) => r.height);
        if (Math.max(...footer) - Math.min(...footer) > 0.5) wrong.push(`the log's footer is uneven: ${footer.join(', ')}`);
        const { left, top, right, bottom, width } = boxes[7]!;
        const round = (r: DOMRect) => ({ left: Math.round(r.left), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) });
        return {
            wrong,
            slots: controls('.bottom-bar .card[data-slot]').map(({ el }) => el.dataset['slot']).join(''),
            bar: { left: boxes[6]!.left, right: boxes[6]!.right, bottom: boxes[6]!.bottom },
            log: { left, top, right, bottom, width },
            party: boxes[0]!.left,
            map: round(boxes[3]!),
            requests: round(boxes[4]!),
            stand: Object.fromEntries(names.map((name, i) => [name, round(boxes[i]!)])),
        };
    }, { pieces: PIECES, floor: UI_TARGET_MIN_PX });
}

async function drag(page: Page, selector: string, dx: number): Promise<void> {
    const box = (await page.locator(selector).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y);
    await page.mouse.move(x + dx, y);
    await page.mouse.up();
    // Off the HUD, so no tooltip stands over it.
    await page.mouse.move(700, 330);
}

/** Press the handle, step it `presses` times and press it again, as a keyboard player does. */
async function stepHandle(page: Page, selector: string, key: string, presses: number): Promise<void> {
    const handle = page.locator(selector);
    await handle.focus();
    await page.keyboard.press('Enter');
    await expect(handle).toHaveAttribute('aria-pressed', 'true');
    for (let i = 0; i < presses; i++) await page.keyboard.press(key);
    await page.keyboard.press('Enter');
    await expect(page.locator(selector)).toHaveAttribute('aria-pressed', 'false');
}

/** The pad's standard mapping (`LibGamepadButton`). */
const PAD = { A: 0, B: 1, R3: 11, DOWN: 13, RIGHT: 15 } as const;

/**
 * The bar's handle by a pad alone: R3 to the move cards, down to the handle, A
 * grabs it and the d-pad steps it; B puts it back, a second A keeps it.
 */
async function sizeByPad(page: Page, keep: boolean): Promise<void> {
    // One frame: seen by the poller, and the furthest from the handle's repeat on a slow machine.
    const press = (button: number) => pressPadButton(page, button, 1);
    const focusOn = (selector: string) => page.evaluate(s => !!document.activeElement?.matches(s), selector);
    for (let i = 0; i < 8 && !(await focusOn('.bottom-bar .card')); i++) await press(PAD.R3);
    await press(PAD.DOWN);
    await expect.poll(() => focusOn('.bar-handle'), { message: 'down from a move card is the handle' }).toBe(true);
    const handle = page.locator('.bar-handle');
    await press(PAD.A);
    await expect(handle).toHaveAttribute('aria-pressed', 'true');
    const from = (await read(page)).bar.left;
    await press(PAD.RIGHT);
    await expect.poll(async () => (await read(page)).bar.left).toBeCloseTo(from + BALANCE.chatFloat.stepPx, 0);
    await press(keep ? PAD.A : PAD.B);
    await expect(handle).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await read(page)).bar.left).toBeCloseTo(from + (keep ? BALANCE.chatFloat.stepPx : 0), 0);
    await press(PAD.B);
}

async function floorUp(page: Page): Promise<void> {
    await enterDungeon(page);
    await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
    await waitForPointerReady(page);
}

/** The Dev tools hub's row: the only way in while `BALANCE.hudPieces.offered` is off. `?dev` by `replaceState`, as `map-browser.spec.ts`. */
async function openArrange(page: Page): Promise<void> {
    const dev = (on: boolean) => page.evaluate(value => {
        const url = new URL(window.location.href);
        if (value) url.searchParams.set('dev', '');
        else url.searchParams.delete('dev');
        history.replaceState(history.state, '', url);
    }, on);
    await dev(true);
    await expect(page.locator('app-debug-menu')).toBeAttached();
    await page.keyboard.press('F3');
    await page.getByTestId('dev-hub-tabs').getByRole('tab', { name: 'World' }).click();
    await page.getByTestId('dev-arrange-hud').press('Enter');
    await expect(page.getByTestId('dev-tools-hub')).toHaveCount(0);
    await expect(page.locator('app-hud-arrange-mode')).toBeVisible();
    await dev(false);
}

/** The log as a player who made it narrow at the bar's side finds it: flush left, on the bar's foot, clear of the bar. */
function expectBesideBar(at: Awaited<ReturnType<typeof read>>): void {
    expect(at.wrong).toEqual([]);
    expect(at.log.left, 'on the party panel\'s left line').toBeCloseTo(at.party, 0);
    expect(at.log.bottom, 'on the bar\'s foot').toBeCloseTo(at.bar.bottom, 0);
    expect(at.log.right).toBeLessThan(at.bar.left - 8);
}

/** Settings → Interface's two resets, from the floor's own menu. */
async function resetSizes(page: Page): Promise<void> {
    await waitForPointerReady(page);
    const menu = page.locator('app-dungeon-ground-menu .ground-menu');
    await page.keyboard.press('Escape');
    await menu.getByText('Options', { exact: true }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('tab', { name: 'Interface', exact: true }).press('Enter');
    for (const name of ['Reset chat position and size', 'Reset moves bar width']) {
        const reset = settings.getByRole('button', { name });
        if (await reset.isEnabled()) await reset.press('Enter');
        await expect(reset).toBeDisabled();
    }
    await settings.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(settings).toHaveCount(0);
    if (await menu.isVisible()) await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
}

test.describe('the log and the move bar made narrow', () => {
    /** What Settings held before: outside the save, and the reset leaves it alone. */
    let stored: string | null = null;
    let viewport = DESKTOP;

    test.beforeEach(async ({ game }) => {
        await game.skipWithoutAssets(DUNGEON_ASSETS);
        const { page } = game;
        stored = await page.evaluate(key => localStorage.getItem(key), SETTINGS);
        viewport = page.viewportSize() ?? DESKTOP;
        await page.evaluate(async moves => {
            const api = (window as any).__pmdTestApi;
            await api.updateRosterEntry((await api.saveLeader()).id, { moves });
        }, MOVES);
    });

    test.afterEach(async ({ game }) => {
        const sized = await game.page.evaluate(key => /"(chatLayout|hudPieces)"/.test(localStorage.getItem(key) ?? ''), SETTINGS);
        if (sized) await resetSizes(game.page);
        await game.page.evaluate(([key, value]) => (value === null ? localStorage.removeItem(key!) : localStorage.setItem(key!, value!)), [SETTINGS, stored]);
        await game.page.setViewportSize(viewport);
    });

    test('by the keyboard at 1920x1080: three moves, then two, and the fourth still works', async ({ game }) => {
        const { page } = game;
        await page.setViewportSize(DESKTOP);
        await floorUp(page);
        const own = await read(page);
        expect(own.slots).toBe('1234');

        await installVirtualPad(page);
        try {
            await sizeByPad(page, false);
            await sizeByPad(page, true);
        } finally {
            await restoreVirtualPad(page);
        }

        await stepHandle(page, '.bar-handle', 'Shift+ArrowRight', 7);
        await stepHandle(page, '.bar-handle', 'ArrowRight', 1);
        const three = await read(page);
        expect([three.slots, three.wrong]).toEqual(['123', []]);
        await stepHandle(page, '.bar-handle', 'Shift+ArrowRight', 8);
        await stepHandle(page, '.chat-panel .chat-resize', 'Shift+ArrowLeft', 8);
        const two = await read(page);
        expectBesideBar(two);
        expect(two.slots).toBe('12');
        expect(two.bar.right, 'the right edge stays').toBeCloseTo(own.bar.right, 0);
        expect(two.log.width).toBeGreaterThan(150);
        expect(two.log.width).toBeLessThan(170);

        // Escape puts a step back.
        const handle = page.locator('.bar-handle');
        await handle.focus();
        await page.keyboard.press('Enter');
        await expect(handle).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.press('Shift+ArrowLeft');
        await expect.poll(async () => (await read(page)).bar.left).toBeLessThan(two.bar.left - 1);
        await page.keyboard.press('Escape');
        await expect.poll(async () => (await read(page)).bar.left).toBeCloseTo(two.bar.left, 0);
        // And hands the game its keys.
        await page.keyboard.press('Escape');

        // The fourth move, out of sight: by its key, and in the wheel its button opens.
        const pp = page.locator('app-dungeon-move-wheel .spoke.left .pp');
        const left = async () => {
            await waitForPointerReady(page);
            await page.locator('.bottom-bar .more').click();
            const text = await pp.innerText();
            await page.keyboard.press('Escape');
            await expect(pp).toHaveCount(0);
            return Number(text.split('/')[0]);
        };
        const full = await left();
        expect(await takeTurn(page, () => page.keyboard.press('4'))).toBe(true);
        expect(await left(), 'the 4 key used the fourth move').toBe(full - 1);
    });

    test('the pieces moved in the arrange mode by the keyboard and the mouse, kept through a reload and apart from larger text, and reset (doc 116 §7)', async ({ game }) => {
        const { page } = game;
        await page.setViewportSize(DESKTOP);
        await floorUp(page);
        const own = await read(page);
        const mode = page.locator('app-hud-arrange-mode');
        const status = mode.getByRole('status');
        await openArrange(page);

        // The keyboard alone: down past the requests, and a step larger.
        await expect(mode.getByRole('button', { name: 'Minimap', exact: true })).toBeFocused();
        for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowDown');
        await expect(status).toHaveText('Minimap: Bottom right.');
        await page.keyboard.press('+');
        await expect(status).toHaveText(/^Minimap: 10\d%\.$/);
        const keyed = await read(page);
        expect(keyed.wrong).toEqual([]);
        expect(keyed.map.top).toBeGreaterThan(own.requests.bottom);
        expect(keyed.map.width).toBeGreaterThan(own.map.width + 20);
        expect(keyed.requests, 'nothing else moved').toEqual(own.requests);

        // The mouse: the requests let go on HP and Belly land beside them.
        const grab = (await mode.locator('[data-piece="requests"] .grab').boundingBox())!;
        await page.mouse.move(grab.x + 20, grab.y + 20);
        await page.mouse.down();
        await page.mouse.move(700, 300, { steps: 4 });
        await page.mouse.move(640, 60, { steps: 4 });
        await expect(mode.locator('.shadow')).toBeVisible();
        await page.mouse.up();
        await expect(mode.locator('.shadow')).toHaveCount(0);
        const dragged = await read(page);
        expect(dragged.wrong).toEqual([]);
        expect(dragged.requests.left).toBeLessThan(own.requests.left - 300);
        expect(dragged.map).toEqual(keyed.map);
        await mode.getByRole('button', { name: 'Undo' }).click();
        expect((await read(page)).requests).toEqual(own.requests);

        // The bar has its one place until the log, which the chat draws, is out of the corner.
        await mode.getByRole('button', { name: 'Moves and items bar' }).click();
        await expect(mode.getByRole('button', { name: 'Bottom left' })).toHaveAttribute('aria-disabled', 'true');
        await mode.getByRole('button', { name: 'Log', exact: true }).click();
        await mode.getByRole('button', { name: 'Top', exact: true }).press('Enter');
        await expect(status).toHaveText(/^Log: Top/);
        await mode.getByRole('button', { name: 'Moves and items bar' }).click();
        await mode.getByRole('button', { name: 'Bottom left' }).press('Enter');
        await expect(status).toHaveText('Moves and items bar: Bottom left.');
        const all = await read(page);
        // Not the bar's width: the leader of a page loaded anew has three moves.
        const stands = ({ map, requests, log, bar, wrong }: typeof all) => [map, requests, log, bar.left, wrong];
        expect(all.wrong).toEqual([]);
        expect([all.bar.left, all.bar.bottom]).toEqual([expect.closeTo(own.party, 0), expect.closeTo(own.bar.bottom, 0)]);
        expect(all.log.bottom).toBeLessThan(own.log.top);

        // The keys are the game's again after Done.
        await page.keyboard.press('Escape');
        await expect(mode).toHaveCount(0);
        expect(await takeTurn(page, () => page.keyboard.press('Space'))).toBe(true);

        await page.evaluate(() => (window as any).__pmdTestApi.leaveDungeon());
        await waitForHub(page);
        await page.evaluate(() => (window as any).__pmdTestApi.clearRunState());
        await openApp(page);
        await playFromMenu(page);
        await floorUp(page);
        expect(stands(await read(page))).toEqual(stands(all));

        // Larger text has an arrangement of its own, with nothing in it yet.
        const textSize = (size: number) => page.evaluate(to => (window as any).__pmdTestApi.uiScale(to), size);
        await textSize(1.5);
        const large = await read(page);
        expect(large.wrong).toEqual([]);
        expect(large.map.top).toBeLessThan(40);
        expect(large.bar.right).toBeGreaterThan(DESKTOP.width - 40);
        await textSize(1);
        expect(stands(await read(page))).toEqual(stands(all));

        await openArrange(page);
        await mode.getByRole('button', { name: 'Reset all' }).press('Enter');
        await mode.getByRole('button', { name: 'Done' }).press('Enter');
        await expect(mode).toHaveCount(0);
        const again = await read(page);
        expect([again.map, again.requests, again.bar.right, again.log.left, again.wrong]).toEqual([own.map, own.requests, own.bar.right, own.log.left, []]);

        // The log on a bar as wide as the screen is sized where it is.
        await textSize(1.5);
        const onBar = await read(page);
        await openArrange(page);
        await mode.getByRole('button', { name: 'Log', exact: true }).click();
        // The chat draws it, so each step is measured a frame later.
        for (let i = 0; i < 4; i++) {
            await page.keyboard.press('-');
            await read(page);
        }
        await expect(status).toHaveText(/^Width: 8\d%\.$/);
        await mode.getByRole('button', { name: 'Done' }).press('Enter');
        await expect(mode).toHaveCount(0);
        const sized = await read(page);
        expect(sized.log.width).toBeLessThan(onBar.log.width - 50);
        // Folded to its line there, two of its buttons stand past its end at its usual size too.
        expect([sized.log.left, sized.log.bottom, sized.wrong]).toEqual([onBar.log.left, onBar.log.bottom, onBar.wrong]);
        await openArrange(page);
        await mode.getByRole('button', { name: 'Reset all' }).press('Enter');
        await mode.getByRole('button', { name: 'Done' }).press('Enter');
        expect((await read(page)).log).toEqual(onBar.log);
        await textSize(1);
    });

    test('pieces hidden in the arrange mode are out of sight and in nobody\'s way, their moves and warnings are not, and the one reset brings them back (doc 116 §10)', async ({ game }) => {
        const { page } = game;
        await page.setViewportSize(DESKTOP);
        await floorUp(page);
        const own = (await read(page)).stand;
        const mode = page.locator('app-hud-arrange-mode');
        const status = mode.getByRole('status');
        const party = page.locator('.side-wrap');
        await openArrange(page);

        // By the keyboard: Q and E pick, and the button is one of the panel's.
        const hide = async (piece: string, button: string, said: string) => {
            for (let i = 0; i < 8 && !(await mode.locator('.piece').innerText()).startsWith(piece); i++) await page.keyboard.press('e');
            await mode.getByRole('button', { name: button, exact: true }).press('Enter');
            await expect(status).toHaveText(said);
        };
        await hide('Moves and items bar', 'Hide moves', 'Moves: hidden.');
        await hide('Party panel', 'Hide', 'Party panel: hidden.');
        await expect(mode.getByRole('button', { name: 'Party panel, hidden' })).toBeVisible();
        await expect(party).toBeHidden();
        await mode.getByRole('button', { name: 'Done' }).press('Enter');
        await expect(mode).toHaveCount(0);

        await expect(page.locator('app-dungeon-move-cards')).toBeHidden();
        for (const name of ['Bag', 'Menu']) await expect(page.locator('app-dungeon-quick-items').getByRole('button', { name })).toBeVisible();
        const { bar, party: _party, ...others } = (await read(page)).stand;
        const { bar: ownBar, party: _ownParty, ...ownOthers } = own;
        expect(others, 'nothing else moved').toEqual(ownOthers);
        expect(bar!.width).toBeLessThan(ownBar!.width / 2);
        expect(await takeTurn(page, () => page.keyboard.press('1')), 'the key still uses the move').toBe(true);

        // A teammate low on HP brings the panel back.
        await expect(party).toBeHidden();
        const teammate = (hp: number) => page.evaluate(
            to => (window as any).__pmdTestApi.stagePeer({ name: 'Mika', species: 'Eevee', hp: to, maxHp: 40, floor: 1, location: 'dungeon', x: 0, y: 0 }), hp);
        await teammate(4);
        await expect(party).toBeVisible();
        await teammate(40);
        await expect(party).toBeHidden();

        await openArrange(page);
        await mode.getByRole('button', { name: 'Reset all' }).press('Enter');
        await mode.getByRole('button', { name: 'Done' }).press('Enter');
        await expect(party).toBeVisible();
        expect((await read(page)).stand['bar']).toEqual(ownBar);
    });

    test('opening the chat over the log on the bar moves no piece the player placed, at any text size (#8417)', async ({ game }) => {
        const { page } = game;
        await page.setViewportSize(LAPTOP);
        await floorUp(page);
        const set = (size: number, pieces: object) => page.evaluate(([to, all]) => {
            const api = (window as any).__pmdTestApi;
            api.uiScale(to);
            api.hudPieces(all);
        }, [size, pieces] as const);
        // The floor counter right over the log, where the open chat used to push it from.
        const pieces = { floor: { place: { x: 'left', dxEm: 2, y: 'bottom', dyEm: 9 } }, minimap: { place: { x: 'right', dxEm: 0, y: 'top', dyEm: 3 } } };
        for (const size of [1, 1.5, 2]) {
            await set(size, pieces);
            const { log: resting, ...rest } = (await read(page)).stand;
            await page.keyboard.press('t');
            await expect(page.locator('.chat-panel:not(.resting) .talk-input')).toBeFocused();
            const open = await read(page);
            const { log, ...others } = open.stand;
            expect(others, `${size} times text`).toEqual(rest);
            expect(open.wrong.filter(each => each.endsWith('is over log')), `${size} times text`).toEqual([]);
            expect(log!.bottom - log!.top, 'a footer and a line').toBeGreaterThan(resting!.bottom - resting!.top);
            await page.keyboard.press('Escape');
            await expect(page.locator('.chat-panel.resting')).toBeVisible();
            expect((await read(page)).stand, `${size} times text, closed`).toEqual({ log: resting, ...rest });
            await set(size, {});
        }
        await set(1, {});
    });

    test('by the mouse at 1366x768: the log goes beside the bar and back over it, a reload keeps both, and Settings puts them back', async ({ game }) => {
        const { page } = game;
        await page.setViewportSize(LAPTOP);
        await floorUp(page);
        const own = await read(page);
        expect(own.log.bottom, 'the log rests over the bar').toBeLessThan(own.bar.bottom - 50);
        await drag(page, '.bar-handle', 900);
        expect((await read(page)).slots).toBe('12');
        await page.locator('.chat-panel .log-fold:not(.compact-chat)').click();
        await drag(page, '.chat-panel .chat-resize', -900);
        const narrow = await read(page);
        expectBesideBar(narrow);
        expect(narrow.log.width).toBeGreaterThan(150);
        expect(narrow.log.width).toBeLessThan(170);

        // The slim row leaves no room beside it: over the bar again, and back when there is.
        await page.setViewportSize({ width: 700, height: 768 });
        await expect(page.locator('.chat-panel.over-bar')).toBeVisible();
        await page.setViewportSize(LAPTOP);
        await expect(page.locator('.chat-panel.floating')).toBeVisible();
        expect(await read(page)).toEqual(narrow);

        // Off the floor first: a reload in the middle of a run would come back to it.
        await page.evaluate(() => (window as any).__pmdTestApi.leaveDungeon());
        await waitForHub(page);
        await page.evaluate(() => (window as any).__pmdTestApi.clearRunState());
        await openApp(page);
        await playFromMenu(page);
        await floorUp(page);
        const kept = await read(page);
        expect([kept.slots, kept.log, kept.bar]).toEqual([narrow.slots, narrow.log, narrow.bar]);

        await resetSizes(page);
        const again = await read(page);
        expect([again.slots, again.bar, again.log]).toEqual([own.slots, own.bar, own.log]);
    });
});
