import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';
import { QUIZ_CONFIG } from '../../src/app/features/story/scenes/personality-quiz/game-config';
import type { Locator, Page, Route } from '@playwright/test';

/**
 * Personality quiz e2e (doc 11 §4): fresh profile → Play routes into the
 * quiz scene → answer the real DOM question menu → the quiz names a nature
 * and the player chooses which of its three Pokémon becomes the starter/leader
 * (owner 2026-12-02; the third, the newcomer, owner 2026-12-22) → the first run ends on the beach, where the story
 * starts (doc 15 A1-1) → reload skips the quiz, and Play goes back to the
 * beach because the cold open was never read through. Reading it to the end
 * is `story-act1.spec.ts`'s.
 *
 * Requires the game asset CDN (menu/quiz art + audio, hub tileset); the
 * whole suite skips itself when assets are unreachable (e.g. CI without
 * the asset host).
 *
 * Shared page, on `game.freshSave` (`helpers/fixtures.ts`): the quiz is what
 * Play routes into on a save that has never completed it, and that is a
 * wipe and a reload rather than a context of its own. It was a cold boot
 * until 2026-10-17, and so was `quiz-fit.spec.ts`, once per viewport; that
 * file's assertions now run here, on the first question.
 *
 * ## The answer dock fits its design box (was quiz-fit.spec.ts)
 *
 * The report (2026-09-22): "Personality quiz on portrait mobile/iPad: options
 * overflow the panel." The quiz uses `<app-menu-overlay
 * dock="above-description">`, whose pair grew UPWARD from `bottom: 24px`
 * with nothing bounding the top, so on a box too short to hold it the answers
 * left the top of the design box rather than landing on the question.
 * Clipped off the top and painted over each other are the same bug with
 * different debris, which is why `expectDockFits` asserts the same two things
 * the main-menu guard in `ui-scale-probe.spec.ts` does — zero overlap AND
 * every panel fully on screen.
 *
 * This is DESIGN space (shared/config/ui-scale.config.ts): the box is the
 * Phaser canvas container divided by `--ui-scale`. A 360x780 browser viewport
 * gives a 360x202 16:9 container and a 1000x562 design box, against the 1080
 * the panels are authored for. `ui-scale.config.spec.ts` holds the arithmetic
 * (the longest shipped question plus four answers needs 534 of those 562
 * design px); what this adds is that the real flex layout, the real font and
 * the real i18n strings agree with it. `quiz-dock.spec.ts` holds the DOM the
 * flex rules need.
 *
 * Measured by resizing the page the quiz is already on, which is a real
 * reflow: the container, `--ui-scale` (a ResizeObserver) and the phone
 * layout query all follow the viewport live, and `settleAt` waits for the
 * published scale to describe the container it is measured in.
 *
 * The iPad case is TOUCH, emulated in place (`Emulation.
 * setTouchEmulationEnabled`, the CDP call behind Playwright's `hasTouch`)
 * rather than in a touch context of its own. Checked 2026-10-17 against the
 * code before the cold boot was dropped: a touch boot sizes the game from
 * the viewport's aspect (`PhaserGameComponent.deviceGameWidth`), and an
 * iPad's 4:3 clamps to 16:9, so it is the same 1920x1080 game in the same
 * 768x432 container a window gives. What touch changes is WHERE: the
 * portrait touch layout pins the container to the top and mounts the
 * virtual deck beneath it, where a window centres it. So the case asserts
 * that claim each run (same container size, touch query matching, pinned to
 * the top) before it measures — if it ever stops holding, the case goes
 * back to a cold `hasTouch` context, not to a relaxed assertion. Not
 * emulated: `isMobile`. Its layout effect is the meta viewport, and
 * `index.html`'s is `width=device-width, initial-scale=1`, the same 768px.
 *
 * No 1920x1080 case (dropped 2026-10-13). It is the design size, the one box
 * every panel is authored for, and it is wider AND taller in design px than
 * the 360x780 phone's 1000x562, which makes every assertion strictly easier.
 * The desktop quiz below answers through these same options at 1280x720.
 *
 * ## A press before the blip has loaded (PMD-ONLINE-11)
 *
 * `Audio key "menuClick" not found in cache`, 2 events on the public build
 * of 2026-12-01. The quiz played its answer blip with a raw `sound.play`,
 * which throws on a key the cache lacks, AFTER saving the answer and BEFORE
 * showing the next question, so a player whose boot gave up on the file
 * (a slow or failing link) could not get past the first question. The
 * second test boots with `Confirm.mp3` refused, which is how the boot gives
 * up on it, then holds the late load's request unanswered while Play and an
 * answer are pressed: both must do their job and nothing may be reported.
 * The held request is then let through and the quiz still advances.
 *
 * ## Standard or Long (owner 2026-12-02)
 *
 * The quiz opens on a choice of length, in the same answer menu: Standard
 * (10 questions) holds the cursor and the focus, and Long
 * asks 25. The first test takes Standard with Enter and counts ten
 * questions; its screenshot of the choice is `quiz-length-choice.png` in the
 * test's output folder. The third takes Long with the arrow key, reloads
 * after one answer, and Play comes back to a Long quiz with no second
 * choice: 25 questions. The rules themselves (the original scoring, the
 * balanced draw, ties at random, no repeats, every nature and starter within
 * the fairness bar) are `quiz-sitting.spec.ts`'s.
 * The starter choice itself is measured in both tests: its three cards at
 * 1280x720, the 360x780 phone and that phone on its side, none clipped.
 * The third test then opens "None of these, let me choose" (owner
 * 2026-12-02): all thirty-five starters in a grid that fills 1280x720,
 * 1366x768 and 1024x768 and fits the 360x780 phone with its focus in view (on
 * its side, where the footer scrolls with the list, every tile and button can be
 * scrolled to, the focus stays in view through a turn, and choosing brings the
 * whole question into view), every one reached with the arrow key
 * alone, and Back to the three cards. It reloads on that grid, and Play comes
 * back to the same three Pokémon; takes one from the grid, its tile marked
 * Female by the table and made Male on the confirm step (owner 2026-12-23), reloads on
 * the partner pick, and Play comes back to the reveal and the pick (player
 * report, 2026-12-02); every other step between the result and the beach is
 * `onboarding-resume.spec.ts`'s and `main-menu-onboarding-resume.spec.ts`'s.
 * That each of the thirty-five becomes the starter, and that the gender a tile
 * shows is the one saved, are that spec's and `starter-choice-dialog.component.spec.ts`'s.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** `helpers/fixtures.ts`' default, which the rest of the quiz is played at. */
