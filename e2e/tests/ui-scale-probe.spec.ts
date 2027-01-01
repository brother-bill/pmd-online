import type { Locator, Page } from '@playwright/test';
import { boxesAgree, parseCssPixels } from '@pmd-app/shared/lib/rendering/proportional-rendering';
import { UI_TARGET_MIN_PX, UI_TOUCH_TARGET_PX, computeUiScaleVars, uiMagnificationFloor } from '@pmd-app/shared/config/ui-scale.config';
import {
    DEFAULT_STARTER,
    assetsReachable,
    enterDungeon,
    enterNorth,
    enterPlot,
    enterSouth,
    openApp,
    playFromMenu,
    waitForChatLayer,
    waitForHub,
} from '../helpers/boot';
import { expect, test } from '../helpers/fixtures';
import { mirrorAssets } from '../helpers/asset-mirror';
import { openHubMenu } from '../helpers/hub-menu';
import { dockLayoutFaults, readDockLayout } from '../helpers/hud-dock';
import { BAND_SHEET, phoneFloorFaultLines } from '../helpers/phone-floors';
import { expectPartyChoiceFits, expectStoryBoxClearOfDeck } from '../helpers/story-box';
import { phoneMoveWheel } from '../helpers/move-wheel';
import { BALANCE } from '@pmd-app/shared/config/balance.config';
import { COLOSSEUM_RENDERER_STORAGE_KEY } from '@pmd-app/features/colosseum/config/colosseum-3d.config';
import { TITLE_SCREEN_POSTER } from '@pmd-app/shared/config/title-registry';
import { filmRect, rectInside, type FilmRect } from '@pmd-app/shared/lib/video/film-fit';
import {
    expectReadableAtZoom,
    expectReadableTitleScreen,
    expectReadableWorldText,
    holdFarsightSpecs,
    readWithLeaderDamageNumber,
} from '../helpers/readable-text';
import { waitForSceneRevealed } from '../helpers/scene-reveal';
import { BOX_TOLERANCE_PX, SCALE_TOLERANCE, settledLayout, type Layout } from '../helpers/settled-layout';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import { closeWaresStock, routeWaresStock } from '../helpers/wares-stock';
import { cutOffParts, overlapFaults, unreachableControls } from '../helpers/dialog-reach';
import { keepTouchDeckUp } from '../helpers/touch-deck';
import { fillQuickSlots } from '../helpers/quick-slots';
import EN from '../../public/i18n/en.json';

/**
 * The UI magnification model, in a real layout engine: one desktop, one
 * portrait phone.
 *
 * Everything the model DECIDES is unit-tested as arithmetic in
 * `src/app/shared/config/ui-scale.config.spec.ts` — the curve, the floor,
 * the ceiling, the preference, HUD/dialog parity, the dialog caps, the chat
 * widget's font sizes, the main menu's flex column — plus the stylesheets
 * that consume it, read as source. What no unit spec can see is whether a
 * browser actually lays the page out the way those numbers say: that the
 * ResizeObserver publishes the model for the container it really measured,
 * that the canvas and the design box really cover the same rect, that a
 * `zoom`ed pane really stays on screen, and that two flex panels really do
 * not overlap. That is all these two tests assert. They replace seven specs
 * (chat-widget-scale, proportional-rendering, main-menu-fit,
 * dialog-focus-ring, canvas-rendering, mobile-dialogs, chat-bubble-crispness)
 * whose other assertions each have a unit home.
 *
 * - **Desktop, 2560x1440**, on the shared page (`{ game }`): above the design
 *   size, where the oversize split engages and where the old 1920px canvas
 *   cap would part the canvas from the HUD. A resize is a real thing a player
 *   does, so measuring after `setViewportSize` is not a compromise — the
 *   fixture puts the viewport back for the next test.
 * - **Desktop, the window shapes a browser has** (#3112), on the shared page
 *   too: a maximised browser window is WIDER than 16:9 (2560x1305, then a
 *   live resize to 1920x947), and the game fills it edge to edge rather
 *   than pillarboxing it. `game-aspect.spec.ts` holds the game's width per
 *   window; this is the canvas really spanning it. At those and at 2560x1440
 *   and 1920x1080, every HUD dock (`app-hud-dock`) item is inside the canvas
 *   box and no two intersect, in the house, the dock's fullest corner in 2D
 *   (Chat, Residents, the song), reached by the plot and door warps.
 * - **The chat moved and resized by its handles** (#6128), on the shared
 *   page at 2560x1440 on a Tiny Woods floor: the Move handle dragged by the
 *   real mouse onto the minimap, then the Resize grip by the keyboard, and
 *   each time the panel floats off every `[data-hud-obstacle]` box and
 *   inside the window. A reload (`openApp`) and the same seeded floor draw
 *   it on the same rectangle from the saved layout, and Settings →
 *   Interface's Reset puts it back in the HUD dock. The geometry and the
 *   placement rule are unit specs (`chat-panel-geometry`,
 *   `floating-panel-placement`, `chat-widget-layout`); what only a browser
 *   shows is real pointer capture, real HUD boxes and real storage.
 * - **The Swap Shop in a 1280x720 window**, on the shared page: on both
 *   tabs the Swap button and the line saying why it is refused are wholly
 *   drawn, with nothing scrolled to them, and every control of the pane over
 *   them is reachable. The dialog's body is shorter there than the box the
 *   counter asks for, and a `scroll="none"` body clips what does not fit.
 * - **The front door's two films, one box** (owner 2026-11-23), on the
 *   shared page: at 16:10 and at 21:9 the intro's `<video>` (raised over
 *   the square by `__pmdTestApi.showIntroFilm`) and the title screen's
 *   poster (and its loop, where this browser can decode H.264) cover the
 *   same rectangle, `filmRect` of the canvas, so the handover cannot jump;
 *   at 21:9 that rectangle is 16:9 with bars, never stretched; and the Skip
 *   button's rect lies inside the picture, never across its edge. The fit
 *   rule itself is `film-fit.spec.ts`; both halves' use of it are
 *   `title-video.service.spec.ts` and `title-film-fit.spec.ts`.
 * - **World text at three DPRs** (R22): a chat bubble and the square's
 *   labels, measured off the quad Phaser hands the GPU against the canvas's
 *   device-pixel box (`__pmdTestApi.worldTextPixelGrid()`). DPR 1 runs on
 *   the shared page. DPR 1.25 and 1.5 are a COLD BOOT each, in a browser
 *   of their own launched with `--force-device-scale-factor`, because
 *   nothing cheaper reaches the device box in chrome-headless-shell.
 *   Those two are the fractional scales (Windows' 125 % and 150 %), where a
 *   texel lands between device pixels if anything rounds wrong. DPR 2 was a
 *   third browser and the slowest case in the file (10–17 s locally); its
 *   arithmetic is `speech-bubble.spec.ts`'s "1280x720 @2" row and
 *   `canvas-text.spec.ts`'s R22 block, against the real
 *   `installDevicePixelCanvas`, and the seam it added — the compositor's
 *   scale reaching the device box — is the one 1.25 and 1.5 already cross.
 *   Measured 2026-09-24: CDP's `Emulation.setDeviceMetricsOverride` (which
 *   is all Playwright's `deviceScaleFactor` context option sends, too)
 *   changes `devicePixelRatio` and leaves `device-pixel-content-box` at CSS
 *   px, so a 1280x720 canvas reported 1280x720 device px at every "DPR" and
 *   four green passes proved DPR 1 four times. Only the launch flag changes
 *   the compositor's real scale factor, which is the thing Windows display
 *   scaling changes. Every case asserts its device box is viewport x DPR
 *   before it asserts anything else, so the trap cannot close again quietly.
 * - **Portrait phone, 390x844**: COLD BOOT (opts out of the shared page in
 *   `helpers/fixtures.ts`). `isMobile`/`hasTouch` are CONTEXT options, and
 *   the touch media queries they switch on are what shape the portrait
 *   canvas into a device-aspect strip — the shared page is a desktop context
 *   and cannot become one. The menu and a station dialog need no CDN; the
 *   dungeon HUD it measures next does, and only that half skips without it.
 *   Before the dungeon it holds the readable floor for canvas text
 *   (`helpers/readable-text.ts`, owner 2026-10-22): the title screen's lines
 *   first, from the menu, then every readable label — the walk-up prompt
 *   included — in the square, the Guild Grounds and the Landing, the two
 *   halves of town whose zooms (3 and 5 here) made the same prompt 6 and
 *   10 CSS px tall. The desktop's half is the DPR 1 case, plus one line
 *   each in `guild-grounds-round-trip` and `landing-round-trip`.
 *   The HUD dock is held in the square and on the floor: on a phone held
 *   upright it sits under the canvas strip, so its items must be on screen
 *   and off the strip (`dockLayoutFaults`' `'below-strip'`). The house's
 *   three items are not measured here: a plot and a door on top of this
 *   test's two roads and a floor would crowd its 90s, and `home-3d`'s yard
 *   test already holds that corner at 390x844.
 *   Its station dialog opens under an iPhone's simulated safe-area insets
 *   (CDP's `Emulation.setSafeAreaInsetsOverride`) and holds the wrapper's
 *   computed padding to each inset and the frame's edges to them (on a
 *   phone the frame fills the safe area, #2094); the desktop's dialog
 *   holds the plain 16px gutter (#3749).
 *   In the square it also opens a story box at 360x640, 390x844 and
 *   844x390 (a live resize: the phone context stays a touch one) and holds
 *   it clear of every touch control (`helpers/story-box.ts`). At each of
 *   those sizes, and on the desktop at 2560x1440 and 1280x720, it opens a
 *   party choice (R72) and holds both options inside the box with nothing
 *   scrolling, before and after a pick adds the waiting line
 *   (`expectPartyChoiceFits`).
 *   In the square it opens the town menu's Bag by a tap, a band sheet on
 *   a phone held upright, over twelve arranged stacks (a TM among them, and
 *   more than a page), and holds each row at least `UI_TOUCH_TARGET_PX`
 *   tall, five a page at least, the sheet off the town clock and the deck's
 *   top row, and to the phone floors at its 14px text floor (doc 85
 *   §5, `helpers/phone-floors.ts`'s `BAND_SHEET`). The row's height
 *   arithmetic is the stylesheet's; what only a browser shows is whether
 *   the row's art and markers beat it. Then one key press, and the floors
 *   again with the key caps a touch player never sees (Sort's S, the list's
 *   PgUp/PgDn cue), which drew at 11.9 and 11.6px before the sheet floored
 *   them.
 *   On the floor it holds the upright phone's order (`expectUprightFloor`),
 *   and the log's button opens and closes it (`expectLogToggles`;
 *   docs/reference/dungeon-upright-phone), then the bar (doc 69 §7):
 *   upright, one slim row of the moves, the quick slots, which scroll by an
 *   arrow on each side with more, Bag and Menu, each 24 CSS px or more; on
 *   its side (where the log
 *   arrow's turns end, then at 640x360), the bar put away, then asked for:
 *   one slim row between the deck's corners above START.
 *   Last, on the same floor, it runs `move-wheel.spec.ts`'s phone checks
 *   (`phoneMoveWheel`: the wheel's layout, a tap outside cancels, a tapped
 *   spoke casts), which were a cold boot and a dungeon entry of their own.
 *   All of that on one page load is more than 90s on a loaded runner, so
 *   this one test is `test.slow()` (its comment has the measurements); a
 *   further fold goes to another test, not into this one.
 *   So the Colosseum is the same phone's second test, a COLD BOOT
 *   of its own (doc 64 polish, finding 1: Confirm stood at x = 436 of 390
 *   and a paid run was stuck). A finger plays from Pay to the result of
 *   bout 1, and every panel on the way is a band sheet held to the same
 *   checks (`expectColosseumSheet`: under the canvas and START, its buttons
 *   on screen with nothing scrolled, every control where a finger reaches
 *   it, the phone floors): the start, the next bout, the Kit, the placement
 *   and its grid (short, off the stick and A), the pouch, a seed's target,
 *   taking control, the order, the paused scoreboard, the result; and the
 *   top bar's own row between START and the sheets (`expectColosseumBar`).
 *   The Spoils, the stall, the
 *   longest recruit there is, eight (`expectPickerSheet`), and the Final's
 *   placement with its bet are staged by `colosseumStageLastRecruit` rather
 *   than fought for.
 * - **Small phone, 360x640, every station** (hub audit 2026-11-06): COLD
 *   BOOT, for the same reason as the 390x844 phone (the touch media queries
 *   are context options), and a second one because CDP's touch emulation,
 *   the one way onto the shared page, cannot be undone: after
 *   `Emulation.setTouchEmulationEnabled` off, `(hover: none)` still matched,
 *   which would have leaked into the next twelve tests on that page
 *   (measured 2026-11-07). It is not folded into the 390x844 test because
 *   that one is a dungeon run already and this is seventeen dialogs, and
 *   because 360x640 is the size the audit measured and the smallest pane
 *   zoom a phone gets (1.08). From the main menu, with the default starter
 *   stamped so the register has a leader to draw: every station
 *   `openHubStation` knows and Settings, each held to the phone floors
 *   (`helpers/phone-floors.ts`): every control at least `UI_TOUCH_TARGET_PX`
 *   both ways, every visible text run at least `UI_TEXT_FLOOR_PX` and every
 *   text field's font at least `UI_FIELD_FONT_MIN_PX` (iOS zooms the page
 *   onto a smaller one), then the issue report opened from Settings' Help. No
 *   CDN: the dialogs need none. The save holds exclusive items and a Partner
 *   an any-five swap helps, so Croagunk's Swap Shop is measured with its
 *   rows and, on the Any five tab, its - and + buttons drawn, not empty.
 *   First, in the same touch context turned on its side (844x390, a live
 *   resize, polish pass 2026-11-22): the Trade Post as a guest with no
 *   listings, where the empty Market's line and its two buttons are on
 *   screen and off the search field and the toolbar, and every control of
 *   each of the five counters is reachable where it is drawn
 *   (`helpers/dialog-reach.ts`); then Sudowoodo's closed stall (its stock a
 *   503), whose line and Try again are on screen and off the tab strip.
 *   Try again with the stock answered leaves the counter open for the
 *   station sweep after it (the stock read has a 15s memory).
 */

test.describe.configure({ mode: 'serial' });

/**
 * The most zoomed-out camera a player can reach: the dungeon's wheel and
 * pinch floor. Readable text is held to its floor there too (owner
 * 2026-10-22), so the town probes pull their cameras out to it.
 */
const MOST_ZOOMED_OUT = BALANCE.dungeonZoom.min;

// NOTE: page.evaluate callbacks serialize into the browser — everything they
// use is defined inside them, never in Node scope.

/** The model's properties agree with the page, and the two boxes are one. */
function expectModelHonoured(layout: Layout): void {
    const canvas = layout.canvas!;
    const model = computeUiScaleVars(canvas.width, canvas.height);
    for (const property of ['--ui-scale', '--ui-magnification'] as const) {
        const published = parseCssPixels(
            property === '--ui-scale' ? layout.uiScale : layout.uiMagnification,
        );
        const expected = Number.parseFloat(model[property]);
        expect(
            Math.abs(published - expected) / expected,
            `${property} is ${published}, the model says ${expected}`,
        ).toBeLessThanOrEqual(SCALE_TOLERANCE);
    }
    // The design box (.overlay-wrapper, --ui-box-w/h under the --ui-scale
    // transform) covers the canvas exactly, so edge-anchored HUD lands on
    // the canvas's real edges.
    expect(
        boxesAgree(canvas, layout.overlay!, BOX_TOLERANCE_PX),
        `canvas ${JSON.stringify(canvas)} vs design box ${JSON.stringify(layout.overlay)}`,
    ).toBe(true);
}

/**
 * Open a station dialog through the test hook and return the SETTLED frame's
 * rect. `pmd-dialog-in` animates the container `scale(0.96 -> 1)`; awaiting
 * the container's own animations (not `document.getAnimations()`, which holds
 * the page's indefinite ones) measures the layout rather than the transient.
 */
