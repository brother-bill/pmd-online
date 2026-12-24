import type { Page } from '@playwright/test';
import { computeUiScaleVars } from '@pmd-app/shared/config/ui-scale.config';
import { enterDungeon } from '../helpers/boot';
import { expect, test } from '../helpers/fixtures';
import { overlaps } from '../helpers/move-wheel';
import { installVirtualPad, restoreVirtualPad } from '../helpers/kitchen-input';

/**
 * Move wheel layout guard (hold Q).
 *
 * The reported bug: the four spokes overlapped each other instead of sitting
 * cleanly at up/right/down/left, and were too small to read on a phone. The
 * cause was `min-width` with no ceiling — a long move name grew its spoke
 * until it collided with its neighbours — inside a wheel whose radius was
 * smaller than the boxes it held.
 *
 * One test, on the shared page (`{ game }`), with one dungeon entry. It was
 * two tests and three cold boots, each followed by a dungeon entry: the size
 * probe booted once per UI-size preference, stored in localStorage before the
 * page loaded, and a 390x844 touch phone booted a third time. Neither needed
 * the boot:
 *
 * - **The preference is live.** The Settings slider sets it at runtime,
 *   `BaseUiOverlayComponent` republishes `--ui-magnification` on the signal,
 *   and every length in the wheel is CSS off that one property. So the probe
 *   sets each value through `__pmdTestApi.uiScale`, as the slider does,
 *   reopens the wheel and measures — and the 2x/1x ratio below is what fails
 *   if the wheel ever stops following a live change. The setting is
 *   persisted to localStorage, which `resetGame` does not clear, so the test
 *   puts back the value it found.
 * - **The phone** checks (layout, a tap outside cancels, a tapped spoke
 *   casts) run in `ui-scale-probe.spec.ts`'s portrait phone, which is
 *   already a 390x844 touch context standing on a dungeon floor —
 *   `phoneMoveWheel` in `helpers/move-wheel.ts`.
 * - **The quick item wheel** (RT, #6105) shares this wheel's stylesheet but
 *   not its layout: eight spokes on two diamonds, the d-pad's on the left
 *   side and the face buttons' on the right. So each pass also holds RT on
 *   a virtual pad (`installVirtualPad`, the pad behind
 *   `navigator.getGamepads` the restaurant's specs use) and checks the
 *   eight fit: on the screen, clear of each other, each on its side.
 */

/**
 * The wheel only opens on the player's turn (tryOpen bails otherwise, with no
 * visible feedback) — so wait for that phase before holding Q, or the test
 * races the enemy phase and sees nothing.
 */
async function openWheel(page: Page): Promise<void> {
    // Retry the whole hold: tryOpen() silently declines outside the player
    // phase, and under parallel test load the phase can flip between the
    // check and the keypress. Re-holding is harmless (it is a hold, not a
    // toggle) and makes this immune to that race.
    await expect(async () => {
        await page.keyboard.up('q').catch(() => undefined);
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
            { timeout: 5_000 },
        );
        await page.keyboard.down('q');
        await expect(page.locator('.wheel')).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 45_000 });
}


/**
 * The size probe: the wheel has the whole game screen to stand on, covers no
 * HUD panel, and its text is magnified by the one model.
 *
 * The owner's 2026-09-21 report, in full: "the UI for the move wheel (when
 * holding LT with controller or keyboard equivalent). The squares and text
 * don't scale well at all. They are very tiny on my screen. They should use
 * the entire available screen space which is the whole game screen to display
 * and have the font size large enough for the text."
 *
 * What was measured wrong, and what this file now pins:
 *
 * - **The box.** `width: min(86vmin, 620px)` — a square that stopped growing
 *   at 620px, so on anything above ~720p the compass shrank as a share of the
 *   screen the bigger the screen got. It is now 100% of the backdrop (the
 *   viewport minus a safe-area gutter), which is a superset of the canvas box
 *   on every layout, so `wheel >= canvas` is the check that catches a
 *   re-capped wheel.
 * - **The text.** `clamp(12px, 2.2vmin, 19px)` — capped at 19px, and blind to
 *   the player's UI-size setting either way, because `--ui-font-scale`
 *   resolves to the `:root` 1 for an overlay SIBLING (ui-scale.config.ts).
 *   One magnified font-size (`14px x --ui-magnification`) drives every length
 *   in the component now, so a label's computed size is the thing to measure
 *   and the setting is the thing it must track.
 *
 * Since 2026-12-24 the cards stand together between the HUD's panels and
 * cover none of them (owner: "it needs to fit within the HUD and not cover
 * the other UI elements"; `quick-wheel-fit.ts`). The box is still the whole
 * screen, and the text shrinks only when the room between the panels needs
 * it, down to a smallest size. Under that the cards stand a little over the
 * panels instead (owner, the same day), which is the 2x pass here.
 *
 * Two passes rather than one: at 1x there is room for the full size, so the
 * name is held to the model's own number, and the 2x pass is the top of the
 * preference range (WCAG 2.2 SC 1.4.4's 200%), where the HUD leaves the
 * least room. The bottom of the range is the legibility floor and is measured by
 * the phone check in `ui-scale-probe.spec.ts`, which runs at it.
 *
 * This is also the desktop compass guard — the reported bug was spokes
 * overlapping — so the overlap and arrangement checks below run at both
 * passes.
 */