const DESKTOP = { width: 1280, height: 720 } as const;
/** The reported phone, and the tightest box in the matrix. */
const PHONE = { label: '360x780 portrait', width: 360, height: 780 } as const;
/** The same phone on its side, the shortest box the three cards stand in. */
const PHONE_SIDEWAYS = { label: '780x360 landscape', width: 780, height: 360 } as const;
/** That and two more phones on their sides, for the full list. */
const PHONES_SIDEWAYS = [
    PHONE_SIDEWAYS,
    { label: '844x390 landscape', width: 844, height: 390 },
    { label: '667x375 landscape', width: 667, height: 375 },
] as const;
/** Computers whose box is not the desktop's: a laptop's, and a 4:3 one, which is taller. */
const LAPTOPS = [
    { label: '1366x768', width: 1366, height: 768 },
    { label: '1024x768', width: 1024, height: 768 },
] as const;
/** The other half of the report. */
const IPAD = { label: '768x1024 iPad portrait', width: 768, height: 1024 } as const;

const TOUCH_QUERY = '(hover: none) and (pointer: coarse)';

/** The quiz's answer rows: the length choice's two, then each question's. */
function quizOptions(page: Page) {
    return page.locator('app-personality-quiz-overlay [role="option"]');
}

/** The box under the rows: the choice's prompt, then each question. */
function quizText(page: Page) {
    return page.locator('app-personality-quiz-overlay .menu-overlay-description');
}

/** The length choice is up: Standard then Long, Standard holding the focus. */
async function expectLengthChoice(page: Page): Promise<void> {
    const options = quizOptions(page);
    await expect(options).toHaveCount(2, { timeout: 30_000 });
    await expect(options.nth(0)).toHaveText(/standard \(10 questions\)/i);
    await expect(options.nth(1)).toHaveText(/long \(25 questions\)/i);
    await expect(options.nth(0)).toBeFocused();
    await expect(quizText(page)).toContainText(/how long a quiz/i);
    await expect(quizText(page)).toContainText(/the usual quiz/i);
}

/**
 * Read the story box's lines until `until` is on screen, and return them. The
 * reveal is two boxes now, the nature before the starter choice and the
 * starter after it, and a box can close a frame before the next one opens,
 * so the state to wait on is "a line, or the next screen", never "no box".
 * Each click either finishes the typing or advances the line, so the line
 * itself is what changes; a fixed 350ms was long enough for neither on a
 * loaded box and wasted on an idle one.
 */
async function readStory(page: Page, until: Locator): Promise<string[]> {
    const reveal = page.locator('app-story-text-dialog .story-box');
    const said: string[] = [];
    for (let i = 0; i < 12; i++) {
        await expect
            .poll(async () => (await until.isVisible()) || (await reveal.isVisible()), { timeout: 15_000 })
            .toBeTruthy();
        if (await until.isVisible()) return said;
        const line = await reveal.textContent().catch(() => null);
        // The sizer carries the whole line while the box types it.
        const full = await reveal
            .locator('.story-line-sizer')
            .getAttribute('data-text', { timeout: 1500 })
            .catch(() => null);
        if (full && said[said.length - 1] !== full) said.push(full);
        await reveal.click({ timeout: 1500 }).catch(() => undefined);
        await expect
            .poll(
                async () =>
                    (await until.isVisible()) ||
                    (await reveal.count()) === 0 ||
                    (await reveal.textContent().catch(() => null)) !== line,
                { timeout: 5_000 },
            )
            .toBeTruthy();
    }
    await expect(until).toBeVisible();
    return said;
}

/** The starter choice: the nature's pair, then its newcomer (owner 2026-12-02, 2026-12-22). */
function starterChoice(page: Page) {
    return page.locator('app-starter-choice-dialog');
}

/** The third cards: every nature's newcomer (`nature_to_newcomer`). */
const NEWCOMERS: Readonly<Record<string, { readonly species: string; readonly gender: 'M' | 'F' }>> =
    QUIZ_CONFIG.nature_to_newcomer;

/**
 * The three cards fit: each wholly inside the frame's scrolling column (so
 * never cut by it) and on screen, no name or type cut inside its card, and
 * the way to the full list on screen under them.
 */
async function expectCardsFit(page: Page, label: string): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const found: string[] = [];
                    const host = document.querySelector('app-starter-choice-dialog');
                    const cards = [...(host?.querySelectorAll<HTMLElement>('.card') ?? [])];
                    if (!host || cards.length !== 3) return [`${cards.length} cards`];
                    const vw = window.innerWidth;
                    const vh = window.innerHeight;
                    const body = host.querySelector('.frame-body')!.getBoundingClientRect();
                    const onScreen = (r: DOMRect) => r.left >= -1 && r.top >= -1 && r.right <= vw + 1 && r.bottom <= vh + 1;
                    for (const card of cards) {
                        const r = card.getBoundingClientRect();
                        const name = card.dataset['species'];
                        if (!onScreen(r)) found.push(`${name} is off screen`);
                        if (r.top < body.top - 1 || r.bottom > body.bottom + 1 || r.left < body.left - 1 || r.right > body.right + 1) {
                            found.push(`${name} is clipped by the body`);
                        }
                        if (r.width < 44 || r.height < 44) found.push(`${name} is ${r.width}x${r.height}`);
                        for (const text of card.querySelectorAll<HTMLElement>('.name, .types, .gender-icon')) {
                            const t = text.getBoundingClientRect();
                            if (t.right > r.right + 1 || t.bottom > r.bottom + 1 || text.scrollWidth > text.clientWidth + 1 && text.clientWidth > 0) {
                                found.push(`"${text.textContent?.trim()}" runs out of ${name}'s card`);
                            }
                        }
                    }
                    for (const button of host.querySelectorAll<HTMLElement>('.confirm button')) {
                        if (!onScreen(button.getBoundingClientRect())) found.push(`"${button.textContent?.trim()}" is off screen`);
                    }
                    return found;
                }),
            { message: label, timeout: 10_000 },
        )
        .toEqual([]);
}

/** The partner pick that follows the first quiz's starter. */
function partnerPick(page: Page) {
    return page.locator('app-partner-select-dialog');
}

