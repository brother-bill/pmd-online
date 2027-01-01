import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { BALANCE } from '../../src/app/shared/config/balance.config';
import { UI_SCALE_PREF_DEFAULT, UI_SCALE_PREF_MAX } from '../../src/app/shared/config/ui-scale.config';
import { DEFAULT_STARTER, openApp } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { routeWaresStock } from '../helpers/wares-stock';
import { IPHONE_13_PRO_INSETS, setSafeAreaInsets, type SafeAreaInsets } from '../helpers/safe-area';

/**
 * Every audited dialog fills a phone's screen, and every control in it can be
 * reached there (owner on an iPhone 13 Pro, 2026-12-01: "sudowoodo wares has
 * this same issue with not enough space in landscape. same for the kecleon
 * shop, and many other places").
 *
 * On a screen `UI_DIALOG_FILL_QUERY` matches, `PmdDialogFrameComponent` is in
 * fill mode: the whole safe area, the title, the X and the footer fixed, and
 * the header's extras and the body scrolling as one column between them. The
 * rule's pieces are unit-tested (`pmd-dialog-frame-fill.spec.ts`: the class,
 * the column as the one scroll region, the story box keeping its own box);
 * what only a browser can say is whether the layout really does that, on a
 * real touch screen, under a notch. So at each shape, a phone held sideways
 * (844x390), the same phone with a browser's toolbars up (844x300) and held
 * upright (390x844), each under the iPhone 13 Pro's insets for that way up,
 * and for each dialog:
 *
 *  1. the frame is in fill mode and its box IS the safe area (inside it, and
 *     filling it), so nothing is under the notch or the home bar, and
 *     nothing of the game (the touch stick, the chat) shows round it; the
 *     title and the footer are its full width, and the footer is at its foot
 *     (upright always; on its side it scrolls with the content), and both
 *     bands' color goes on to the screen's own edges, over the notch and the
 *     home bar;
 *  2. its LAST control, in DOM order, can be brought into view by a real
 *     touch drag on the column (CDP touch points, not a scrollTop write) and a real tap lands on it, the finger held
 *     over two drawn frames as a finger is (`fingerTap`), so a control that moves on the touch itself misses. The tap's
 *     click is caught at the window before anything acts on it, so a Buy or
 *     a Leave does nothing to the next case;
 *  3. after that scroll the X is still on screen, inside the safe area, and
 *     what a tap at its center hits, and upright so is the title. On its side
 *     the title goes by with the rest (owner 2027-01-01);
 *  4. a real Tab moves focus to a control in the dialog that shows the
 *     game's focus ring and is not under the pinned title or footer.
 *
 * One more test on the same page, at the upright shape: a SIDEWAYS swipe on
 * a paged grid (Kecleon's mega counter, which always has a second page)
 * turns exactly one page, a short
 * one turns none, the swipe's lift presses no ware, and a tap on a ware
 * still presses it (doc 29 §3.4, `DragPage` on `PmdIconGridDirective` and
 * `PmdCursorListDirective`). The lists take only the sideways move
 * (`touch-action: pan-y`), so the reach-the-last-control drags above, which
 * start in the middle of the column and often on a list, are the guard that
 * the vertical scroll was kept.
 *
 * And one for how many to sell at the Kecleon counter (owner 2026-12-31): at
 * the usual and the largest UI size, upright and sideways, a tap on an item
 * brings its name, the number and both buttons on screen together, with
 * nothing cut or covered, the buttons beside each other (and beside the number
 * upright at the usual size), and a finger held on the plus moves the number and
 * sells nothing.
 *
 * The story box is the one dialog that keeps its own box there
 * (`phoneLayout="keep"`: it sits at the bottom of the scene it narrates):
 * it is held to the safe area and to the focus check only.
 *
 * COLD BOOT, in a context of its own (`browser.newContext`, in `beforeAll`):
 * `isMobile` and `hasTouch` are CONTEXT options, and the touch media queries
 * they switch on (the 44px finger floor, the slim bar) are the layout under
 * test, so the shared desktop page cannot become one (and CDP's touch
 * emulation cannot be undone on it, see `ui-scale-probe`'s 360x640 test).
 * The three shapes are live resizes of that one page, one test each, so no
 * one test runs past the 90s budget. No CDN is needed: the dialogs open from
 * the main menu through `openHubStation` and, for the four no station opens
 * (Set Out, the run results, the café's chef's table, the handbook),
 * `openAuditDialog`. Sudowoodo's stock is stubbed as today's
 * (`routeWaresStock`). The handbook opens unscaled (no `.pmd-dialog-pane`),
 * so the topmost dialog is found by its CDK pane, not by that class.
 */

test.describe.configure({ mode: 'serial' });

/** The audited dialogs `openHubStation` opens (the owner's two first; the last two are short, with a footer). */
const STATIONS = ['wareshop', 'shop', 'storage', 'bank', 'post', 'log', 'team', 'board', 'party', 'rps', 'casino'] as const;

/**
 * The audited dialogs no station opens, put up by `openAuditDialog`
 * (`shell/test-api/audit-dialogs.ts`) with the data and options their owners
 * use: Set Out Exploring (the gate), the dungeon's run results, the café's
 * chef's table and the handbook (the wiki reader).
 */
const ARRANGED = ['setout', 'results', 'cafe', 'wiki'] as const;