async function openDialogRect(page: Page, station: string) {
    await page.evaluate(s => (window as any).__pmdTestApi.openHubStation(s), station);
    await expect(page.locator('app-pmd-dialog-frame')).toBeVisible({ timeout: 15_000 });
    return page.evaluate(async () => {
        const container = document.querySelector('cdk-dialog-container');
        await Promise.all(
            (container?.getAnimations() ?? []).map(a => a.finished.catch(() => undefined)),
        );
        const r = document.querySelector('app-pmd-dialog-frame')!.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
}

/**
 * The open dialog's overlay wrapper padding (top, right, bottom, left) and
 * its frame's distance from each screen edge, CSS px. The padding is the
 * gutter plus the safe area (styles.scss `--pmd-overlay-gutter-*`), which the
 * CDK's runtime `.cdk-overlay-popover { padding: 0 }` used to cancel.
 */
async function dialogGutter(page: Page) {
    return page.evaluate(() => {
        const wrapper = document.querySelector('app-pmd-dialog-frame')!.closest('.cdk-global-overlay-wrapper')!;
        const cs = getComputedStyle(wrapper);
        const r = document.querySelector('app-pmd-dialog-frame')!.getBoundingClientRect();
        return {
            padding: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat),
            frame: [r.top, innerWidth - r.right, innerHeight - r.bottom, r.left],
        };
    });
}

/** Insets a notched phone reports (CSS px), through CDP; zeros clear them. */
async function setSafeAreaInsets(page: Page, insets: { top: number; right: number; bottom: number; left: number }) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {
        insets: {
            top: insets.top,
            topMax: insets.top,
            right: insets.right,
            rightMax: insets.right,
            bottom: insets.bottom,
            bottomMax: insets.bottom,
            left: insets.left,
            leftMax: insets.left,
        },
    });
    await cdp.detach();
}

function expectOnScreen(
    name: string,
    box: { left: number; top: number; right: number; bottom: number },
    viewport: { width: number; height: number },
): void {
    expect(box.left, `${name} runs off the left`).toBeGreaterThanOrEqual(-1);
    expect(box.top, `${name} runs off the top`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${name} runs off the right`).toBeLessThanOrEqual(viewport.width + 1);
    expect(box.bottom, `${name} runs off the bottom`).toBeLessThanOrEqual(viewport.height + 1);
}

/**
 * One step of the dialog cursor, taken the way DialogService.moveFocus()
 * takes it (same selector, same visibility filter, same wrap), reporting the
 * focused control's ring and every clipping ancestor it does not survive.
 */
const PAD_STEP = () => {
    const pane = document.querySelector('.pmd-dialog-pane');
    if (!pane) return null;
    const items = Array.from(
        pane.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), ' +
                'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
    ).filter(el => el.offsetParent !== null && !el.classList.contains('cdk-visually-hidden'));
    if (items.length === 0) return null;
    const index = items.indexOf(document.activeElement as HTMLElement);
    items[(index + 1 + items.length) % items.length].focus();

    const el = document.activeElement as HTMLElement;
    const cs = getComputedStyle(el);
    // On-SCREEN px. Inside a zoomed pane the computed outline is in the
    // element's own un-zoomed units, and the paint is snapped to whole device
    // px first: at 2560 wide (zoom 1.1547) the 2px ring paints as 2 real px
    // and computes back as 1.732. The rect is already on-screen, so the ring
    // is measured in the same units as the rect it is drawn around.
    const zoom = (el as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    const onScreen = (px: number) => Math.round(px * zoom * 100) / 100;
    const width = onScreen(parseFloat(cs.outlineWidth));
    const offset = onScreen(parseFloat(cs.outlineOffset));
    const r = el.getBoundingClientRect();
    const ring = {
        left: r.left - offset - width,
        top: r.top - offset - width,
        right: r.right + offset + width,
        bottom: r.bottom + offset + width,
    };
    // Ancestors clip to their PADDING box; half a device px of slack for the
    // pane's fractional zoom.
    const clippedBy: string[] = [];
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        const pcs = getComputedStyle(parent);
        if (pcs.overflowX === 'visible' && pcs.overflowY === 'visible') continue;
        const pr = parent.getBoundingClientRect();
        const eps = 0.5;
        if (
            ring.left < pr.left + parseFloat(pcs.borderLeftWidth) - eps ||
            ring.top < pr.top + parseFloat(pcs.borderTopWidth) - eps ||
            ring.right > pr.right - parseFloat(pcs.borderRightWidth) + eps ||
            ring.bottom > pr.bottom - parseFloat(pcs.borderBottomWidth) + eps
        ) {
            clippedBy.push(`${parent.tagName.toLowerCase()}.${String(parent.className).split(' ')[0]}`);
        }
    }
    return {
        label: (el.getAttribute('aria-label') || el.textContent || el.className || '').trim().slice(0, 32),
        inPane: pane.contains(el),
        outlineStyle: cs.outlineStyle,
        outlineColor: cs.outlineColor,
        width,
        offset,
        clippedBy,
    };
};

/** styles.scss: --pmd-gold. */
const GOLD = 'rgb(255, 215, 106)';

/**
 * The dungeon HUD keeps the chat's corner clear (layout B of #3114): no HUD
 * box, a region of the overlay or one of the pieces in it, overlaps the
 * footer that opens the chat. Since #3112 the panel rests in the HUD dock
 * (app-hud-dock), and inside app-chat-widget only while a touch screen's
 * composer is open, so both places are read. Polled until the floor's HUD
 * and the button have both laid out, then held to no overlap at all.
 *
 * Doc 69 (H1-H10, round 2 of 2026-11-04): the leader block (the status
 * panel) lives in the top-left side panel, `#dhud-side-panel`, with the
 * state rail and the teammates; the bottom bar holds the move cards and the
 * quick items, with the floor pill top-centre and the view toolbar over the
 * bar. On a desktop the battle log and its button dock bottom-left, beside
 * the bar, so the bar is also held clear of the resting log itself. A
 * portrait phone's bar is the quick items' Bag/Menu only: its move cards are
 * not drawn, so `pieces` there leaves them out.
 */
const SIDE_PANEL = '#dhud-side-panel';
const DUNGEON_HUD_PIECES = [
    SIDE_PANEL,
    `${SIDE_PANEL} app-dungeon-status-panel`,
    'app-dungeon-minimap',
    'app-dungeon-floor-pill',
    'app-dungeon-hud-overlay .bottom-bar',
    'app-dungeon-move-cards',
    'app-dungeon-quick-items',
];

/**
 * Skip tutorial on a floor (R70, owner 2026-11-28): a toolbar button beside
 * Face, not the beach's floating launcher, which painted over the bar. The
 * probe offers it on an ordinary floor (`offerTutorialSkip`, a stand-in
 * registration with the real skip controls), and `expectHudClearOfChat`
 * then holds it clear of the chat like every other piece, and of every
 * other piece of the HUD.
 */
const SKIP_TOOL = 'app-dungeon-hud-toolbar [data-hud-tool="skip"]';
const FACE_TOOL = 'app-dungeon-hud-toolbar [data-hud-tool="face"]';

async function offerTutorialSkip(page: Page): Promise<void> {
    expect(await page.evaluate(() => (window as any).__pmdTestApi.offerTutorialSkip()), 'not on a floor').toBe(true);
}

async function expectHudClearOfChat(page: Page, where: string, pieces: readonly string[] = DUNGEON_HUD_PIECES): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(({ pieces, SKIP_TOOL, FACE_TOOL }: { pieces: readonly string[]; SKIP_TOOL: string; FACE_TOOL: string }) => {
                    const box = (el: Element | null) => {
                        const r = el?.getBoundingClientRect();
                        return r && r.width > 0 && r.height > 0 ? r : null;
                    };
                    // The way into chat is the log panel's own footer, the
                    // chat input, in every scene (2026-11-03 on a floor,
                    // 2026-11-06 everywhere). On a phone held upright the log
                    // rests as two lines on the picture, one button.
                    const chat = box(
                        document.querySelector(
                            'app-hud-dock .log-strip, app-hud-dock .chat-panel.over-bar.log-folded .compact-chat, app-hud-dock .chat-panel.in-dungeon .input-row, app-chat-widget .chat-panel.in-dungeon .input-row',
                        ),
                    );
                    if (!chat) return 'no chat button on the floor';
                    const missing = pieces.filter(sel => !box(document.querySelector(sel)));
                    if (missing.length > 0) return `HUD not laid out: ${missing.join(', ')}`;
                    // The log's line stands in the empty part of the bar's own region,
                    // beside the toolbar's buttons: there what is drawn counts, and
                    // the press has to reach it.
                    const line = document.querySelector('app-hud-dock .chat-panel.over-bar.log-folded .compact-chat');
                    const boxes = '.hud-region.bar-slot, app-dungeon-hud-toolbar';
                    if (line && !line.contains(document.elementFromPoint((chat.left + chat.right) / 2, (chat.top + chat.bottom) / 2))) {
                        return 'something lies over the chat button';
                    }
                    const hud = [
                        ...Array.from(document.querySelectorAll('app-dungeon-hud-overlay .hud-region')),
                        ...pieces.map(sel => document.querySelector(sel)!),
                        document.querySelector('app-dungeon-mission-tracker'),
                        document.querySelector('app-dungeon-hud-toolbar'),
                        ...Array.from(document.querySelectorAll('app-dungeon-hud-overlay :is(.bottom-bar, [data-hud-tool])')),
                    ].filter(el => !line || !el?.matches(boxes));
                    const over = (a: DOMRect, b: DOMRect) =>
                        // One CSS px of slack: boxes that only share an edge do not overlap.
                        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
                    const name = (el: Element) => `${el.tagName.toLowerCase()}.${el.className || ''}`.trim();
                    const overlaps = hud.flatMap(el => {
                        const r = box(el);
                        return r && over(r, chat) ? [name(el!)] : [];
                    });
                    if (overlaps.length > 0) return `over the chat button: ${overlaps.join(', ')}`;
                    // The bar beside the resting log (desktop: both along the bottom)
                    const log = box(document.querySelector('app-hud-dock .chat-panel.in-dungeon'));
                    const bar = box(document.querySelector('app-dungeon-hud-overlay .bottom-bar'));
                    if (log && bar && over(log, bar)) return 'the bottom bar is over the battle log';
                    // Skip tutorial: in the toolbar row, apart from every
                    // other piece (Face, the bar, the map, the requests, the
                    // party panel and its tab, the pill), and never the
                    // floating launcher on a floor.
                    const skip = pieces.includes(SKIP_TOOL) ? box(document.querySelector(SKIP_TOOL)) : null;
                    if (skip) {
                        if (document.querySelector('app-tutorial-skip button')) return 'the floating Skip launcher is drawn on a floor';
                        const others = [
                            FACE_TOOL,
                            'app-dungeon-hud-overlay .bottom-bar',
                            'app-dungeon-minimap',
                            'app-dungeon-mission-tracker',
                            '#dhud-side-panel',
                            'app-dungeon-hud-overlay .side-collapse',
                            'app-dungeon-floor-pill',
                        ];
                        const hit = others.filter(sel => {
                            const r = box(document.querySelector(sel));
                            return r && over(r, skip);
                        });
                        if (hit.length > 0) return `Skip tutorial is over: ${hit.join(', ')}`;
                    }
                    return 'clear';
                }, { pieces, SKIP_TOOL, FACE_TOOL }),
            { message: `${where}: the dungeon HUD and the chat button`, timeout: 15_000 },
        )
        .toBe('clear');
}

/**
 * The chat panel moved and resized by its handles (#6128), as a browser
 * lays it out: where the panel is drawn (docked in the HUD dock, or floating
 * in screen space), its client box, the saved layout (`pmd:ui-settings`'
 * `chatLayout`, absent while docked), and every marked HUD piece
 * (`data-hud-obstacle`) its box intersects. The pieces are read as
 * `readHudObstacles` reads them (`shared/lib/hud-obstacle/hud-obstacle.ts`):
 * a `display: contents` piece by its children, hidden and empty ones
 * skipped, and one that holds the panel (its own dock item) left out. The
 * minimap is named apart, so a poll cannot pass on a floor whose HUD has
 * not laid out yet.
 */
interface ChatPlacement {
    where: 'dock' | 'floating' | 'none';
    rect: { left: number; top: number; right: number; bottom: number } | null;
    layout: { x: number; y: number; widthEm: number; heightEm: number } | null;
    minimap: { left: number; top: number; right: number; bottom: number } | null;
    obstacles: number;
    hits: string[];
}

function readChatPlacement(page: Page): Promise<ChatPlacement> {
    return page.evaluate((): ChatPlacement => {
        const panel = document.querySelector('section.chat-panel');
        const stored = JSON.parse(localStorage.getItem('pmd:ui-settings') ?? '{}');
        const layout = stored?.chatLayout ?? null;
        const box = (el: Element) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        };
        const plate = document.querySelector('app-dungeon-minimap [data-hud-obstacle]');
        const minimap = plate && plate.getBoundingClientRect().width > 0 ? box(plate) : null;
        if (!panel) return { where: 'none', rect: null, layout, minimap, obstacles: 0, hits: [] };
        const where = panel.closest('app-hud-dock') && panel.classList.contains('in-dock')
            ? 'dock'
            : panel.classList.contains('floating')
              ? 'floating'
              : 'none';
        const rect = box(panel);
        const pieces: { name: string; rect: ReturnType<typeof box> }[] = [];
        const collect = (el: Element, name: string) => {
            const style = getComputedStyle(el);
            if (style.display === 'none') return;
            if (style.display === 'contents') {
                for (const child of Array.from(el.children)) collect(child, name);
                return;
            }
            if (style.visibility === 'hidden' || style.visibility === 'collapse') return;
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return;
            pieces.push({ name, rect: box(el) });
        };
        for (const el of Array.from(document.querySelectorAll('[data-hud-obstacle]'))) {
            if (el.contains(panel) || panel.contains(el)) continue;
            // Named by the component it belongs to (the nearest custom element).
            let host = el.parentElement;
            while (host && !host.tagName.includes('-')) host = host.parentElement;
            const cls = typeof el.className === 'string' ? (el.className.split(/\s+/).find(Boolean) ?? '') : '';
            collect(el, `${host?.tagName.toLowerCase() ?? ''} ${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}`.trim());
        }
        // One CSS px of slack: boxes that only share an edge do not overlap.
        const hits = pieces
            .filter(
                ({ rect: r }) =>
                    Math.min(r.right, rect.right) - Math.max(r.left, rect.left) > 1 &&
                    Math.min(r.bottom, rect.bottom) - Math.max(r.top, rect.top) > 1,
            )
            .map(({ name, rect: r }) => `${name} ${JSON.stringify(r)}`);
        return { where, rect, layout, minimap, obstacles: pieces.length, hits };
    });
}

/** Off the floor to the square, with the run's quicksave dropped so nothing waits there to resume. */
async function leaveFloor(page: Page): Promise<void> {
    expect(await page.evaluate(() => (window as any).__pmdTestApi.leaveDungeon()), 'not on a floor').toBe(true);
    await waitForHub(page);
    await page.evaluate(() => (window as any).__pmdTestApi.clearRunState());
}

/**
 * Poll until the chat floats with the floor's HUD laid out, and hold it off
 * every marked HUD piece and inside the window. Returns the settled reading.
 */
async function expectChatFloatingClear(page: Page, where: string, viewport: { width: number; height: number }): Promise<ChatPlacement> {
    let last: ChatPlacement | null = null;
    await expect
        .poll(
            async () => {
                const before = last?.rect;
                last = await readChatPlacement(page);
                if (last.where !== 'floating') return `the chat is ${last.where === 'dock' ? 'still in the dock' : 'not drawn'}`;
                if (!last.minimap) return 'the minimap is not laid out';
                if (last.hits.length > 0) return `over ${last.hits.join(', ')}`;
                // A new size is saved before it is drawn: on a busy box a single reading had the old height beside it.
                if (JSON.stringify(before) !== JSON.stringify(last.rect)) return 'still moving';
                return 'clear';
            },
            { message: `${where}: the floating chat against the HUD`, timeout: 15_000 },
        )
        .toBe('clear');
    const reading = last!;
    expectOnScreen(`${where}: the floating chat`, reading.rect!, viewport);
    expect(reading.layout, `${where}: no saved layout`).not.toBeNull();
    return reading;
}