/** Every starter "None of these, let me choose" offers, A to Z (`CHOOSABLE_STARTER_SPECIES`: the pairs' nineteen, the fifteen newcomers and Klefki). */
const STARTERS = [
    'Bulbasaur', 'Charmander', 'Chespin', 'Chikorita', 'Chimchar', 'Cyndaquil', 'Eevee', 'Fennekin', 'Froakie',
    'Fuecoco', 'Grookey', 'Klefki', 'Litten', 'Mudkip', 'Oshawott', 'Phanpy', 'Pikachu', 'Piplup', 'Popplio', 'Quaxly',
    'Riolu', 'Rowlet', 'Scorbunny', 'Shinx', 'Skitty', 'Snivy', 'Sobble', 'Sprigatito', 'Squirtle', 'Tepig', 'Torchic',
    'Totodile', 'Treecko', 'Turtwig', 'Vulpix',
] as const;

/** The full list's tiles (only the measured page is rendered). */
function starterTiles(page: Page) {
    return starterChoice(page).locator('.grid .tile');
}

/**
 * On a computer the list fills its box: at least four columns and three rows,
 * so the thirty-five are three pages (operator, 2026-12-23: six a page and an
 * empty column).
 */
async function expectComputerGridFull(page: Page, label: string): Promise<void> {
    await expect
        .poll(
            async () => {
                const window = await starterChoice(page).locator('.grid').getAttribute('data-pmd-icon-window');
                const [columns, rows] = (window ?? '0x0').split('x').map(Number);
                return columns >= 4 && rows >= 3 ? 'full' : window;
            },
            { message: label, timeout: 10_000 },
        )
        .toBe('full');
    await expectStarterGridFits(page, label);
}

/** The focused element's species, if it is a tile. */
async function focusedSpecies(page: Page): Promise<string | null> {
    return page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['species'] ?? null);
}

/**
 * The grid view fits: every rendered tile, every footer button and the focus
 * on screen, the tiles inside the grid's box (a windowed page, never a
 * clipped row) and each one a real tap target. Polled, because the grid
 * re-measures its window after a resize.
 */
async function expectStarterGridFits(page: Page, label: string): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const found: string[] = [];
                    const host = document.querySelector('app-starter-choice-dialog');
                    const gridBox = host?.querySelector('.grid')?.getBoundingClientRect();
                    if (!host || !gridBox) return ['no grid'];
                    const vw = window.innerWidth;
                    const vh = window.innerHeight;
                    const onScreen = (r: DOMRect) => r.left >= -1 && r.top >= -1 && r.right <= vw + 1 && r.bottom <= vh + 1;
                    const tiles = [...host.querySelectorAll<HTMLElement>('.grid .tile')];
                    if (tiles.length === 0) found.push('no tiles rendered');
                    for (const tile of tiles) {
                        const r = tile.getBoundingClientRect();
                        const name = tile.dataset['species'];
                        if (!onScreen(r)) found.push(`${name} is off screen`);
                        if (r.top < gridBox.top - 1 || r.bottom > gridBox.bottom + 1 || r.left < gridBox.left - 1 ||
                            r.right > gridBox.right + 1) found.push(`${name} is clipped by the grid`);
                        if (r.width < 24 || r.height < 24) found.push(`${name} is ${r.width}x${r.height}`);
                        for (const text of tile.querySelectorAll<HTMLElement>('.tile-name-text, .tile-types, .suggested')) {
                            const t = text.getBoundingClientRect();
                            if (text.scrollWidth > text.clientWidth + 1 || t.top < r.top || t.bottom > r.bottom) {
                                found.push(`"${text.textContent}" is cut in ${name}'s tile`);
                            }
                        }
                    }
                    for (const button of host.querySelectorAll<HTMLElement>('.confirm button')) {
                        if (!onScreen(button.getBoundingClientRect())) found.push(`"${button.textContent?.trim()}" is off screen`);
                    }
                    const focus = document.activeElement;
                    if (!focus || !host.contains(focus)) found.push('the focus left the dialog');
                    else if (!onScreen(focus.getBoundingClientRect())) found.push('the focus is off screen');
                    return found;
                }),
            { message: label, timeout: 10_000 },
        )
        .toEqual([]);
}

/**
 * The confirm step's Male, Female, Yes and Choose again: all four there, each
 * whole inside the frame's footer (which clips what is past its cap) with its
 * words uncut, and a real tap target.
 */
async function expectGenderChoiceFits(page: Page, label: string): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const found: string[] = [];
                    const foot = document.querySelector('app-starter-choice-dialog .frame-foot')?.getBoundingClientRect();
                    const buttons = [...document.querySelectorAll<HTMLElement>('app-starter-choice-dialog .confirm button')];
                    if (!foot || buttons.length !== 4) return [`${buttons.length} buttons`];
                    for (const button of buttons) {
                        const r = button.getBoundingClientRect();
                        const name = button.textContent?.trim();
                        if (r.top < foot.top - 1 || r.bottom > foot.bottom + 1 || r.left < foot.left - 1 || r.right > foot.right + 1) {
                            found.push(`"${name}" is clipped by the footer`);
                        }
                        if (button.scrollWidth > button.clientWidth + 1) found.push(`"${name}" is cut`);
                        if (r.width < 24 || r.height < 24) found.push(`"${name}" is ${r.width}x${r.height}`);
                    }
                    return found;
                }),
            { message: label, timeout: 10_000 },
        )
        .toEqual([]);
}

/**
 * The list on a phone held sideways, where the window is one scrolling column
 * and its footer goes by with the rest (owner 2027-01-01): what has the focus
 * is in view as it stands, and every tile and button can be scrolled to and is
 * whole there, a real tap target with its words uncut. The column is put back
 * where it was.
 */