const SHAPES = [
    { name: 'sideways 844x390', viewport: { width: 844, height: 390 }, insets: IPHONE_13_PRO_INSETS.landscape },
    { name: 'sideways with toolbars 844x300', viewport: { width: 844, height: 300 }, insets: IPHONE_13_PRO_INSETS.landscape },
    { name: 'upright 390x844', viewport: { width: 390, height: 844 }, insets: IPHONE_13_PRO_INSETS.portrait },
] as const;

/** How far a finger moves before Chromium starts a scroll, and a little over. */
const TOUCH_SLOP_PX = 20;
/**
 * How long a swipe's finger rests at the end of its travel before it lifts.
 * Chromium's velocity tracker counts a finger that has not moved for 40ms
 * before its lift as stopped (`kAssumePointerMoveStoppedTime`), so this lift
 * throws no fling (`touchSwipe` has why that matters).
 */
const SWIPE_REST_MS = 100;

// NOTE: page.evaluate callbacks serialize into the browser — everything they
// use is defined inside them, never in Node scope.

/** The topmost pane's frame, its box against the safe area, and its title and X. */
const FRAME_FAULTS = ({ insets, where, filled }: { insets: SafeAreaInsets; where: string; filled: boolean }): string[] => {
    const SLACK = 1;
    const pane = [...document.querySelectorAll<HTMLElement>('.cdk-overlay-pane:has(> cdk-dialog-container)')].pop();
    const frame = pane?.querySelector<HTMLElement>('app-pmd-dialog-frame');
    if (!frame) return [`${where}: no dialog frame`];
    const faults: string[] = [];
    const box = (r: DOMRect) => `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    // Only a round corner is kept clear on the side the notch is not on (styles.scss, `data-notch`).
    const notch = document.documentElement.dataset['notch'];
    const left = notch === 'right' ? Math.min(insets.left, 14) : insets.left;
    const right = notch === 'left' ? Math.min(insets.right, 14) : insets.right;
    const safe = { left, top: insets.top, right: innerWidth - right, bottom: innerHeight - insets.bottom };
    const inside = (r: DOMRect) =>
        r.left >= safe.left - SLACK && r.top >= safe.top - SLACK && r.right <= safe.right + SLACK && r.bottom <= safe.bottom + SLACK;
    const r = frame.getBoundingClientRect();
    if (frame.classList.contains('pmd-frame-fill') !== filled) {
        faults.push(`${where}: the frame is ${filled ? 'not ' : ''}in fill mode`);
    }
    if (!inside(r)) faults.push(`${where}: the frame at ${box(r)} leaves the safe area ${JSON.stringify(safe)}`);
    if (!filled) return faults;
    const fills =
        Math.abs(r.left - safe.left) <= SLACK &&
        Math.abs(r.top - safe.top) <= SLACK &&
        Math.abs(r.right - safe.right) <= SLACK &&
        Math.abs(r.bottom - safe.bottom) <= SLACK;
    if (!fills) faults.push(`${where}: the frame at ${box(r)} does not fill the safe area ${JSON.stringify(safe)}`);
    // The title: what the frame pins, the row that holds the heading.
    const title = [...frame.querySelectorAll<HTMLElement>('.frame-head *')].find(
        el => getComputedStyle(el).position === 'sticky' && !!el.querySelector('h1, h2, h3') !== el.matches('h1, h2, h3'),
    );
    const close = frame.querySelector<HTMLElement>('[data-pmd-frame-close]');
    // A short screen: one column, only the X stays.
    const low = innerHeight <= 500;
    const scrolled = (frame.querySelector<HTMLElement>(':scope > .frame-column-shell > .frame-column')?.scrollTop ?? 0) > 0;
    for (const [name, el] of [['the title', title], ['the X', close]] as const) {
        if (!el) {
            faults.push(`${where}: no ${name.slice(4)}`);
            continue;
        }
        const t = el.getBoundingClientRect();
        if (el === title && low && scrolled) continue;
        if (t.width < 1 || t.height < 1 || !inside(t)) faults.push(`${where}: ${name} at ${box(t)} is not on screen in the safe area`);
    }
    if (title) {
        const t = title.getBoundingClientRect();
        if (Math.abs(t.left - r.left) > SLACK || Math.abs(t.right - r.right) > SLACK) {
            faults.push(`${where}: the title at ${box(t)} is not the full width of ${box(r)}`);
        }
    }
    const foot = frame.querySelector<HTMLElement>(':scope > .frame-column-shell > .frame-column > .frame-foot');
    const f = foot?.getBoundingClientRect();
    if (f && f.height > 1) {
        if (Math.abs(f.left - r.left) > SLACK || Math.abs(f.right - r.right) > SLACK) {
            faults.push(`${where}: the footer at ${box(f)} is not the full width of ${box(r)}`);
        }
        const pinned = frame.classList.contains('pin-foot');
        if (pinned && low) faults.push(`${where}: the footer is fixed on a short screen`);
        if (!pinned && innerHeight > innerWidth) faults.push(`${where}: the footer is not fixed on an upright screen`);
        // Short content or pinned, it ends at the foot; only a scrolled one is further down.
        if (pinned ? Math.abs(f.bottom - r.bottom) > SLACK : f.bottom < r.bottom - SLACK) {
            faults.push(`${where}: the footer at ${box(f)} is not at the foot of ${box(r)}`);
        }
    }
    // The bands past the safe area: the title's to the top and both sides, the footer's to the foot and both sides.
    const zoom = (frame as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    const band = (pseudo: '::before' | '::after') => {
        const style = getComputedStyle(frame, pseudo);
        const px = (value: string) => parseFloat(value) * zoom;
        return { left: r.left + px(style.left), right: r.right - px(style.right), top: r.top + px(style.top), bottom: r.bottom - px(style.bottom), height: px(style.height), color: style.backgroundColor };
    };
    const above = band('::before');
    if (above.left > 0 || above.right < innerWidth || above.top > 0) faults.push(`${where}: the title's band stops short of the screen's edge`);
    if (f && f.height > 1 && f.top < r.bottom - SLACK) {
        const under = band('::after');
        if (!(under.left <= 0 && under.right >= innerWidth && under.bottom >= innerHeight)) faults.push(`${where}: the footer's band stops short of the screen's edge`);
        if (Math.abs(under.bottom - under.height - f.top) > SLACK) faults.push(`${where}: the footer's band starts at ${Math.round(under.bottom - under.height)}, the footer at ${Math.round(f.top)}`);
        if (under.color !== getComputedStyle(foot!).backgroundColor) faults.push(`${where}: the footer's band is ${under.color}, the footer ${getComputedStyle(foot!).backgroundColor}`);
    }
    if (close) {
        const c = close.getBoundingClientRect();
        const hit = document.elementFromPoint((c.left + c.right) / 2, (c.top + c.bottom) / 2);
        if (!hit || !close.contains(hit)) faults.push(`${where}: a tap on the X lands on ${hit?.tagName.toLowerCase() ?? 'nothing'}`);
    }
    return faults;
};