/** The laptop the Done criteria name, and a 16:10 one — so the canvas is
 *  genuinely letterboxed inside the viewport and `wheel vs canvas` is a real
 *  comparison rather than a tautology. */
const PROBE_VIEWPORT = { width: 1280, height: 800 };

/** Default, and the top of UI_SCALE_PREF_STEPS. */
const PROBE_PREFS = [1, 2] as const;

/** The cap this bug was: a wheel that never grew past 620 CSS px. */
const OLD_CAP_PX = 620;

interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

interface WheelMeasurement {
    magnification: number;
    wheel: Rect;
    canvas: Rect;
    moveFontPx: number;
    keyFontPx: number;
    ppFontPx: number;
    hintFontPx: number;
    /** The marked HUD pieces a card or the hint overlaps, by class, and how deep, px. */
    covered: { piece: string; depth: number }[];
    spokes: (Rect & { dir?: string })[];
}

/** The stored preference, and `--ui-magnification` as published on `:root`. */
const READ_MAGNIFICATION = () => {
    // The container BaseUiOverlayComponent's ResizeObserver measures.
    const r = document.querySelector('app-ui-overlay')?.getBoundingClientRect();
    return {
        container: { width: r?.width ?? 0, height: r?.height ?? 0 },
        pref: (window as any).__pmdTestApi.uiScale() as number,
        published: Number.parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue('--ui-magnification'),
        ),
    };
};

/** RT on the virtual pad (standard mapping: button 7), held or let go. */
async function holdRt(page: Page, down: boolean): Promise<void> {
    await page.evaluate(down => {
        const pad = (window as any).__kitchenPad;
        if (!pad) throw new Error('installVirtualPad first');
        Object.assign(pad.buttons[7], { pressed: down, touched: down, value: down ? 1 : 0 });
    }, down);
}

/**
 * The item wheel at the preference `measureWheel` just set: hold RT until
 * it opens (it opens on the player's turn only, like the move wheel),
 * measure its eight spokes, let go.
 */
async function measureItemWheel(page: Page): Promise<SpokeBox[]> {
    await page.keyboard.up('q');
    await expect(page.locator('app-dungeon-move-wheel .wheel')).toHaveCount(0, { timeout: 5_000 });
    const wheel = page.locator('app-dungeon-item-wheel .wheel');
    try {
        await expect(async () => {
            await holdRt(page, false);
            await page.waitForFunction(
                () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
                { timeout: 5_000 },
            );
            await holdRt(page, true);
            await expect(wheel).toBeVisible({ timeout: 1_500 });
        }).toPass({ timeout: 45_000 });
        return await page.evaluate(() =>
            [...document.querySelectorAll('app-dungeon-item-wheel .wheel .spoke')].map(el => {
                const r = el.getBoundingClientRect();
                return {
                    x: r.x, y: r.y, w: r.width, h: r.height,
                    dir: `slot ${(el as HTMLElement).dataset['quickSlot']}`,
                };
            }),
        );
    } finally {
        await holdRt(page, false);
        await expect(wheel).toHaveCount(0, { timeout: 5_000 });
    }
}

interface SpokeBox {
    x: number;
    y: number;
    w: number;
    h: number;
    dir?: string;
}

/**
 * One pass at `scalePref`, on a page already standing on a floor: let go of
 * the wheel, set the preference LIVE, wait for the page to publish the model
 * for it, reopen the wheel and measure it.
 */
