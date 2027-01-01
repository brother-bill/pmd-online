import type { Page } from '@playwright/test';
import { UI_SCALE_PREF_STEPS, UI_SHORT_WINDOW_MAX_HEIGHT_PX, UI_TARGET_MIN_PX } from '@pmd-app/shared/config/ui-scale.config';
import { contrastRatio } from '@pmd-app/shared/config/type-colours.config';
import { assetsReachable, enterDungeon, openApp, playFromMenu } from '../helpers/boot';
import { expect, test } from '../helpers/fixtures';
import { installVirtualPad, restoreVirtualPad } from '../helpers/kitchen-input';
import { fillQuickSlots } from '../helpers/quick-slots';
import { keepTouchDeckUp } from '../helpers/touch-deck';

/**
 * The whole dungeon HUD is on the screen at every text size (#7763, owner
 * 2026-12-24). At the largest one on 1920x1080 the minimap, the requests and
 * part of the bar used to be past the right edge: the bar's width counted
 * toward the HUD grid's columns, so the grid grew wider than the window.
 *
 * It needs a browser: the answer is a CSS grid, two components in two
 * coordinate spaces (the HUD's design box and the log's screen px) and the
 * ResizeObservers between them. Which step the HUD takes at which size is
 * `hud-fit.spec.ts`. `scripts/probe-hud-fit.cjs` prints the same measure with
 * pictures, for a party of four.
 */
test.describe.configure({ mode: 'serial' });

const WINDOWS = [
    { width: 1366, height: 768 },
    { width: 1600, height: 900 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1440 },
    { width: 3440, height: 1440 },
];
const LARGEST = UI_SCALE_PREF_STEPS[UI_SCALE_PREF_STEPS.length - 1];
const FOLDED = '.side-collapse[aria-expanded="false"], .tracker .fold[aria-expanded="false"], .chat-panel .log-fold[aria-expanded="false"]';

/** The HUD's panels, by the element whose box is the visible piece. */
const PANELS = {
    party: '.side-wrap',
    vitals: '.vitals',
    floor: 'app-dungeon-floor-pill .pill',
    map: '.minimap-plate',
    requests: '.tracker',
    face: '.toolbar',
    bar: '.bottom-bar',
    log: '.chat-panel',
};

interface Reading {
    /** What is missing, past an edge of the window, or over another panel, in words. Empty is the pass. */
    wrong: string[];
    /** How many of the three panels that fold are folded. */
    folded: number;
}

/** Set the text size as the Settings slider does, and wait until three frames lay out alike. */
async function atTextSize(page: Page, pref: number): Promise<void> {
    await page.evaluate(p => (window as any).__pmdTestApi.uiScale(p), pref);
    await rested(page);
}

async function rested(page: Page): Promise<void> {
    await page.evaluate(async selectors => {
        const at = () =>
            selectors.map(selector => {
                const r = document.querySelector(selector)?.getBoundingClientRect();
                return r ? [r.left, r.top, r.right, r.bottom].map(Math.round).join() : '-';
            }).join(';');
        for (let last = '', same = 0; same < 3; ) {
            await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
            const now = at();
            same = now === last ? same + 1 : 0;
            last = now;
        }
    }, [...Object.values(PANELS), '#game-container']);
}

const read = (page: Page): Promise<Reading> =>
    page.evaluate(
        ({ panels, foldedSelector }) => {
            const wrong: string[] = [];
            const past = (r: DOMRect) => Math.round(Math.max(-r.left, -r.top, r.right - innerWidth, r.bottom - innerHeight));
            const boxes: [string, DOMRect][] = [];
            for (const [name, selector] of Object.entries(panels)) {
                const r = document.querySelector(selector)?.getBoundingClientRect();
                if (!r || r.width === 0 || r.height === 0) wrong.push(`${name} is not drawn`);
                else boxes.push([name, r]);
            }
            for (const [name, r] of boxes) if (past(r) > 0) wrong.push(`${name} is ${past(r)}px past the edge`);
            for (const [i, [name, a]] of boxes.entries()) {
                for (const [other, b] of boxes.slice(i + 1)) {
                    const depth = Math.min(a.right - b.left, b.right - a.left, a.bottom - b.top, b.bottom - a.top);
                    if (depth > 1) wrong.push(`${name} is ${Math.round(depth)}px over ${other}`);
                }
            }
            // The bar's own controls, inside the bar: a card squeezed past its room would run out of the plate.
            const bar = document.querySelector('.bottom-bar')!.getBoundingClientRect();
            // Its handle alone stands astride the left edge, off the cards.
            for (const control of document.querySelectorAll('.bottom-bar button:not(.bar-handle), .bottom-bar .card')) {
                const r = control.getBoundingClientRect();
                if (r.left < bar.left - 1 || r.right > bar.right + 1 || r.top < bar.top - 1 || r.bottom > bar.bottom + 1) {
                    wrong.push(`${control.className} is outside the bar`);
                }
            }
            return { wrong, folded: document.querySelectorAll(foldedSelector).length };
        },
        { panels: PANELS, foldedSelector: FOLDED },
    );