/**
 * Mark the topmost dialog's last enabled control (DOM order, rendered, the X
 * and the bar aside) with `data-fill-last`; its name, or null for none.
 */
const MARK_LAST = (): string | null => {
    const pane = [...document.querySelectorAll<HTMLElement>('.cdk-overlay-pane:has(> cdk-dialog-container)')].pop();
    const frame = pane?.querySelector<HTMLElement>('app-pmd-dialog-frame');
    if (!frame) return null;
    for (const old of document.querySelectorAll('[data-fill-last]')) old.removeAttribute('data-fill-last');
    const rendered = (el: Element) => {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return false;
        for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
            if (style.clip === 'rect(0px, 0px, 0px, 0px)') return false;
        }
        return !el.closest('[inert]');
    };
    const controls = [
        ...frame.querySelectorAll<HTMLElement>(
            'button, input, select, textarea, a[href], [role="button"], [role="tab"], [tabindex="0"]',
        ),
    ].filter(
        el =>
            !el.matches(':disabled, [aria-disabled="true"], [data-pmd-frame-close], [role="scrollbar"]') && rendered(el),
    );
    const last = controls.pop();
    if (!last) return null;
    last.setAttribute('data-fill-last', '');
    return (last.getAttribute('aria-label') ?? last.textContent ?? last.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
};

/**
 * Where the marked control is against what the player can see: 'in view'
 * (wholly on screen, between the pinned title and the pinned footer or in
 * that footer, and what a tap at its center hits), or how far the column has to move it (CSS px, positive: down).
 */
const LAST_PLACE = (): { inView: boolean; move: number; column: { x: number; y: number; h: number } | null } => {
    const el = document.querySelector<HTMLElement>('[data-fill-last]');
    const frame = el?.closest<HTMLElement>('app-pmd-dialog-frame');
    const column = frame?.querySelector<HTMLElement>(':scope > .frame-column-shell > .frame-column');
    if (!el || !column) return { inView: false, move: 0, column: null };
    const c = column.getBoundingClientRect();
    const title = [...frame!.querySelectorAll<HTMLElement>('.frame-head *')].find(
        node => getComputedStyle(node).position === 'sticky',
    );
    const fixed = title && innerHeight > 500 ? title.getBoundingClientRect().bottom : c.top;
    const top = Math.max(c.top, fixed, 0);
    const foot = frame!.querySelector<HTMLElement>(':scope.pin-foot > .frame-column-shell > .frame-column > .frame-foot');
    const covered = foot && !foot.contains(el) && foot.offsetHeight > 0 ? foot.getBoundingClientRect().top : Infinity;
    const bottom = Math.min(c.bottom, innerHeight, covered);
    const r = el.getBoundingClientRect();
    const where = { x: (c.left + c.right) / 2, y: (top + bottom) / 2, h: bottom - top };
    if (r.top < top - 1) return { inView: false, move: r.top - top, column: where };
    if (r.bottom > bottom + 1) return { inView: false, move: Math.min(r.bottom - bottom, r.top - top), column: where };
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return { inView: !!hit && (hit === el || el.contains(hit)), move: 0, column: where };
};

/**
 * A reader (the handbook) is a scroll region of its own inside the column,
 * a whole manual long: its last link was ~136,000px down on 2026-12-01, a
 * few hundred drags. Put that region a screen and a half short of its end
 * (a scrollTop write), so the finger still does the last of the way, and
 * the drag still has to pass through the reader to the column. The px left
 * to the marked control, or null when it is in no inner region.
 */
const NEAR_READER_END = (): number | null => {
    const el = document.querySelector<HTMLElement>('[data-fill-last]');
    const column = el?.closest('app-pmd-dialog-frame')?.querySelector(':scope > .frame-column-shell > .frame-column');
    const region = el?.parentElement?.closest<HTMLElement>('[data-pmd-scroll-region]');
    if (!el || !region || region === column) return null;
    const below = el.getBoundingClientRect().bottom - region.getBoundingClientRect().bottom;
    region.scrollTop += Math.max(0, below - region.clientHeight * 1.5);
    return el.getBoundingClientRect().bottom - region.getBoundingClientRect().bottom;
};

