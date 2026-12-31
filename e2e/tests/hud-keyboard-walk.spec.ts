import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { DUNGEON_ASSETS, enterDungeon, waitForHub } from '../helpers/boot';
import { takeTurn, waitForPointerReady } from '../helpers/dungeon-turn';
import { nextFrame } from '../helpers/walk';
import { hubMenuRow, openHubMenu } from '../helpers/hub-menu';
import { installVirtualPad, pressPadButton, restoreVirtualPad } from '../helpers/kitchen-input';
import { BALANCE } from '../../src/app/shared/config/balance.config';
import { TURN_PACING_RUN_SEED } from '../../src/testing/e2e-floor-seeds';

/**
 * The HUD by keyboard alone (owner 2026-12-09: "I can't tab through the HUD
 * UI on my keyboard. Can't reach the friends button in the bottom right or
 * the dungeon/chat log or buttons inside."). The tab order this walks is
 * written down in `docs/ui-accessibility.md`, "The HUD's tab order".
 *
 * A BROWSER test because every part of it is the browser's: real Tab and
 * Shift+Tab presses (never a `focus()` call) through the real DOM order,
 * the roving toolbars' tabindex as Chromium reads it, the browser's own
 * `:focus-visible` (what turns HUD focus mode on from a Tab), the focus
 * ring as it is painted (the app-wide outline, at a size, on a box that is
 * shown), and Phaser's window listeners deciding whether an arrow is the
 * walker's. What each piece does with a key is unit-tested beside it
 * (`chat-widget.component.spec.ts`, "the HUD tab order";
 * `dungeon-hud-overlay.component.spec.ts`, HUD focus mode).
 *
 * The chat panel's own keys have a test of their own (#6941, the owner's
 * "keyboard and controller walk, not screenshots"): a send keeps focus in
 * the field, and the collapsed panel's Move and Resize grips grab, step and
 * drop by the keyboard in the square and by a pad on a floor. Resize's first
 * step up expands the collapsed panel to the minimum height and every step
 * after grows it by one, and the drop ends it expanded at that size (owner
 * 2026-12-17). The pad half
 * is on a floor because that is where a pad reaches the HUD at all: HUD
 * focus mode (R3, the d-pad, A) is the floor's (`dungeon-hud-overlay`), and
 * in the square a pad's A is the walker's. The geometry of every state is
 * unit-tested (`chat-widget-layout.spec.ts`), and the idle fade only with
 * fake timers: a browser test cannot wait out `chatIdleFadeMs`.
 *
 * The square's Friends button is not walked here: it is drawn only for a
 * signed-in player with requests waiting, which is a cold boot with an
 * account stub, so `home-friends.spec.ts` (already that boot) Tabs to it
 * from the game and opens it with Enter.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

test.describe.configure({ mode: 'serial' });

/** One stop of the walk: which control, and whether its focus could be seen. */
interface Stop {
    /** A stable name for the control (`STOP_NAMES`), or `body`, or `?<tag.class>`. */
    name: string;
    /** Empty when focus is visible; otherwise what is wrong with it. */
    unseen: string;
}

/**
 * The HUD controls by name. First match wins, so a more specific selector
 * stands before a looser one.
 */