/** Hold a quick wheel at the size set, and hand back its names' text size and its hint's colors. */
async function wheel(page: Page, wheelTag: string, hold: (down: boolean) => Promise<unknown>) {
    const up = page.locator(`${wheelTag} .wheel.fitted`);
    try {
        await expect(async () => {
            await hold(false);
            await page.waitForFunction(() => (window as any).__pmdTestApi.dungeonState().phase === 'player', undefined, { timeout: 5_000 });
            await hold(true);
            await expect(up).toBeVisible({ timeout: 1_500 });
        }).toPass({ timeout: 30_000 });
        return await page.evaluate(tag => {
            const root = document.querySelector(`${tag} .wheel`)!;
            const hint = getComputedStyle(root.querySelector('.hint')!);
            return {
                nameFontPx: parseFloat(getComputedStyle(root).fontSize),
                hintColor: hint.color,
                hintBacking: hint.backgroundColor,
                off: [...root.querySelectorAll('.spoke, .hint')].filter(el => {
                    const r = el.getBoundingClientRect();
                    return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight;
                }).length,
            };
        }, wheelTag);
    } finally {
        await hold(false);
        await expect(page.locator(`${wheelTag} .wheel`)).toHaveCount(0, { timeout: 5_000 });
    }
}

const hex = (rgb: string): string => {
    const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(rgb);
    if (!channels) throw new Error(`not a solid color: ${rgb}`);
    return `#${channels.slice(1).map(c => Number(c).toString(16).padStart(2, '0')).join('')}`;
};

test.describe('the dungeon HUD at every text size', () => {
    let found = 1;

    test.beforeEach(async ({ game }) => {
        await game.skipWithoutAssets();
        found = await game.page.evaluate(() => (window as any).__pmdTestApi.uiScale() as number);
        await enterDungeon(game.page);
        await expect(game.page.locator(PANELS.party)).toBeVisible();
    });

    // Persisted, and `resetGame` leaves localStorage alone.
    test.afterEach(async ({ game }) => {
        await game.page.evaluate(pref => {
            (window as any).__pmdTestApi.uiScale(pref);
        }, found);
    });

    test('every panel is on the screen and on no other panel, in five windows', async ({ game }) => {
        const { page } = game;
        const said: string[] = [];
        for (const window of WINDOWS) {
            await page.setViewportSize(window);
            for (const pref of UI_SCALE_PREF_STEPS) {
                await atTextSize(page, pref);
                const { wrong, folded } = await read(page);
                const at = `${window.width}x${window.height} at ${pref}`;
                said.push(...wrong.map(line => `${at}: ${line}`));
                // A short window rests the log as one line over the bar, at every size (`hudLowOnSpace`).
                const line = window.height <= UI_SHORT_WINDOW_MAX_HEIGHT_PX ? 1 : 0;
                if (pref <= 1 && folded > line) said.push(`${at}: ${folded} panels start folded`);
            }
        }
        expect(said).toEqual([]);
    });

    test('at the largest size the opened panels still fit, and the quick wheels keep their text', async ({ game }) => {
        const { page } = game;
        const said: string[] = [];
        for (const window of WINDOWS) {
            await page.setViewportSize(window);
            await atTextSize(page, LARGEST);
            // Opened once: the choice is remembered for the windows after.
            await page.evaluate(selector => {
                for (const fold of document.querySelectorAll<HTMLElement>(selector)) fold.click();
            }, FOLDED);
            await rested(page);
            const { wrong, folded } = await read(page);
            const at = `${window.width}x${window.height}, all open`;
            said.push(...wrong.map(line => `${at}: ${line}`));
            if (folded > 0) said.push(`${at}: ${folded} panels stayed folded`);
        }
        expect(said).toEqual([]);

        // Folded again, as a player who raises the size finds them.
        await page.evaluate(() => {
            for (const fold of document.querySelectorAll<HTMLElement>('.side-collapse, .tracker .fold, .chat-panel .log-fold')) fold.click();
        });
        await page.setViewportSize({ width: 1920, height: 1080 });
        await rested(page);
        await installVirtualPad(page);
        try {
            const moves = await wheel(page, 'app-dungeon-move-wheel', down => (down ? page.keyboard.down('q') : page.keyboard.up('q')));
            const items = await wheel(page, 'app-dungeon-item-wheel', down =>
                page.evaluate(d => {
                    Object.assign((window as any).__kitchenPad.buttons[7], { pressed: d, touched: d, value: d ? 1 : 0 });
                }, down),
            );
            console.log(`quick wheels at ${LARGEST}x on 1920x1080: moves ${moves.nameFontPx}px, items ${items.nameFontPx}px`);
            // 46px is what the move wheel had while the panels were in its way.
            expect(moves.nameFontPx, 'the move wheel').toBeGreaterThan(46);
            expect(items.nameFontPx, 'the item wheel').toBeGreaterThanOrEqual(46);
            for (const { hintColor, hintBacking, off } of [moves, items]) {
                expect(contrastRatio(hex(hintColor), hex(hintBacking)), 'the hint line on its backing').toBeGreaterThanOrEqual(4.5);
                expect(off, 'cards past the edge of the screen').toBe(0);
            }
        } finally {
            await page.keyboard.up('q').catch(() => undefined);
            await restoreVirtualPad(page).catch(() => undefined);
        }
        // The bar is back once the wheel is down.
        await expect(page.locator(PANELS.bar)).toBeVisible();
    });
});