/**
 * Drag the column by `move` CSS px (positive: the content moves up) with a
 * finger: CDP touch points, the events a touch screen sends (CDP's
 * synthesized scroll gesture never reached the page in headless shell). The
 * finger stops before it lifts, so it does not fling far past the target.
 *
 * It can still fling a little: CDP sends those last moves milliseconds apart,
 * so Chromium's velocity tracker sees no pause, and the fling sometimes
 * starts a frame or two after the lift. A tap that lands while the column
 * coasts only stops it, as on any phone, and clicks nothing: that was the
 * Wares' Buy miss upright (2026-12-01: the scroll ran past the old two-frame
 * rest check, and pointerdown and mouseup fired on Buy before its scrollend,
 * with no click). So the drag ends on its own scroll sequence's end: the
 * `scrollend` after the last `scroll` it caused, which Chromium fires only
 * once any fling has run out.
 */
async function touchScroll(page: Page, from: { x: number; y: number; h: number }, move: number): Promise<void> {
    await page.evaluate(() => {
        const w = window as unknown as { __fillGesture?: { scrolled: boolean; ended: boolean } };
        const gesture = { scrolled: false, ended: false };
        w.__fillGesture = gesture;
        const controller = new AbortController();
        document.addEventListener(
            'scroll',
            () => {
                if (w.__fillGesture !== gesture) return controller.abort();
                gesture.scrolled = true;
                gesture.ended = false;
            },
            { capture: true, signal: controller.signal },
        );
        document.addEventListener(
            'scrollend',
            () => {
                if (w.__fillGesture !== gesture) return controller.abort();
                gesture.ended = true;
            },
            { capture: true, signal: controller.signal },
        );
    });
    const cdp = await page.context().newCDPSession(page);
    try {
        // A touch screen only starts a scroll once the finger has moved past
        // its slop (~15 CSS px in Chromium) and the scroll follows from
        // there, so a short correction would move nothing: the finger goes
        // the slop further than the content should.
        const travel = Math.sign(move) * Math.min(Math.abs(move) + TOUCH_SLOP_PX, from.h * 0.8);
        const x = Math.round(from.x);
        const start = from.y + travel / 2;
        const steps = 12;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: Math.round(start) }] });
        for (let step = 1; step <= steps; step++) {
            await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x, y: Math.round(start - (travel * step) / steps) }],
            });
        }
        // Held still for a beat of moves, so the lift carries no velocity.
        for (let hold = 0; hold < 3; hold++) {
            await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x, y: Math.round(start - travel) }],
            });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
        await cdp.detach();
    }
    // The moves' scroll events go out with the next frames, so two frames
    // first; then a drag that moved nothing (the column already at its end)
    // has no end to wait for.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.waitForFunction(
        () => {
            const gesture = (window as unknown as { __fillGesture?: { scrolled: boolean; ended: boolean } }).__fillGesture;
            return !gesture || !gesture.scrolled || gesture.ended;
        },
        undefined,
        { timeout: 5_000 },
    );
}

/**
 * A tap as a finger makes one: down, held while the page draws two frames,
 * then up. `page.touchscreen.tap` sends the two back to back, so nothing the
 * touch itself sets off (the input device turning to touch on its
 * pointerdown) is laid out before the click is aimed, and a control that
 * jumps under the finger still gets clicked here. It does not on a phone,
 * nor on a slow runner: the Wares' Buy moved 178 px when the shelf's key
 * hint went on the touch, and deploy run 46725728083's tap landed elsewhere.
 */
async function fingerTap(page: Page, x: number, y: number): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    try {
        const at = { x: Math.round(x), y: Math.round(y) };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
        await cdp.detach();
    }
}

/**
 * Make touch the page's input, as a finger landing does, without pressing
 * anything: a real touch at `at` that is canceled rather than lifted, so no
 * click follows. Then wait for what that switch lays out: the touch deck
 * back (`.touch-deck-hidden` gone, its L pill drawn) and the main menu still
 * on two reads a frame apart, so a tap aimed after this meets the layout it
 * lands on.
 */
async function touchAsInput(page: Page, at: { x: number; y: number }): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(at.x), y: Math.round(at.y) }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    } finally {
        await cdp.detach();
    }
    await page.waitForFunction(
        () =>
            new Promise<boolean>(resolve => {
                const pill = document.querySelector('app-touch-controls .shoulder-l')?.getBoundingClientRect();
                const menu = () => {
                    const r = document.querySelector('.menu-overlay-menu')?.getBoundingClientRect();
                    return r ? `${r.left},${r.top},${r.width},${r.height}` : null;
                };
                const before = menu();
                if (document.querySelector('.touch-deck-hidden') || !pill?.width || before === null) return resolve(false);
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(menu() === before)));
            }),
        undefined,
        { timeout: 5_000 },
    );
}

/**
 * Bring the marked control into view by touch and tap it. The tap's click is
 * caught at the window in the capture phase and stopped, so the control does
 * not act. A fault, or null.
 */