async function measureWheel(page: Page, scalePref: number): Promise<WheelMeasurement> {
    await page.keyboard.up('q');
    await expect(page.locator('.wheel')).toHaveCount(0, { timeout: 5_000 });

    const stored = await page.evaluate(
        pref => (window as any).__pmdTestApi.uiScale(pref) as number,
        scalePref,
    );
    expect(stored, `the ${scalePref}x preference was not stored as itself`).toBe(scalePref);
    await expect
        .poll(
            async () => {
                const read = await page.evaluate(READ_MAGNIFICATION);
                if (read.pref !== scalePref) return `preference reads ${read.pref}`;
                if (!read.container.width) return 'no overlay container';
                const model = Number.parseFloat(
                    computeUiScaleVars(read.container.width, read.container.height, scalePref)[
                        '--ui-magnification'
                    ],
                );
                return Math.abs(read.published - model) / model <= 0.005
                    ? 'published'
                    : `--ui-magnification ${read.published}, model ${model}`;
            },
            {
                message: `the page never republished the model for the ${scalePref}x preference`,
                timeout: 10_000,
            },
        )
        .toBe('published');

    await openWheel(page);
    return page.evaluate(() => {
        const rect = (el: Element | null): Rect => {
            const r = el?.getBoundingClientRect();
            return { x: r?.x ?? 0, y: r?.y ?? 0, w: r?.width ?? 0, h: r?.height ?? 0 };
        };
        const fontPx = (selector: string): number => {
            const el = document.querySelector(selector);
            return el ? Number.parseFloat(getComputedStyle(el).fontSize) : 0;
        };
        // What a wheel keeps off (quick-wheel-fit.ts), its own cards aside.
        const wheel = document.querySelector('.wheel')!;
        const parts = [...wheel.querySelectorAll('.spoke, .hint')].map(rect);
        const covered = [...document.querySelectorAll('[data-hud-obstacle], [data-screen-notice-avoid], [data-wheel-avoid]')]
            .filter(el => !wheel.contains(el) && getComputedStyle(el).visibility !== 'hidden')
            .map(el => {
                const r = rect(el);
                const into = parts.map(p => Math.min(p.x + p.w - r.x, r.x + r.w - p.x, p.y + p.h - r.y, r.y + r.h - p.y));
                return { piece: el.className, depth: r.w > 0 && r.h > 0 ? Math.max(...into) : 0 };
            })
            .filter(({ depth }) => depth > 0.5);
        return {
            covered,
            magnification: Number.parseFloat(
                getComputedStyle(document.documentElement).getPropertyValue(
                    '--ui-magnification',
                ),
            ),
            wheel: rect(document.querySelector('.wheel')),
            canvas: rect(document.querySelector('#game-container canvas')),
            moveFontPx: fontPx('.wheel .spoke .move'),
            keyFontPx: fontPx('.wheel .spoke .key'),
            ppFontPx: fontPx('.wheel .spoke .pp'),
            hintFontPx: fontPx('.wheel .hint'),
            spokes: [...document.querySelectorAll('.wheel .spoke')].map(el => ({
                ...rect(el),
                dir: [...el.classList].find(c =>
                    ['up', 'right', 'down', 'left'].includes(c),
                ),
            })),
        };
    });
}

