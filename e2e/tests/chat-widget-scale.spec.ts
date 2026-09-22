import { test, expect } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Team Talk: legible on a 2K monitor, and honest about needing a party.
 *
 * The owner's 2026-09-14 playtest, in full: "the bottom right, the Team Chat
 * dialog, the text is very tiny. Especially on my 2k resolution monitor. How
 * do i even chat to my team? no option to create a chat bubble over my
 * pokemon / an input box. do i need to have someone else in my lobby?"
 *
 * Two different findings in one report, and this probe covers both.
 *
 * 1. **Sizing — a real bug.** `app-chat-widget` is a screen-space SIBLING of
 *    `.overlay-wrapper` (phaser-game.component.html), the one context with no
 *    geometric scale, so `--ui-font-scale` resolves to the `:root` 1 there
 *    and every `calc(13px * var(--ui-font-scale, 1))` it carried drew a plain
 *    13px — while `.talk-input`'s `font: inherit` reached a `.chat-panel`
 *    that declared no size at all and landed on the UA default. On a
 *    2560x1440 monitor that is 10-13px of text in the corner of a game whose
 *    HUD renders at ~36px. The widget now reads `--ui-magnification` itself
 *    (one font-size on `:host`, everything else in `em` off it), so this
 *    measures COMPUTED font sizes at 1440p at two magnification settings and
 *    asserts both the floor and the tracking.
 *
 * 2. **"do i need someone else in my lobby?"** — the answer was yes when this
 *    file was written (doc 23, party room only) and the defect was that the
 *    widget only said so by leaving the field out. The owner has since
 *    changed the RULE (2026-09-15, doc 23 §7): solo Team Talk works and
 *    talks to yourself. So this file asserts the live field, the solo copy
 *    that says nobody else hears it, and Start Party still under it —
 *    rendered DOM plus its accessibility wiring (4.1.2). The bubble-crispness
 *    half of the same playtest lives in `chat-bubble-crispness.spec.ts`.
 *
 * 3. **Sending closes the composer (#201, 2026-09-21).** Owner: "once you
 *    send the input, it should close the text input and go back to the very
 *    transparent background view." The widget has two states now — composing
 *    and RESTING — and `sendTeamTalk` ends the composing one
 *    (`chat-widget.component.ts`, `onInputKeydown` → `sendTeamTalk` →
 *    `closePanel`). In the SQUARE, resting is the PILL: the panel only keeps
 *    a transparent log behind it while a dungeon run is active
 *    (`!chat.panelOpen() && !store.dungeonActive()` in the template), so
 *    after Enter there is no `.chat-log` on screen to read the sent line out
 *    of. This file used to assert the line straight off the still-open panel
 *    and went red the day #201 landed; it asserts the composer CLOSED now,
 *    then re-opens it with the same key a player would and reads the
 *    transcript there — which is also where `logEntry` is measured, the one
 *    state that renders a chat row at all in the hub.
 *
 * Also confirmed here, unchanged: a sent line bubbles over your own Pokemon
 * in the square (hub-world.scene.ts's CHAT_BUBBLE handler). The bubbles are
 * timed canvas text, so it is read through `__pmdTestApi.chatBubbleCount()`,
 * the same way `hubChatter` reads the ambient layer.
 *
 * Canvas + CDN test (the square has to actually load), so it skips itself
 * when the asset host is unreachable, like dungeon-run.spec.ts. Fleet agent
 * jobs are exempt from the e2e suite (guidelines/PROJECT.md, Definition of
 * Done step 5); run this one by hand with:
 *
 *   cd apps/pmd-online/e2e && npx playwright test chat-widget-scale.spec.ts
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** The reported monitor. Every measurement below is taken here. */
const VIEWPORT = { width: 2560, height: 1440 };

/**
 * The two magnification settings the probe compares: the default, and one
 * step-grid notch up (ui-scale.config.ts, UI_SCALE_PREF_STEPS). 1.5 rather
 * than 2 because it has to be a value the ratio assertion can distinguish
 * from "capped" — 2x is the top of the range.
 */
const SCALE_PREFS = [1, 1.5] as const;

/**
 * The WCAG 1.4.4 floor this widget is held to: nothing it renders may
 * compute under 12 CSS px, at any magnification the model can publish.
 * (MIN_UI_MAGNIFICATION means the real minimum is 1.3x that; this is the
 * hard floor, not the expected value.)
 */
const MIN_FONT_PX = 12;

/**
 * Ratio tolerance on "1.5x the setting renders 1.5x the text". The sizes are
 * `em` multiples of one magnified font-size, so the only thing that can move
 * them off exactly 1.5 is the browser's own font-size rounding — sub-1%
 * at these sizes. 5% leaves room for that without being able to hide a
 * length that stopped tracking the setting (the bug this file exists for
 * moves it to a ratio of 1.0).
 */
const RATIO_TOLERANCE = 0.05;

/** Every text the probe measures, by the selector that finds it. */
const MEASURED = {
    pill: '.chat-pill',
    pillLabel: '.pill-text',
    panelTitle: '.panel-title',
    notice: '.chat-panel .notice',
    input: '.talk-input',
    logEntry: '.chat-log .line',
} as const;

type MeasuredKey = keyof typeof MEASURED;

async function waitForTestApi(page: Page): Promise<void> {
    // waitUntil: 'load', never 'networkidle' — Trystero keeps P2P/WebSocket
    // connections open indefinitely, so 'networkidle' never resolves here.
    await page.goto(APP_URL, { waitUntil: 'load' });
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15_000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

/**
 * Boot into the square with the player's magnification preference already
 * stored, so the app publishes `--ui-magnification` from it on the first
 * measurement rather than after a settings round-trip. The storage shape is
 * UiSettingsService's own (`pmd:ui-settings`, versioned, clamped on read).
 */
async function enterSquare(page: Page, scalePref: number): Promise<void> {
    await page.addInitScript(
        pref => localStorage.setItem('pmd:ui-settings', JSON.stringify({ v: 1, scale: pref })),
        scalePref,
    );
    await waitForTestApi(page);

    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    // Hub ENTRY cutscenes own the input while they run and would eat the
    // keyboard shortcuts under test; spend them first (hub-station-reach's
    // approach).
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('square.pond'));
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));

    await page.getByRole('option', { name: /^play$/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
        { timeout: 90_000 },
    );
    // base-ui-overlay publishes the model's custom properties from a
    // ResizeObserver callback — wait for it to have actually run once.
    await page.waitForFunction(
        () => getComputedStyle(document.documentElement).getPropertyValue('--ui-scale') !== '',
        { timeout: 15_000 },
    );
}

/** Computed font-size, in CSS px, of the first match — null if absent. */
async function fontPx(page: Page, selector: string): Promise<number | null> {
    return page.evaluate(sel => {
        const el = document.querySelector(sel);
        return el ? Number.parseFloat(getComputedStyle(el).fontSize) : null;
    }, selector);
}

/**
 * Put the widget into its PARTY face without a second browser: creating a
 * party is a local act (PartySessionService.joinParty sets the share code
 * synchronously, peers arrive later or never), so Play Together's own
 * "Create a party" button is enough to unlock the live input — which is also
 * the exact route the solo panel's Start Party button offers.
 */
async function createPartyFromChatPanel(page: Page): Promise<void> {
    await page.locator('.chat-panel .start-party').click();
    const dialog = page.getByRole('dialog', { name: 'Play together' });
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await dialog.getByRole('button', { name: 'Create a party' }).click();
    await expect(dialog.getByText(/Party code:/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
}

/**
 * One full pass at `scalePref`: solo assertions, then a party, then a sent
 * line — measuring every text in MEASURED along the way. Returns the
 * measurements so the two passes can be compared.
 */
async function measurePass(
    browser: Browser,
    scalePref: number,
): Promise<Record<MeasuredKey, number> | null> {
    // A fresh context per pass, so one pass's --ui-magnification and party
    // state cannot carry into the next measurement.
    const context = await browser.newContext({ viewport: VIEWPORT });
    {
        const live = await context.newPage();
        try {
            await waitForTestApi(live);
            if (!(await assetsReachable(live))) return null;
            await enterSquare(live, scalePref);

            const magnification = await live.evaluate(() =>
                Number.parseFloat(
                    getComputedStyle(document.documentElement).getPropertyValue(
                        '--ui-magnification',
                    ),
                ),
            );
            expect(
                magnification,
                `${scalePref}x: the model never published a magnification`,
            ).toBeGreaterThan(0);

            // ── the closed pill ────────────────────────────────────────
            const pill = live.locator('.chat-pill');
            await expect(pill, 'the pill is up in the square, party or not').toBeVisible({
                timeout: 15_000,
            });
            const measured = {} as Record<MeasuredKey, number>;
            measured.pill = (await fontPx(live, MEASURED.pill))!;
            measured.pillLabel = (await fontPx(live, MEASURED.pillLabel))!;
            // The pill's own name carries the solo one-liner (so "is there
            // anyone to talk to" is answerable before anything is opened).
            await expect(pill).toHaveAttribute('aria-label', /talking to yourself/i);

            // ── the solo panel: Y opens it (doc 10 input worlds) ───────
            await live.keyboard.press('y');
            const panel = live.locator('.chat-panel');
            await expect(panel, 'Y opens the panel').toBeVisible();

            // W7a (owner 2026-09-15): the field is LIVE solo — "Team Talk can
            // just include talking to yourself". This block used to assert the
            // opposite (disabled + "needs a party"), which was the rule then.
            const soloInput = live.locator('.talk-input');
            await expect(soloInput, 'an absent input reads as broken').toBeVisible();
            await expect(soloInput).toBeEnabled();
            await expect(soloInput).toHaveAttribute('placeholder', /say something/i);
            // Help is disclosed on demand to keep the bar compact.
            await panel.locator('summary').click();
            // ...and the caveat resolves to real, visible text (4.1.2).
            const reasonId = await soloInput.getAttribute('aria-describedby');
            expect(reasonId, 'the solo field must describe itself').toBeTruthy();
            const reason = live.locator(`#${reasonId}`);
            await expect(reason).toBeVisible();
            await expect(reason).toHaveText(/talking to yourself/i);
            // Names the flow that already ships rather than inventing one.
            await expect(reason).toHaveText(/Play Together/);
            await expect(reason).toHaveText(/party code/i);

            // The way out of the state is still one button under the field.
            const startParty = live.locator('.chat-panel .start-party');
            await expect(startParty).toBeVisible();
            await expect(startParty).toBeEnabled();

            measured.panelTitle = (await fontPx(live, MEASURED.panelTitle))!;
            measured.notice = (await fontPx(live, MEASURED.notice))!;
            measured.input = (await fontPx(live, MEASURED.input))!;

            // ── the party face ─────────────────────────────────────────
            await createPartyFromChatPanel(live);
            // Opening Play Together closed the panel (it gets out of the
            // dialog's focus trap); re-open it the same way a player would.
            await live.keyboard.press('y');
            await expect(panel).toBeVisible();
            const liveInput = live.locator('.talk-input');
            await expect(liveInput, 'a party means a real field').toBeEnabled();

            // ── a sent line: log entry + the bubble over your Pokemon ──
            // The square's own setup is long and asynchronous, and the bubble
            // manager is built near the END of it — `chatBubbleCount()` reads
            // null until then, and the scene's CHAT_BUBBLE handler drops
            // anything sent before it exists (measured: ~1.5s after the panel
            // is usable, on a 1440p run). Waiting for the manager rather than
            // for a timeout is the difference between this probe testing the
            // bubble and testing the machine's speed.
            await expect
                .poll(
                    () => live.evaluate(() => (window as any).__pmdTestApi.chatBubbleCount()),
                    { message: 'the square never built its bubble layer', timeout: 30_000 },
                )
                .not.toBeNull();

            await liveInput.fill('meet me by the gate');
            await liveInput.press('Enter');

            // doc 23: the line also floats over your own Pokemon in the
            // square (hub-world.scene.ts's CHAT_BUBBLE handler). Unchanged by
            // this work — confirmed, not re-specified.
            //
            // Read FIRST, and on a tight interval: the bubble is deliberately
            // short-lived (BALANCE.chatBubbleMinMs 2500 + 40ms/char, so ~3.3s
            // for this string), and it expires on the SCENE's clock. Put any
            // other assertion in front of it — even one auto-retrying DOM
            // check — and the measurement becomes a race that loses on a busy
            // 1440p box, which is exactly how this first ran red.
            await expect
                .poll(
                    () => live.evaluate(() => (window as any).__pmdTestApi.chatBubbleCount()),
                    {
                        message: 'a sent line must bubble over your own Pokemon',
                        intervals: [50, 50, 100, 100, 250],
                        timeout: 5_000,
                    },
                )
                .toBeGreaterThan(0);

            // Sending put the composer away, and the log lives inside it
            // (owner 2026-09-21, #201: "once you send the input, it should
            // close the text input and go back to the very transparent
            // background view"). Assert that, then re-open the panel the way
            // a player would — the line is in the transcript either way, and
            // the transcript is what the last measurement needs on screen.
            await expect(panel, 'a sent line closes the composer (#201)').toBeHidden();
            // ...and name what resting IS here, because the square's answer is
            // not the dungeon's: the template renders the pill INSTEAD of the
            // panel outside a run (`!panelOpen() && !dungeonActive()`), so the
            // transparent log #201 describes is a dungeon-only state. A panel
            // that merely went transparent would pass the line above.
            await expect(
                live.locator('.chat-pill'),
                'resting in the square is the pill, not a faded panel',
            ).toBeVisible();
            await live.keyboard.press('y');
            await expect(panel).toBeVisible();

            // By TEXT, not `.last()`: the transcript carries the dungeon log
            // and any party/system line too, so "the newest row" is not
            // necessarily ours the moment anything else has something to say.
            const entry = live.locator('.chat-log .line', { hasText: 'meet me by the gate' });
            await expect(entry).toHaveCount(1);
            measured.logEntry = Number.parseFloat(
                await entry.evaluate(el => getComputedStyle(el).fontSize),
            );

            return measured;
        } finally {
            await context.close();
        }
    }
}

test.describe('Team Talk widget — magnification and the solo state', () => {
    test('every text is >= 12px at 1440p and tracks the UI-scale setting', async ({ browser }) => {
        test.setTimeout(240_000);

        const passes: Record<number, Record<MeasuredKey, number>> = {};
        for (const pref of SCALE_PREFS) {
            const result = await measurePass(browser, pref);
            test.skip(result === null, 'asset CDN unreachable — canvas test skipped');
            passes[pref] = result!;
        }

        const rows = SCALE_PREFS.map(pref =>
            `  ${pref}x  ` +
            (Object.keys(MEASURED) as MeasuredKey[])
                .map(key => `${key}=${passes[pref][key].toFixed(1)}px`)
                .join('  '),
        ).join('\n');
        console.log(`chat widget computed font sizes at ${VIEWPORT.width}x${VIEWPORT.height}:\n${rows}`);

        for (const pref of SCALE_PREFS) {
            for (const key of Object.keys(MEASURED) as MeasuredKey[]) {
                expect(
                    passes[pref][key],
                    `${key} at ${pref}x magnification is under the ${MIN_FONT_PX}px floor`,
                ).toBeGreaterThanOrEqual(MIN_FONT_PX);
            }
        }

        // The regression itself: a length that ignores the setting sits at a
        // ratio of 1.0 here. (The old widget scored 1.0 on every row.)
        for (const key of Object.keys(MEASURED) as MeasuredKey[]) {
            const ratio = passes[1.5][key] / passes[1][key];
            expect(
                ratio,
                `${key} did not follow the UI-scale setting (${passes[1][key]}px -> ${passes[1.5][key]}px)`,
            ).toBeGreaterThan(1.5 - RATIO_TOLERANCE * 1.5);
            expect(ratio).toBeLessThan(1.5 + RATIO_TOLERANCE * 1.5);
        }
    });
});