test.describe('desktop, 2560x1440', () => {
    const VIEWPORT = { width: 2560, height: 1440 };

    test('the page publishes the model, the canvas is the HUD box, and a dialog fits and rings', { tag: '@smoke' }, async ({
        game,
    }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        await page.setViewportSize(VIEWPORT);

        const layout = await settledLayout(page, VIEWPORT);
        // Uncapped: the canvas fills a 16:9 viewport edge to edge.
        expect(
            boxesAgree(layout.canvas!, VIEWPORT, BOX_TOLERANCE_PX),
            `canvas ${JSON.stringify(layout.canvas)} does not fill ${JSON.stringify(VIEWPORT)}`,
        ).toBe(true);
        expectModelHonoured(layout);

        // The chat widget is a screen-space SIBLING of the overlay, where
        // --ui-font-scale is the :root 1. It reads --ui-magnification itself,
        // and this is the cascade actually delivering it there.
        const magnification = parseCssPixels(layout.uiMagnification);
        expect(layout.chatFontPx, 'app-chat-widget not mounted').not.toBeNull();
        expect(layout.chatFontPx!).toBeCloseTo(Math.max(12, 12 * magnification), 0);

        // One dialog, the one whose nested scroller clipped the ring worst.
        const frame = await openDialogRect(page, 'log');
        expectOnScreen('the log dialog', frame, VIEWPORT);
        // The overlay gutter reaches the wrapper (16px a side, no insets on
        // a desktop) and leaves the frame where its 96dvw x 92dvh caps put
        // it: the room inside the gutter is larger than the caps here.
        const gutter = await dialogGutter(page);
        expect(gutter.padding, 'the dialog wrapper gutter').toEqual([16, 16, 16, 16]);
        for (const edge of gutter.frame) expect(edge).toBeGreaterThanOrEqual(16 - 0.5);

        // The cursor is VISIBLE, not just audible (2.4.7 / 2.4.11): every
        // control the pad lands on is ringed in the token, inset, unclipped.
        // `:focus` rather than `:focus-visible` is what makes this hold on a
        // page that has seen a keypress, so the shared page is fine here.
        await expect
            .poll(
                () =>
                    page.evaluate(() => !!document.activeElement?.closest('app-pmd-dialog-frame')),
                { message: 'the dialog never took focus', timeout: 10_000 },
            )
            .toBe(true);
        const seen = new Set<string>();
        for (let step = 0; step < 6; step++) {
            const ring = await page.evaluate(PAD_STEP);
            expect(ring, 'no focusable control in the pane').not.toBeNull();
            const where = `log step ${step} "${ring!.label}"`;
            expect(ring!.inPane, `${where}: focus escaped the dialog`).toBe(true);
            expect(ring!.outlineStyle, `${where}: no ring`).toBe('solid');
            expect(ring!.outlineColor, `${where}: not --pmd-gold`).toBe(GOLD);
            expect(ring!.width, `${where}: ring under 2px`).toBeGreaterThanOrEqual(2);
            expect(ring!.offset, `${where}: ring outside the border box`).toBeLessThan(0);
            expect(ring!.clippedBy, `${where}: ring clipped`).toEqual([]);
            seen.add(ring!.label);
        }
        expect(seen.size, 'the cursor never moved').toBeGreaterThan(1);
        await page.keyboard.press('Escape');
        await expect(page.locator('app-pmd-dialog-frame')).toHaveCount(0);

        // R72: a party choice's vote lines leave both options in the story
        // box, unscrolled, here and in a laptop's 1280x720 window.
        await expectPartyChoiceFits(page, 'desktop 2560x1440');
        await page.setViewportSize({ width: 1280, height: 720 });
        await expectPartyChoiceFits(page, 'desktop 1280x720');
    });

    test('small windows: at 1280x720 the Swap Shop shows the whole Swap button and its reason on both tabs; at 1366x768 the Kecleon counter has its trade on one row and its pager on the Refresh row', async ({ game }) => {
        const { page } = game;
        await page.setViewportSize({ width: 1280, height: 720 });
        // Two 1★ items of different pairs, so every named swap is refused, and
        // a Partner whose family has any-five items.
        await page.evaluate(() =>
            (window as any).__pmdTestApi.arrange(async () => {
                const api = (window as any).__pmdTestApi;
                await api.recruitPartner('Wurmple');
                await api.addToBag('red_silk', 1);
                await api.addToBag('blue_silk', 1);
            }),
        );
        await openDialogRect(page, 'swapshop');
        const frame = page.locator('.pmd-dialog-pane app-pmd-dialog-frame');
        const tabs = [
            ['named', /^Missing: /],
            ['any five', /^Choose 5 items to pay with/],
        ] as const;
        for (const [index, [name, reason]] of tabs.entries()) {
            const where = `swapshop, ${name}, 1280x720`;
            await frame.getByRole('tab').nth(index).click();
            await expect(frame.locator('.swap-row').first(), where).toBeVisible({ timeout: 15_000 });
            await expect(frame.locator('.why'), where).toHaveText(reason);
            await expect(frame, `${where}: the frame is at rest`).not.toHaveAttribute('data-settling', '');
            // The parts first: the other sweep scrolls the pane over them.
            expect(await cutOffParts(page, where, ['.swap', '.why'])).toEqual([]);
            expect(await unreachableControls(page, where)).toEqual([]);
        }

        // The counter's Sell tab, two pages of it (owner, 2026-12-31).
        await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
        await expect(frame).toHaveCount(0);
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.evaluate(() =>
            (window as any).__pmdTestApi.arrange(async () => {
                const kinds = ['apple_red', 'blast_seed', 'cheri_berry', 'chesto_berry', 'escape_orb', 'geo_pebble', 'gravelerock', 'iron_thorn', 'max_elixir', 'oran_berry', 'pecha_berry', 'rawst_berry', 'sitrus_berry', 'sleep_seed'];
                for (const kind of kinds) await (window as any).__pmdTestApi.addToBag(kind, 2);
            }),
        );
        await openDialogRect(page, 'shop');
        const rail = frame.locator('.frame-foot app-pmd-cursor-rail');
        await frame.getByRole('tab').nth(1).click();
        await expect(rail).toBeVisible();
        await frame.locator('.grid [role="gridcell"] button').first().click();
        await expect(frame.getByTestId('sell-all')).toBeVisible();
        await expect(frame).not.toHaveAttribute('data-settling', '');
        const middle = async (part: Locator) => {
            const box = (await part.boundingBox())!;
            return box.y + box.height / 2;
        };
        const sell = await middle(frame.locator('.panel-actions .action').first());
        expect(await middle(frame.getByRole('spinbutton')), 'the number is beside Sell').toBeCloseTo(sell, 0);
        expect(await middle(frame.getByTestId('sell-all')), 'and so is Sell all').toBeCloseTo(sell, 0);
        expect(await middle(frame.locator('.refresh')), 'the pager shares a row with Refresh').toBeCloseTo(await middle(rail), 0);
        expect(await unreachableControls(page, 'shop, Sell, 1366x768')).toEqual([]);
        await test.info().attach('shop, Sell, 1366x768', { body: await page.screenshot(), contentType: 'image/png' });

        // Another dialog of several pages, whose own button shares the row too.
        await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
        await expect(frame).toHaveCount(0);
        await openDialogRect(page, 'storage');
        await expect(rail).toBeVisible();
        await expect(frame).not.toHaveAttribute('data-settling', '');
        expect(await middle(frame.locator('.pack-bag')), 'the pager shares a row with Store or refill').toBeCloseTo(await middle(rail), 0);
        await test.info().attach('storage, 1366x768', { body: await page.screenshot(), contentType: 'image/png' });
    });

    // Not @smoke: the tier's desktop probe above stays one boot and no floor.
    test('the dungeon HUD keeps the chat button clear, Skip tutorial included, and F6 rings Skip', async ({ game }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        await page.setViewportSize(VIEWPORT);
        await settledLayout(page, VIEWPORT);
        await enterDungeon(page);
        await offerTutorialSkip(page);
        await expectHudClearOfChat(page, 'desktop 2560x1440', [...DUNGEON_HUD_PIECES, SKIP_TOOL]);

        // The keyboard and pad way to it (R70): HUD focus mode's F6 (R3)
        // lands on Skip, the toolbar's first item, ringed in the gold token.
        await page.keyboard.press('F6');
        const ring = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement | null;
            const cs = el ? getComputedStyle(el) : null;
            return { tool: el?.getAttribute('data-hud-tool') ?? null, style: cs?.outlineStyle, color: cs?.outlineColor, width: parseFloat(cs?.outlineWidth ?? '0') };
        });
        expect(ring.tool, 'F6 did not land on Skip tutorial').toBe('skip');
        expect(ring.style, 'Skip tutorial: no ring').toBe('solid');
        expect(ring.color, 'Skip tutorial: not --pmd-gold').toBe(GOLD);
        expect(ring.width, 'Skip tutorial: ring under 2px').toBeGreaterThanOrEqual(2);
        await page.keyboard.press('Escape');

        // The same floor in a 1280x720 window, the size a laptop plays at.
        const SMALL = { width: 1280, height: 720 };
        await page.setViewportSize(SMALL);
        // Not settledLayout: on a floor its first canvas is the minimap's.
        await expect
            .poll(() => page.evaluate(() => Math.round(document.querySelector('#game-container')?.getBoundingClientRect().width ?? 0)), {
                message: 'the game box never followed the 1280px window',
            })
            .toBe(SMALL.width);
        await expectHudClearOfChat(page, 'desktop 1280x720', [...DUNGEON_HUD_PIECES, SKIP_TOOL]);
    });

    // Not @smoke: the tier's desktop probe stays one boot and no floor.
    test('the chat moved toward the minimap and resized stays clear of the HUD, survives a reload, and Settings puts it back in the dock', async ({
        game,
    }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        await page.setViewportSize(VIEWPORT);
        await settledLayout(page, VIEWPORT);
        // One seed for both entries, so the floor after the reload draws the same HUD.
        const SEED = 6128;
        await enterDungeon(page, 'tiny-woods', { seed: SEED });

        // At rest it is the dock's panel, with nothing saved, and the
        // minimap is laid out to aim at.
        await expect
            .poll(
                async () => {
                    const at = await readChatPlacement(page);
                    return at.where === 'dock' && !!at.minimap && at.obstacles > 1;
                },
                { message: 'the chat never docked beside a laid-out floor HUD', timeout: 15_000 },
            )
            .toBe(true);
        const docked = await readChatPlacement(page);
        expect(docked.layout, 'a chat layout was saved before anything moved').toBeNull();

        // The Move handle, dragged by the real mouse onto the minimap's
        // center. `hover` puts the pointer on the handle and proves nothing
        // covers it; the drag is the handle's own pointer capture from there.
        const map = docked.minimap!;
        const target = { x: (map.left + map.right) / 2, y: (map.top + map.bottom) / 2 };
        await page.getByRole('button', { name: 'Move the chat' }).hover();
        await page.mouse.down();
        await page.mouse.move(target.x, target.y, { steps: 12 });
        await page.mouse.up();
        const moved = await expectChatFloatingClear(page, 'dragged onto the minimap', VIEWPORT);
        // It went where it was dragged, as near as the minimap allows, not
        // back to its corner: its center is far nearer the minimap's.
        const distance = (r: { left: number; top: number; right: number; bottom: number }) =>
            Math.hypot((r.left + r.right) / 2 - target.x, (r.top + r.bottom) / 2 - target.y);
        expect(distance(moved.rect!), 'the drag did not carry the chat toward the minimap').toBeLessThan(distance(docked.rect!) / 2);

        // The Resize grip by the keyboard: each arrow press is a whole
        // committed resize. Right widens it (the floor's log starts as
        // narrow as its footer allows, `.lean`), Up heightens it where the window lets it.
        // First off the window's right edge, by the Move handle's own keys.
        await page.getByRole('button', { name: 'Move the chat' }).focus();
        for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
        const grip = page.getByRole('button', { name: 'Resize the chat' });
        await grip.focus();
        await page.keyboard.press('Shift+ArrowRight');
        await page.keyboard.press('Shift+ArrowUp');
        await expect
            .poll(async () => (await readChatPlacement(page)).layout?.widthEm ?? 0, {
                message: 'the Resize grip did not widen the saved chat',
            })
            .toBeGreaterThan(moved.layout!.widthEm);
        const resized = await expectChatFloatingClear(page, 'resized by the keyboard', VIEWPORT);
        expect(resized.layout!.heightEm, 'Shift+Up shortened the chat').toBeGreaterThanOrEqual(moved.layout!.heightEm);

        // A reload and the same floor again: the layout came back from
        // `pmd:ui-settings` and the panel is drawn on the same rectangle,
        // still clear. Off the floor first, its quicksave dropped
        // (`leaveDungeon` parks nothing, but the entry's quicksave stays),
        // or the square greets the reload with "Expeditions in progress".
        await leaveFloor(page);
        await openApp(page);
        await playFromMenu(page, { starter: null, beats: [] });
        await enterDungeon(page, 'tiny-woods', { seed: SEED });
        const reloaded = await expectChatFloatingClear(page, 'after the reload', VIEWPORT);
        expect(reloaded.layout, 'the saved layout did not survive the reload').toEqual(resized.layout);
        await expect
            .poll(async () => (await readChatPlacement(page)).rect, { message: 'after the reload: not the same rectangle' })
            .toEqual(
                expect.objectContaining({
                    left: expect.closeTo(resized.rect!.left, 0),
                    top: expect.closeTo(resized.rect!.top, 0),
                    right: expect.closeTo(resized.rect!.right, 0),
                    bottom: expect.closeTo(resized.rect!.bottom, 0),
                }),
            );

        // Settings → Interface → Reset chat position and size, from the
        // town menu: the panel is the dock's again and nothing is saved.
        await leaveFloor(page);
        await expect
            .poll(async () => (await readChatPlacement(page)).where, { message: 'the square did not float the chat too' })
            .toBe('floating');
        const menu = await openHubMenu(page);
        await menu.getByRole('button', { name: /^settings$/i }).click();
        const settings = page.locator('app-settings-dialog');
        await expect(settings).toBeVisible();
        const tab = settings.getByRole('tab', { name: 'Interface', exact: true });
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        const reset = settings.getByRole('button', { name: 'Reset chat position and size' });
        await expect(reset).toBeEnabled();
        await reset.click();
        await expect(settings.locator('.chat-layout-reset-status')).toHaveText('The chat is back in its corner.');
        await expect(reset).toBeDisabled();
        await page.keyboard.press('Escape');
        await expect(settings).toHaveCount(0);
        await expect
            .poll(
                async () => {
                    const at = await readChatPlacement(page);
                    return { where: at.where, layout: at.layout };
                },
                { message: 'Reset did not put the chat back in the HUD dock' },
            )
            .toEqual({ where: 'dock', layout: null });
    });

    // Not @smoke: the tier's desktop probe stays one boot and no warp.
    test('a window wider than 16:9 is all game, and the HUD dock stays inside it with its items apart', async ({
        game,
    }) => {
        await game.skipWithoutAssets(['objects/House_Normal.None.png']);
        const { page } = game;

        // The house, where the dock holds the most in 2D (the shared page
        // pins 2D): the chat's resting form, Residents and the song. A
        // cabin (tier 0 is a tent), with Phaser's loop asleep for the write.
        // The square's chat stands up first: leave before it does and the
        // house's dock has no chat item (measured against the e2e build,
        // 2026-10-30).
        await waitForChatLayer(page);
        await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(() => api.setHomeTier(1));
        });
        await enterPlot(page);
        await page.waitForFunction(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn);
        await waitForPlayerControl(page);
        // The door hook returns false during the real scene handoff, so it is
        // called once and its destination observed.
        await page.evaluate(() => (window as any).__pmdTestApi.openPlotHouse());
        await page.waitForFunction(
            () =>
                (window as any).__pmdTestApi.currentScene() === 'HomeRoomScene' &&
                (window as any).__pmdTestApi.homeInteract()?.inside,
        );
        await waitForPlayerControl(page);
        const dock = page.locator('app-hud-dock');
        // The chat rests as the one log panel in every scene (owner
        // 2026-11-06), with its footer, the chat input, always drawn.
        await expect(dock.locator('.chat-panel.in-dock .input-row')).toBeVisible();
        await expect(dock.getByRole('button', { name: /Residents/ })).toBeVisible();
        await expect(dock.getByTestId('home-song')).toBeVisible();

        // From the fixture's 1280x720 the first shape is already a live
        // resize, and each one after it is another.
        for (const viewport of [
            // Maximised browser windows: toolbars take height, so wider than 16:9.
            { width: 2560, height: 1305 },
            { width: 1920, height: 947 },
            // Fullscreen, exactly 16:9.
            { width: 2560, height: 1440 },
            { width: 1920, height: 1080 },
        ]) {
            const where = `${viewport.width}x${viewport.height}`;
            await page.setViewportSize(viewport);
            const layout = await settledLayout(page, viewport);
            // No pillarbox, and no letterbox either: the canvas is the window.
            expect(
                boxesAgree(layout.canvas!, viewport, BOX_TOLERANCE_PX),
                `${where}: canvas ${JSON.stringify(layout.canvas)} does not fill the window`,
            ).toBe(true);
            expectModelHonoured(layout);

            // Polled: the dock re-lays itself out a frame after the canvas.
            // Three items: Chat, Residents and the song.
            await expect
                .poll(async () => dockLayoutFaults(await readDockLayout(page), 'canvas', 3), {
                    message: `${where}: the HUD dock against the canvas box`,
                    timeout: 10_000,
                })
                .toEqual([]);
        }
    });
    // Not @smoke: the tier's desktop probe stays one boot and no title.
    test('the intro and the title loop share one 16:9 box, and Skip stands inside the picture', async ({ game }) => {
        await game.skipWithoutAssets([TITLE_SCREEN_POSTER]);
        const { page } = game;

        // The windows the owner's report names, wider and taller than 16:9.
        const shapes = [
            // 16:10: taller than the game, which keeps 16:9 with page bands.
            { width: 1680, height: 1050 },
            // 21:9: wider, and the game widens to it — the film does not.
            { width: 2520, height: 1080 },
        ];

        for (const [index, viewport] of shapes.entries()) {
            const where = `${viewport.width}x${viewport.height}`;
            await page.setViewportSize(viewport);
            await settledLayout(page, viewport);

            // The intro, over whatever scene is up (the square, then the title).
            const shown = await page.evaluate(() => (window as any).__pmdTestApi.showIntroFilm() as boolean);
            expect(shown, `${where}: the intro layer did not come up`).toBe(true);
            const skip = page.locator('[data-intro-skip]');
            await expect(skip, `${where}: the Skip button`).toBeVisible();
            const intro = await page.evaluate(() => {
                const box = (selector: string) => {
                    const r = document.querySelector(selector)?.getBoundingClientRect();
                    return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
                };
                return {
                    canvas: box('#game-container canvas'),
                    video: box('.pmd-intro-video'),
                    frame: box('[data-intro-picture]'),
                    skip: box('[data-intro-skip]'),
                };
            });
            await page.evaluate(() => (window as any).__pmdTestApi.hideIntroFilm());

            const canvas = intro.canvas!;
            const want = offset(filmRect(canvas.width, canvas.height), canvas);
            expectBox(intro.video, want, `${where}: the intro's <video>`);
            expectBox(intro.frame, want, `${where}: the Skip button's frame`);
            expect(
                rectInside(intro.skip!, intro.video!, 1),
                `${where}: Skip ${JSON.stringify(intro.skip)} is not inside the picture ${JSON.stringify(intro.video)}`,
            ).toBe(true);
            expect(intro.skip!.height, `${where}: Skip is shorter than a finger's 44px`).toBeGreaterThanOrEqual(44 - 0.5);
            if (viewport.width / viewport.height > 16 / 9 + 0.01) {
                // Wider than the film: bars at the sides, never a stretch.
                expect(intro.video!.width, `${where}: the picture fills the canvas, so it is stretched`).toBeLessThan(
                    canvas.width - 10,
                );
            }

            // The title screen, on the same window: from the square the first
            // time, and the second time a live resize of the screen itself.
            if (index === 0) {
                const started = await page.evaluate(() => (window as any).__pmdTestApi.showTitleScreen() as boolean);
                expect(started, 'no scene to start the title from').toBe(true);
                await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'TitleScene');
            }
            // Polled: the game re-fits a debounce after the window, and the
            // scene re-places the film on Phaser's resize after that.
            let title: { canvas: FilmRect; poster: FilmRect | null; loop: FilmRect | null } | null = null;
            await expect
                .poll(
                    async () => {
                        title = await page.evaluate(() => (window as any).__pmdTestApi.titleFilmRects());
                        if (!title?.poster) return 'no poster drawn';
                        return boxFaults(title.poster, intro.video!);
                    },
                    { message: `${where}: the title poster never took the intro's box`, timeout: 15_000 },
                )
                .toEqual([]);
            const drawn = title!;
            if (drawn.loop) {
                expect(boxFaults(drawn.loop, intro.video!), `${where}: the title loop against the intro`).toEqual([]);
            }
            console.log(
                `[title-film] ${where}: canvas ${fmt(canvas)}, intro ${fmt(intro.video!)}, ` +
                    `title poster ${fmt(drawn.poster!)}, loop ${drawn.loop ? fmt(drawn.loop) : 'not playing'}, skip ${fmt(intro.skip!)}`,
            );
        }

        // On to the main menu, as a real load goes; the next reset walks home from there.
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'MainMenuScene', undefined, {
            timeout: 30_000,
        });
    });
});

