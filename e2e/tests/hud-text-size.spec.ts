import type { Page } from '@playwright/test';
import { UI_SCALE_PREF_STEPS } from '@pmd-app/shared/config/ui-scale.config';
import { contrastRatio } from '@pmd-app/shared/config/type-colours.config';
import { enterDungeon } from '../helpers/boot';
import { expect, test } from '../helpers/fixtures';
import { installVirtualPad, restoreVirtualPad } from '../helpers/kitchen-input';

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
    /** Whether any panel starts folded, and how many of the bar's own controls are cut off by it. */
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
            for (const control of document.querySelectorAll('.bottom-bar button, .bottom-bar .card')) {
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
                if (pref <= 1 && folded > 0) said.push(`${at}: ${folded} panels start folded`);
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