/**
 * The setting changes the whole bottom bar, bigger and smaller, on every
 * screen (owner 2026-12-26). A phone's slots, arrows, Bag and Menu were held
 * at 44 CSS px, so there the setting did nothing to them. Their floor is
 * 24 CSS px (WCAG 2.2 SC 2.5.8). The numbers are `quick-items.spec.ts`.
 */
const SIZES = [UI_SCALE_PREF_STEPS[0], 1, LARGEST];
/** WCAG 2.2 SC 2.5.8, less the rounding of a scaled box. */
const FLOOR = UI_TARGET_MIN_PX - 0.1;

interface Bar {
    /** Each kind of control's shorter side, CSS px, and the size a move's name is drawn at. */
    sizes: Record<string, number>;
    height: number;
    wrong: string[];
}

async function barAt(page: Page, size: number): Promise<Bar> {
    await page.evaluate(s => (window as any).__pmdTestApi.uiScale(s), size);
    return page.evaluate(async () => {
        const kinds: Record<string, string> = {
            slot: '.slot:not(.gap)', arrow: ':is(.pager, .edge)', bag: '.sys.bag', menu: '.sys.menu', move: 'app-dungeon-move-cards .card:not(.empty)',
        };
        const seen = (el: Element) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        };
        const all = (selector: string) => [...document.querySelectorAll(`.bottom-bar ${selector}`)].filter(seen);
        const boxes = () => all('*').map(el => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(); }).join(';');
        // The bar measures its room and lays out again: wait until three frames agree.
        for (let last = '', same = 0; same < 3; ) {
            await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
            const now = boxes();
            same = now === last ? same + 1 : 0;
            last = now;
        }
        const bar = document.querySelector('.bottom-bar')!.getBoundingClientRect();
        const picture = document.querySelector('#game-container')!.getBoundingClientRect();
        const sizes: Record<string, number> = {};
        const wrong: string[] = [];
        for (const [kind, selector] of Object.entries(kinds)) {
            const found = all(selector);
            if (found.length === 0) continue;
            sizes[kind] = Math.min(...found.map(el => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); }));
            for (const el of found) {
                const r = el.getBoundingClientRect();
                // The slim row's items scroll: those past the item part are not drawn.
                const view = el.closest('.row .slots')?.getBoundingClientRect() ?? bar;
                if (view !== bar && (r.right < view.left + 1 || r.left > view.right - 1)) continue;
                if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.bottom > picture.bottom + 0.5) wrong.push(`${kind} is out of the picture`);
                if (r.left < bar.left - 1 || r.right > bar.right + 1) wrong.push(`${kind} is outside the bar`);
            }
        }
        const name = all('.name')[0] as HTMLElement | undefined;
        if (name) sizes['move name'] = parseFloat(getComputedStyle(name).fontSize) * (name.getBoundingClientRect().height / (name.offsetHeight || 1));
        return { sizes, height: bar.height, wrong };
    });
}