/** Film boxes: two measurement paths (DOM layout, Phaser bounds), a CSS px of rounding each. */
const FILM_BOX_TOLERANCE_PX = 2;

/** A rectangle in a box, moved into the box's own client position. */
function offset(rect: FilmRect, box: { x: number; y: number }): FilmRect {
    return { x: box.x + rect.x, y: box.y + rect.y, width: rect.width, height: rect.height };
}

/** Each edge of `got` that is off `want` by more than the tolerance, named. */
function boxFaults(got: FilmRect, want: FilmRect): string[] {
    const faults: string[] = [];
    for (const key of ['x', 'y', 'width', 'height'] as const) {
        if (Math.abs(got[key] - want[key]) > FILM_BOX_TOLERANCE_PX) faults.push(`${key} ${got[key].toFixed(1)}, want ${want[key].toFixed(1)}`);
    }
    return faults;
}

function expectBox(got: FilmRect | null, want: FilmRect, what: string): void {
    expect(got, `${what} is not in the page`).not.toBeNull();
    expect(boxFaults(got!, want), `${what} against filmRect of the canvas`).toEqual([]);
}

function fmt(r: FilmRect): string {
    return `${r.width.toFixed(0)}x${r.height.toFixed(0)}@${r.x.toFixed(0)},${r.y.toFixed(0)}`;
}

/** One world label's R22 numbers (`world-text-probe.ts`). */
interface TextGrid {
    text: string;
    resolution: number;
    resting: boolean;
    texelToDeviceX: number;
    texelToDeviceY: number;
    offsetX: number;
    offsetY: number;
}
interface GridReport {
    dpr: number;
    device: { width: number; height: number };
    backing: { width: number; height: number };
    renderScale: { x: number; y: number };
    texts: TextGrid[];
}

/**
 * Probe until the backing store has caught up with the device box (the
 * ResizeObserver lands a frame after a DPR change), then hand back the frame.
 */
async function settledGrid(page: Page, dpr: number): Promise<GridReport> {
    let report: GridReport | null = null;
    await expect
        .poll(
            async () => {
                report = (await page.evaluate(() =>
                    (window as any).__pmdTestApi.worldTextPixelGrid(),
                )) as GridReport | null;
                if (!report) return 'no scene';
                if (report.dpr !== dpr) return `dpr still ${report.dpr}`;
                return report.backing.width === report.device.width &&
                    report.backing.height === report.device.height
                    ? 'settled'
                    : `backing ${report.backing.width}x${report.backing.height}, device ${report.device.width}x${report.device.height}`;
            },
            { message: 'the backing store never followed the device box', timeout: 10_000 },
        )
        .toBe('settled');
    return report!;
}

/**
 * Crisp is exactly 1 device px per texel and 0 offset — float32 slack only —
 * for every label at rest (a pop-in or a caller's pulse resamples on purpose).
 */
function expectCrisp(report: GridReport, where: string): void {
    for (const t of report.texts.filter(text => text.resting)) {
        const at = `${where} "${t.text.slice(0, 24)}"`;
        expect(t.texelToDeviceX, `${at} texel→device x`).toBeCloseTo(1, 4);
        expect(t.texelToDeviceY, `${at} texel→device y`).toBeCloseTo(1, 4);
        expect(t.offsetX, `${at} sub-pixel x`).toBeLessThan(1e-3);
        expect(t.offsetY, `${at} sub-pixel y`).toBeLessThan(1e-3);
    }
}

/**
 * The measurement means nothing unless the DPR is real: `devicePixelRatio`
 * alone can be faked (see the header), the device box cannot.
 */
function expectRealDpr(report: GridReport, viewport: { width: number; height: number }, dpr: number): void {
    const want = { width: viewport.width * dpr, height: viewport.height * dpr };
    expect(
        report.device,
        `dpr ${dpr}: the canvas's device-pixel box is ${report.device.width}x${report.device.height}, ` +
            `not ${want.width}x${want.height} — the DPR was emulated for devicePixelRatio only, ` +
            'so this run measures DPR 1 whatever it is labelled',
    ).toEqual(want);
}

/**
 * Send a chat line, wait for its bubble to come to rest, and hold the frame
 * to R22 — the one measurement every DPR case makes.
 */
async function measureWorldText(
    page: Page,
    viewport: { width: number; height: number },
    dpr: number,
    line: string,
): Promise<void> {
    expectRealDpr(await settledGrid(page, dpr), viewport, dpr);
    // `waitForChatLayer` is earlier than the reveal: a cold boot (every DPR
    // case but 1) could send its line while the camera was still at alpha
    // 0, and then no frame drew any text before the bubble expired.
    await waitForSceneRevealed(page, `dpr ${dpr}, the square`);
    // Capture in the page on rendered frames. A round trip through CDP can
    // miss the entire resting lifetime of a bubble on a busy software renderer.
    //
    // Bounded by the bubble's own lifetime, not a wall clock. The pop-in it
    // waits out is 120ms of GAME time, and this case runs a second browser
    // beside the worker's shared page, so on a loaded runner a frame can
    // take over a second and the game clock is held to 16.7ms a frame
    // (`game-clock.ts`). A 5s deadline was shorter than that. The bubble
    // lives at least `chatBubbleMinMs` of the same clock, so while it is
    // still up, the frame that draws it at rest is still coming.
    const report = await page.evaluate(async text => {
        const api = (window as any).__pmdTestApi;
        const bubbleUp = (): boolean =>
            (api.chatBubbles() as { speakerId: string; text: string }[]).some(
                bubble => bubble.speakerId === 'self' && bubble.text === text,
            );
        if (!api.sendChat(text)) throw new Error('Chat probe was refused');
        // The bubble goes up in the same task as the send, or not at all
        // (no visible walker to hang it on).
        if (!bubbleUp()) throw new Error('The chat line was accepted, but no bubble went up over the walker');
        let frames = 0;
        while (bubbleUp()) {
            const frame = await api.worldTextPixelGrid() as GridReport | null;
            frames++;
            const resting = frame?.texts.filter(label => label.resting) ?? [];
            // At rest, and beside at least one square label in the same frame.
            if (resting.some(label => label.text === text) && resting.length > 1) return frame!;
        }
        throw new Error(
            `The bubble expired after ${frames} rendered frames, none drawing it at rest beside a square label`,
        );
    }, line);
    expectRealDpr(report, viewport, dpr);
    // Printed for the PR table: these are the measured numbers.
    console.log(
        `[R22] dpr ${dpr} device ${report.device.width}x${report.device.height} ` +
            `backing ${report.backing.width}x${report.backing.height} ` +
            `renderScale ${report.renderScale.x.toFixed(4)}/${report.renderScale.y.toFixed(4)} ` +
            report.texts
                .map(
                    t =>
                        `"${t.text.slice(0, 16)}" res ${t.resolution.toFixed(3)} ` +
                        `${t.texelToDeviceX.toFixed(4)}/${t.texelToDeviceY.toFixed(4)} ` +
                        `off ${t.offsetX.toFixed(3)}/${t.offsetY.toFixed(3)}` +
                        (t.resting ? '' : ' (moving)'),
                )
                .join('; '),
    );
    expect(
        report.texts.some(t => t.text === line && t.resting),
        `dpr ${dpr}: the bubble was not drawn at rest`,
    ).toBe(true);
    expect(
        report.texts.filter(t => t.resting).length,
        `dpr ${dpr}: no square label drew beside the bubble`,
    ).toBeGreaterThan(1);
    expectCrisp(report, `dpr ${dpr}`);
}

test.describe('world text at every DPR (R22)', () => {
    // The shared page's own size (`helpers/fixtures.ts`), so DPR 1 needs no
    // resize and the cold cases match it.
    const VIEWPORT = { width: 1280, height: 720 };
    const LINE = 'R22 probe';

    test('dpr 1: a chat bubble and the square labels draw one texel per device pixel, on one', async ({
        game,
    }) => {
        await game.skipWithoutAssets();
        expect(game.page.viewportSize()).toEqual(VIEWPORT);
        await waitForChatLayer(game.page);
        await measureWorldText(game.page, VIEWPORT, 1, LINE);
        // The readable floor, at desktop size: every label a player reads
        // (the walk-up prompt, a nameplate) at or above it in the square, and
        // on the title screen. Last, since Enter on the title goes on to the
        // main menu, which the next test's reset walks home from.
        await expectReadableWorldText(game.page, 'desktop 1280x720, the square');
        await expectReadableAtZoom(game.page, 'desktop 1280x720, the square', MOST_ZOOMED_OUT);
        await expectReadableTitleScreen(game.page, 'desktop 1280x720');
    });

    for (const dpr of [1.25, 1.5]) {
        test(`dpr ${dpr}: a chat bubble and the square labels draw one texel per device pixel, on one`, async ({
            playwright,
            launchOptions,
            baseURL,
        }) => {
            // COLD BOOT, in a browser of its own: see the header for why the
            // shared page cannot be given a real DPR.
            const browser = await playwright.chromium.launch({
                ...launchOptions,
                args: [...(launchOptions.args ?? []), `--force-device-scale-factor=${dpr}`],
            });
            try {
                // `deviceScaleFactor` too, though it cannot move the device
                // box: left out, the context's emulation pins
                // `devicePixelRatio` to 1 over a compositor at `dpr`, and the
                // two would disagree the other way round.
                const context = await browser.newContext({
                    baseURL,
                    viewport: VIEWPORT,
                    deviceScaleFactor: dpr,
                });
                await mirrorAssets(context);
                const page = await context.newPage();
                await openApp(page);
                test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
                await playFromMenu(page);
                await waitForChatLayer(page);
                await measureWorldText(page, VIEWPORT, dpr, LINE);
            } finally {
                await browser.close();
            }
        });
    }
});

/**
 * A phone held upright docks the HUD dock under the canvas strip and the
 * deck's shoulder row: every item on screen, none over the strip, none over
 * another. Polled, since the dock lays out after the scene it serves.
 */
async function expectDockBelowStrip(page: Page, where: string): Promise<void> {
    // At least the chat's resting form.
    await expect
        .poll(async () => dockLayoutFaults(await readDockLayout(page), 'below-strip', 1), {
            message: `${where}: the HUD dock against the canvas strip`,
            // Generous because a pass ends the poll: the pill waits on the
            // square's chat to stand up, which `waitForChatLayer` gives 60s.
            timeout: 30_000,
        })
        .toEqual([]);
}