async function expectListReachable(page: Page, label: string): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const found: string[] = [];
                    const host = document.querySelector('app-starter-choice-dialog');
                    const column = host?.querySelector<HTMLElement>('.frame-column');
                    if (!host || !column) return ['no list'];
                    const whole = (el: Element) => {
                        const r = el.getBoundingClientRect();
                        const box = column.getBoundingClientRect();
                        return r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= Math.max(0, box.top) - 1 &&
                            r.bottom <= Math.min(innerHeight, box.bottom) + 1;
                    };
                    const focus = document.activeElement;
                    if (!focus || !column.contains(focus)) found.push('the focus left the dialog');
                    else if (!whole(focus)) found.push(`the focus, "${focus.textContent?.trim()}", is out of view`);
                    const stood = column.scrollTop;
                    const tiles = [...host.querySelectorAll<HTMLElement>('.grid .tile')];
                    const buttons = [...host.querySelectorAll<HTMLElement>('.confirm button')];
                    if (tiles.length === 0) found.push('no tiles rendered');
                    if (buttons.length === 0) found.push('no buttons');
                    for (const el of [...tiles, ...buttons]) {
                        const name = el.dataset['species'] ?? el.textContent?.trim();
                        el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
                        const r = el.getBoundingClientRect();
                        if (!whole(el)) found.push(`"${name}" cannot be scrolled to whole`);
                        // The grid clips what does not fit its page, wherever the column stands.
                        const clip = el.closest('.grid')?.getBoundingClientRect();
                        if (clip && (r.top < clip.top - 1 || r.bottom > clip.bottom + 1 || r.left < clip.left - 1 || r.right > clip.right + 1)) {
                            found.push(`"${name}" is clipped by the grid`);
                        }
                        if (r.width < 24 || r.height < 24) found.push(`"${name}" is ${r.width}x${r.height}`);
                        for (const text of el.querySelectorAll<HTMLElement>('.tile-name-text, .tile-types, .suggested')) {
                            if (text.scrollWidth > text.clientWidth + 1) found.push(`"${text.textContent}" is cut in ${name}'s tile`);
                        }
                    }
                    column.scrollTop = stood;
                    return found;
                }),
            { message: label, timeout: 10_000 },
        )
        .toEqual([]);
}

/** The question and all its answers are on screen together, as they stand. */
async function expectQuestionInView(page: Page, label: string): Promise<void> {
    await expect(starterChoice(page).locator('.confirm .question'), label).toBeInViewport({ ratio: 1 });
    await expect(starterChoice(page).locator('.confirm button'), label).toHaveCount(4);
    for (const button of await starterChoice(page).locator('.confirm button').all()) {
        await expect(button, label).toBeInViewport({ ratio: 1 });
    }
}

/**
 * Answer the first option of every question until the quiz completes, and
 * return how many questions were asked. Waits on the question itself, not
 * the answer label: different questions can share a first answer ("Yes.").
 */
async function answerToTheEnd(page: Page): Promise<number> {
    const firstOption = page.locator('app-personality-quiz-overlay button').first();
    const question = quizText(page);
    let asked = 0;
    for (let i = 0; i < 40; i++) {
        if (await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())) break;
        const before = await question.textContent().catch(() => null);
        if (await firstOption.click({ timeout: 2000 }).then(() => true, () => false)) asked++;
        await expect
            .poll(
                async () =>
                    (await question.textContent().catch(() => null)) !== before ||
                    (await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())),
                { timeout: 5_000 },
            )
            .toBeTruthy();
    }
    // A Promise, so `expect.poll`: `waitForFunction` would pass on any answer.
    await expect
        .poll(() => page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted()), { timeout: 15_000 })
        .toBe(true);
    return asked;
}

interface Box { x: number; y: number; width: number; height: number; right: number; bottom: number }

async function gameContainer(page: Page): Promise<Box> {
    return page.evaluate(() => {
        const r = document.querySelector('#game-container')!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    });
}

/**
 * Resize, then wait until the design box is the one this viewport computes:
 * a container as wide as the viewport (every case here is width-bound), and
 * `--ui-box-w/h` x `--ui-scale` equal to it — that is, the ResizeObserver has
 * published for THIS container, not the previous one.
 */
async function settleAt(page: Page, size: { width: number; height: number }): Promise<void> {
    await page.setViewportSize({ width: size.width, height: size.height });
    await settled(page, size.width);
}

/**
 * `settleAt` without the resize — for a re-layout the viewport did not cause
 * (touch emulation switching on), where a second `setViewportSize` would be
 * one more emulation call landing on top of the touch one.
 */
async function settled(page: Page, width: number): Promise<void> {
    await page.waitForFunction(expected => {
        const container = document.querySelector('#game-container')?.getBoundingClientRect();
        const root = getComputedStyle(document.documentElement);
        const scale = parseFloat(root.getPropertyValue('--ui-scale'));
        const boxW = parseFloat(root.getPropertyValue('--ui-box-w'));
        const boxH = parseFloat(root.getPropertyValue('--ui-box-h'));
        // The container is whole px: 845 wide on an 844x390 phone.
        return !!container && Math.abs(container.width - expected) <= 1 &&
            Math.abs(boxW * scale - container.width) < 1 && Math.abs(boxH * scale - container.height) < 1;
    }, width);
}

/** The question and its answers both fit, on screen and apart (quiz-fit). */
async function expectDockFits(page: Page, label: string): Promise<void> {
    const measured = await page.evaluate(() => {
        const rect = (selector: string) => {
            const el = document.querySelector(`app-personality-quiz-overlay ${selector}`);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
        };
        return {
            answers: rect('.menu-overlay-menu'),
            question: rect('.menu-overlay-description'),
            region: rect('.menu-region'),
            viewport: { width: window.innerWidth, height: window.innerHeight },
        };
    });
    const { answers, question, region, viewport } = measured;
    expect(answers, `${label}: answer panel not rendered`).not.toBeNull();
    expect(question, `${label}: question panel not rendered`).not.toBeNull();

    // THE assertion, in real screen px: what the player sees, not what
    // the design box thinks.
    const overlapX = Math.min(answers!.right, question!.right) - Math.max(answers!.x, question!.x);
    const overlapY =
        Math.min(answers!.bottom, question!.bottom) - Math.max(answers!.y, question!.y);
    const overlapArea = overlapX > 0 && overlapY > 0 ? overlapX * overlapY : 0;
    expect(
        overlapArea,
        `${label}: panels overlap by ${Math.round(overlapArea)} px^2 — ` +
            `answers ${JSON.stringify(answers)} vs question ${JSON.stringify(question)}`,
    ).toBe(0);

    // ...and neither leaves the screen. This is the half the absolute
    // layout failed: the answer stack ran off the TOP.
    for (const [name, box] of [
        ['answers', answers!],
        ['question', question!],
    ] as const) {
        expect(box.x, `${label}: ${name} run off the left`).toBeGreaterThanOrEqual(-1);
        expect(box.y, `${label}: ${name} run off the top`).toBeGreaterThanOrEqual(-1);
        expect(
            box.right,
            `${label}: ${name} run off the right (${Math.round(box.right)} > ${viewport.width})`,
        ).toBeLessThanOrEqual(viewport.width + 1);
        expect(
            box.bottom,
            `${label}: ${name} run off the bottom (${Math.round(box.bottom)} > ${viewport.height})`,
        ).toBeLessThanOrEqual(viewport.height + 1);
    }

    // The answers ride the question's right edge — the
    // speaker-portrait-over-dialog shape the dock exists to draw.
    // Asserted because `align-self` is the one thing that survived the
    // rewrite as a declaration rather than as a positioning rule.
    expect(answers!.right, label).toBeLessThanOrEqual(question!.right + 1);
    expect(answers!.bottom, label).toBeLessThanOrEqual(question!.y + 1);

    const options = page.getByRole('option');
    const count = await options.count();
    // Every shipped question offers 2-4 answers (locked in
    // ui-scale.config.spec.ts against the i18n pack itself).
    expect(count, `${label}: the quiz rendered no answers`).toBeGreaterThanOrEqual(2);
    expect(count, label).toBeLessThanOrEqual(4);

    // .menu-region can scroll — the safety valve for a box too short
    // to hold the pair, which a real phone's device-aspect canvas
    // strip is. At these sizes nothing should need it: every
    // answer must be inside the scroll region AND a real tap target.
    expect(region, `${label}: .menu-region not rendered`).not.toBeNull();
    const problems = await page.evaluate(() => {
        const scroller = document.querySelector('app-personality-quiz-overlay .menu-region');
        if (!scroller) return ['.menu-region missing'];
        const bounds = scroller.getBoundingClientRect();
        return [...document.querySelectorAll('[role="option"]')].flatMap(el => {
            const r = el.getBoundingClientRect();
            const text = (el.textContent ?? '').trim();
            const found: string[] = [];
            if (r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1) {
                found.push(`"${text}" is scrolled out of the answer panel`);
            }
            // WCAG 2.2 SC 2.5.8. The row height is design px x
            // --ui-scale, so on a phone it is the
            // --lib-game-menu-item-min-height conversion (not the
            // item padding) that holds this up.
            if (r.height < 24) {
                found.push(`"${text}" is ${r.height.toFixed(1)}px tall (SC 2.5.8: 24)`);
            }
            return found;
        });
    });
    expect(problems, `${label}: ${problems.join('; ')}`).toEqual([]);
}