/** The bar at the smallest, the normal and the largest setting: every control bigger each time, and none under the floor. */
async function expectSettingMovesBar(page: Page, screen: string, kinds: string[]): Promise<void> {
    const bars: Bar[] = [];
    for (const size of SIZES) bars.push(await barAt(page, size));
    console.log(screen, JSON.stringify(bars.map(bar => ({ height: Math.round(bar.height), ...Object.fromEntries(Object.entries(bar.sizes).map(([k, v]) => [k, Math.round(v * 10) / 10])) }))));
    const [small, normal, large] = bars;
    for (const [i, bar] of bars.entries()) {
        expect(bar.wrong, `${screen} at ${SIZES[i]}`).toEqual([]);
        for (const [kind, px] of Object.entries(bar.sizes)) {
            if (kind !== 'move name') expect(px, `${screen} at ${SIZES[i]}: ${kind}`).toBeGreaterThanOrEqual(FLOOR);
        }
    }
    for (const kind of kinds) {
        const [a, b, c] = [small, normal, large].map(bar => bar.sizes[kind] ?? NaN);
        expect(c, `${screen}: ${kind} at the largest setting`).toBeGreaterThan(b);
        // The floor is the one thing that may hold a control up.
        if (a > 24.5) expect(a, `${screen}: ${kind} at the smallest setting`).toBeLessThan(b);
        else expect(a, `${screen}: ${kind} at the smallest setting`).toBeLessThanOrEqual(b + 0.1);
    }
    // A phone on its side has two buttons on top of each other there, each at the floor.
    if (small.height > 2 * 24 + 2.5) expect(small.height, `${screen}: the bar at the smallest setting`).toBeLessThan(normal.height);
    else expect(small.height, `${screen}: the bar at the smallest setting`).toBeLessThanOrEqual(normal.height + 0.1);
    expect(normal.height, `${screen}: the bar at the normal setting`).toBeLessThan(large.height);
}

test('on a small laptop and at 1920x1080 the HUD size setting changes the whole bar, both ways', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    const found = await page.evaluate(() => (window as any).__pmdTestApi.uiScale() as number);
    try {
        await enterDungeon(page);
        for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
            await page.setViewportSize(viewport);
            await expectSettingMovesBar(page, `${viewport.width}x${viewport.height}`, ['slot', 'arrow', 'bag', 'menu', 'move name']);
        }
    } finally {
        // Persisted, and `resetGame` leaves localStorage alone.
        await page.evaluate(pref => { (window as any).__pmdTestApi.uiScale(pref); }, found);
    }
});

/**
 * The bar's shape goes by the room there is, on the same page and with no
 * reload (owner 2026-12-27): a computer's window made as narrow as a phone gets
 * the phone's one slim row, and where the eight quick slots do not fit beside
 * the moves they are behind one button, never both. The edges are
 * `hud-fit.spec.ts`.
 */
test('the bar goes by the room in the window: the slots in sight, behind one button, or one slim row', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    const found = await page.evaluate(() => (window as any).__pmdTestApi.uiScale() as number);
    const drawn = async (width: number, height: number, size: number) => {
        await page.setViewportSize({ width, height });
        await barAt(page, size);
        return page.evaluate(() => {
            const seen = (selector: string) => [...document.querySelectorAll(`.bottom-bar ${selector}`)].filter(el => el.getBoundingClientRect().width > 0);
            const over = seen('.edge').map(el => el.getBoundingClientRect());
            const view = document.querySelector('.bottom-bar .slots')!.getBoundingClientRect();
            const clear = (r: DOMRect) => r.left > view.left - 1 && r.right < view.right + 1 && !over.some(o => r.left < o.right - 1 && r.right > o.left + 1);
            return {
                moves: seen('app-dungeon-move-cards .card').length,
                slots: seen('.slot').filter(el => clear(el.getBoundingClientRect())).length,
                button: seen('.sys.quick').length,
                bagAndMenu: seen('.sys.bag, .sys.menu').length,
                arrows: seen('.edge').map(el => (el.classList.contains('before') ? 'left' : 'right')),
            };
        });
    };
    try {
        await enterDungeon(page);
        await fillQuickSlots(page);
        const moves = await page.locator('.bottom-bar app-dungeon-move-cards .card:not(.empty)').count();
        const wide = { moves: 4, slots: 8, button: 0, bagAndMenu: 2, arrows: [] };
        expect(await drawn(1366, 768, 1.5), '1366x768, larger').toEqual(wide);
        expect(await drawn(760, 600, LARGEST), '760x600, the largest').toEqual({ ...wide, slots: 0, button: 1 });
        await page.locator('.bottom-bar .sys.quick').click();
        await expect(page.locator('.bottom-bar .slot').first(), 'the panel').toBeVisible();
        await expect(page.locator('.bottom-bar .slot')).toHaveCount(8);
        await page.keyboard.press('Escape');
        await expect(page.locator('.bottom-bar .slot').first()).toBeHidden();
        expect(await drawn(700, 600, 1), '700x600').toEqual({ ...wide, moves });
        expect(await drawn(393, 873, 1), '393x873').toEqual({ ...wide, moves, slots: 3, arrows: ['right'] });
        await page.locator('.bottom-bar .edge.after').click();
        await page.locator('.bottom-bar .edge.after').click();
        await expect(page.locator('.bottom-bar .edge.after'), 'the last item is in sight').toHaveCount(0);
        await expect(page.locator('.bottom-bar .edge.before')).toBeVisible();
        expect(await drawn(1366, 768, 1), 'and back').toEqual(wide);
    } finally {
        await page.evaluate(pref => { (window as any).__pmdTestApi.uiScale(pref); }, found);
    }
});