async function reachAndTapLast(page: Page, where: string, reader = false): Promise<string | null> {
    const name = await page.evaluate(MARK_LAST);
    if (name === null) return null;
    if (reader) {
        const left = await page.evaluate(NEAR_READER_END);
        if (left === null) return `${where}: "${name}" is in no reader of its own`;
    }
    let place = await page.evaluate(LAST_PLACE);
    for (let drag = 0; !place.inView && drag < 40; drag++) {
        if (!place.column) return `${where}: no column to scroll`;
        if (Math.abs(place.move) < 1) return `${where}: "${name}" is on screen but a tap on it lands elsewhere`;
        await touchScroll(page, place.column, place.move);
        place = await page.evaluate(LAST_PLACE);
    }
    if (!place.inView) return `${where}: "${name}" never came into view by touch (${Math.round(place.move)}px to go)`;
    // The column has stopped moving: a tap on a scroll still coasting only
    // stops it, and never clicks. Each drag already waited for its
    // scrollend (`touchScroll`); two equal reads a frame apart on top.
    await page.waitForFunction(
        () =>
            new Promise<boolean>(resolve => {
                const column = document
                    .querySelector('[data-fill-last]')
                    ?.closest('app-pmd-dialog-frame')
                    ?.querySelector<HTMLElement>(':scope > .frame-column-shell > .frame-column');
                const before = column?.scrollTop;
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(column?.scrollTop === before)));
            }),
        undefined,
        { timeout: 5_000 },
    );
    place = await page.evaluate(LAST_PLACE);
    if (!place.inView) return `${where}: "${name}" drifted out of view once the column came to rest`;
    const target = page.locator('[data-fill-last]');
    const box = await target.boundingBox();
    if (!box) return `${where}: "${name}" has no box`;
    await page.evaluate(() => {
        const w = window as unknown as { __fillTap?: string };
        w.__fillTap = 'none';
        window.addEventListener(
            'click',
            event => {
                const el = document.querySelector('[data-fill-last]');
                w.__fillTap = el && event.target instanceof Node && el.contains(event.target) ? 'hit' : 'missed';
                event.preventDefault();
                event.stopImmediatePropagation();
            },
            { capture: true, once: true },
        );
    });
    await fingerTap(page, box.x + box.width / 2, box.y + box.height / 2);
    const tapped = await page
        .waitForFunction(() => (window as unknown as { __fillTap?: string }).__fillTap !== 'none', undefined, { timeout: 5_000 })
        .then(handle => handle.jsonValue())
        .catch(() => false);
    const result = await page.evaluate(() => (window as unknown as { __fillTap?: string }).__fillTap);
    return tapped && result === 'hit' ? null : `${where}: a tap on "${name}" ${result === 'missed' ? 'landed elsewhere' : 'clicked nothing'}`;
}

/**
 * A finger dragged `dx` CSS px sideways from `from` and lifted: CDP touch
 * points, as `touchScroll` sends them. Waits for the lift's `pointerup` (or a
 * `pointercancel`, had the browser taken the touch for a pan) to reach the
 * page, and two frames for what it rendered, so the caller reads the state
 * the swipe left. `__swipeClicks` counts the clicks that reached the window's
 * BUBBLE phase meanwhile: a click a list swallowed (capture phase, on its
 * host) never gets there.
 *
 * The finger comes to rest before it lifts (`SWIPE_REST_MS`, a command: hold
 * still this long, not a wait for anything). Lifted mid-travel, eight moves
 * sent back to back are a flick, and Chromium starts a fling from it; a tap
 * that lands while the browser still holds that fling only stops it. The
 * tap's pointerdown, pointerup and touchend all reach the page, nothing
 * cancels them, and still no mousedown or click follows (Chromium's tap
 * suppression after a fling cancel). That is not the shelf's to change. It
 * failed the upright test's "a tap on a ware clicks it" on about one run in
 * three (5 of 16 runs, 2026-12-20, and nightly run 50605872222), and never in
 * 10 runs with the rest. `DragPage` reads only where the finger went down
 * and where it lifted, so a rest changes nothing it decides.
 */
async function touchSwipe(page: Page, from: { x: number; y: number }, dx: number): Promise<void> {
    await page.evaluate(() => {
        const w = window as unknown as { __swipeLifted?: boolean; __swipeClicks?: number; __swipeOff?: AbortController };
        w.__swipeOff?.abort();
        const off = new AbortController();
        w.__swipeOff = off;
        w.__swipeLifted = false;
        w.__swipeClicks = 0;
        const lifted = () => (w.__swipeLifted = true);
        window.addEventListener('pointerup', lifted, { capture: true, signal: off.signal });
        window.addEventListener('pointercancel', lifted, { capture: true, signal: off.signal });
        window.addEventListener('click', () => (w.__swipeClicks = (w.__swipeClicks ?? 0) + 1), { signal: off.signal });
    });
    const cdp = await page.context().newCDPSession(page);
    try {
        const y = Math.round(from.y);
        const steps = 8;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(from.x), y }] });
        for (let step = 1; step <= steps; step++) {
            await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x: Math.round(from.x + (dx * step) / steps), y }],
            });
        }
        // Hold still, then lift: each move above was awaited, so the browser
        // stamped the last one before this rest began.
        await page.waitForTimeout(SWIPE_REST_MS);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
        await cdp.detach();
    }
    await page.waitForFunction(() => (window as unknown as { __swipeLifted?: boolean }).__swipeLifted === true, undefined, {
        timeout: 5_000,
    });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** The topmost dialog's column, the same on two reads a frame apart: it is not scrolling. */
const COLUMN_AT_REST = (): Promise<boolean> =>
    new Promise<boolean>(resolve => {
        const pane = [...document.querySelectorAll<HTMLElement>('.cdk-overlay-pane:has(> cdk-dialog-container)')].pop();
        const column = pane?.querySelector<HTMLElement>('app-pmd-dialog-frame > .frame-column-shell > .frame-column');
        const before = column?.scrollTop;
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(!!column && column.scrollTop === before)));
    });