/** The quiz-fit matrix, on the question the quiz opened on. */
async function expectDockFitsEverywhere(page: Page): Promise<void> {
    await settleAt(page, PHONE);
    await expectDockFits(page, PHONE.label);

    // The iPad as a window first: the container touch has to match.
    await settleAt(page, IPAD);
    const windowed = await gameContainer(page);
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await expect
            .poll(() => page.evaluate(query => matchMedia(query).matches, TOUCH_QUERY), {
                message: 'touch emulation did not reach the touch-device query',
            })
            .toBe(true);
        // The portrait touch layout: the container pinned to the top, the
        // virtual deck beneath it. Its size is the claim the case rests on.
        await expect.poll(async () => (await gameContainer(page)).y).toBeLessThan(1);
        await settled(page, IPAD.width);
        const touched = await gameContainer(page);
        expect(
            { width: touched.width, height: touched.height },
            'a touch iPad no longer gets the container a window does — give it a cold hasTouch context',
        ).toEqual({ width: windowed.width, height: windowed.height });
        await expectDockFits(page, `${IPAD.label}, touch`);
    } finally {
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
        await cdp.detach();
    }
    await expect.poll(() => page.evaluate(query => matchMedia(query).matches, TOUCH_QUERY)).toBe(false);
    await settleAt(page, DESKTOP);
}

