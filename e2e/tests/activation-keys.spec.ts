import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { openApp } from '../helpers/boot';
import { openHubMenu } from '../helpers/hub-menu';
import { installVirtualPad, pressPadButton, restoreVirtualPad } from '../helpers/kitchen-input';

/**
 * Enter AND Space press every button-like control (WCAG 2.1.1 Keyboard, the
 * WAI-ARIA button pattern). Owner, 2026-11-06, live build ba33266: on the
 * main menu and the dungeon ground menu Space did nothing while Enter
 * worked. Their rows are `lib-game-menu` buttons, and the listbox under
 * them handed every Space to its typeahead, which cancelled the keydown, and
 * a browser never clicks a button whose Space keydown was cancelled.
 *
 * A BROWSER test because that last step is the browser's: the key → click
 * activation behaviour is what jsdom does not have (the unit specs model it
 * with ngx-ui's `pressActivationKey`, which is only as true as the model).
 * Here the keys are real CDP presses, past Phaser's window capture, the
 * DialogService's capture listener and every dialog's own handler, and the
 * assertion is that the browser itself fired a click on the focused control.
 *
 * The click is swallowed at the window in the capture phase while a key is
 * under test, so pressing a control changes nothing and the walk can press
 * every one in turn. A grid or list repeats one row template, so two rows of
 * each container stand for the rest.
 *
 * The stations are walked with Phaser's loop asleep (`parkLoop`). A press on
 * the standing square waits out a rendered frame, ~110ms a key on this box
 * against ~4ms parked, and the walk makes ~300 of them. Parking leaves the
 * chain under test whole: Phaser's keyboard capture, the one that ate Space
 * window-wide in 2026-09, is a window listener that runs on the event, not
 * on the loop (`scope-phaser-keyboard.ts`).
 *
 * Walked: every station dialog the test API can open (`hubStationKeys()`, so
 * a station added later is walked without an edit here), the scene ledger
 * (R86) that the Team Log's Story page opens over itself, a seen scene's
 * Lines and its suggest form (#6273) over that, the scene editor
 * its Your stories tab opens (doc 90 §4), the main menu's
 * rows, and the hub menu, whose cursor is a value rather than DOM focus, so
 * it answers both keys itself by the same rule (`LibKeyActivation`). The
 * ground menu's half is `dungeon-ground-menu-focus.spec.ts`.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

test.describe.configure({ mode: 'serial' });

/** One control the keys did not press, as the failure lists it. */
interface Miss {
    surface: string;
    control: string;
    enter: boolean;
    space: boolean;
}

/** The in-page ledger `installLedger` keeps on window. */
interface Ledger {
    controls: HTMLElement[];
    clicks: (EventTarget | null)[];
    /** Swallowing clicks: only inside `walk`, since the page is the suite's. */
    armed: boolean;
}

/**
 * While armed, record every click's target and swallow the click, so no
 * control acts. Idempotent; a reload needs it again.
 */
async function installLedger(page: Page): Promise<void> {
    await page.evaluate(() => {
        const w = window as unknown as { __activation?: Ledger };
        if (w.__activation) return;
        const ledger: Ledger = { controls: [], clicks: [], armed: false };
        w.__activation = ledger;
        window.addEventListener('click', event => {
            if (!ledger.armed) return;
            ledger.clicks.push(event.target);
            event.preventDefault();
            event.stopImmediatePropagation();
        }, true);
    });
}

/**
 * Press Enter, then Space, on each button-like control under the LAST
 * element matching `root`, and return the ones that did not click.
 */