/** The shelf's page as the rail counts it and the first ware on it, read together. */
const SHELF_PAGE = (): { counter: string; first: string } => {
    const pane = [...document.querySelectorAll<HTMLElement>('.cdk-overlay-pane:has(> cdk-dialog-container)')].pop();
    const grid = pane?.querySelector<HTMLElement>('[data-pmd-icon-window]');
    // Beside the grid, or pinned to the dialog's foot where the shop is one screen.
    const rail = pane?.querySelector('app-pmd-cursor-rail .counter');
    return {
        counter: rail?.textContent?.trim() ?? '',
        first: grid?.querySelector('[role="gridcell"] button')?.getAttribute('aria-label') ?? '',
    };
};

/** After a real Tab: focus is in the dialog, ringed, and not under the pinned title or footer. */
const FOCUS_FAULT = (where: string): string | null => {
    const pane = [...document.querySelectorAll<HTMLElement>('.cdk-overlay-pane:has(> cdk-dialog-container)')].pop();
    const el = document.activeElement as HTMLElement | null;
    if (!pane || !el || !pane.contains(el)) return `${where}: Tab left the dialog (${el?.tagName.toLowerCase() ?? 'nothing'})`;
    const style = getComputedStyle(el);
    const name = `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}"`;
    if (style.outlineStyle === 'none' || parseFloat(style.outlineWidth) <= 0) return `${where}: ${name} has focus and no ring`;
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return `${where}: ${name} has focus off screen`;
    const x = Math.min(Math.max((r.left + r.right) / 2, 1), innerWidth - 1);
    const y = Math.min(Math.max((r.top + r.bottom) / 2, 1), innerHeight - 1);
    const hit = document.elementFromPoint(x, y);
    if (!hit || !(hit === el || el.contains(hit))) {
        return `${where}: ${name} has focus under ${hit?.tagName.toLowerCase() ?? 'nothing'}.${String(hit?.className ?? '').split(' ')[0]}`;
    }
    return null;
};

/** Open one audited dialog and wait for it to finish opening. */
async function open(page: Page, frame: Locator, dialog: string): Promise<void> {
    if (dialog === 'settings') {
        // A tap where a tap lands on the row. At 844x300 the main menu's row
        // is under the touch deck's L pill (the menu's own fault, not a
        // dialog's; listed in the audit of 2026-12-01), so there it is
        // opened by its key, since the dialog is the subject here.
        //
        // That is judged on the layout a tap meets, which is the deck's: the
        // last shape's Tabs left the keyboard as the input, which hides the
        // deck (Auto), and a finger brings it back. Judged with it hidden,
        // the row at 844x300 looked clear, and the tap's own touch put L back
        // over it; a loaded runner laid L out before the click was aimed, so
        // L took the tap and Settings never opened (nightly 47277237492,
        // "settings / element(s) not found"). Upright the deck's shoulder row
        // moves the menu's sheet down under the finger the same way.
        const row = page.getByRole('option', { name: /^settings$/i });
        let box = await row.boundingBox();
        if (box && (await page.locator('.touch-deck-hidden').count()) > 0) {
            await touchAsInput(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
            box = await row.boundingBox();
        }
        const tappable =
            !!box &&
            (await row.evaluate(
                (el, at) => {
                    const hit = document.elementFromPoint(at.x, at.y);
                    return !!hit && el.contains(hit);
                },
                { x: box.x + box.width / 2, y: box.y + box.height / 2 },
            ));
        if (tappable) {
            await fingerTap(page, box!.x + box!.width / 2, box!.y + box!.height / 2);
        } else {
            await row.focus();
            await page.keyboard.press('Enter');
        }
    } else if (dialog === 'story') {
        await page.evaluate(() =>
            (window as any).__pmdTestApi.sayStory(['A line long enough to wrap on a phone held upright, to give the box a second row.']),
        );
    } else if ((ARRANGED as readonly string[]).includes(dialog)) {
        expect(await page.evaluate(d => (window as any).__pmdTestApi.openAuditDialog(d), dialog), dialog).toBe(true);
    } else {
        await page.evaluate(s => (window as any).__pmdTestApi.openHubStation(s), dialog);
    }
    await expect(frame, dialog).toBeVisible({ timeout: 15_000 });
    // The entry animation and the height smoother, both done: the layout,
    // not a transient, is what gets measured.
    await page.evaluate(async () => {
        const container = [...document.querySelectorAll('cdk-dialog-container')].pop();
        await Promise.all((container?.getAnimations() ?? []).map(a => a.finished.catch(() => undefined)));
    });
    await expect(frame).not.toHaveAttribute('data-settling', '');
}

/** What of a counter's pane is not wholly on screen, is under something else, or has its words cut. */
const PANE_FAULTS = (): string[] => {
    const pane = document.querySelector<HTMLElement>('app-kecleon-shop-dialog .panel')!;
    const parts = pane.querySelectorAll<HTMLElement>('.panel-title, .panel-sub, .panel-actions button, .panel-actions [role="spinbutton"]');
    return [...parts].flatMap(el => {
        const box = el.getBoundingClientRect();
        const name = (el.textContent ?? '').trim();
        const covered = [
            [box.left + 3, box.top + 3],
            [box.right - 3, box.bottom - 3],
        ].some(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return !hit || !(el.contains(hit) || hit.contains(el));
        });
        return [
            ...(covered ? [`${name} at ${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)} is cut or covered`] : []),
            ...(el.scrollWidth > el.clientWidth + 1 ? [`${name}: its words are cut`] : []),
        ];
    });
};