/**
 * A phone's bar held upright (doc 69 §7, owner 2026-12-27): ONE slim row of
 * the moves, the quick slots that hold an item, which scroll, then Bag and
 * Menu, which stand still. An arrow stands on a side with more items. Every
 * button in sight has a box of at least `UI_TARGET_MIN_PX` (24 CSS px; L, R
 * and START open the same with big buttons) both ways, on the screen and
 * under no touch control; taps on the arrows bring every one of the eight
 * into sight and back; and the bar stays clear of the chat button. Ends on
 * slot 1, as a floor starts.
 */
const QUICK_SLOT = 'app-dungeon-quick-items button[data-quick-slot]';
const QUICK_ARROW = 'app-dungeon-quick-items button.edge';
const QUICK_SYSTEM = 'app-dungeon-quick-items .system button';
const ROW_MOVE = 'app-dungeon-move-cards button';

interface ProbeRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
    w: number;
    h: number;
}

interface QuickSlotsLayout {
    slots: (ProbeRect & { slot: number })[];
    arrows: ProbeRect[];
    moves: ProbeRect[];
    system: ProbeRect[];
    bar: ProbeRect | null;
    controls: (ProbeRect & { name: string })[];
    viewport: { width: number; height: number };
}

function readQuickSlots(page: Page): Promise<QuickSlotsLayout> {
    return page.evaluate((sel: { slot: string; arrow: string; system: string; move: string }) => {
        const rect = (el: Element) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height };
        };
        const drawn = <T extends { w: number; h: number }>(r: T) => r.w > 0 && r.h > 0;
        const bar = document.querySelector('app-dungeon-hud-overlay .bottom-bar');
        const view = rect(document.querySelector('app-dungeon-quick-items .slots')!);
        const arrows = Array.from(document.querySelectorAll(sel.arrow)).map(rect).filter(drawn);
        // In sight: whole in the item part, and no arrow over it.
        const inSight = (r: ReturnType<typeof rect>) =>
            r.left > view.left - 1 && r.right < view.right + 1 && !arrows.some(a => r.left < a.right - 1 && r.right > a.left + 1);
        return {
            slots: Array.from(document.querySelectorAll<HTMLElement>(sel.slot))
                .map(el => ({ slot: Number(el.dataset['quickSlot']), ...rect(el) }))
                .filter(r => drawn(r) && inSight(r)),
            arrows,
            moves: Array.from(document.querySelectorAll(sel.move)).map(rect).filter(drawn),
            system: Array.from(document.querySelectorAll(sel.system)).map(rect),
            bar: bar ? rect(bar) : null,
            controls: Array.from(document.querySelectorAll('app-touch-controls button, app-touch-controls .stick-base:not(.planted)'))
                .map(el => ({ name: `${el.tagName.toLowerCase()}.${el.className}`, ...rect(el) }))
                .filter(drawn),
            viewport: { width: window.innerWidth, height: window.innerHeight },
        };
    }, { slot: QUICK_SLOT, arrow: QUICK_ARROW, system: QUICK_SYSTEM, move: ROW_MOVE });
}

function quickRowFaults(state: QuickSlotsLayout, row: readonly number[]): string[] {
    const out: string[] = [];
    const slots = state.slots.map(s => s.slot);
    if (slots.join() !== row.join()) out.push(`slots drawn ${slots.join(',') || 'none'}, not ${row.join(',')}`);
    const sides = Number(row[0] !== 1) + Number(row[row.length - 1] !== 8);
    if (state.arrows.length !== sides) out.push(`${state.arrows.length} arrows drawn, not ${sides}`);
    if (state.system.length !== 2) out.push('Bag and Menu are not both there');
    const targets = [
        ...state.slots.map(s => ({ ...s, name: `slot ${s.slot}` })),
        ...state.arrows.map(r => ({ ...r, name: 'an arrow' })),
        ...state.moves.map((r, i) => ({ ...r, name: `move ${i + 1}` })),
        ...state.system.map((r, i) => ({ ...r, name: i === 0 ? 'Bag' : 'Menu' })),
    ];
    const over = (a: ProbeRect, b: ProbeRect) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    for (const t of targets) {
        // A tenth of a CSS px of slack for subpixel layout (a button measures 23.997).
        if (t.w < UI_TARGET_MIN_PX - 0.1 || t.h < UI_TARGET_MIN_PX - 0.1) {
            out.push(`${t.name} is ${t.w.toFixed(1)}x${t.h.toFixed(1)} CSS px, under ${UI_TARGET_MIN_PX}`);
        }
        if (t.left < -0.5 || t.top < -0.5 || t.right > state.viewport.width + 0.5 || t.bottom > state.viewport.height + 0.5) {
            out.push(`${t.name} is off the screen`);
        }
        const hit = state.controls.filter(c => over(c, t)).map(c => c.name);
        if (hit.length > 0) out.push(`${t.name} is under ${hit.join(', ')}`);
    }
    return out;
}

async function expectPhoneQuickSlots(page: Page, where: string, pieces: readonly string[]): Promise<void> {
    const rowIs = (row: readonly number[], message: string) =>
        expect.poll(async () => quickRowFaults(await readQuickSlots(page), row), { message, timeout: 15_000 }).toEqual([]);
    const next = page.locator(`${QUICK_ARROW}.after`);
    const prev = page.locator(`${QUICK_ARROW}.before`);
    await rowIs([1, 2, 3], `${where}: the first items`);
    expect((await readQuickSlots(page)).moves.length, `${where}: the moves are in sight`).toBeGreaterThan(0);
    await expectHudClearOfChat(page, where, [...pieces, QUICK_SYSTEM]);
    await next.tap();
    await rowIs([4, 5], `${where}: the items after`);
    await next.tap();
    await rowIs([6, 7, 8], `${where}: the last items`);
    await prev.tap();
    await prev.tap();
    await rowIs([1, 2, 3], `${where}: back to the first`);
}

/** Every button of the slim row (doc 69 §7): the moves, then the items button over the bag. */
const SLIM_ROW_TARGETS = 'app-dungeon-move-cards button, app-dungeon-quick-items :is(button[data-quick-slot], .sys)';

/**
 * A phone on its side (doc 69 §7, owner 2026-12-27). The bar is always there:
 * one slim row between the touch deck's corners, above START, the bag in it. No
 * button of it is under a touch control or off the screen, and each is 24
 * CSS px or more.
 */
async function expectSlimRow(page: Page, where: string): Promise<void> {
    const bar = page.locator('app-dungeon-hud-overlay .bottom-bar');
    await expect(page.locator('app-dungeon-vitals'), `${where}: HP and Belly`).toBeVisible();
    await expect(page.locator('app-dungeon-floor-pill'), `${where}: the floor`).toBeVisible();
    await expect(bar, `${where}: the slim row`).toBeVisible();
    await expect(page.locator('app-dungeon-quick-items .sys.bag'), `${where}: the bag`).toBeVisible();
    const quick = page.locator('app-dungeon-quick-items .sys.quick');
    const slots = page.locator('app-dungeon-quick-items button[data-quick-slot]:visible');
    await expect(quick, `${where}: the items button`).toBeVisible();
    await expect(slots, `${where}: the slots in one place, behind it`).toHaveCount(0);
    await quick.tap();
    await expect(slots, `${where}: all eight slots`).toHaveCount(8);
    await expect(slots.first(), `${where}: on the screen`).toBeInViewport({ ratio: 0.99 });
    await expect(slots.last(), `${where}: on the screen`).toBeInViewport({ ratio: 0.99 });
    await quick.tap();
    await expect(slots, `${where}: the row as it was`).toHaveCount(0);
    await expectRowBesideDeck(page, where);
}