const STOP_NAMES: readonly (readonly [string, string])[] = [
    ['chat.move', '.chat-panel .chat-move'],
    ['chat.resize', '.chat-panel .chat-resize'],
    ['chat.fold', '.chat-panel .log-fold'],
    ['chat.channel', '.chat-panel .channel-btn'],
    ['chat.log', '.chat-panel [role="log"]'],
    ['chat.quick', '.chat-panel .quick-btn'],
    ['chat.field', '.chat-panel .talk-input'],
    ['chat.open', '.chat-panel :is(.talk-open, .narrow-chat)'],
    ['chat.keyboard', '.chat-panel .keyboard-toggle'],
    ['chat.send', '.chat-panel .send-btn'],
    // The fixture's save is past Lugia, so entering the square can teach that
    // statue's recipe, and the notice's OK is a stop while it is up.
    ['notice.ok', 'app-screen-notice .dismiss'],
    ['dock.unmute', '[data-testid="hud-dock-unmute"]'],
    ['dock.friends', '[data-testid="hub-dock-friends"]'],
    ['party.status', 'app-party-sidebar .status-btn'],
    ['party.member', 'app-dungeon-status-panel .member-hit'],
    ['party.team', '#dhud-team-cards .member-hit, #dhud-team-cards .mute-btn'],
    ['party.collapse', '.side-collapse'],
    ['map', 'app-dungeon-minimap .map-button'],
    ['requests', 'app-dungeon-mission-tracker button'],
    ['toolbar', 'app-dungeon-hud-toolbar .tool'],
    ['moves', 'app-dungeon-move-cards .card'],
    ['bar.resize', 'app-dungeon-move-cards .bar-handle'],
    ['items', 'app-dungeon-quick-items .slot'],
    ['bag', 'app-dungeon-quick-items .sys.bag'],
    ['menu', 'app-dungeon-quick-items .sys.menu'],
];

/** The focused control, and whether a player can see that it is. */
async function focused(page: Page): Promise<Stop> {
    return page.evaluate(names => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return { name: 'body', unseen: '' };
        const name = names.find(([, selector]) => el.matches(selector))?.[0]
            ?? `?${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 2).join('.')}`;
        const problems: string[] = [];
        const box = el.getBoundingClientRect();
        if (box.width < 1 || box.height < 1) problems.push('no box');
        const style = getComputedStyle(el);
        if (style.visibility !== 'visible') problems.push(`visibility ${style.visibility}`);
        for (let at: HTMLElement | null = el; at; at = at.parentElement) {
            if (Number(getComputedStyle(at).opacity) === 0) problems.push(`opacity 0 on ${at.tagName.toLowerCase()}`);
        }
        // The app's one ring (ngx-ui's game-focus-ring, styles.scss): an
        // outline on every focused control.
        if (style.outlineStyle === 'none' || parseFloat(style.outlineWidth) < 1) {
            problems.push(`no ring (outline ${style.outlineStyle} ${style.outlineWidth})`);
        }
        return { name, unseen: problems.join(', ') };
    }, STOP_NAMES as [string, string][]);
}

/**
 * Press `key` until focus comes back round to where the walk began, and
 * return every stop on the way. The page's end (`body`) is a stop too: past
 * the last control a browser hands focus to its own toolbar, and the next
 * press comes back in at the first.
 */
async function walk(page: Page, key: 'Tab' | 'Shift+Tab', limit = 40): Promise<Stop[]> {
    const stops: Stop[] = [];
    for (let i = 0; i < limit; i++) {
        await page.keyboard.press(key);
        const stop = await focused(page);
        // Focus that left the page is read a task later (`onPanelFocusOut`), as
        // no hand is quicker than: on a busy runner the next press was, and
        // brought focus back into the chat before it had been seen to leave.
        if (stop.name === 'body') await page.evaluate(() => new Promise<void>(resolve => setTimeout(resolve)));
        if (stops.length > 1 && stop.name === stops[0].name) return stops;
        stops.push(stop);
    }
    return stops;
}

/** Every stop's focus could be seen. */
function expectSeen(stops: readonly Stop[]): void {
    const hidden = stops.filter(stop => stop.name !== 'body' && stop.unseen !== '');
    expect(hidden, 'every focused control shows the ring on a visible box').toEqual([]);
}

/** `names` appear in `stops`, in this order. */
function expectInOrder(stops: readonly Stop[], names: readonly string[]): void {
    const order = stops.map(stop => stop.name);
    const at = names.map(name => order.indexOf(name));
    expect(at.filter(index => index < 0).length, `all of ${names.join(', ')} reached in ${order.join(' > ')}`).toBe(0);
    expect([...at].sort((a, b) => a - b), `in this order: ${names.join(' > ')}\nwalked: ${order.join(' > ')}`).toEqual(at);
}

/** How many stops the walk made on `name` (a list or a toolbar is one). */
function count(stops: readonly Stop[], name: string): number {
    return stops.filter(stop => stop.name === name).length;
}

