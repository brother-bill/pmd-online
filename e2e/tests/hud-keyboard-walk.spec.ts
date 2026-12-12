import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { DUNGEON_ASSETS, enterDungeon } from '../helpers/boot';
import { takeTurn, waitForPointerReady } from '../helpers/dungeon-turn';
import { nextFrame } from '../helpers/walk';
import { openHubMenu } from '../helpers/hub-menu';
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
    ['chat.open', '.chat-panel .talk-open'],
    ['chat.keyboard', '.chat-panel .keyboard-toggle'],
    ['chat.send', '.chat-panel .send-btn'],
    ['chat.help', '.chat-panel .help-btn'],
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

test.describe('the HUD by keyboard (owner 2026-12-09)', () => {
    test.beforeEach(async ({ game }) => {
        await game.skipWithoutAssets();
    });

    test('in the square, Tab and Shift+Tab reach the chat panel\'s every control, each with its ring', async ({ game }) => {
        const page = game.page;
        const forward = await walk(page, 'Tab');
        expectSeen(forward);
        // The panel's order: its head, the log (one stop), the footer. The
        // field's focus opens the composer, whose buttons and help follow.
        expectInOrder(forward, ['chat.move', 'chat.fold', 'chat.resize', 'chat.log', 'chat.quick', 'chat.field', 'chat.keyboard', 'chat.send', 'chat.help']);
        expect(count(forward, 'chat.log'), 'the transcript is one stop').toBe(1);
        // Tab out of the composer rested it, as a click outside does.
        await expect(page.locator('.chat-panel')).toHaveClass(/resting/);
        expect(forward.filter(stop => stop.name.startsWith('?')), 'nothing unnamed takes focus').toEqual([]);

        const back = await walk(page, 'Shift+Tab');
        expectSeen(back);
        // From the end the composer is resting, so there is no help button
        // yet: the field opens it on the way past, behind the walk.
        expectInOrder(back, ['chat.send', 'chat.keyboard', 'chat.field', 'chat.quick', 'chat.log', 'chat.resize', 'chat.fold', 'chat.move']);

        // Escape on the log hands the game its keys back: chat rests,
        // nothing in the panel keeps focus, and the same press does not
        // also open the town menu.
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
        // A partner, so the team column (one stop for every card) is drawn.
        await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Piplup'));
        await enterDungeon(page, 'tiny-woods', { seed: TURN_PACING_RUN_SEED });
        await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());
        await waitForPointerReady(page);

        const forward = await walk(page, 'Tab');
        expectSeen(forward);
        // The party panel (Status, the leader's card, the team column as
        // one stop, its collapse tab), the minimap and the requests, the
        // bottom bar left to right, then the log.
        expectInOrder(forward, ['party.status', 'party.member', 'party.team', 'party.collapse', 'map', 'requests', 'toolbar', 'moves', 'items', 'menu', 'chat.fold', 'chat.log']);
        for (const roving of ['party.team', 'toolbar', 'moves', 'items']) {
            expect(count(forward, roving), `${roving} is ONE tab stop with roving focus`).toBe(1);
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
});