/** No button of the slim row under a touch control, none too small for a finger, none off the screen. */
async function expectRowBesideDeck(page: Page, where: string): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(({ targets, least }: { targets: string; least: number }) => {
                    const out: string[] = [];
                    const boxes = (sel: string) =>
                        Array.from(document.querySelectorAll(sel), el => ({ name: el.className, r: el.getBoundingClientRect() }))
                            .filter(b => b.r.width > 0 && b.r.height > 0);
                    const over = (a: DOMRect, b: DOMRect) =>
                        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
                    const controls = boxes('app-touch-controls button, app-touch-controls .stick-base:not(.planted)');
                    const row = boxes(targets);
                    if (controls.length === 0) out.push('no touch control drawn');
                    if (row.length === 0) out.push('no button in the row');
                    for (const { name, r } of row) {
                        for (const c of controls) if (over(c.r, r)) out.push(`${name} is under ${c.name}`);
                        if (r.width < least - 0.1 || r.height < least - 0.1) out.push(`${name} is ${r.width.toFixed(1)}x${r.height.toFixed(1)} CSS px, under ${least}`);
                        if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${name} is off the screen`);
                    }
                    return out;
                }, { targets: SLIM_ROW_TARGETS, least: UI_TARGET_MIN_PX }),
            { message: `${where}: the slim row beside the touch deck, not under it`, timeout: 15_000 },
        )
        .toEqual([]);
}

/**
 * Settings, Touch button size and Swap sides (doc 116 §6): the smallest and
 * the biggest, either way round. The stick is at the side it was sent to, no
 * control is under 44px or on another, and the row still stands between them.
 */
async function expectTouchButtonChoices(page: Page, where: string): Promise<void> {
    for (const swapped of [false, true]) {
        for (const size of [85, 130]) {
            const at = `${where}, touch buttons ${size}%${swapped ? ', sides swapped' : ''}`;
            await page.evaluate(([s, w]) => (window as any).__pmdTestApi.touchButtons(s, w), [size, swapped] as const);
            await expect
                .poll(() => page.evaluate(() => {
                    const controls = Array.from(
                        document.querySelectorAll('app-touch-controls button, app-touch-controls .stick-base'),
                        el => ({ name: el.className, r: el.getBoundingClientRect() }),
                    ).filter(c => c.r.width > 0);
                    const over = (a: DOMRect, b: DOMRect) =>
                        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
                    const stick = controls.find(c => c.name.includes('stick-base'))!.r;
                    return {
                        stickOnRight: stick.left + stick.right > innerWidth,
                        small: controls.filter(c => Math.min(c.r.width, c.r.height) < 43.9).map(c => c.name),
                        together: controls.flatMap((a, i) => controls.slice(i + 1).filter(b => over(a.r, b.r)).map(b => `${a.name} on ${b.name}`)),
                    };
                }), { message: at })
                .toEqual({ stickOnRight: swapped, small: [], together: [] });
            await expectRowBesideDeck(page, at);
        }
    }
    await page.evaluate(() => (window as any).__pmdTestApi.touchButtons(100, false));
}

/**
 * The chat's composer on a floor of a phone on its side, opened as a player
 * opens it there (START, Chat): every control in it takes a finger anywhere
 * on it, at 44px or more. L and R stood on Quick Chat and the keyboard button,
 * and on a screen short of height (844x300, Safari's tab bar) X did too. The
 * corners are read, not only the middle, because L covered a third of Quick
 * Chat and missed its center. Closed, the whole deck is back.
 */
async function expectComposerRowFree(page: Page, sizes: readonly { width: number; height: number }[]): Promise<void> {
    const panel = page.locator('.chat-panel:not(.resting)');
    const deck = page.locator('app-touch-controls :is(.shoulder-l, .shoulder-r, .stick-base, .diamond, .start, .report)');
    // Lines enough to grow the panel to its cap: a short log stops above L.
    for (const line of ['one', 'two', 'three', 'four']) {
        await page.waitForFunction(() => (window as any).__pmdTestApi.chatReady());
        await page.evaluate(text => (window as any).__pmdTestApi.sendChat(text), line);
    }
    await page.locator('app-touch-controls .start').tap();
    await page.locator('app-dungeon-ground-menu .lib-game-menu-item', { hasText: EN.story.chat.pill }).tap();
    await expect(panel.locator('.talk-input')).toBeVisible();
    for (const size of sizes) {
        await page.setViewportSize(size);
        const at = `landscape phone writing, ${size.width}x${size.height}`;
        await expect
            .poll(() => panel.evaluate((el, floor) => {
                const controls = [...el.querySelectorAll<HTMLElement>('.input-row :is(button, input), .log-head button')].filter(c => c.getClientRects().length > 0);
                if (controls.length < 4) return [`only ${controls.length} controls`];
                return controls.flatMap(control => {
                    const r = control.getBoundingClientRect();
                    const name = control.getAttribute('aria-label') ?? control.textContent?.trim() ?? control.className;
                    const small = Math.min(r.width, r.height) < floor - 0.5 ? [`${name} is ${r.width}x${r.height}`] : [];
                    const points = [0.1, 0.5, 0.9].flatMap(x => [0.1, 0.5, 0.9].map(y => [r.left + r.width * x, r.top + r.height * y] as const));
                    const taken = points.map(([x, y]) => document.elementFromPoint(x, y)).filter(hit => !hit || !control.contains(hit));
                    return [...small, ...taken.slice(0, 1).map(hit => `${name} is under ${hit?.className ?? 'nothing'}`)];
                });
            }, UI_TOUCH_TARGET_PX), { message: at })
            .toEqual([]);
    }
    await page.setViewportSize(sizes[0]);
    await page.locator('app-touch-controls .pill.log').tap();
    await expect(panel).toHaveCount(0);
    for (const control of await deck.all()) await expect(control, 'the deck is back').toBeVisible();
}

/** Where the deck's L / ! / START / R row stands, CSS px from the top. */
const shoulderRowTop = (page: Page): Promise<number> =>
    page.evaluate(() => document.querySelector('app-touch-controls .shoulder-l')!.getBoundingClientRect().top);

/**
 * A dungeon floor on a phone held upright (owner 2026-12-27; upright-layout.ts,
 * whose spec holds the arithmetic): the picture, the L / ! / log / START / R
 * row, the stick and the face buttons, from the top, with no band between
 * them. The log's two lines rest on the picture over the bar, clear of the
 * leader and the tiles round it. The row's five buttons stand evenly, 44 CSS
 * px or more each. The picture shows no more tiles than `sideways`, what the
 * same phone shows on its side; left out where Farsight Specs have unlocked the
 * zoom.
 */
async function expectUprightFloor(page: Page, where: string, sideways = Infinity): Promise<void> {
    await expect
        .poll(() => page.evaluate(({ sideways, target }) => {
            const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
            const picture = box('#game-container > canvas');
            const strip = box('app-hud-dock .log-strip');
            // Skip tutorial rides the bar's top edge, and the log stands over it.
            const bar = box('app-dungeon-hud-overlay .toolbar-row button') ?? box('app-dungeon-hud-overlay .bottom-bar');
            const row = ['.shoulder-l', '.report', '.log', '.start', '.shoulder-r'].map(name => box(`app-touch-controls ${name}`));
            const faces = box('app-touch-controls .diamond');
            if (!picture || !strip || !bar || !faces || row.some(button => !button)) return ['not all drawn'];
            const out: string[] = [];
            const gap = (name: string, from: number, to: number) => {
                if (to - from < -0.5 || to - from > 25) out.push(`${name}: ${(to - from).toFixed(1)}px`);
            };
            const buttons = row as DOMRect[];
            gap('the picture to the row', picture.bottom, buttons[0].top);
            gap('the row to the face buttons', buttons[0].bottom, faces.top);
            gap('the log to the bar', strip.bottom, bar.top);
            const between = buttons.slice(1).map((button, i) => button.left - buttons[i].right);
            if (Math.min(...between) < 4 || Math.max(...between) - Math.min(...between) > 1.5) out.push(`uneven row: ${between.map(n => n.toFixed(1)).join(' ')}`);
            for (const button of buttons) if (Math.min(button.width, button.height) < target - 0.1) out.push(`a ${button.width}x${button.height} button`);
            const api = (window as any).__pmdTestApi;
            const view = api.dungeonView();
            if (view.across * view.down > sideways + 1e-6) out.push(`${view.across} by ${view.down} tiles`);
            const at = api.dungeonState().player.position;
            const leader = api.dungeonTileClientPoint(at.x, at.y);
            const under = leader && leader.y + 1.5 * (picture.width / view.across);
            if (!leader || under > strip.top) out.push(`the log over the leader: ${under} past ${strip.top}`);
            return out;
        }, { sideways, target: UI_TOUCH_TARGET_PX }), { message: `${where}: picture, log, row, buttons`, timeout: 15_000 })
        .toEqual([]);
}

/** The row's button opens the log over the picture and the row, in reach of nothing it needs, and closes it from the same place. */
async function expectLogToggles(page: Page, where: string): Promise<void> {
    const button = page.locator('app-touch-controls .pill.log');
    const sheet = page.locator('app-hud-dock .chat-panel.over-picture');
    const before = await button.boundingBox();
    await button.tap();
    await expect(sheet, `${where}: the open log`).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(await button.boundingBox(), `${where}: the same button, in the same place`).toEqual(before);
    const open = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const log = document.querySelector('.over-picture .chat-log')!.getBoundingClientRect();
        const line = parseFloat(getComputedStyle(document.querySelector('.over-picture .chat-log')!).lineHeight);
        const thumbs = Math.min(box('app-touch-controls .stick-base').top, box('app-touch-controls .diamond').top);
        return { foot: box('.over-picture').bottom, thumbs, lines: log.height / line, field: box('.over-picture .talk-input').bottom, button: box('app-touch-controls .pill.log').top };
    });
    expect(open.foot, `${where}: the stick and the face buttons stay free`).toBeLessThanOrEqual(open.thumbs);
    expect(open.lines, `${where}: lines of the log`).toBeGreaterThanOrEqual(6);
    expect(open.field, `${where}: the chat field stands over the button`).toBeLessThanOrEqual(open.button);
    // What the panel covers takes no press and no focus until it closes.
    const covered = await page.evaluate(() => ['.shoulder-l', '.report', '.start', '.shoulder-r'].filter(name => {
        const control = document.querySelector<HTMLElement>(`app-touch-controls ${name}`)!;
        const { left, right, top, bottom } = control.getBoundingClientRect();
        control.focus();
        return document.activeElement === control || control.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
    }));
    expect(covered, `${where}: under the panel, and still in reach`).toEqual([]);
    await button.tap();
    await expect(sheet, `${where}: the same button puts it away`).toHaveCount(0);
}

/**
 * The log on a phone on its side (owner 2026-12-27): its lines under HP and
 * Belly, clear of the bar, and the row's button opens it between the stick and
 * the face buttons, over nothing a thumb needs, and puts it away.
 */
async function expectSidewaysLog(page: Page, where: string): Promise<void> {
    const button = page.locator('app-touch-controls .pill.log');
    const strip = page.locator('app-hud-dock .log-strip');
    const sheet = page.locator('app-hud-dock .chat-panel.over-picture');
    const over = (selector: string) =>
        page.evaluate(sel => {
            // A resting line can fade between the caller's look and this one: say so, and the poll looks again.
            const box = document.querySelector(sel)?.getBoundingClientRect();
            if (!box) return [`${sel} is not drawn`];
            return Array.from(document.querySelectorAll('.bottom-bar, app-dungeon-vitals, #dhud-side-panel, app-touch-controls :is(button, .stick-base)'))
                .filter(el => {
                    const r = el.getBoundingClientRect();
                    return r.width > 0 && Math.min(r.right, box.right) - Math.max(r.left, box.left) > 1 && Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) > 1;
                })
                .map(el => el.className || el.tagName);
        }, selector);
    await expect(strip, `${where}: the resting lines`).toBeVisible();
    await expect.poll(() => over('app-hud-dock .log-strip'), { message: `${where}: what the lines cover` }).toEqual([]);
    await button.tap();
    await expect(sheet, `${where}: the open log`).toBeVisible();
    await expect(sheet.locator('.talk-input'), `${where}: its field`).toBeVisible();
    await expect.poll(() => over('app-hud-dock .chat-panel.over-picture'), { message: `${where}: what the open log covers` }).toEqual([]);
    await button.tap();
    await expect(sheet, `${where}: put away`).toHaveCount(0);
}

/** A phone on its side, then upright, as many turns as a player makes. */
const LOG_ARROW_TURNS = [
    { width: 844, height: 390, sideways: true },
    { width: 390, height: 664, sideways: false },
    { width: 844, height: 390, sideways: true },
    { width: 390, height: 664, sideways: false },
    { width: 844, height: 390, sideways: true },
] as const;

/**
 * The floor log's corner arrow, by touch, on a phone turned each way (player
 * feedback 2026-12-04, an Ayn Thor and an iPhone 16e: "the corner arrow does
 * not collapse the log" in landscape). The log has no arrow on a phone now
 * (owner 2026-12-27): turned either way it is its newest lines on the picture,
 * and the touch row's button opens and closes it, every time, however often
 * the phone turns.
 */
async function expectLogArrowFoldsByTouch(page: Page): Promise<void> {
    await expect(page.locator('app-hud-dock .log-fold'), 'the log has no arrow').toHaveCount(0);
    for (const { width, height, sideways } of LOG_ARROW_TURNS) {
        const where = `${width}x${height}`;
        await page.setViewportSize({ width, height });
        if (sideways) {
            await expectSidewaysLog(page, where);
            continue;
        }
        await expectUprightFloor(page, where);
        await expectLogToggles(page, where);
    }
}

/**
 * The Colosseum's picker on a phone held upright (doc 64 polish, finding 1:
 * Confirm stood at x = 436 of 390, so a player paid and was stuck). The sheet
 * is under the canvas, its title and Confirm wholly on screen with nothing
 * scrolled, every control reachable by a finger where it is drawn, no target
 * under 44px and no text under 14px. Then the LAST offer, the one furthest
 * down, is tapped, with a move's card opened on the way, and Confirm takes it.
 */
async function expectPickerSheet(page: Page, where: string, offers: number): Promise<void> {
    const at = `portrait phone, ${where}`;
    const sheet = page.locator(BAND_SHEET.root).getByTestId('colosseum-army-picker');
    await expect(sheet, `${at}: the picker is the band sheet`).toBeVisible();
    const cards = sheet.locator('[data-testid^="army-picker-offer-"]');
    await expect(cards, at).toHaveCount(offers);
    const confirm = sheet.getByTestId('army-picker-confirm');
    const canvas = await page.locator('#game-container canvas').boundingBox();
    expect((await sheet.boundingBox())!.y, `${at}: the sheet is under the canvas`).toBeGreaterThanOrEqual(canvas!.y + canvas!.height);
    const pinned = ['.picker-title', '[data-testid="army-picker-status"]', '[data-testid="army-picker-confirm"]'];
    expect(await cutOffParts(page, at, pinned, BAND_SHEET.root), 'with nothing scrolled').toEqual([]);
    expect(await sheet.locator('.columns').evaluate(el => el.scrollWidth - el.clientWidth), `${at}: nothing runs off the side`).toBeLessThanOrEqual(0);

    // A move's card stands between the title and the foot, never on Confirm.
    const move = cards.last().locator('xpath=..').locator('button.move').first();
    await move.tap();
    const details = sheet.getByTestId('move-preview');
    await expect(details, `${at}: a tapped move says what it does`).toBeVisible();
    expect(await cutOffParts(page, `${at}, a move's card`, ['[data-testid="move-preview"]'], BAND_SHEET.root)).toEqual([]);
    expect(await phoneFloorFaultLines(page, at, BAND_SHEET), '44px targets, no text under 14px').toEqual([]);
    await sheet.locator('.picker-title').tap();
    await expect(details).toBeHidden();

    await cards.last().tap();
    await expect(cards.last()).toHaveAttribute('aria-pressed', 'true');
    // Confirm can be pressed now, so its tap is checked with the rest.
    expect(await unreachableControls(page, at, '[data-testid="colosseum-army-picker"]', BAND_SHEET.root)).toEqual([]);
    await confirm.tap();
    await expect(sheet, `${at}: Confirm takes the pick`).toHaveCount(0);
}

/**
 * One of the Colosseum's other panels as a sheet on a phone held upright (doc
 * 64 polish, finding 1: 8px text and 19 to 23px buttons in the strip). It
 * stands under the canvas, the deck's L / START / R row and the top bar, `pinned` is wholly
 * drawn with nothing scrolled, nothing runs off the side, every control is
 * where a finger reaches it, no target is under 44px and no text under 14px.
 */
async function expectColosseumSheet(page: Page, where: string, testId: string, pinned: readonly string[]): Promise<Locator> {
    const at = `portrait phone, ${where}`;
    // The sheet in front: the scoreboard's stays mounted, stepped aside, under the others.
    const front = { ...BAND_SHEET, root: `${BAND_SHEET.root}:has(.colosseum-sheet:not(.away))` };
    const root = page.locator(front.root);
    const sheet = root.getByTestId(testId);
    await expect(sheet, `${at}: a sheet`).toBeVisible({ timeout: 30_000 });
    const box = (await root.locator('.colosseum-sheet').boundingBox())!;
    const bar = await expectColosseumBar(page, at);
    expect(box.y, `${at}: under the top bar`).toBeGreaterThanOrEqual(bar.y + bar.height - 0.5);
    expect(await cutOffParts(page, at, pinned.map(id => `[data-testid="${id}"]`), front.root), 'with nothing scrolled').toEqual([]);
    expect(
        await root.evaluate(el => [...el.querySelectorAll('*')].filter(n => getComputedStyle(n).overflowX === 'auto' && n.scrollWidth > n.clientWidth + 1).map(n => n.className)),
        `${at}: nothing runs off the side`,
    ).toEqual([]);
    expect(await phoneFloorFaultLines(page, at, front), '44px targets, no text under 14px').toEqual([]);
    expect(await unreachableControls(page, at, '.colosseum-sheet', front.root)).toEqual([]);
    return sheet;
}

/** The Colosseum's top bar on a phone held upright: a row under START, off the picture, held to the same floors. Its box. */
async function expectColosseumBar(page: Page, at: string): Promise<{ y: number; height: number }> {
    const surface = { ...BAND_SHEET, root: `${BAND_SHEET.root}:has(.colosseum-bar)` };
    const box = (await page.locator('.colosseum-bar').boundingBox())!;
    const start = (await page.locator('.pill.start').boundingBox())!;
    expect(box.y, `${at}: the top bar is under the canvas and START`).toBeGreaterThanOrEqual(start.y + start.height);
    expect(await phoneFloorFaultLines(page, `${at}, the top bar`, surface), '44px targets, no text under 14px').toEqual([]);
    expect(await page.getByTestId('colosseum-hud').locator('button, .strip, .panel').count(), `${at}: nothing over the picture`).toBe(0);
    return box;
}

/** Where the story box is held clear of the touch deck: two phones upright, one sideways. */
const STORY_DECK_VIEWPORTS = [
    { width: 360, height: 640 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
] as const;

test.describe('portrait phone, 390x844', () => {
    const VIEWPORT = { width: 390, height: 844 };
    test.use({ viewport: VIEWPORT, isMobile: true, hasTouch: true });
    // These phones are driven by keys; the deck is what they measure.
    test.beforeEach(({ page }) => keepTouchDeckUp(page));

    test('the floor holds, the main menu panels do not overlap, a dialog stays on screen, and the move wheel works by touch', async ({
        page,
    }) => {
        // A cold boot, the title screen, a dialog, two roads walked there and
        // back, a dungeon floor, a story box and a party vote at three sizes,
        // the log arrow at five, and a cast: one page load, the folds the
        // header lists. 28s with the box to itself, 42s on two CPUs, and on
        // about half a CPU (a nightly runner's share) it ran out its 90s on
        // the log arrow's first turn, the story box and the roads having
        // taken about 4x their quiet time. The nightly has failed here since
        // 2026-11-29, the night after #1962 added the party vote; #2234 has
        // since added the log arrow.
        test.slow();
        await openApp(page);
        // The main menu is up from boot — no quiz, no CDN — and its options
        // render once i18n has loaded.
        await expect(page.locator('lib-game-menu')).toBeVisible({ timeout: 30_000 });
        await expect(page.getByRole('option', { name: /^play$/i })).toBeVisible({ timeout: 30_000 });

        // The title screen's lines on a phone held upright (owner 2026-10-22:
        // "by brotherbill and friends" too small to read): every one at or
        // above the readable floor, then Enter back to the main menu.
        await expectReadableTitleScreen(page, 'portrait phone');
        await expect(page.getByRole('option', { name: /^play$/i })).toBeVisible({ timeout: 30_000 });

        const layout = await settledLayout(page, VIEWPORT);
        expectModelHonoured(layout);
        // A phone is where the legibility floor, not the fit, decides.
        expect(parseCssPixels(layout.uiMagnification)).toBeCloseTo(
            uiMagnificationFloor(layout.canvas!.width),
            3,
        );

        // The main menu: two flex panels in a ~1000x461 design box. Zero
        // overlap, both wholly on screen (playtest 2026-09-21: the
        // description was painted over half the options).
        const panels = await page.evaluate(() => {
            const rect = (selector: string) => {
                const r = document.querySelector(selector)?.getBoundingClientRect();
                return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
            };
            return {
                // The scroll viewport is the painted menu bounds; its child
                // keeps the full list height even when later rows are clipped.
                menu: rect('.menu-region'),
                description: rect('.menu-overlay-description'),
                version: rect('[data-testid="build-version"]'),
            };
        });
        expect(panels.menu, 'options panel not rendered').not.toBeNull();
        expect(panels.description, 'description panel not rendered').not.toBeNull();
        expect(panels.version, 'build-version plate not rendered').not.toBeNull();
        const { menu, description, version } = panels as {
            [K in keyof typeof panels]: NonNullable<(typeof panels)[K]>;
        };
        type Box = typeof menu;
        const overlap = (a: Box, b: Box) => {
            const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            return x > 0 && y > 0 ? x * y : 0;
        };
        expect(
            overlap(menu, description),
            `menu ${JSON.stringify(menu)} overlaps description ${JSON.stringify(description)}`,
        ).toBe(0);
        // The build-version plate hangs in the column's bottom inset, under
        // the description — ui-scale.config.spec.ts holds the arithmetic,
        // this is the browser agreeing with it.
        for (const [name, panel] of [['menu', menu], ['description', description]] as const) {
            expect(
                overlap(version, panel),
                `build version ${JSON.stringify(version)} overlaps ${name} ${JSON.stringify(panel)}`,
            ).toBe(0);
        }
        expectOnScreen('the options panel', menu, VIEWPORT);
        expectOnScreen('the description panel', description, VIEWPORT);
        expectOnScreen('the build-version plate', version, VIEWPORT);

        // Scroll rows retain full touch targets. Arrow navigation must bring
        // every option entirely inside the painted viewport, including the
        // last one; an offscreen row must never paint over the description.
        const options = page.getByRole('option');
        const optionCount = await options.count();
        // Play, Player Wiki, Settings (owner 2026-11-28: the Account row went
        // into Settings), Report a bug (#6342: this build has api-time, the
        // community build has no row); Dev tools only behind the developer gate.
        expect(optionCount).toBe(4);
        await options.first().focus();
        for (let index = 0; index < optionCount; index++) {
            const option = options.nth(index);
            await expect(option).toBeFocused();
            await expect.poll(() => option.evaluate(el => {
                const bounds = el.closest('.menu-region')!.getBoundingClientRect();
                const r = el.getBoundingClientRect();
                const atCenter = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
                return {
                    tallEnough: r.height >= 24,
                    inside: r.top >= bounds.top - 1 && r.bottom <= bounds.bottom + 1,
                    hittable: atCenter !== null && el.contains(atCenter),
                };
            })).toEqual({ tallEnough: true, inside: true, hittable: true });
            if (index + 1 < optionCount) await page.keyboard.press('ArrowDown');
        }
        await page.keyboard.press('Home');
        await expect(options.first()).toBeFocused();

        // A fixed-width dialog x the pane zoom used to run 572px into a
        // 390px screen; on a phone's screen the frame now FILLS the safe
        // area instead (PmdDialogFrameComponent, "Filling a phone's screen",
        // #2094). With an iPhone's insets simulated (the notch over the top,
        // the home bar under the bottom), the wrapper pads by the safe area
        // alone, no 16px gutter (#3749 was the CDK's runtime popover reset
        // zeroing that padding for every dialog: it must still be the
        // insets), and the frame's edges ARE the insets, so nothing is under
        // the notch or the home bar and nothing of the game shows round it.
        const INSETS = { top: 47, right: 0, bottom: 34, left: 0 };
        await setSafeAreaInsets(page, INSETS);
        const frame = await openDialogRect(page, 'shop');
        expectOnScreen('the shop dialog', frame, VIEWPORT);
        await expect(page.locator('app-pmd-dialog-frame'), 'the frame fills a phone screen').toHaveClass(/\bpmd-frame-fill\b/);
        const gutter = await dialogGutter(page);
        const want = [INSETS.top, INSETS.right, INSETS.bottom, INSETS.left];
        gutter.padding.forEach((px, i) => expect(px, `wrapper padding [${i}] (top, right, bottom, left)`).toBeCloseTo(want[i], 1));
        gutter.frame.forEach((px, i) =>
            expect(Math.abs(px - want[i]), `frame edge [${i}] is the safe area's (${px} from the screen edge)`).toBeLessThanOrEqual(0.5),
        );
        await setSafeAreaInsets(page, { top: 0, right: 0, bottom: 0, left: 0 });

        // ─── the dungeon HUD, at the same size ───
        // mobile-dialogs' portrait HUD case, folded in. Before the floor, a
        // portrait strip rendered the status panel at 38x28, the minimap at
        // 56x33 and the party rail at 28x15 — and the right rail anchored to
        // a 1920-wide box off the phone's edge. Their sizes follow their
        // CONTENT, so there is no formula for a unit spec to hold; this is
        // the one place they are measured. It is the only half of this test
        // that needs the CDN (the floor's tileset), so a dead asset host
        // skips just this half, and says so.
        if (!(await assetsReachable(page))) {
            test.info().annotations.push({
                type: 'partial',
                description: 'asset CDN unreachable — the portrait dungeon HUD was not measured',
            });
            return;
        }
        await page.keyboard.press('Escape');
        await expect(page.locator('app-pmd-dialog-frame')).toBeHidden();
        await playFromMenu(page);
        await expectDockBelowStrip(page, 'portrait phone, the square');

        // ─── the square fills the screen above the deck ───
        // Polish pass 2026-11-22: the square was a 390x180 strip over an
        // empty band of deck. It is a portrait fill scene now (game-aspect.ts):
        // the canvas takes everything the deck's controls and the chat's icon
        // leave, and is taller than the phone is wide, so a tile draws at
        // least as large as on the same phone on its side. The icon stands
        // between the two, over the row (owner 2026-12-27).
        await expect
            .poll(
                () =>
                    page.evaluate(() => {
                        const canvas = document.querySelector('#game-container canvas')?.getBoundingClientRect();
                        const icon = document.querySelector('app-hud-dock button.chat-icon')?.getBoundingClientRect();
                        const row = document.querySelector('app-touch-controls .top-row button')?.getBoundingClientRect();
                        if (!canvas || !icon || !row) return 'not drawn';
                        if (icon.top < canvas.bottom || icon.bottom > row.top) return `icon ${icon.top}..${icon.bottom} between ${canvas.bottom} and ${row.top}`;
                        // The icon's band, the row's padding, and no more.
                        return row.top - canvas.bottom <= 52 + 20 + 1 ? 'fits' : `${row.top - canvas.bottom}px between the canvas and the row`;
                    }),
                { message: 'portrait phone, the square: the canvas, the chat icon, then the row' },
            )
            .toBe('fits');
        const townRow = await shoulderRowTop(page);
        const squareCanvas = await page.locator('#game-container canvas').boundingBox();
        expect(squareCanvas!.height, 'the square canvas, taller than the phone is wide').toBeGreaterThanOrEqual(VIEWPORT.width);
        await expect(page.locator('app-hud-dock button.chat-icon')).toBeVisible();

        // ─── the Bag in the band sheet (doc 85 §5) ───
        // Held upright, the town menu is a sheet in the band under the
        // canvas, and its Bag's rows grow with their art (doc 85 §4): each
        // row a finger's 44 CSS px, and no text in the sheet under its 14px,
        // the count, the TM's type badge and the Usable marker included.
        // Twelve stacks, more than the sheet's page holds, so the list pages
        // and its PgUp/PgDn cue has something to draw for the keyboard below.
        await page.evaluate(() =>
            (window as any).__pmdTestApi.arrange(async () => {
                const api = (window as any).__pmdTestApi;
                await api.addToBag('oran_berry', 3);
                await api.addToBag('reviver_seed', 1);
                await api.addToBag('tm_dig', 1);
                for (const id of [
                    'pecha_berry',
                    'chesto_berry',
                    'sitrus_berry',
                    'big_apple',
                    'max_elixir',
                    'escape_orb',
                    'blast_seed',
                    'sleep_seed',
                    'heal_seed',
                ]) {
                    await api.addToBag(id, 1);
                }
            }),
        );
        const bagMenu = await openHubMenu(page);
        await expect(bagMenu, 'the town menu is the band sheet').toHaveClass(/\bsheet\b/);
        // A finger opens it: the tap makes the input device touch, so the
        // sheet is measured as a touch player sees it. The key caps (Sort's
        // S, the list's PgUp/PgDn cue) draw only for a keyboard or a pad,
        // and the sheet's 14px is a phone's floor.
        await bagMenu.getByRole('button', { name: /^bag$/i }).tap();
        const bagRows = bagMenu.locator('ul.menu-scroll button.item-entry');
        await expect(bagRows.first(), 'the Bag lists the arranged stacks').toBeVisible();
        await expect(
            bagMenu.locator('lib-game-glyph').filter({ hasText: /\S/ }),
            'on touch the Bag draws no key caps',
        ).toHaveCount(0);
        // The list stands on the map above the deck (owner 2026-12-22: it held
        // one row a page): under the town clock, over the L / START / R row,
        // which a finger still reaches.
        await expect.poll(() => bagRows.count(), { message: 'portrait phone, the Bag: rows on a page' }).toBeGreaterThanOrEqual(5);
        expect(
            await page.evaluate(() => {
                const clock = document.querySelector('.hub-clock')!.getBoundingClientRect();
                const title = document.querySelector('.ground-menu.bag-sheet .menu-title')!.getBoundingClientRect();
                const covered = [...document.querySelectorAll('app-touch-controls .top-row button')].filter(button => {
                    const box = button.getBoundingClientRect();
                    return !button.contains(document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2));
                });
                return { onClock: title.top < clock.bottom, covered: covered.map(button => button.textContent!.trim()) };
            }),
            'the Bag is off the town clock and off the deck\'s top row',
        ).toEqual({ onClock: false, covered: [] });
        // Each drawn row's height, short ones named (0.5px of sub-pixel slack,
        // as the floors' own check allows).
        await expect
            .poll(
                () =>
                    bagRows.evaluateAll(
                        (rows, floor) =>
                            rows
                                .map(row => ({ name: row.getAttribute('aria-label'), h: row.getBoundingClientRect().height }))
                                .filter(row => row.h < floor - 0.5)
                                .map(row => `${row.name}: ${row.h.toFixed(1)}px`),
                        UI_TOUCH_TARGET_PX,
                    ),
                { message: `portrait phone, the Bag: every row at least ${UI_TOUCH_TARGET_PX} CSS px tall` },
            )
            .toEqual([]);
        expect(
            await phoneFloorFaultLines(page, 'portrait phone, the Bag', BAND_SHEET),
            'the Bag in the band sheet: 44px targets, no text under 14px',
        ).toEqual([]);
        // The same sheet driven by keys (a phone with a keyboard or a pad):
        // one press, and the key caps draw, Sort's and the list's cue on both
        // sides of the pager. They are text in the sheet, so they are held to
        // its 14px too.
        await page.keyboard.press('ArrowDown');
        const keyCaps = bagMenu.locator('lib-game-glyph').filter({ hasText: /\S/ });
        await expect(keyCaps, 'by keys the Bag draws Sort\'s key cap and the pager\'s PgUp and PgDn').toHaveCount(3);
        expect(
            await phoneFloorFaultLines(page, 'portrait phone, the Bag by keys', BAND_SHEET),
            'the Bag in the band sheet by keys: no key cap under 14px',
        ).toEqual([]);
        // Back to the main page, then Close: the sheet's own buttons, since
        // it covers the deck's B.
        await bagMenu.locator('.sheet-dismiss').tap();
        await expect(bagMenu.locator('ul.menu-scroll')).toHaveCount(0);
        await bagMenu.locator('.sheet-dismiss').tap();
        await page.waitForFunction(() => !(window as any).__pmdTestApi.hubMenu().open);

        // ─── the story box beside the touch deck ───
        // Hub UI audit 2026-11-06: the box sat on the stick, B and A (the
        // button that reads a line on) on a phone held upright, and on the
        // corners and START held sideways. It keeps to the band the deck
        // publishes now (touch-deck-band.ts, whose spec holds the arithmetic
        // on these same decks); this is the real box against the real deck.
        for (const size of STORY_DECK_VIEWPORTS) {
            await page.setViewportSize(size);
            await expectStoryBoxClearOfDeck(page, `${size.width}x${size.height}`);
            // R72: and a party choice, at the compact box's height cap.
            await expectPartyChoiceFits(page, `${size.width}x${size.height}`);
        }
        await page.setViewportSize(VIEWPORT);

        // ─── readable canvas text, on both sides of town ───
        // Owner 2026-10-22: the walk-up prompts were unreadable on a phone in
        // the Guild Grounds (zoom 3) and fine on the Landing (its width fit
        // takes it to 5). Every readable label — the prompt is one, hidden
        // or not — at or above the floor on each map, then back to the
        // square by each road's own exit (arrivals stand inside it).
        await expectReadableWorldText(page, 'portrait phone, the square');
        await enterNorth(page);
        await waitForPlayerControl(page, 30_000);
        await expectReadableWorldText(page, 'portrait phone, the Guild Grounds');
        await expectReadableAtZoom(page, 'portrait phone, the Guild Grounds', MOST_ZOOMED_OUT);
        await walkIntoExit(page, 'ArrowDown', 'HubWorldScene');
        await waitForPlayerControl(page, 30_000);
        await enterSouth(page);
        await waitForPlayerControl(page, 30_000);
        await expectReadableWorldText(page, 'portrait phone, the Landing');
        await expectReadableAtZoom(page, 'portrait phone, the Landing', MOST_ZOOMED_OUT);
        await walkIntoExit(page, 'ArrowUp', 'HubWorldScene');
        await waitForHub(page);

        // The dungeon is where the most zoomed-out camera lives (its wheel
        // and pinch floor), unlocked by holding Farsight Specs: a damage
        // number drawn out there still reads.
        await holdFarsightSpecs(page);
        await enterDungeon(page);
        await expectReadableAtZoom(page, 'portrait phone, a dungeon floor', MOST_ZOOMED_OUT, {
            read: readWithLeaderDamageNumber(page),
        });

        await fillQuickSlots(page);
        const hud = await page.evaluate((pieces: readonly string[]) =>
            pieces.map(sel => {
                const el = document.querySelector(sel);
                const r = el?.getBoundingClientRect();
                // A phone folds the side panel to its column of faces by
                // default (DungeonHudPrefs.partyCards), and the status panel
                // inside it with it.
                const compact = !!el?.closest('#dhud-side-panel.compact');
                return r
                    ? { sel, compact, left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height }
                    : { sel, missing: true as const };
            }),
            DUNGEON_HUD_PIECES,
        );
        for (const panel of hud) {
            expect('missing' in panel, `${panel.sel} not rendered`).toBe(false);
            const box = panel as Exclude<typeof panel, { missing: true }>;
            // The folded side panel is a face column: the 24 CSS px target
            // floor, not a readable text width.
            expect(box.w, `${box.sel} too narrow to read`).toBeGreaterThan(box.compact ? 24 : 60);
            expect(box.h, `${box.sel} too short to read`).toBeGreaterThan(18);
            // Left, top and right only: the old probe never held the bottom.
            // What the bottom must keep clear is the chat's corner, below.
            expectOnScreen(box.sel, { ...box, bottom: Math.min(box.bottom, VIEWPORT.height) }, VIEWPORT);
        }
        await expectUprightFloor(page, 'portrait phone, a dungeon floor', 19.5 * 9);
        expect(Math.abs((await shoulderRowTop(page)) - townRow), 'the row stands where the square has it').toBeLessThanOrEqual(1);
        await expectLogToggles(page, 'portrait phone, a dungeon floor');
        await offerTutorialSkip(page);
        await expectHudClearOfChat(page, 'portrait phone', [...DUNGEON_HUD_PIECES, SKIP_TOOL]);
        // Upright, one slim row: the moves, the items that scroll, Bag and Menu
        await expectPhoneQuickSlots(page, 'portrait phone', DUNGEON_HUD_PIECES);

        // R22 on the phone: a 2338-wide game in a 390-wide strip was a 6x
        // nearest-neighbour DOWNscale of every glyph. The backing store is the
        // strip's device box now, and whatever world text the floor draws
        // reaches it 1:1.
        const phoneGrid = await settledGrid(page, await page.evaluate(() => window.devicePixelRatio));
        expectCrisp(phoneGrid, 'portrait phone');

        // ─── the log's corner arrow, by touch, the phone turned both ways ───
        await expectLogArrowFoldsByTouch(page);
        // ─── the quick slots on its side (the arrow ends at 844x390) ───
        // Put away, then asked for: one slim row between the deck's corners
        // (doc 69 §7); then the smallest phone on its side, 640x360.
        await expectSlimRow(page, 'landscape phone, 844x390');
        await expectTouchButtonChoices(page, 'landscape phone, 844x390');
        // ─── writing there: the chat's row under the floating deck ───
        await expectComposerRowFree(page, [{ width: 844, height: 390 }, { width: 844, height: 300 }]);
        await page.setViewportSize({ width: 640, height: 360 });
        await expectSlimRow(page, 'landscape phone, 640x360');
        await page.setViewportSize(VIEWPORT);

        // ─── the move wheel, by touch, on the same floor ───
        // Last because it casts: the floor's turn moves on after it.
        await phoneMoveWheel(page);
    });

    test('the Colosseum is played in sheets under the canvas: a finger goes from Pay to the result of bout 1, then a recruit of eight, the Spoils, the stall and the Final\'s placement', async ({
        page,
    }) => {
        // A cold boot, a road, the arena, a bout with an item and an order in
        // it, and sixteen sheets measured: 32.6s here beside a lint run, and a
        // nightly runner has taken 4x this file's quiet times (the test above).
        test.slow();
        // The arena's picture is not what this measures, and 3D is slow on a runner.
        await page.addInitScript(key => localStorage.setItem(key, '2d'), COLOSSEUM_RENDERER_STORAGE_KEY);
        await openApp(page);
        test.skip(!(await assetsReachable(page, ['feature/district/north.png'])), 'asset CDN unreachable');
        await playFromMenu(page);
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.arrange(async () => {
                await api.markStoryBeat('act1.lugia');
                await api.markStoryBeat('square.dojo');
                await api.earnMoney(1000);
            });
            api.colosseumGate(true);
        });
        await enterNorth(page);
        await waitForPlayerControl(page, 30_000);
        // Not awaited: the handler resolves after the transition it starts.
        await page.evaluate(() => {
            void (window as any).__pmdTestApi.openDistrictStation('colosseum');
        });
        const panel = page.getByTestId('colosseum-panel');
        await expect(panel).toHaveAttribute('data-phase', 'start', { timeout: 30_000 });
        await expectColosseumSheet(page, 'the start', 'colosseum-panel', ['colosseum-start']);
        await page.getByTestId('colosseum-start').tap();

        const { starterOffers, recruitOffers } = BALANCE.colosseum;
        await expectPickerSheet(page, 'the starter', starterOffers);
        await expect(panel).toHaveAttribute('data-phase', 'place');

        // ── bout 1's panel, and a move's card over its text, never its foot ──
        // A seed in the pouch, so the bout opens on the item panel.
        expect(await page.evaluate(() => (window as any).__pmdTestApi.colosseumGrantItems('blast_seed', 2))).toBe(true);
        const next = await expectColosseumSheet(page, 'the next bout', 'colosseum-panel', ['colosseum-to-sand', 'colosseum-prize']);
        await next.getByTestId('colosseum-scout-red-0').tap();
        await next.locator('button.move').first().tap();
        await expect(next.getByTestId('move-preview')).toBeVisible();
        expect(await cutOffParts(page, 'the next bout, a move\'s card', ['[data-testid="move-preview"]'], BAND_SHEET.root)).toEqual([]);
        await next.getByTestId('colosseum-prize').tap();

        // ── the Kit, in front of it, with its own Close (the pad's B is under the sheet) ──
        await page.getByTestId('colosseum-kit-toggle').tap();
        await expectColosseumSheet(page, 'the Kit', 'colosseum-kit-panel', ['colosseum-kit-close']);
        await page.getByTestId('colosseum-kit-close').tap();
        await page.getByTestId('colosseum-to-sand').tap();

        // ── the placement: the arena over it, then the grid with the stick and A clear ──
        const menu = ['start', 'move', 'reset', 'item', 'back'].map(item => `colosseum-place-${item}`);
        const placement = await expectColosseumSheet(page, 'the placement', 'colosseum-placement', menu);
        await page.getByTestId('colosseum-place-move').tap();
        await expectColosseumSheet(page, 'the placement grid', 'colosseum-placement', ['colosseum-place-grid-back', 'colosseum-placement-status']);
        const status = page.getByTestId('colosseum-placement-status');
        const deckFoot = (await placement.boundingBox())!;
        for (const control of ['.stick-base', '.diamond']) {
            expect((await page.locator(control).boundingBox())!.y, `${control} is clear of the sheet`).toBeGreaterThanOrEqual(deckFoot.y + deckFoot.height);
        }
        await page.locator('.face-a').tap();
        await expect(status, 'A picks the fighter up').toContainText('Holding');
        await page.getByTestId('colosseum-place-grid-back').tap();
        await expect(status, 'Back puts it down, as B does').not.toContainText('Holding');
        await page.getByTestId('colosseum-place-grid-back').tap();
        await page.getByTestId('colosseum-place-item').tap();
        await page.getByTestId('colosseum-place-start').tap();

        // ── a seed at the bell, then control of the fighter ──
        await expectColosseumSheet(page, 'the pouch', 'colosseum-items', ['colosseum-items-stack-0', 'colosseum-items-cancel']);
        await page.getByTestId('colosseum-items-stack-0').tap();
        await expectColosseumSheet(page, 'the seed\'s target', 'colosseum-items', ['colosseum-items-target-0', 'colosseum-items-back', 'colosseum-items-cancel']);
        await page.getByTestId('colosseum-control-toggle').tap();
        await page.getByTestId('colosseum-items-cancel').tap();
        await expectColosseumSheet(page, 'taking control', 'colosseum-hop', ['colosseum-hop-fighter-0', 'colosseum-hop-back']);
        await page.getByTestId('colosseum-hop-fighter-0').tap();
        await expect(page.getByTestId('colosseum-hop')).toHaveAttribute('data-phase', 'order');
        const order = await expectColosseumSheet(page, 'the order', 'colosseum-hop', ['colosseum-hop-move-0', 'colosseum-hop-wait', 'colosseum-hop-release']);
        // A move's card stands over the picture, so the targets stay clear,
        // and only once a finger asks: the turn opens on a clear arena.
        await expect(page.locator(BAND_SHEET.root).getByTestId('move-preview')).toBeHidden();
        await order.locator('button.move:not([aria-disabled="true"])').first().tap();
        const card = page.locator(BAND_SHEET.root).getByTestId('move-preview');
        await expect(card).toBeVisible();
        // Over the bar as well, so Pause under it still takes a finger (below).
        const [cardBox, barBox] = [(await card.boundingBox())!, (await page.locator('.colosseum-bar').boundingBox())!];
        expect(cardBox.y).toBeGreaterThanOrEqual(0);
        expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(barBox.y);

        // ── the scoreboard with the pause card under it, off the stick and A ──
        await page.getByTestId('colosseum-pause-toggle').tap();
        await page.getByTestId('colosseum-hop-release').tap();
        const board = ['colosseum-turn', 'colosseum-speed-1', 'colosseum-speed-2', 'colosseum-speed-3', 'colosseum-paused', 'colosseum-resume'];
        await expectColosseumSheet(page, 'the paused scoreboard', 'colosseum-scoreboard', board);
        const boardBox = (await page.locator('.bout.colosseum-sheet').boundingBox())!;
        for (const control of ['.stick-base', '.diamond']) {
            expect((await page.locator(control).boundingBox())!.y, `${control} is clear of the scoreboard`).toBeGreaterThanOrEqual(boardBox.y + boardBox.height);
        }
        // The smallest phone, where it takes the band: the same floors, nothing cut off.
        await page.setViewportSize({ width: 360, height: 640 });
        await expect.poll(async () => (await page.locator('#game-container canvas').boundingBox())!.height, { message: 'the strip is refitted, 16:9 at this size' }).toBeCloseTo((360 * 9) / 16, 0);
        await expectColosseumSheet(page, 'the paused scoreboard at 360x640', 'colosseum-scoreboard', board);
        await page.setViewportSize(VIEWPORT);

        // ── the bout plays out, and its result ──
        await page.getByTestId('colosseum-speed-3').tap();
        await page.getByTestId('colosseum-resume').tap();
        await expectColosseumSheet(page, 'the result', 'colosseum-result', ['colosseum-result-line', 'colosseum-continue']);
        await page.getByTestId('colosseum-continue').tap();
        const picker = page.getByTestId('colosseum-army-picker');
        await picker.getByTestId('army-picker-offer-o0').tap();
        await picker.getByTestId('army-picker-confirm').tap();
        await expect(picker).toHaveCount(0);

        // ── the Spoils and Kecleon's stall, on the way to bout 5 (won unplayed) ──
        const stage = (bout?: number) => page.evaluate(b => (window as any).__pmdTestApi.colosseumStageLastRecruit(b), bout);
        expect(await stage(4)).toBe(true);
        await picker.getByTestId('army-picker-offer-o0').tap();
        await picker.getByTestId('army-picker-confirm').tap();
        await expect(panel).toHaveAttribute('data-phase', 'spoils');
        await expectColosseumSheet(page, 'the Spoils', 'colosseum-panel', ['colosseum-spoils-0', 'colosseum-spoils-pass']);
        await page.getByTestId('colosseum-spoils-0').tap();
        await expect(panel).toHaveAttribute('data-phase', 'stall');
        await expectColosseumSheet(page, 'the stall', 'colosseum-panel', ['colosseum-stall-0', 'colosseum-stall-done']);
        await page.getByTestId('colosseum-stall-done').tap();
        await expect(panel).toHaveAttribute('data-phase', 'place');

        // Every bout to the Final won unplayed: three offers and the five
        // foes just beaten, the opponent's six and the army's five under them.
        expect(await stage()).toBe(true);
        await expectPickerSheet(page, 'the recruit before the Final', recruitOffers + 5);
        await expect
            .poll(() => page.evaluate(() => (window as any).__pmdTestApi.colosseumState().run.army.length))
            .toBe(BALANCE.colosseum.bouts);

        // ── the Final's panel at six a side, and its placement with the bet ──
        await page.getByTestId('colosseum-spoils-pass').tap();
        await expect(panel).toHaveAttribute('data-phase', 'place');
        await expectColosseumSheet(page, 'the Final', 'colosseum-panel', ['colosseum-to-sand', 'colosseum-cashout', 'colosseum-scout-red-0']);
        await page.getByTestId('colosseum-to-sand').tap();
        await expectColosseumSheet(page, 'the Final\'s placement', 'colosseum-placement', [...menu, 'colosseum-place-bet']);
    });
});