async function walk(page: Page, surface: string, root: string, skip?: string): Promise<{ tested: number; misses: Miss[] }> {
    // The pane can be up a render or two before its buttons are, so count them once they stand still.
    await page.waitForFunction(selector => {
        const w = window as unknown as { __buttonsSeen?: string };
        const host = [...document.querySelectorAll(selector)].pop();
        const boxes = [...(host?.querySelectorAll('button, [role="option"], [role="tab"]') ?? [])].map(el => el.getBoundingClientRect());
        const now = boxes.filter(box => box.width > 0 && box.height > 0).map(box => [box.x, box.y, box.width].map(Math.round).join()).join(';');
        const still = now !== '' && now === w.__buttonsSeen;
        w.__buttonsSeen = still ? undefined : now;
        return still;
    }, root, { polling: 50 });
    const count = await page.evaluate(({ selector, skip }) => {
        const ledger = (window as unknown as { __activation: Ledger }).__activation;
        const host = [...document.querySelectorAll(selector)].pop();
        if (!host) return -1;
        const perContainer = new Map<Element, number>();
        ledger.controls = [...host.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [role="button"]:not([aria-disabled="true"]), [role="menuitem"], ' +
            '[role="option"], [role="tab"], input[type="checkbox"], input[type="radio"]',
        )].filter(el => {
            const box = el.getBoundingClientRect();
            if (box.width === 0 || box.height === 0 || el.closest('[hidden], [inert]')) return false;
            if (skip && el.matches(skip)) return false;
            const container = el.closest('[role="grid"], [role="listbox"], [role="tablist"], [role="menu"], ul, ol');
            if (!container) return true;
            const seen = perContainer.get(container) ?? 0;
            perContainer.set(container, seen + 1);
            return seen < 2;
        });
        ledger.armed = true;
        return ledger.controls.length;
    }, { selector: root, skip: skip ?? null });
    expect(count, `${surface} is open`).toBeGreaterThan(0);

    /** Focus control `i` and forget earlier clicks; null when it cannot hold focus. */
    const focus = (i: number) => page.evaluate(index => {
        const ledger = (window as unknown as { __activation: Ledger }).__activation;
        const el = ledger.controls[index];
        if (!el.isConnected) return null;
        el.focus();
        if (document.activeElement !== el) return null;
        ledger.clicks = [];
        const name = el.getAttribute('aria-label') || el.textContent || el.tagName;
        return name.trim().replace(/\s+/g, ' ').slice(0, 48);
    }, i);
    /** Did the press just made click control `i` (or something inside it)? */
    const clicked = (i: number) => page.evaluate(index => {
        const ledger = (window as unknown as { __activation: Ledger }).__activation;
        const el = ledger.controls[index];
        return ledger.clicks.some(target => target instanceof Node && el.contains(target));
    }, i);

    const misses: Miss[] = [];
    let tested = 0;
    try {
        for (let i = 0; i < count; i++) {
            const control = await focus(i);
            if (control === null) continue;
            tested++;
            await page.keyboard.press('Enter');
            const enter = await clicked(i);
            if ((await focus(i)) === null) continue;
            await page.keyboard.press('Space');
            const space = await clicked(i);
            if (!enter || !space) misses.push({ surface, control, enter, space });
        }
    } finally {
        await page.evaluate(() => { (window as unknown as { __activation: Ledger }).__activation.armed = false; });
    }
    return { tested, misses };
}

/**
 * Sleep Phaser's loop until the returned function is called, through the
 * test API's `arrange` (whose work here is a promise that waits for the
 * wake).
 */
async function parkLoop(page: Page): Promise<() => Promise<void>> {
    await page.evaluate(() => {
        const w = window as unknown as {
            __pmdTestApi: { arrange(work: () => Promise<void>): Promise<void> };
            __wakeLoop?: () => void;
        };
        void w.__pmdTestApi.arrange(() => new Promise<void>(resolve => { w.__wakeLoop = resolve; }));
    });
    return () => page.evaluate(() => { (window as unknown as { __wakeLoop?: () => void }).__wakeLoop?.(); });
}