/** Press `key` until focus is on `name`, and return every stop on the way. */
async function tabTo(page: Page, name: string, key: 'Tab' | 'Shift+Tab', limit = 40): Promise<Stop[]> {
    const stops: Stop[] = [];
    for (let i = 0; i < limit; i++) {
        await page.keyboard.press(key);
        const stop = await focused(page);
        stops.push(stop);
        if (stop.name === name) return stops;
    }
    throw new Error(`${key} never reached ${name}: ${stops.map(stop => stop.name).join(' > ')}`);
}

/** The pad's standard mapping (`LibGamepadButton`). */
const PAD = { A: 0, B: 1, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;

/**
 * One d-pad press on the virtual pad, held two frames: long enough for the
 * UI's poller to see it, and short of the handle's 250ms repeat delay
 * (`LIB_GAMEPAD_CONFIG`), so each press is exactly one step.
 */
function tapPad(page: Page, button: number): Promise<void> {
    return pressPadButton(page, button, 2);
}

/** The chat panel as drawn, and the space under its footer beyond its own padding. */
interface PanelBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
    floating: boolean;
    folded: boolean;
    /** Panel foot minus footer foot, less the panel's bottom padding and border: 0 when the footer sits on the foot. */
    gapUnderFooter: number;
}

function panelBox(page: Page): Promise<PanelBox> {
    return page.evaluate(async () => {
        const panel = document.querySelector<HTMLElement>('section.chat-panel')!;
        const row = panel.querySelector<HTMLElement>('.input-row')!;
        // A panel just drawn slides in (chat-panel-in): measured where it ends.
        await Promise.allSettled(panel.getAnimations().map(each => each.finished));
        const box = panel.getBoundingClientRect();
        const style = getComputedStyle(panel);
        const gap = box.bottom - row.getBoundingClientRect().bottom;
        return {
            left: box.left,
            top: box.top,
            right: box.right,
            bottom: box.bottom,
            width: box.width,
            height: box.height,
            floating: panel.classList.contains('floating'),
            folded: panel.classList.contains('log-folded'),
            gapUnderFooter: gap - parseFloat(style.paddingBottom) - parseFloat(style.borderBottomWidth),
        };
    });
}

/**
 * Whether a drag handle is grabbed (`aria-pressed`). Always polled after a
 * press, never read once: the handle's click sets a signal and the attribute
 * is written at the next render, a frame after the press has returned (16ms
 * here, 2026-12-24), so a single read on a busy runner still saw 'false'
 * (e2e nightly run 51552876743).
 */
function grabbed(page: Page, selector: string): Promise<string | null> {
    return page.locator(`.chat-panel ${selector}`).getAttribute('aria-pressed');
}