test.describe('small phone, 360x640, every station', () => {
    const VIEWPORT = { width: 360, height: 640 };
    /** The same phone on its side: where the Trade Post's shelf is shortest. */
    const SIDEWAYS = { width: 844, height: 390 } as const;
    test.use({ viewport: VIEWPORT, isMobile: true, hasTouch: true });
    // These phones are driven by keys; the deck is what they measure.
    test.beforeEach(({ page }) => keepTouchDeckUp(page));

    test('every hub station and Settings give a finger 44px targets and draw no text under 12px; held sideways the Trade Post and a closed Wares stall keep every control reachable', async ({ page }) => {
        await openApp(page);
        await expect(page.getByRole('option', { name: /^play$/i })).toBeVisible({ timeout: 30_000 });
        expect(
            await page.evaluate(() => matchMedia('(pointer: coarse)').matches),
            'the context is a touch screen',
        ).toBe(true);
        // A leader for the register's LEAD tag and its level, the smallest
        // text the audit found (7.6px).
        await page.evaluate(
            ([nature, species]) => (window as any).__pmdTestApi.completeQuiz(nature, species),
            [DEFAULT_STARTER.nature, DEFAULT_STARTER.species] as const,
        );

        // Something for Croagunk to swap: a 1★ pair (two named swaps) and a
        // Partner whose family has any-five items (Charmander's has none).
        await page.evaluate(() =>
            (window as any).__pmdTestApi.arrange(async () => {
                const api = (window as any).__pmdTestApi;
                await api.recruitPartner('Wurmple');
                await api.addToBag('red_silk', 1);
                await api.addToBag('fire_dust', 1);
            }),
        );

        const frame = page.locator('.pmd-dialog-pane app-pmd-dialog-frame');
        // Sudowoodo's shelves are api-time's day stock (#4598): answered, so
        // the floors are measured on his tiles rather than a closed stall.
        await routeWaresStock(page);

        // ─── held sideways, 844x390 ───
        // Polish pass 2026-11-22: there the Market's shelf is ~100px tall
        // under the toolbar and the search, and the empty state, centered,
        // drew Pelipper over the search field while its line and both
        // buttons were clipped away. On a short screen it is one row now.
        const reach: string[] = [];
        await page.setViewportSize(SIDEWAYS);
        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('post'));
        await expect(frame, 'post').toBeVisible({ timeout: 15_000 });
        const empty = frame.locator('.market-empty');
        await expect(empty).toBeVisible({ timeout: 15_000 });
        await expect(empty, 'the compact row').toHaveAttribute('data-layout', 'inline');
        await expect(empty.locator('.lib-empty-state__actions button')).toHaveCount(2);
        reach.push(
            ...(await overlapFaults(
                page,
                'post, the empty Market',
                ['.market-empty .lib-empty-state__heading', '.market-empty .lib-empty-state__actions button'],
                ['.search input', '.search .hint', '.search-label', '[role="toolbar"]'],
            )),
            ...(await unreachableControls(page, 'post, the empty Market')),
        );
        // The other four counters, the guest's way: Your stall, the Vault
        // and Parcels are the sign-in state, Kecleon Imports is browsable.
        const counters = [
            ['stall', '.guest button.sign-in'],
            ['vault', '.guest button.sign-in'],
            ['imports', 'app-trade-post-imports-counter [role="grid"]'],
            ['parcels', '.guest button.sign-in'],
        ] as const;
        const postTabs = frame.getByRole('tab');
        for (const [key, ready] of counters) {
            // POST_TABS' order: market, stall, vault, imports, parcels.
            const index = ['market', 'stall', 'vault', 'imports', 'parcels'].indexOf(key);
            await postTabs.nth(index).click();
            await expect(postTabs.nth(index)).toHaveAttribute('aria-selected', 'true');
            await expect(frame.locator(ready).first(), `post, ${key}`).toBeVisible({ timeout: 15_000 });
            reach.push(...(await unreachableControls(page, `post, ${key}`)));
        }
        await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
        await expect(frame, 'post closed').toHaveCount(0);

        // Sudowoodo's closed stall: the same fault under his tab strip.
        const reopenWares = await closeWaresStock(page);
        try {
            await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('wareshop'));
            const closedPanel = frame.locator('.closed-state');
            await expect(closedPanel.locator('.closed-retry')).toBeVisible({ timeout: 15_000 });
            reach.push(
                ...(await overlapFaults(
                    page,
                    'wareshop, closed',
                    ['.closed-state .closed-message', '.closed-state .closed-retry'],
                    ['app-pmd-tab-strip', '.money', 'h2.title'],
                )),
                ...(await unreachableControls(page, 'wareshop, closed')),
            );
        } finally {
            await reopenWares();
        }
        // Asked again with the stock answered: open, and cached that way for
        // the sweep's own visit.
        await frame.locator('.closed-state .closed-retry').click();
        await expect(frame.locator('.closed-state')).toHaveCount(0, { timeout: 15_000 });
        await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
        await expect(frame, 'wareshop closed').toHaveCount(0);
        expect(reach, 'held sideways (844x390), every control reachable and nothing on the search field or the tabs').toEqual([]);
        await page.setViewportSize(VIEWPORT);

        const stations: string[] = await page.evaluate(() => (window as any).__pmdTestApi.hubStationKeys());
        expect(stations.length, 'the station table').toBeGreaterThanOrEqual(16);
        const faults: string[] = [];
        for (const station of stations) {
            await page.evaluate(s => (window as any).__pmdTestApi.openHubStation(s), station);
            await expect(frame, station).toBeVisible({ timeout: 15_000 });
            // Its rows are read from the save after it opens.
            const swapRows = frame.locator('.swap-row');
            if (station === 'swapshop') await expect(swapRows.first(), 'the named swaps').toBeVisible({ timeout: 15_000 });
            faults.push(...(await phoneFloorFaultLines(page, station)));
            if (station === 'swapshop') {
                await frame.getByRole('tab').nth(1).click();
                await expect(swapRows.first(), 'the any-five swaps').toBeVisible();
                await expect(frame.locator('.pay-line .step'), 'a - and a + for each item held').toHaveCount(4);
                faults.push(...(await phoneFloorFaultLines(page, 'swapshop, any five')));
            }
            await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
            await expect(frame, `${station} closed`).toHaveCount(0);
        }
        // Settings is the main menu's own: its hints, sliders and toggles.
        await page.getByRole('option', { name: /^settings$/i }).click();
        await expect(frame, 'settings').toBeVisible({ timeout: 15_000 });
        // It opens on the account (owner 2026-11-28): the player card, then
        // the one account button. Since the tabs (#2428) the strip comes
        // before the panel, so the dialog's first-tabbable focus is the
        // selected tab, Account; the account button is the panel's first
        // control.
        const settingsTabs = frame.getByRole('tab');
        await expect(page.getByTestId('settings-player-card')).toBeVisible();
        await expect(page.getByTestId('settings-player-name')).not.toBeEmpty();
        await expect(settingsTabs.filter({ hasText: /^\s*Account\s*$/ })).toBeFocused();
        // A tab draws only its own panel, so each tab is measured on its own.
        const tabCount = await settingsTabs.count();
        expect(tabCount, 'the Settings tabs').toBeGreaterThanOrEqual(6);
        for (let index = 0; index < tabCount; index++) {
            const tab = settingsTabs.nth(index);
            const name = (await tab.textContent())?.trim() ?? `tab ${index}`;
            await tab.click();
            await expect(tab, `settings, ${name}`).toHaveAttribute('aria-selected', 'true');
            faults.push(...(await phoneFloorFaultLines(page, `settings, ${name}`)));
        }
        // The issue report, opened over Settings from Help: its message box
        // zoomed an iPhone's page in when tapped (Discord #bugs, 2026-12-10),
        // and the floors' field check is what holds it at 16px.
        await settingsTabs.filter({ hasText: /^\s*Help\s*$/ }).click();
        await frame.locator('button.issue-report').click();
        await expect(page.locator('.pmd-dialog-pane textarea#issue-report-message')).toBeVisible({ timeout: 15_000 });
        faults.push(...(await phoneFloorFaultLines(page, 'issue report')));

        expect(faults, 'under the phone floors (styles.scss "Phone floors")').toEqual([]);
    });
});