async function closeAll(page: Page, frame: Locator, dialog: string): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
    await expect(frame, `${dialog} closed`).toHaveCount(0);
}

let context: BrowserContext;
let page: Page;

test.describe('a phone: every audited dialog fills the screen and keeps every control in reach', () => {
    test.beforeAll(async ({ browser }: { browser: Browser }) => {
        context = await browser.newContext({ viewport: { ...SHAPES[0].viewport }, isMobile: true, hasTouch: true });
        await mirrorAssets(context);
        page = await context.newPage();
        await openApp(page);
        await expect(page.getByRole('option', { name: /^play$/i })).toBeVisible({ timeout: 30_000 });
        // A leader, so the register, the party and the shops have one to show.
        await page.evaluate(
            ([nature, species]) => (window as any).__pmdTestApi.completeQuiz(nature, species),
            [DEFAULT_STARTER.nature, DEFAULT_STARTER.species] as const,
        );
        await routeWaresStock(page);
    });

    test.afterAll(async () => {
        await context?.close();
    });

    for (const shape of SHAPES) {
        test(`${shape.name}, under the notch's insets`, async () => {
            await page.setViewportSize(shape.viewport);
            await setSafeAreaInsets(page, shape.insets);
            expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'a touch screen').toBe(true);
            const frame = page.locator('.cdk-overlay-pane > cdk-dialog-container app-pmd-dialog-frame');
            const faults: string[] = [];
            // Settings first: it is the main menu's own row, and on the
            // upright menu, after a station opened from it through the test
            // hook (a path no player has), a press on the row opened nothing
            // (seen 2026-12-01, a follow-up of the audit, not this rule's).
            for (const dialog of ['settings', ...STATIONS, ...ARRANGED, 'story']) {
                const where = `${shape.name}, ${dialog}`;
                await open(page, frame, dialog);
                const filled = dialog !== 'story';
                faults.push(...(await page.evaluate(FRAME_FAULTS, { insets: shape.insets, where, filled })));
                if (filled) {
                    const tap = await reachAndTapLast(page, where, dialog === 'wiki');
                    if (tap) faults.push(tap);
                    // Scrolled to the end: the title and the X are still there.
                    faults.push(
                        ...(await page.evaluate(FRAME_FAULTS, { insets: shape.insets, where: `${where} (scrolled)`, filled })),
                    );
                }
                await page.keyboard.press('Tab');
                const focus = await page.evaluate(FOCUS_FAULT, where);
                if (focus) faults.push(focus);
                await closeAll(page, frame, dialog);
            }
            expect(faults, `${shape.name}: the fill layout (PmdDialogFrameComponent, "Filling a phone's screen")`).toEqual([]);
        });
    }

    test('upright 390x844: a sideways swipe turns one page of a shelf, and a tap still presses a ware', async () => {
        // The mega counter: it carries every mega stone, whatever the day,
        // so its shelf always has a second page (the green counter's 6 to 10
        // wares a day can fit one).
        const shape = SHAPES[2];
        await page.setViewportSize(shape.viewport);
        await setSafeAreaInsets(page, shape.insets);
        const frame = page.locator('.cdk-overlay-pane > cdk-dialog-container app-pmd-dialog-frame');
        await open(page, frame, 'megashop');
        const grid = frame.locator('[data-pmd-icon-window]').first();
        await expect(grid).toHaveCSS('touch-action', 'pan-y');
        const start = await page.evaluate(SHELF_PAGE);
        expect(start.counter, 'the shelf has a second page on a phone').toMatch(/^\S+ 1 \/ ([2-9]|\d\d+)$/);

        /** A ware's cell, brought on screen: where a finger touches it, checked to land on it. */
        const cellAt = async (index: number) => {
            const cell = grid.locator('[role="gridcell"] button').nth(index);
            await cell.scrollIntoViewIfNeeded();
            // A page turn that moves focus can scroll the column to the new
            // cursor, and a touch on a coasting column only stops it: no
            // click (`reachAndTapLast`). So aim once it is at rest.
            await page.waitForFunction(COLUMN_AT_REST, undefined, { timeout: 5_000 });
            const box = (await cell.boundingBox())!;
            const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            expect(
                await cell.evaluate((el, p) => {
                    const hit = document.elementFromPoint(p.x, p.y);
                    return !!hit && el.contains(hit);
                }, at),
                `a finger at ware ${index} touches it`,
            ).toBe(true);
            return { at, width: box.width };
        };
        const gridBox = (await grid.boundingBox())!;
        const clicks = () => page.evaluate(() => (window as unknown as { __swipeClicks?: number }).__swipeClicks ?? 0);

        // Under the threshold, and past Chromium's touch slop so it is no tap:
        // nothing turns.
        const short = Math.max(16, BALANCE.listDragPageMinPx - 6);
        const first = await cellAt(0);
        await touchSwipe(page, first.at, -short);
        expect(await page.evaluate(SHELF_PAGE), 'a short slip turns nothing').toEqual(start);

        // Past it: exactly one page, and the lift pressed no ware.
        const long = Math.min(gridBox.width * 0.6, Math.max(BALANCE.listDragPageMinPx * 3, first.width));
        await touchSwipe(page, { x: Math.min(first.at.x + long / 2, gridBox.x + gridBox.width - 4), y: first.at.y }, -long);
        await expect.poll(() => page.evaluate(SHELF_PAGE).then(p => p.counter)).not.toBe(start.counter);
        const turned = await page.evaluate(SHELF_PAGE);
        expect(turned.counter, 'one swipe, one page').toBe(start.counter.replace(/ 1 \//, ' 2 /'));
        expect(turned.first, 'the window moved').not.toBe(start.first);
        expect(await clicks(), "the swipe's lift pressed nothing").toBe(0);

        // A finger the other way turns back.
        const back = await cellAt(0);
        await touchSwipe(page, { x: Math.max(back.at.x - long / 2, gridBox.x + 4), y: back.at.y }, long);
        await expect.poll(() => page.evaluate(SHELF_PAGE)).toEqual(start);

        // A real tap on a ware still presses it: its click reaches the ware
        // (no list swallowed it), and the shop puts its cursor there.
        const ware = await cellAt(1);
        const name = await grid.locator('[role="gridcell"] button').nth(1).getAttribute('aria-label');
        await page.evaluate(() => {
            const w = window as unknown as { __tapped?: string | null; __swipeOff?: AbortController };
            w.__swipeOff?.abort();
            const off = new AbortController();
            w.__swipeOff = off;
            w.__tapped = null;
            window.addEventListener(
                'click',
                event => {
                    const cell = event.target instanceof Element ? event.target.closest('[role="gridcell"] button') : null;
                    w.__tapped = cell?.getAttribute('aria-label') ?? '(not a ware)';
                },
                { signal: off.signal },
            );
        });
        await fingerTap(page, ware.at.x, ware.at.y);
        await expect
            .poll(() => page.evaluate(() => (window as unknown as { __tapped?: string | null }).__tapped), {
                message: 'a tap on a ware clicks it',
            })
            .toBe(name);
        await expect(grid.locator('[role="gridcell"] button[tabindex="0"]')).toHaveAttribute('aria-label', name!);
        await page.evaluate(() => (window as unknown as { __swipeOff?: AbortController }).__swipeOff?.abort());
        await closeAll(page, frame, 'megashop');
    });

    for (const shape of [SHAPES[0], SHAPES[2]]) {
        test(`${shape.name}: how many to sell fits at every UI size, and a held plus only moves the number`, async () => {
            await page.setViewportSize(shape.viewport);
            await setSafeAreaInsets(page, shape.insets);
            const had = await page.evaluate(() => (window as any).__pmdTestApi.uiScale());
            await page.evaluate(() => (window as any).__pmdTestApi.addToBag('oran_berry', 40));
            const frame = page.locator('.cdk-overlay-pane > cdk-dialog-container app-pmd-dialog-frame');
            const number = frame.getByRole('spinbutton');
            const held = frame.locator('.panel-sub');
            try {
                for (const scale of [UI_SCALE_PREF_DEFAULT, UI_SCALE_PREF_MAX]) {
                    const where = `${shape.name}, UI size ${scale}`;
                    await page.evaluate(s => (window as any).__pmdTestApi.uiScale(s), scale);
                    await open(page, frame, 'shop');
                    await frame.getByRole('tab').nth(1).click();
                    await frame.locator('.grid [role="gridcell"] button[aria-label^="Oran Berry"]').click();
                    await expect(number, where).toHaveAttribute('aria-valuenow', '1');
                    const before = await held.textContent();
                    await page.waitForFunction(COLUMN_AT_REST, undefined, { timeout: 5_000 });

                    // The finger goes down and stays until the number has moved by itself.
                    const plus = (await frame.locator('.lib-game-stepper__step--increase').boundingBox())!;
                    const cdp = await page.context().newCDPSession(page);
                    try {
                        const at = { x: Math.round(plus.x + plus.width / 2), y: Math.round(plus.y + plus.height / 2) };
                        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
                        await expect.poll(async () => Number(await number.getAttribute('aria-valuenow')), { message: where }).toBeGreaterThan(9);
                        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                    } finally {
                        await cdp.detach();
                    }
                    const count = Number(await number.getAttribute('aria-valuenow'));
                    await expect(frame.locator('.panel-actions .action').first(), where).toContainText(`×${count}`);
                    await expect(held, `${where}: nothing sold`).toHaveText(before!);

                    if (scale === UI_SCALE_PREF_DEFAULT) await test.info().attach(where, { body: await page.screenshot(), contentType: 'image/png' });
                    expect(await page.evaluate(PANE_FAULTS), where).toEqual([]);
                    const [counted, sell, all] = await page.evaluate(() =>
                        ['.panel-actions [role="spinbutton"]', '.panel-actions .action', '[data-testid="sell-all"]'].map(selector => {
                            const box = document.querySelector(`app-kecleon-shop-dialog ${selector}`)!.getBoundingClientRect();
                            return { middle: box.top + box.height / 2, width: box.width, height: box.height };
                        }),
                    );
                    expect(Math.abs(sell.middle - all.middle), `${where}: Sell and Sell all share a row`).toBeLessThan(2);
                    expect(all.height, `${where}: as tall as Sell`).toBeCloseTo(sell.height, 0);
                    expect(Math.min(all.width, all.height), `${where}: a finger's Sell all`).toBeGreaterThanOrEqual(43.5);
                    if (shape === SHAPES[2] && scale === UI_SCALE_PREF_DEFAULT) {
                        expect(Math.abs(counted.middle - sell.middle), `${where}: and so does the number`).toBeLessThan(2);
                    }
                    await closeAll(page, frame, 'shop');
                }
            } finally {
                await page.evaluate(s => (window as any).__pmdTestApi.uiScale(s), had);
            }
        });
    }
});