test.describe('personality quiz through the real scenes', () => {
    test.describe.configure({ mode: 'serial' });

    test('fresh profile takes the quiz, gets a starter, and never sees it again', { tag: '@smoke' }, async ({
        game,
    }) => {
        await game.skipWithoutAssets();
        await game.freshSave(async page => {
            // Fresh profile: quiz pending, empty roster
            expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(
                false,
            );
            expect(await page.evaluate(() => (window as any).__pmdTestApi.getRoster())).toHaveLength(0);

            // Main menu is a DOM lib-game-menu — Play routes into the quiz (doc 09 §4)
            await page.getByRole('option', { name: /^play$/i }).click();
            await page.waitForFunction(
                () => (window as any).__pmdTestApi.currentScene() === 'PersonalityQuizScene',
                undefined,
                { timeout: 30_000 },
            );
            await expect(page.locator('app-personality-quiz-overlay lib-game-menu')).toBeVisible({
                timeout: 30_000,
            });

            // The length choice comes first, Standard preselected; Enter
            // takes it, from the keyboard focus the menu opened with.
            await expectLengthChoice(page);
            await page.screenshot({ path: test.info().outputPath('quiz-length-choice.png') });
            const choice = await quizText(page).textContent();
            await page.keyboard.press('Enter');
            await expect(quizText(page)).not.toHaveText(choice ?? '');

            // The first question, at the phone and the iPad, then back here
            await expectDockFitsEverywhere(page);

            // Answer the questions through the real DOM menu: always pick the
            // first option. Standard asks 10; after the last answer the scene
            // computes the nature and completes the quiz.
            expect(await answerToTheEnd(page)).toBe(10);

            // The nature, then the starter choice: the nature's pair and its
            // newcomer (owner 2026-12-02, 2026-12-22), the first card holding
            // the focus. Keyboard all the way: the arrow walks to the third
            // card, the newcomer, Enter chooses it and asks "Start as …?" with Yes focused,
            // "Choose again" takes that back (a mis-press is never final),
            // and Enter on Yes makes it the starter.
            const natureSaid = await readStory(page, starterChoice(page));
            expect(natureSaid.join('\n')).toMatch(/your nature is/i);
            const cards = starterChoice(page).locator('.card');
            await expect(cards).toHaveCount(3);
            await expect(starterChoice(page)).toContainText(/suits these three\. Which one are you\?/);
            await expect(cards.nth(0)).toBeFocused();
            await expectCardsFit(page, '1280x720 cards');
            const verdict = (await page.evaluate(() => (window as any).__pmdTestApi.getProfile())).quizNature as string;
            const newcomer = NEWCOMERS[verdict];
            await expect(cards.nth(2)).toHaveAttribute('data-species', newcomer.species);
            await expect(cards.nth(2)).toHaveAttribute('data-gender', newcomer.gender);
            const chosen = newcomer.species;
            await page.keyboard.press('ArrowRight');
            await expect(cards.nth(1)).toBeFocused();
            await page.keyboard.press('ArrowRight');
            await expect(cards.nth(2)).toBeFocused();
            await page.keyboard.press('Enter');
            const yes = starterChoice(page).getByRole('button', { name: /yes/i });
            await expect(yes).toBeFocused();
            await expect(starterChoice(page)).toContainText(`Start as ${chosen}?`);
            await starterChoice(page).getByRole('button', { name: /choose again/i }).click();
            await expect(yes).toHaveCount(0);
            await expect(cards.nth(2)).toBeFocused();
            await page.keyboard.press('Enter');
            await expect(yes).toBeFocused();
            await page.keyboard.press('Enter');

            // Who the player now is, then the line saying the quiz can be
            // retaken at the tent (owner 2026-11-28).
            const revealSaid = await readStory(page, partnerPick(page));
            expect(revealSaid.join('\n')).toContain(chosen);
            expect(revealSaid.join('\n')).toMatch(
                /retake the quiz later at the Quiz Tent on the Guild Grounds/,
            );

            // First quiz continues into the one-time partner pick (doc 13 §2),
            // and the choice is mandatory. That the starter is never offered is
            // partner-select-dialog.component.spec.ts's: the grid is paged, so
            // this page could only ever see the first page of cards.
            const partnerDialog = partnerPick(page);
            await expect(partnerDialog).toBeVisible({ timeout: 15_000 });
            const starter = (
                await page.evaluate(() => (window as any).__pmdTestApi.getRoster())
            ).find((r: { partySlot: number }) => r.partySlot === 0).species as string;
            expect(starter).toBe(chosen);
            await partnerDialog.locator('.card').first().click();
            await partnerDialog.getByRole('button', { name: /team up/i }).click();

            // The roster write is async — poll until the partner lands.
            // (NOT waitForFunction with an async predicate: the pending Promise
            // is itself truthy, so it would return before the write finishes.)
            await expect(async () => {
                const count = await page.evaluate(
                    async () => (await (window as any).__pmdTestApi.getRoster()).length,
                );
                expect(count).toBe(2);
            }).toPass({ timeout: 15_000 });

            // Starter leads the roster; the partner fills the next party slot
            // (RxDB find order isn't guaranteed — match by slot, not index)
            const roster = await page.evaluate(() => (window as any).__pmdTestApi.getRoster());
            expect(roster).toHaveLength(2);
            const leader = roster.find((r: { partySlot: number }) => r.partySlot === 0);
            const partner = roster.find((r: { partySlot: number }) => r.partySlot > 0);
            expect(leader.species).toBe(starter);
            expect(partner).toBeDefined(); // partner is in the party
            expect(partner.species).not.toBe(leader.species);
            const profile = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
            // The newcomer is saved with the table's nature and gender.
            expect(profile.quizNature).toBe(verdict);
            expect(leader).toEqual(expect.objectContaining({ quizNature: verdict, gender: newcomer.gender }));

            // The first run hands off to the beach, and the cold open's first
            // subtitle comes up on black
            await page.waitForFunction(
                () => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene',
                undefined,
                { timeout: 60_000 },
            );
            await expect(page.locator('app-story-text-dialog')).toContainText(/waves/i, {
                timeout: 30_000,
            });

            // Reload: quizCompletedAt persists, so Play skips the quiz entirely —
            // and lands on the beach again, because the cold open is still owed
            await openApp(page);
            expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(
                true,
            );
            await page.getByRole('option', { name: /^play$/i }).click();
            await page.waitForFunction(
                () => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene',
                undefined,
                { timeout: 60_000 },
            );
            await expect(page.locator('app-personality-quiz-overlay')).toHaveCount(0);
        });
    });
    test('a press before the menu blip has loaded still works, and reports nothing', async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        const isConfirmBlip = (url: URL) => url.pathname.endsWith('/sound/menu/Confirm.mp3');
        // 'refuse' while the save's boot runs, so the preloader gives up on
        // menuConfirm and menuClick; 'hold' once on the menu, so the late
        // load hangs the way a stalled link does; 'pass' for the closing boot.
        let mode: 'refuse' | 'hold' | 'pass' = 'refuse';
        const held: Route[] = [];
        const onBlip = (route: Route) => {
            if (mode === 'refuse') return route.abort('failed');
            if (mode === 'hold') return void held.push(route);
            return route.fallback();
        };
        const reports: string[] = [];
        const onConsole = (message: { type(): string; text(): string }) => {
            if (message.type() === 'error' && message.text().includes('[crash-report]')) reports.push(message.text());
        };
        const onPageError = (error: Error) => reports.push(`pageerror: ${error.message}`);
        await page.route(isConfirmBlip, onBlip);
        try {
            await game.freshSave(async page => {
                expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(false);
                // The body starts before the boot is done. The menu is up once
                // the preloader has given up on the refused file (its retries
                // are 1 + 3 + 9 s); holding any earlier would hold THOSE.
                const play = page.getByRole('option', { name: /^play$/i });
                await expect(play).toBeVisible({ timeout: 45_000 });
                mode = 'hold';
                page.on('console', onConsole);
                page.on('pageerror', onPageError);

                // Play: the main menu's blip is missing, and the press still routes.
                await play.click();
                await page.waitForFunction(
                    () => (window as any).__pmdTestApi.currentScene() === 'PersonalityQuizScene',
                    undefined,
                    { timeout: 30_000 },
                );
                // Standard, by click: that press has no blip either.
                await expectLengthChoice(page);
                await quizOptions(page).first().click();
                // The blip's late load is out, and the link is sitting on it.
                await expect.poll(() => held.length, { message: 'no late load of Confirm.mp3' }).toBeGreaterThan(0);

                // An answer while it is held: the quiz shows its next question.
                const question = page.locator('app-personality-quiz-overlay .menu-overlay-description');
                const answer = page.locator('app-personality-quiz-overlay button').first();
                const first = await question.textContent();
                await answer.click();
                await expect(question, 'the quiz did not advance past a press with no blip').not.toHaveText(first ?? '');
                expect(held, 'one late load per blip, not one per press').toHaveLength(1);

                // The link comes back: the file arrives and the quiz goes on.
                mode = 'pass';
                const arrived = page.waitForResponse(response => isConfirmBlip(new URL(response.url())));
                for (const route of held.splice(0)) await route.fallback();
                expect((await arrived).ok()).toBe(true);
                const second = await question.textContent();
                await answer.click();
                await expect(question).not.toHaveText(second ?? '');

                expect(reports, reports.join('\n')).toEqual([]);
            });
        } finally {
            page.off('console', onConsole);
            page.off('pageerror', onPageError);
            mode = 'pass';
            for (const route of held.splice(0)) await route.fallback().catch(() => undefined);
            await page.unroute(isConfirmBlip, onBlip);
        }
    });
    test('Long asks 25, a reload mid-quiz comes back to a Long quiz, the full starter grid fits, one on it to the choice, and one on the partner pick to the pick', async ({ game }) => {
        await game.skipWithoutAssets();
        try {
            await game.freshSave(async page => {
                const toQuiz = async () => {
                    await page.getByRole('option', { name: /^play$/i }).click();
                    await page.waitForFunction(
                        () => (window as any).__pmdTestApi.currentScene() === 'PersonalityQuizScene',
                        undefined,
                        { timeout: 30_000 },
                    );
                };
                await toQuiz();
                await expectLengthChoice(page);

                // Long, the way a keyboard or a pad reaches it: one step down.
                await page.keyboard.press('ArrowDown');
                await expect(quizOptions(page).nth(1)).toBeFocused();
                await expect(quizText(page)).toContainText(/more settled result/i);
                const choice = await quizText(page).textContent();
                await page.keyboard.press('Enter');
                await expect(quizText(page)).not.toHaveText(choice ?? '');

                // One answer, then the tab reloads in the middle of the quiz.
                const first = await quizText(page).textContent();
                await page.locator('app-personality-quiz-overlay button').first().click();
                await expect(quizText(page)).not.toHaveText(first ?? '');
                await openApp(page);
                expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(false);

                // Play goes straight back into a Long quiz: no second choice,
                // and 25 questions from the top.
                await toQuiz();
                await expect(quizText(page)).not.toContainText(/how long a quiz/i, { timeout: 30_000 });
                expect(await answerToTheEnd(page)).toBe(25);
                expect(
                    await page.evaluate(() => sessionStorage.getItem('pmd-quiz-length-in-progress')),
                    'the finished quiz still claims a length in progress',
                ).toBeNull();

                // The three cards on a phone, upright and on its side: none
                // clipped, and upright the arrow walks down all three.
                // Then "None of these, let me choose" (owner 2026-12-02):
                // every starter, the cursor on the first, the nature's three
                // marked.
                await readStory(page, starterChoice(page));
                // The host shows a frame before its cards render: wait for both.
                await expect(starterChoice(page).locator('.card')).toHaveCount(3);
                await settleAt(page, PHONE);
                await expectCardsFit(page, `${PHONE.label} cards`);
                await expect(starterChoice(page).locator('.card').nth(0)).toBeFocused();
                for (const card of [1, 2]) {
                    await page.keyboard.press('ArrowDown');
                    await expect(starterChoice(page).locator('.card').nth(card)).toBeFocused();
                }
                await settleAt(page, PHONE_SIDEWAYS);
                await expectCardsFit(page, `${PHONE_SIDEWAYS.label} cards`);
                await settleAt(page, DESKTOP);
                // A suggested card's confirm step asks Male or Female too
                // (player report 2026-12-27): all of it fits everywhere, and
                // on a computer the cards stay whole above it.
                await starterChoice(page).locator('.card').first().click();
                await expect(starterChoice(page).getByRole('button', { name: /yes/i })).toBeFocused();
                await expectCardsFit(page, '1280x720 cards, confirming');
                for (const size of [{ label: '1280x720', ...DESKTOP }, PHONE, PHONE_SIDEWAYS]) {
                    await settleAt(page, size);
                    await expectGenderChoiceFits(page, `${size.label} card confirm`);
                    await page.screenshot({ path: test.info().outputPath(`card-confirm-${size.width}x${size.height}.png`) });
                }
                await settleAt(page, DESKTOP);
                await starterChoice(page).getByRole('button', { name: /choose again/i }).click();
                await expect(starterChoice(page).locator('.card').first()).toBeFocused();
                const suited = await starterChoice(page).locator('.card').evaluateAll(cards =>
                    cards.map(card => card.getAttribute('data-species')));
                const neither = starterChoice(page).getByRole('button', { name: /none of these, let me choose/i });
                await neither.click();
                await expect(starterChoice(page)).toContainText('None of these feel like you? Choose for yourself.');
                await expect(starterTiles(page).first()).toBeFocused();
                // Off the grid: a tile a resize slides under the mouse takes the cursor.
                await page.mouse.move(1, 1);
                await expectComputerGridFull(page, '1280x720 grid');
                for (const laptop of LAPTOPS) {
                    await settleAt(page, laptop);
                    await expectComputerGridFull(page, `${laptop.label} grid`);
                }
                await settleAt(page, DESKTOP);
                // Picking never re-pages it: the question's row is the hint's height.
                await expect(starterTiles(page).first()).toBeFocused();
                await page.keyboard.press('Enter');
                await expect(starterChoice(page).getByRole('button', { name: /yes/i })).toBeFocused();
                await expectComputerGridFull(page, '1280x720 grid, confirming');
                await starterChoice(page).getByRole('button', { name: /choose again/i }).click();
                await expectComputerGridFull(page, '1280x720 grid again');
                // Every one, by the arrow key alone: across rows and pages.
                // The nature's three say "Suggested for you", and no other does.
                // Each press waits for its tile: a page turn renders the next
                // page before the focus lands on it.
                const suggested: string[] = [];
                for (let i = 0; i < STARTERS.length; i++) {
                    await expect.poll(() => focusedSpecies(page), { message: `tile ${i}` }).toBe(STARTERS[i]);
                    if (/suggested for you/i.test(await page.evaluate(() => document.activeElement?.textContent ?? ''))) {
                        suggested.push(STARTERS[i]);
                    }
                    if (i < STARTERS.length - 1) await page.keyboard.press('ArrowRight');
                }
                expect(suggested.sort()).toEqual([...suited].sort());
                // The phone, browsing and confirming: nothing clipped, the
                // focus in view, Yes on screen.
                await settleAt(page, PHONE);
                await expectStarterGridFits(page, `${PHONE.label} grid`);
                const listWindow = starterChoice(page).locator('.grid');
                const browsing = await listWindow.getAttribute('data-pmd-icon-window');
                await page.keyboard.press('Enter');
                await expect(starterChoice(page).getByRole('button', { name: /yes/i })).toBeFocused();
                await expectStarterGridFits(page, `${PHONE.label} confirm`);
                await expectGenderChoiceFits(page, `${PHONE.label} confirm`);
                // The question must not cost the list a row: a list that
                // re-chunks takes the focus back from Yes.
                expect(await listWindow.getAttribute('data-pmd-icon-window'), 'choosing re-paged the list').toBe(browsing);
                await expect(starterChoice(page).getByRole('button', { name: /yes/i })).toBeFocused();
                const female = starterChoice(page).getByRole('button', { name: 'Female', exact: true });
                await page.keyboard.press('ArrowLeft');
                await expect(female).toBeFocused();
                // Turned on its side and back: the footer scrolls with the list
                // there, and the button that had the focus keeps it, in view.
                await settleAt(page, PHONE_SIDEWAYS);
                await expectListReachable(page, `${PHONE_SIDEWAYS.label} confirm`);
                await expectGenderChoiceFits(page, `${PHONE_SIDEWAYS.label} confirm`);
                await expectQuestionInView(page, `${PHONE_SIDEWAYS.label} turned`);
                await expect(female).toBeFocused();
                await settleAt(page, PHONE);
                await expectStarterGridFits(page, `${PHONE.label} turned back`);
                await expect(female).toBeFocused();
                // A tile chosen on its side, with the list at its top, brings
                // the whole question into view.
                for (const size of PHONES_SIDEWAYS) {
                    await starterChoice(page).getByRole('button', { name: /choose again/i }).click();
                    await settleAt(page, size);
                    await expectListReachable(page, `${size.label} list`);
                    await starterChoice(page).locator('.frame-column').evaluate(column => column.scrollTo(0, 0));
                    await page.keyboard.press('Enter');
                    await expect(starterChoice(page).getByRole('button', { name: /yes/i })).toBeFocused();
                    await expectQuestionInView(page, `${size.label} chosen`);
                }
                await starterChoice(page).getByRole('button', { name: /choose again/i }).click();
                await settleAt(page, DESKTOP);
                // Back: the three cards again, the first holding the focus.
                await starterChoice(page).getByRole('button', { name: /^back$/i }).click();
                await expect(starterChoice(page).locator('.card')).toHaveCount(3);
                await expect(starterChoice(page).locator('.card').first()).toBeFocused();

                // The tab reloads on the grid: the verdict is saved, no
                // starter yet, and Play comes back to the nature and the same
                // three Pokémon.
                await neither.click();
                await expect(starterTiles(page).first()).toBeFocused();
                await openApp(page);
                expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(true);
                expect(await page.evaluate(() => (window as any).__pmdTestApi.getRoster())).toHaveLength(0);
                await toQuiz();
                await readStory(page, starterChoice(page));
                await expect(starterChoice(page).locator('.card')).toHaveCount(3);
                expect(await starterChoice(page).locator('.card').evaluateAll(cards =>
                    cards.map(card => card.getAttribute('data-species')))).toEqual(suited);
                expect(suited).toHaveLength(3);
                const verdict = (await page.evaluate(() => (window as any).__pmdTestApi.getProfile())).quizNature;
                expect(verdict).toBeTruthy();
                // One from the grid, outside the three. Eevee, Vulpix and Skitty
                // sit in the table's female column, so the tile says Female
                // (owner 2026-12-02), and the confirm step starts there. The
                // player makes it Male (owner 2026-12-23) by keyboard: Left
                // from Yes, past Female.
                const chosen = ['Eevee', 'Vulpix', 'Skitty'].find(species => !suited.includes(species))!;
                await neither.click();
                await expect(starterTiles(page).first()).toBeFocused();
                for (let i = 0; STARTERS[i] !== chosen; i++) {
                    await expect.poll(() => focusedSpecies(page)).toBe(STARTERS[i]);
                    await page.keyboard.press('ArrowRight');
                }
                await expect.poll(() => focusedSpecies(page)).toBe(chosen);
                const tile = starterChoice(page).locator(`[data-species="${chosen}"]`);
                await expect(tile).toHaveAttribute('data-gender', 'F');
                await expect(tile.locator('.gender-icon')).toHaveText('♀');
                await page.keyboard.press('Enter');
                await expect(starterChoice(page)).toContainText(`Start as ${chosen}?`);
                const yes = starterChoice(page).getByRole('button', { name: /yes/i });
                await expect(yes).toBeFocused();
                const male = starterChoice(page).getByRole('button', { name: 'Male', exact: true });
                await expect(female).toHaveAttribute('aria-pressed', 'true');
                await page.keyboard.press('ArrowLeft');
                await expect(female).toBeFocused();
                await page.keyboard.press('ArrowLeft');
                await expect(male).toBeFocused();
                await page.keyboard.press('Enter');
                await expect(male).toHaveAttribute('aria-pressed', 'true');
                await expect(female).toHaveAttribute('aria-pressed', 'false');
                await expect(starterChoice(page).locator('.question .gender-icon')).toHaveText('♂');
                await expect(tile).toHaveAttribute('data-gender', 'M');
                await yes.click();
                await expect(starterChoice(page)).toHaveCount(0);

                // The tab reloads on the partner pick (player report, launch
                // day 2026-12-02: the game then skipped the tutorial and the
                // Partner). The result is saved, the Partner is not, and Play
                // comes back to the reveal and the pick, not to the square.
                const partnerDialog = partnerPick(page);
                await readStory(page, partnerDialog);
                await openApp(page);
                expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(true);
                const roster = await page.evaluate(() => (window as any).__pmdTestApi.getRoster());
                expect(roster.map((r: { species: string }) => r.species)).toEqual([chosen]);
                expect(roster[0].gender).toBe('M');
                // A starter outside the three carries no nature: the verdict
                // named three other Pokémon (player report 2026-12-02, "Pikachu
                // as Sassy"), so the hero has none and the resumed reveal
                // names only the starter.
                expect(roster[0].quizNature).toBeUndefined();
                expect((await page.evaluate(() => (window as any).__pmdTestApi.getProfile())).quizNature).toBeNull();
                await toQuiz();
                const resumed = await readStory(page, partnerDialog);
                expect(resumed.join('\n')).not.toMatch(/your nature is/i);
                expect(resumed.join('\n')).toContain(chosen);
                await partnerDialog.locator('.card').first().click();
                await partnerDialog.getByRole('button', { name: /team up/i }).click();
                // …and the first run goes on to the beach with its Partner.
                await page.waitForFunction(
                    () => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene',
                    undefined,
                    { timeout: 60_000 },
                );
                expect(await page.evaluate(() => (window as any).__pmdTestApi.getRoster())).toHaveLength(2);
            });
        } finally {
            // Never leave a length in progress for the next test's quiz.
            await game.page.evaluate(() => sessionStorage.removeItem('pmd-quiz-length-in-progress'));
        }
    });
});