/** What of the HUD is under a touch button, in words (#8414). Empty is the pass. */
const underButtons = (page: Page): Promise<string[]> =>
    page.evaluate(() => {
        const boxes = (selectors: Record<string, string>) =>
            Object.entries(selectors).flatMap(([name, selector]) => {
                const r = document.querySelector(selector)?.getBoundingClientRect();
                return r && r.width > 0 && r.height > 0 ? [{ name, r }] : [];
            });
        const pieces = boxes({
            party: '.side-body', 'the fold tab': '.side-collapse', vitals: '.vitals', floor: 'app-dungeon-floor-pill .pill',
            map: '.minimap-plate', requests: '.tracker', bar: '.bottom-bar', log: '.log-strip',
            'the last move': 'app-dungeon-move-cards .card:last-child',
        });
        const buttons = boxes({ L: '.deck .shoulder-l', R: '.deck .shoulder-r', stick: '.deck .stick-base', faces: '.deck .diamond', START: '.deck .start' });
        const wrong = ['map', 'requests', 'log'].filter(name => !pieces.some(p => p.name === name)).map(name => `${name} is not drawn`);
        if (buttons.length < 5) wrong.push(`only ${buttons.map(b => b.name).join()} drawn`);
        for (const { name, r } of pieces) {
            for (const { name: button, r: b } of buttons) {
                const depth = Math.min(r.right - b.left, b.right - r.left, r.bottom - b.top, b.bottom - r.top);
                if (depth > 0.5) wrong.push(`${name} is ${Math.round(depth)}px under ${button}`);
            }
        }
        for (const pp of document.querySelectorAll('.bottom-bar .slim-facts .pp')) {
            if (pp.scrollWidth > pp.clientWidth) wrong.push(`the PP ${pp.textContent?.trim()} is cut`);
        }
        return wrong;
    });

// COLD BOOT: `isMobile` / `hasTouch` are context options, which the shared
// desktop page cannot change.
test.describe('the bar on a phone', () => {
    test.use({ viewport: { width: 393, height: 873 }, isMobile: true, hasTouch: true });

    test('upright and on its side the HUD size setting changes the whole bar, both ways', async ({ page }) => {
        await keepTouchDeckUp(page);
        await openApp(page);
        test.skip(!(await assetsReachable(page)), 'asset CDN unreachable');
        await playFromMenu(page);
        // A request, so its card is under the map, and four moves, so the row is full.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.updateRosterEntry((await api.saveLeader()).id, { moves: ['Ember', 'Growl', 'Bite', 'Tackle'] });
            await api.acceptMission({
                id: 'e2e-find', kind: 'daily', difficulty: 1, reward: { money: 100, rp: 1 }, dungeonId: 'tiny-woods',
                type: 'find-item', client: 'Caterpie', targetFloor: 2, target: 'oran_berry',
            });
        });
        await enterDungeon(page);
        await fillQuickSlots(page);
        await expectSettingMovesBar(page, '393x873', ['slot', 'arrow', 'bag', 'menu', 'move', 'move name']);

        await page.setViewportSize({ width: 844, height: 390 });
        await expect(page.locator('.bottom-bar')).toBeVisible();
        await expectSettingMovesBar(page, '844x390', ['move', 'move name']);

        const said: string[] = [];
        for (const [width, height] of [[568, 320], [640, 360], [667, 375], [844, 390]]) {
            await page.setViewportSize({ width, height });
            for (const size of [1, 1.5, LARGEST]) {
                await atTextSize(page, size);
                said.push(...(await underButtons(page)).map(line => `${width}x${height} at ${size}: ${line}`));
            }
        }
        expect(said, 'nothing of the HUD is under a touch button').toEqual([]);
    });
});
