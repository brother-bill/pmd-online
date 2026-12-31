import type { Page } from '@playwright/test';
import { UI_TARGET_MIN_PX } from '@pmd-app/shared/config/ui-scale.config';
import { DUNGEON_ASSETS, enterDungeon, openApp, playFromMenu, waitForHub } from '../helpers/boot';
import { takeTurn, waitForPointerReady } from '../helpers/dungeon-turn';
import { expect, test } from '../helpers/fixtures';
import { hubMenuRow, openHubMenu } from '../helpers/hub-menu';

/**
 * The dungeon's log and move bar made narrow by the player (owner 2026-12-31):
 * by the mouse on a small laptop, where the log then leaves its line over the
 * bar for the corner beside it, and by the keyboard at 1920x1080. A move left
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
        const { left, right, bottom, width } = boxes[7]!;
        return {
            wrong,
            slots: controls('.bottom-bar .card[data-slot]').map(({ el }) => el.dataset['slot']).join(''),
            bar: { left: boxes[6]!.left, right: boxes[6]!.right, bottom: boxes[6]!.bottom },
            log: { left, right, bottom, width },
            party: boxes[0]!.left,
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

async function floorUp(page: Page): Promise<void> {
    await enterDungeon(page);
    await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
    await waitForPointerReady(page);
}

/** The log as a player who made it narrow at the bar's side finds it: flush left, on the bar's foot, clear of the bar. */
function expectBesideBar(at: Awaited<ReturnType<typeof read>>): void {
    expect(at.wrong).toEqual([]);
    expect(at.log.left, 'on the party panel\'s left line').toBeCloseTo(at.party, 0);
    expect(at.log.bottom, 'on the bar\'s foot').toBeCloseTo(at.bar.bottom, 0);
    expect(at.log.right).toBeLessThan(at.bar.left - 8);
}

/** Back to the square, and Settings → Interface's two resets, as a player finds them. */
async function resetSizes(page: Page): Promise<void> {
    if (await page.evaluate(() => (window as any).__pmdTestApi.leaveDungeon())) {
        await waitForHub(page);
        await page.evaluate(() => (window as any).__pmdTestApi.clearRunState());
    }
    await openHubMenu(page);
    await hubMenuRow(page, 'Settings').click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('tab', { name: 'Interface', exact: true }).press('Enter');
    for (const name of ['Reset chat position and size', 'Reset move bar width']) {
        const reset = settings.getByRole('button', { name });
        if (await reset.isEnabled()) await reset.press('Enter');
        await expect(reset).toBeDisabled();
    }
    await settings.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(settings).toHaveCount(0);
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
        await resetSizes(game.page);
        await game.page.evaluate(([key, value]) => (value === null ? localStorage.removeItem(key!) : localStorage.setItem(key!, value!)), [SETTINGS, stored]);
        await game.page.setViewportSize(viewport);
    });

    test('by the keyboard at 1920x1080: three moves, then two, and the fourth still works', async ({ game }) => {
        const { page } = game;
        await page.setViewportSize(DESKTOP);
        await floorUp(page);
        const own = await read(page);
        expect(own.slots).toBe('1234');

        await stepHandle(page, '.bar-handle', 'Shift+ArrowRight', 6);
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

        await openApp(page);
        await playFromMenu(page);
        await floorUp(page);
        const kept = await read(page);
        expect([kept.slots, kept.log, kept.bar]).toEqual([narrow.slots, narrow.log, narrow.bar]);

        await resetSizes(page);
        await floorUp(page);
        const again = await read(page);
        expect([again.slots, again.bar, again.log]).toEqual([own.slots, own.bar, own.log]);
    });
});