test.describe('move wheel size', () => {
    test('stands between the HUD panels and magnifies its text with the setting', async ({ game }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        // The fixture puts the shared page's own size back for the next test.
        await page.setViewportSize(PROBE_VIEWPORT);
        await enterDungeon(page);

        const found = await page.evaluate(() => (window as any).__pmdTestApi.uiScale() as number);
        const passes: Record<number, WheelMeasurement> = {};
        const itemPasses: Record<number, SpokeBox[]> = {};
        await installVirtualPad(page);
        try {
            for (const pref of PROBE_PREFS) {
                passes[pref] = await measureWheel(page, pref);
                itemPasses[pref] = await measureItemWheel(page);
            }
        } finally {
            // Persisted, and `resetGame` leaves localStorage alone: the next
            // test on this page must not inherit a 2x interface.
            await page.keyboard.up('q').catch(() => undefined);
            await restoreVirtualPad(page).catch(() => undefined);
            await page.evaluate(pref => (window as any).__pmdTestApi.uiScale(pref), found);
        }

        console.log(
            `move wheel at ${PROBE_VIEWPORT.width}x${PROBE_VIEWPORT.height}:\n` +
                PROBE_PREFS.map(pref => {
                    const m = passes[pref];
                    return (
                        `  ${pref}x  magnification=${m.magnification}  ` +
                        `wheel=${m.wheel.w.toFixed(0)}x${m.wheel.h.toFixed(0)}  ` +
                        `canvas=${m.canvas.w.toFixed(0)}x${m.canvas.h.toFixed(0)}  ` +
                        `move=${m.moveFontPx.toFixed(1)}px  key=${m.keyFontPx.toFixed(1)}px  ` +
                        `pp=${m.ppFontPx.toFixed(1)}px  hint=${m.hintFontPx.toFixed(1)}px`
                    );
                }).join('\n'),
        );

        for (const pref of PROBE_PREFS) {
            const { wheel, canvas, moveFontPx, spokes, magnification } = passes[pref];
            const label = `${pref}x magnification`;

            expect(magnification, `${label}: the model never published one`).toBeGreaterThan(0);
            expect(canvas.w, `${label}: no canvas to compare against`).toBeGreaterThan(0);

            // ── the box: the game screen, not a 620px square ──────────────
            expect(wheel.w, `${label}: wheel narrower than the canvas`).toBeGreaterThanOrEqual(
                canvas.w * 0.9,
            );
            expect(wheel.h, `${label}: wheel shorter than the canvas`).toBeGreaterThanOrEqual(
                canvas.h * 0.9,
            );
            expect(wheel.w, `${label}: the old ${OLD_CAP_PX}px cap is back`).toBeGreaterThan(
                OLD_CAP_PX,
            );
            // ...and still ON the screen, at both magnifications.
            expect(wheel.x).toBeGreaterThanOrEqual(0);
            expect(wheel.y).toBeGreaterThanOrEqual(0);
            expect(wheel.x + wheel.w).toBeLessThanOrEqual(PROBE_VIEWPORT.width);
            expect(wheel.y + wheel.h).toBeLessThanOrEqual(PROBE_VIEWPORT.height);

            // ── the text: readable, and every spoke still clear ───────────
            // BALANCE.quickWheel.minOfChosen (46%), and never over the model's own size.
            expect(moveFontPx, `${label}: move name too small to read`).toBeGreaterThanOrEqual(Math.floor(14 * magnification * 0.46));
            expect(moveFontPx, `${label}: move name over the model`).toBeLessThanOrEqual(14 * magnification + 0.5);
            expect(passes[pref].ppFontPx, `${label}: PP too small to read`).toBeGreaterThanOrEqual(14);
            expect(spokes).toHaveLength(4);
            for (const s of spokes) {
                expect(s.x, `${label}: ${s.dir} clipped left`).toBeGreaterThanOrEqual(0);
                expect(s.y, `${label}: ${s.dir} clipped top`).toBeGreaterThanOrEqual(0);
                expect(s.x + s.w, `${label}: ${s.dir} clipped right`).toBeLessThanOrEqual(
                    PROBE_VIEWPORT.width,
                );
                expect(s.y + s.h, `${label}: ${s.dir} clipped bottom`).toBeLessThanOrEqual(
                    PROBE_VIEWPORT.height,
                );
            }
            for (let i = 0; i < spokes.length; i++) {
                for (let j = i + 1; j < spokes.length; j++) {
                    expect(
                        overlaps(spokes[i], spokes[j]),
                        `${label}: ${spokes[i].dir} overlaps ${spokes[j].dir}`,
                    ).toBe(false);
                }
            }
            // ── between the HUD's panels, on none of them (owner 2026-12-24) ──
            // At 2x this window has less room than the smallest text needs: a
            // little of a panel's edge, under one line of a name.
            if (pref === 1) expect(passes[pref].covered, `${label}: what the wheel covers`).toEqual([]);
            for (const { piece, depth } of passes[pref].covered) {
                expect(depth, `${label}: how deep it stands over ${piece}`).toBeLessThanOrEqual(moveFontPx);
            }
        }

        // ── the item wheel (RT): eight spokes, two diamonds, all clear ────
        for (const pref of PROBE_PREFS) {
            const label = `item wheel at ${pref}x`;
            const spokes = itemPasses[pref];
            console.log(
                `${label}: ` + spokes.map(s => `${s.dir} ${s.w.toFixed(0)}x${s.h.toFixed(0)}`).join('  '),
            );
            expect(spokes, `${label}: eight spokes`).toHaveLength(8);
            // Laid out like the pad: each d-pad card left of its twin on the
            // face diamond (slots 5-8 of 1-4), wherever the wheel stands.
            const centre = (slot: number) => spokes.filter(s => s.dir === `slot ${slot}`).map(s => s.x + s.w / 2)[0];
            for (const slot of [1, 2, 3, 4]) {
                expect(centre(slot + 4), `${label}: slot ${slot + 4} is not left of slot ${slot}`).toBeLessThan(centre(slot));
            }
            for (const s of spokes) {
                expect(s.x, `${label}: ${s.dir} clipped left`).toBeGreaterThanOrEqual(0);
                expect(s.y, `${label}: ${s.dir} clipped top`).toBeGreaterThanOrEqual(0);
                expect(s.x + s.w, `${label}: ${s.dir} clipped right`).toBeLessThanOrEqual(PROBE_VIEWPORT.width);
                expect(s.y + s.h, `${label}: ${s.dir} clipped bottom`).toBeLessThanOrEqual(PROBE_VIEWPORT.height);
            }
            for (let i = 0; i < spokes.length; i++) {
                for (let j = i + 1; j < spokes.length; j++) {
                    expect(overlaps(spokes[i], spokes[j]), `${label}: ${spokes[i].dir} overlaps ${spokes[j].dir}`).toBe(false);
                }
            }
        }

        // ── the regression itself: a size that ignores the setting ────────
        // At 1x there is room for the model's full size. The old vmin clamps
        // stopped at 19px whatever the model said.
        expect(passes[1].moveFontPx, 'the move name did not follow the UI-scale setting').toBeCloseTo(14 * passes[1].magnification, 0);
    });
});