test.describe('the HUD by keyboard (owner 2026-12-09)', () => {
    test.beforeEach(async ({ game }) => {
        await game.skipWithoutAssets();
    });

    test('in the square, Tab and Shift+Tab reach the chat panel\'s every control, each with its ring', async ({ game }) => {
        const page = game.page;
        const forward = await walk(page, 'Tab');
        expectSeen(forward);
        // The panel's order: its head, the log (one stop), the footer. The
        // field's focus opens the composer, whose buttons follow.
        expectInOrder(forward, ['chat.move', 'chat.fold', 'chat.resize', 'chat.log', 'chat.quick', 'chat.field', 'chat.keyboard', 'chat.send']);
        expect(count(forward, 'chat.log'), 'the transcript is one stop').toBe(1);
        // Tab out of the composer rested it, as a click outside does.
        await expect(page.locator('.chat-panel')).toHaveClass(/resting/);
        expect(forward.filter(stop => stop.name.startsWith('?')), 'nothing unnamed takes focus').toEqual([]);

        const back = await walk(page, 'Shift+Tab');
        expectSeen(back);
        // From the end the composer is resting: the field opens it on the
        // way past, behind the walk.
        expectInOrder(back, ['chat.send', 'chat.keyboard', 'chat.field', 'chat.quick', 'chat.log', 'chat.resize', 'chat.fold', 'chat.move']);

        // Escape on the log hands the game its keys back: chat rests,
        // nothing in the panel keeps focus, and the same press does not
        // also open the town menu.
        // A notice on screen hears Escape first, wherever focus is, and the
        // fixture's save can raise one here: it is closed before the press.
        const notice = page.locator('app-screen-notice .dismiss');
        await expect(async () => {
            if (await notice.isVisible()) await notice.click({ timeout: 1000 });
            await expect(notice).toHaveCount(0, { timeout: 500 });
        }).toPass({ timeout: 15_000 });
        let guard = 0;
        while ((await focused(page)).name !== 'chat.log' && guard++ < 40) await page.keyboard.press('Tab');
        await page.keyboard.press('Escape');
        await expect(page.locator('.chat-panel')).toHaveClass(/resting/);
        await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.chat-panel'))).toBe(false);
        await expect(page.locator('app-hub-menu .ground-menu')).toHaveCount(0);
        // ...and the game has its keys again: its own Escape opens the menu.
        await expect(await openHubMenu(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('app-hub-menu .ground-menu')).toHaveCount(0);
    });

    test('on a floor, Tab walks the HUD region by region, a toolbar is one stop, and the arrows stay with the HUD until Escape', async ({ game }) => {
        await game.skipWithoutAssets(DUNGEON_ASSETS);
        const page = game.page;
        // A partner, so the team column is drawn inside the party panel's stop.
        await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Piplup'));
        await enterDungeon(page, 'tiny-woods', { seed: TURN_PACING_RUN_SEED });
        await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
        await waitForPointerReady(page);

        const forward = await walk(page, 'Tab');
        expectSeen(forward);
        // The party panel (ONE stop since doc 86 §6 row 1, landing on
        // Status), the minimap and the requests, the bottom bar left to
        // right, then the log. Bag and Menu are one stop (§6 row 2): Bag,
        // or Menu while an empty bag disables Bag.
        const system = count(forward, 'bag') === 1 ? 'bag' : 'menu';
        expectInOrder(forward, ['party.status', 'map', 'requests', 'toolbar', 'moves', 'bar.resize', 'items', system, 'chat.fold', 'chat.log']);
        for (const roving of ['party.status', 'toolbar', 'moves', 'items']) {
            expect(count(forward, roving), `${roving} is ONE tab stop with roving focus`).toBe(1);
        }
        expect(count(forward, 'bag') + count(forward, 'menu'), 'Bag and Menu are ONE tab stop').toBe(1);
        for (const item of ['party.member', 'party.team', 'party.collapse']) {
            expect(count(forward, item), `${item} is an item of the party panel's stop, not a stop of its own`).toBe(0);
        }
        await expect(page.locator('.chat-panel')).toHaveClass(/resting/);

        // Onto the move cards by Tab: the arrows walk the cards, and the
        // leader does not take a step for them.
        const turn = () => page.evaluate(() => (window as any).__pmdTestApi.dungeonState().turnNumber as number);
        let guard = 0;
        while ((await focused(page)).name !== 'moves' && guard++ < 40) await page.keyboard.press('Tab');
        const card = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('aria-label') ?? '');
        const firstCard = await card();
        const before = await turn();
        await page.keyboard.press('ArrowRight');
        expect((await focused(page)).name).toBe('moves');
        expect(await card(), 'ArrowRight moved to the next card').not.toBe(firstCard);
        for (let i = 0; i < 10; i++) await nextFrame(page);
        expect(await turn(), 'the arrow was the toolbar\'s, not the walker\'s').toBe(before);

        // Escape gives the game its keys back, and an arrow walks again.
        await page.keyboard.press('Escape');
        expect((await focused(page)).name).toBe('body');
        await expect(page.locator('app-dungeon-ground-menu .ground-menu')).toHaveCount(0);
        expect(await takeTurn(page, () => page.keyboard.press('ArrowLeft')), 'the walker answers the arrows again').toBe(true);
    });

    test('the chat by keyboard and pad: a send keeps the field, the collapsed panel moves at its own height and grows from it (#6941)', async ({ game }) => {
        await game.skipWithoutAssets(DUNGEON_ASSETS);
        const page = game.page;
        const step = BALANCE.chatFloat.stepPx;
        const panel = page.locator('section.chat-panel');
        const log = page.locator('.chat-panel [role="log"]');
        // localStorage is outside the save, and the reset never clears it:
        // what this test stores (the layout, the fold) is put back after.
        const storedSettings = await page.evaluate(() => localStorage.getItem('pmd:ui-settings'));
        try {
            // 1. Enter opens the composer; Enter sends and focus stays in
            //    the field, so the next line needs no click.
            await page.keyboard.press('Enter');
            await expect(panel).not.toHaveClass(/resting/);
            const opened = await focused(page);
            expect(opened.name, 'Enter put focus in the field').toBe('chat.field');
            for (const line of ['first line from the keyboard', 'second line, no click']) {
                // The send throttle (`BALANCE.chatRateLimitMs`) is waited on, never slept out.
                await page.waitForFunction(() => (window as any).__pmdTestApi.chatReady());
                await page.keyboard.type(line);
                await page.keyboard.press('Enter');
                await expect(log).toContainText(line);
                await expect(page.locator('.chat-panel .talk-input')).toHaveValue('');
                const after = await focused(page);
                expect(after.name, `after sending "${line}" focus is still in the field`).toBe('chat.field');
                expectSeen([after]);
                await expect(panel).not.toHaveClass(/resting/);
            }
            // Escape rests it and hands the game its keys: its own Escape opens the menu.
            await page.keyboard.press('Escape');
            await expect(panel).toHaveClass(/resting/);
            await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.chat-panel'))).toBe(false);
            await expect(await openHubMenu(page)).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(page.locator('app-hub-menu .ground-menu')).toHaveCount(0);

            // 2. Fold the log with the corner arrow, by Enter.
            const stops = await tabTo(page, 'chat.fold', 'Tab');
            const docked = await panelBox(page);
            expect(docked.floating, 'the chat starts in the dock').toBe(false);
            expect(docked.folded, 'the chat starts unfolded').toBe(false);
            await page.keyboard.press('Enter');
            await expect(panel).toHaveClass(/log-folded/);
            const folded = await panelBox(page);
            expect(folded.height, 'folding shortened the panel').toBeLessThan(docked.height);

            // Move: Enter grabs, the arrows step, Enter drops. The collapsed
            // panel moves at its own height, its footer on its foot.
            const ups = 3;
            stops.push(...(await tabTo(page, 'chat.move', 'Shift+Tab')));
            await page.keyboard.press('Enter');
            await expect.poll(() => grabbed(page, '.chat-move'), { message: 'Enter grabbed Move' }).toBe('true');
            for (let i = 0; i < ups; i++) await page.keyboard.press('ArrowUp');
            // The preview is drawn at the next render too.
            await expect
                .poll(async () => (await panelBox(page)).bottom, { message: 'the preview moved with the arrows' })
                .toBeCloseTo(folded.bottom - ups * step, 0);
            const preview = await panelBox(page);
            expect(preview.height, 'the preview is the collapsed panel\'s height').toBeCloseTo(folded.height, 0);
            expect(preview.gapUnderFooter, 'no space under the preview\'s footer').toBeLessThanOrEqual(1);
            await page.keyboard.press('Enter');
            await expect(panel).toHaveClass(/floating/);
            await expect.poll(() => grabbed(page, '.chat-move'), { message: 'Enter dropped Move' }).toBe('false');
            await expect.poll(async () => (await focused(page)).name, { message: 'focus followed Move onto the floating panel' }).toBe('chat.move');
            const moved = await panelBox(page);
            expect(moved.folded, 'still folded after the move').toBe(true);
            expect(moved.bottom, `the foot moved up ${ups} steps`).toBeCloseTo(folded.bottom - ups * step, 0);
            expect(moved.left, 'and nowhere sideways').toBeCloseTo(folded.left, 0);
            expect(moved.height, 'at the collapsed height').toBeCloseTo(folded.height, 0);
            expect(moved.gapUnderFooter, 'no space under the footer').toBeLessThanOrEqual(1);

            // Resize: wider by one step, the height and the foot kept.
            stops.push(...(await tabTo(page, 'chat.resize', 'Tab')));
            await page.keyboard.press('Enter');
            await expect.poll(() => grabbed(page, '.chat-resize'), { message: 'Enter grabbed Resize' }).toBe('true');
            await page.keyboard.press('ArrowRight');
            await page.keyboard.press('Enter');
            await expect.poll(() => grabbed(page, '.chat-resize'), { message: 'Enter dropped Resize' }).toBe('false');
            await expect.poll(async () => (await panelBox(page)).width, { message: 'Resize widened the panel' }).toBeCloseTo(moved.width + step, 0);
            const resized = await panelBox(page);
            expect(resized.height, 'the height is unchanged').toBeCloseTo(moved.height, 0);
            expect(resized.bottom, 'on the same foot').toBeCloseTo(moved.bottom, 0);
            expect(resized.left, 'from the same left edge').toBeCloseTo(moved.left, 0);
            expect(resized.gapUnderFooter, 'no space under the footer').toBeLessThanOrEqual(1);

            // Resize up by the keys: the first step is the expand, to the
            // minimum height (never the saved expanded height), and every
            // step after grows it by one step; the drop ends it expanded at
            // the size it was let go at (owner 2026-12-17). A pointer's
            // growth follows the grip instead, unit-tested in
            // chat-widget-layout.spec.ts.
            const grows = 4;
            const minHeight = await page.evaluate(
                em => em * parseFloat(getComputedStyle(document.querySelector('app-chat-widget')!).fontSize),
                BALANCE.chatFloat.minHeightEm,
            );
            await page.keyboard.press('Enter');
            await expect.poll(() => grabbed(page, '.chat-resize'), { message: 'Enter grabbed Resize again' }).toBe('true');
            const expandedTo = Math.max(minHeight, resized.height + step);
            for (let i = 1; i <= grows; i++) {
                await page.keyboard.press('ArrowUp');
                // The floating preview is drawn at the next render.
                await expect
                    .poll(async () => (await panelBox(page)).height, { message: `step ${i}: expanded, then ${i - 1} step(s) taller` })
                    .toBeCloseTo(expandedTo + (i - 1) * step, 0);
                expect((await panelBox(page)).bottom, 'on the same foot').toBeCloseTo(resized.bottom, 0);
            }
            const growing = await panelBox(page);
            expect(growing.folded, 'the preview shows the whole log').toBe(false);
            await page.keyboard.press('Enter');
            await expect.poll(() => grabbed(page, '.chat-resize'), { message: 'Enter dropped Resize again' }).toBe('false');
            await expect(panel).not.toHaveClass(/log-folded/);
            await expect(page.locator('.chat-panel .log-fold')).toHaveAttribute('aria-expanded', 'true');
            const grown = await panelBox(page);
            expect(grown.height, 'expanded at the size it was let go at').toBeCloseTo(growing.height, 0);
            expect(grown.bottom, 'on the same foot').toBeCloseTo(resized.bottom, 0);
            expect(grown.left, 'from the same left edge').toBeCloseTo(resized.left, 0);
            expect(grown.width, 'at the width it was given').toBeCloseTo(resized.width, 0);
            expect(grown.gapUnderFooter, 'no space under the footer').toBeLessThanOrEqual(1);
            expectSeen(stops);
            await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

            // 3. The same grab and drop on a pad, where a pad reaches the
            //    HUD: a floor's HUD focus mode. R3 steps it group by group
            //    to the log, the d-pad walks on to Move, A grabs, the d-pad
            //    steps the panel and A drops it.
            await enterDungeon(page, 'tiny-woods', { seed: TURN_PACING_RUN_SEED });
            await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
            await waitForPointerReady(page);
            await installVirtualPad(page);
            const padStops: Stop[] = [];
            for (let i = 0; i < 12 && (await focused(page)).name !== 'chat.log'; i++) {
                await tapPad(page, PAD.R3);
                padStops.push(await focused(page));
            }
            expect(padStops.map(stop => stop.name), 'R3 reached the log').toContain('chat.log');
            for (let i = 0; i < 6 && (await focused(page)).name !== 'chat.move'; i++) {
                await tapPad(page, PAD.LEFT);
                padStops.push(await focused(page));
            }
            expect((await focused(page)).name, 'the d-pad walked on to Move').toBe('chat.move');
            expectSeen(padStops);
            const before = await panelBox(page);
            await tapPad(page, PAD.A);
            await expect.poll(() => grabbed(page, '.chat-move'), { message: 'A grabbed Move' }).toBe('true');
            await tapPad(page, PAD.UP);
            await tapPad(page, PAD.RIGHT);
            await expect.poll(async () => (await panelBox(page)).left, { message: 'the d-pad stepped the panel' }).toBeCloseTo(before.left + step, 0);
            await tapPad(page, PAD.A);
            await expect.poll(() => grabbed(page, '.chat-move'), { message: 'A dropped Move' }).toBe('false');
            const padMoved = await panelBox(page);
            expect(padMoved.bottom, 'up one step').toBeCloseTo(before.bottom - step, 0);
            expect(padMoved.left, 'right one step').toBeCloseTo(before.left + step, 0);
            expect(padMoved.height, 'at the same height').toBeCloseTo(before.height, 0);
            expect((await focused(page)).name, 'focus stayed on Move').toBe('chat.move');
            expect(
                await page.evaluate(() => JSON.parse(localStorage.getItem('pmd:ui-settings') ?? '{}').chatLayout ?? null),
                'the drop was saved',
            ).not.toBeNull();
            await tapPad(page, PAD.B);
        } finally {
            await restoreVirtualPad(page).catch(() => undefined);
            // Settings → Chat's reset puts the panel back in the dock, and the
            // arrow unfolds a folded log; then the stored settings go back exactly as they were.
            const restored = await putChatBack(page).then(() => true, () => false);
            await page.evaluate(raw => {
                if (raw === null) localStorage.removeItem('pmd:ui-settings');
                else localStorage.setItem('pmd:ui-settings', raw);
            }, storedSettings);
            expect(restored, 'the chat\'s layout and fold were put back').toBe(true);
        }
    });
});