test.describe('Enter and Space press every button-like control', () => {
    test('every station dialog', async ({ game }) => {
        const { page } = game;
        await installLedger(page);
        const stations = await page.evaluate(
            () => (window as unknown as { __pmdTestApi: { hubStationKeys(): string[] } }).__pmdTestApi.hubStationKeys(),
        );
        expect(stations.length).toBeGreaterThan(10);
        const misses: Miss[] = [];
        const wake = await parkLoop(page);
        try {
            for (const station of stations) {
                await page.evaluate(key => (window as any).__pmdTestApi.openHubStation(key), station);
                await page.locator('.pmd-dialog-pane').last().waitFor({ state: 'visible' });
                const result = await walk(page, station, '.pmd-dialog-pane');
                expect(result.tested, `${station}: controls pressed`).toBeGreaterThan(0);
                misses.push(...result.misses);
                await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
                await expect(page.locator('.pmd-dialog-pane')).toHaveCount(0);
            }
            // The scene ledger has no station key: it opens from the Team
            // Log's Story page, so it is opened the player's way. The warm
            // reset's entry beats (the awakening, the tutorial, the pond and
            // the chat badge) are seen scenes, so it has rows to press. Both
            // are opened by key, never the mouse: a pointer left over the
            // canvas hovers the hub menu's rows in the next test, and hover
            // moves its cursor.
            await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('log'));
            const log = page.locator('.pmd-dialog-pane').last();
            await log.getByRole('tab', { name: 'Story' }).press('Enter');
            await log.locator('[data-testid="team-log-scenes"]').press('Enter');
            await expect(page.locator('.pmd-dialog-pane')).toHaveCount(2);
            await page.locator('[data-testid="scene-ledger"] .ledger-row').first().waitFor({ state: 'visible' });
            // A scene row is left out: pressing one STAGES its scene (the
            // dialogs close, the save is parked and the square restarts),
            // which is `scene-ledger.spec.ts`'s subject. The act and chapter
            // toggles and the jump buttons are the same lib buttons.
            const ledger = await walk(page, 'scene ledger', '.pmd-dialog-pane', '.ledger-row');
            expect(ledger.tested, 'scene ledger: controls pressed').toBeGreaterThan(1);
            misses.push(...ledger.misses);
            // A seen row's Lines (#6273) opens the scene's lines over the
            // ledger: their Suggest buttons are walked, then one line's form
            // (Send and Back). Opened by key between walks, when clicks
            // are let through; Escape closes it back to the ledger.
            await page.locator('[data-testid="scene-ledger"] [data-lines]').first().press('Enter');
            const lines = page.locator('[data-testid="scene-lines"]');
            await lines.locator('[data-suggest]').first().waitFor({ state: 'visible' });
            const linesList = await walk(page, 'scene lines', '.pmd-dialog-pane');
            expect(linesList.tested, 'scene lines: controls pressed').toBeGreaterThan(1);
            misses.push(...linesList.misses);
            await lines.locator('[data-suggest]').first().press('Enter');
            await lines.locator('[data-field="text"]').waitFor({ state: 'visible' });
            const suggestForm = await walk(page, 'scene lines suggest form', '.pmd-dialog-pane');
            expect(suggestForm.tested, 'scene lines suggest form: controls pressed').toBeGreaterThanOrEqual(2);
            misses.push(...suggestForm.misses);
            await page.keyboard.press('Escape');
            await expect(lines).toHaveCount(0);
            await expect(page.locator('.pmd-dialog-pane')).toHaveCount(2);
            // The ledger puts focus back on the row's Lines one render after
            // the close (`focusLater`). A key sent before that lands on
            // Lines and opens the scene's lines again over the ledger.
            await expect(page.locator('[data-testid="scene-ledger"] [data-lines]').first()).toBeFocused();
            // The ledger's second tab opens the scene editor (doc 90 §4,
            // PS-8). Its outline rows, the scene's entry (Fold, Move, Add a
            // scene, the stage and music pickers) and its Play are walked;
            // nothing acts, since every click is swallowed.
            const ledgerPane = page.locator('.pmd-dialog-pane').last();
            await ledgerPane.getByRole('tab', { name: /^Your stories/ }).press('Enter');
            await page.locator('[data-testid="player-story-new"]').press('Enter');
            const editor = page.locator('[data-testid="scene-editor"][data-state="opened"]');
            await editor.waitFor({ state: 'visible' });
            // Enter on a row opens its entry and puts focus in it, one
            // render later (`openRow` → `focusFirstIn`, an afterNextRender).
            // The entry itself is up before that: focusing the row already
            // moved the cursor onto it. So the walk waits for the focus, not
            // the field. Nightly 2026-12-19 (run 50469125890) focused Script
            // first, the late render took focus to the title, and Enter
            // went to the field: "Script, enter: false, space: true".
            await editor.locator('[data-row="a0s0"]').press('Enter');
            await expect(editor.locator('[data-field="sceneTitle"]')).toBeFocused();
            // The rows last: focusing one moves the cursor, and the entry
            // follows it, so the scene's buttons are pressed first.
            const sceneEditor = await walk(page, 'scene editor', '.pmd-dialog-pane', '.outline-row');
            expect(sceneEditor.tested, 'scene editor: controls pressed').toBeGreaterThan(8);
            misses.push(...sceneEditor.misses);
            const outline = await walk(page, 'scene editor outline', '.pmd-dialog-pane .outline');
            expect(outline.tested, 'scene editor outline: rows pressed').toBe(2);
            misses.push(...outline.misses);
            await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
            await expect(page.locator('.pmd-dialog-pane')).toHaveCount(0);
        } finally {
            await wake();
        }
        expect(misses).toEqual([]);
    });

    test('the hub menu confirms its cursor row on Space', async ({ game }) => {
        const { page } = game;
        const menu = await openHubMenu(page);
        const title = menu.locator('.menu-title');
        // The cursor opens on Bag, and Team is the next row (MAIN_ROWS in
        // hub-menu.component.ts; Moves left the main page for Team, #2406).
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Space');
        await expect(title).toHaveText('Team');
        await page.keyboard.press('Backspace');
        await expect(title).not.toHaveText('Team');
        await page.keyboard.press('Enter');
        await expect(title).toHaveText('Team');
    });

    /**
     * The way back out, in the browser for the two halves jsdom has not got:
     * the pad service's own polling, and the focus the grid takes back in
     * its render. Storage stands for every counter on the shared item shelf.
     */
    test('B and Escape step from an item\'s details to the item, then out of the window', async ({ game }) => {
        const { page } = game;
        await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(() => api.seedBag([['oran_berry', 5], ['apple', 3]]));
        });
        const pane = page.locator('.pmd-dialog-pane');
        const item = pane.locator('.grid [role="gridcell"] button').nth(1);
        await installVirtualPad(page);
        // Held for one frame, a tap. The pad repeats a button held 250ms, and
        // at the runner's ~100ms a frame three frames were a hold: the A that
        // opens the pane pressed its Deposit too (nightly 2026-12-28).
        const tapPad = (button: number) => pressPadButton(page, button, 1);
        try {
            for (const back of [() => tapPad(1), () => page.keyboard.press('Escape')]) {
                await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('storage'));
                await item.focus();
                const name = await item.locator('.name').innerText();
                await tapPad(0);
                await expect(pane.locator('.panel-actions button.action').first()).toBeFocused();
                await back();
                await expect(item).toBeFocused();
                await expect(pane.locator('.panel-title')).toHaveText(name);
                // The focus ring is drawn on it, not only the grid's cursor.
                await expect(item).toHaveCSS('outline-style', 'solid');
                await back();
                await expect(pane).toHaveCount(0);
            }
        } finally {
            await restoreVirtualPad(page);
        }
    });

    // ONE RELOAD of the shared page: the main menu is behind Play, and its
    // rows are the lib-game-menu buttons the owner's report started from.
    // The fixture's next reset walks home from the main menu.
    test('the main menu', async ({ game }) => {
        const { page } = game;
        await openApp(page);
        await page.locator('lib-game-menu').first().waitFor({ state: 'visible' });
        await installLedger(page);
        const result = await walk(page, 'main menu', 'lib-game-menu');
        expect(result.tested).toBeGreaterThan(1);
        expect(result.misses).toEqual([]);
    });
});