/**
 * The chat docked and unfolded again, by the player's own ways: Settings →
 * Chat's reset, then the arrow. From the square: a floor left in HUD focus mode (a test
 * that failed halfway) keeps the composer shut, so the floor is left first,
 * which the next test's reset would have done anyway. Every wait is bounded,
 * so a cleanup that cannot finish fails in seconds, not at the test's 90s.
 */
async function putChatBack(page: Page): Promise<void> {
    const bounded = { timeout: 10_000 };
    if (await page.evaluate(() => (window as any).__pmdTestApi.leaveDungeon())) {
        await waitForHub(page);
        await page.evaluate(() => (window as any).__pmdTestApi.clearRunState());
    }
    const panel = page.locator('section.chat-panel');
    if (await panel.evaluate(el => el.classList.contains('floating'), undefined, bounded)) {
        await openHubMenu(page);
        await hubMenuRow(page, 'Settings').click(bounded);
        const settings = page.getByRole('dialog', { name: 'Settings' });
        await settings.getByRole('tab', { name: 'Interface', exact: true }).press('Enter', bounded);
        await settings.getByRole('button', { name: 'Reset chat position and size' }).press('Enter', bounded);
        await settings.getByRole('button', { name: 'Close', exact: true }).press('Enter', bounded);
        await expect(settings).toHaveCount(0, bounded);
        await expect(panel).not.toHaveClass(/floating/, bounded);
    }
    if (await panel.evaluate(el => el.classList.contains('log-folded'), undefined, bounded)) {
        await page.locator('.chat-panel .log-fold').click(bounded);
        await expect(panel).not.toHaveClass(/log-folded/, bounded);
    }
}
