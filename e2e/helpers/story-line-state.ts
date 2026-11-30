/*
 * The page side of `advanceReadyLine` and `readStory` (`tutorial-story.ts`),
 * on its own with no imports: each function is serialised into the page by
 * `page.evaluate` / `page.waitForFunction`, so it may close over nothing, and
 * a unit spec can read it against a hand-built box
 * (`src/testing/story-line-state.spec.ts`).
 *
 * Every answer is a string (or a boolean). A string comes back with the
 * call's own reply; an object would cost a second trip to the page, and on a
 * CI runner a trip is a frame (~200ms).
 *
 * The line a reader owns is held IN the page, on `window.__pmdStoryLine`,
 * from the call that finds it (`awaitStoryLine`, `storyTurnState`) until the
 * next one replaces it, so the waits after a press need no handle passed in.
 */

/**
 * A captured story line: its box, the line, its text then, its serial then
 * (the sizer's `data-line`, which the box bumps for every line it shows),
 * and its Continue.
 */
export interface LineOwner {
    box: Element | null;
    line: Element | null;
    before: string | null;
    serial: string | null;
    button: Element | null;
}

/** What `want: 'read'` answers. */
export interface LineRead {
    progressed: boolean;
    ready: boolean;
    before: string | null;
}

/**
 * What a press waits on:
 *  - `typed`, after the press that finishes the crawl: 'progressed', or
 *    'ready' (Continue is focused again for the acknowledging press), or
 *    'shows:<text>' when `shows` is set and the finished line lacks it;
 *  - `answered`, after the press that acknowledges the line.
 */
export type LineWant = 'read' | 'typed' | 'answered';

/** Where a boss encounter's dialogue ends: a named step, or its outcome. */
export type EncounterEnd = { step: string } | 'outcome';

/**
 * Read in the page: has this Continue stopped owning its line (a choice, a new
 * line, a retired or idle box), and has the line finished typing? `want`
 * turns it into the predicate a press waits on: `typed` after the press that
 * finishes the crawl, `answered` after the press that acknowledges the line.
 *
 * Consecutive identical lines reuse every DOM node and the text (the
 * guardian outro's three boxes of dots), so the line's serial
 * (`data-line`) is what says a new one is up. Watching Continue stop being
 * ready was not enough: the typewriter runs on the wall clock, so on a busy
 * main thread the next line typed out between two frames and the reader
 * waited on a line it had already acknowledged (boss-scene-party, nightly
 * 2026-11-28). A press that lands just as the crawl ends advances the line
 * instead of finishing it, and the serial turns that into 'progressed' too.
 * A line that is not ready is still answered (no serial on an older box).
 *
 * `owner` defaults to the line the last capture stored on the window.
 * `shows`, with `typed`: text the finished line must show, matched the way
 * `toContainText` matches (whitespace collapsed) against the box's rendered
 * text, which holds only what has been typed (the full line is an attribute).
 */
export function lineState({ owner, want, shows }: { owner?: LineOwner; want: LineWant; shows?: string | null }) {
    const { box, line, before, serial, button } = owner ?? (window as any).__pmdStoryLine as LineOwner;
    const progressed = !box?.isConnected || document.querySelector('app-story-text-dialog') !== box ||
        !line?.isConnected || box.querySelector('.story-line-sizer') !== line ||
        line.getAttribute('data-text') !== before || line.getAttribute('data-line') !== serial ||
        !!box.querySelector('.choice-option') ||
        !button?.isConnected || box.querySelector('button.advance-hint') !== button;
    const ready = !progressed && button!.classList.contains('ready');
    if (want === 'typed') {
        if (progressed) return 'progressed';
        if (!ready) return false;
        // The acknowledging press is this Continue's, as `ElementHandle.press`
        // focused it: an Enter on a focused skip button would open the skip.
        if (document.activeElement !== button) (button as HTMLElement).focus();
        const normalise = (text: string) => text.replace(/\s+/g, ' ').trim();
        const shown = normalise(box!.textContent ?? '');
        return shows && !shown.includes(normalise(shows)) ? `shows:${shown}` : 'ready';
    }
    if (want === 'answered') return progressed || !ready;
    const read: LineRead = { progressed, ready, before };
    return read;
}

/**
 * Wait IN the page, frame by frame, for the next story line a press can own,
 * for at most `sliceMs`. Answers:
 *  - 'scene': the scene changed since this wait (`token`) began;
 *  - 'choice': the box is showing replies still to pick, which no press here may pick
 *    (a prompt line still typing, `data-prompt`, is waited on until then);
 *  - 'settled': `beat` is recorded (asked first, then once a slice), or
 *    `encounter` / `opens` answered (below);
 *  - 'waiting': the slice ran out with none of these;
 *  - 'lineless': a Continue with no line text, which a reader must not press;
 *  - 'typing' / 'ready': a line was captured onto the window (box, line, its
 *    text, Continue) and its Continue focused, its crawl running or done;
 *  - 'shows:<text>': as `lineState`'s, for a line already finished.
 *
 * `encounter` also ends the wait on a boss floor's own state
 * (`__pmdTestApi.bossEncounter()`), each frame and before any box: 'settled'
 * once its step is `encounter.step`, or for 'outcome', once the box is gone
 * and the encounter has settled on a fight or a pass. An encounter's dialogue
 * has no beat to wait for, and a gap between two of its batches is not its
 * end (`boss-encounters`, `boss-arena-ambience`).
 *
 * `opens` ends the wait with 'settled', each frame and before any box, once
 * an element matching that selector is in the page: the dialog a talk opens
 * when its last line closes (Marowak's line, then `app-dojo-dialog`). A talk
 * that ends in a dialog records no beat either, and without it the wait for
 * a next line ran on until the test's own budget.
 *
 * One call replaces the scene read, the box wait, the capture, the handle
 * read and the state read that each cost a trip of their own a line.
 */
export async function awaitStoryLine({ token, beat, sliceMs, shows, encounter = null, opens = null }:
    { token: string; beat: string | null; sliceMs: number; shows: string | null;
        encounter?: EncounterEnd | null; opens?: string | null }): Promise<string> {
    const w = window as any;
    const api = w.__pmdTestApi;
    if (w.__pmdStoryWait?.token !== token) w.__pmdStoryWait = { token, scene: api.currentScene() };
    const scene: string = w.__pmdStoryWait.scene;
    if (beat !== null && (await api.getStoryRecord())?.beats?.[`spine.${beat}`] === true) return 'settled';
    const deadline = Date.now() + sliceMs;
    while (true) {
        if (encounter !== null) {
            const state = api.bossEncounter();
            if (encounter === 'outcome'
                ? !document.querySelector('app-story-text-dialog') && !!state?.outcome
                : state?.step === encounter.step) return 'settled';
        }
        if (opens !== null && document.querySelector(opens)) return 'settled';
        if (api.currentScene() !== scene) return 'scene';
        const box = document.querySelector('app-story-text-dialog');
        // Only a reply that can still be picked. An answered question's
        // replies stay up, disabled, while a boss scene lets its box rest and
        // its camera land before the reply (`settleBossSceneForReply`); a
        // press sent to one of those waited for an option that never came
        // back (Zapdos's offer, 2026-11-30). That box is waited out here.
        if (box?.querySelector('.choice-option:not([disabled])')) return 'choice';
        const button = box?.querySelector('button.advance-hint');
        // A prompt line (a question, `data-prompt`) is never pressed: its
        // replies replace Continue the frame its crawl ends, and a press
        // sent to finish the crawl that lands after it picks the first reply
        // (story-act1's plea went to Tiny Woods that way under four workers).
        // So it is waited out here until it answers 'choice'.
        if (box && button && !button.hasAttribute('data-prompt')) {
            const line = box.querySelector('.story-line-sizer');
            const before = line?.getAttribute('data-text') ?? null;
            if (before === null) return 'lineless';
            w.__pmdStoryLine = { box, line, before, serial: line!.getAttribute('data-line'), button };
            if (document.activeElement !== button) (button as HTMLElement).focus();
            if (!button.classList.contains('ready')) return 'typing';
            const normalise = (text: string) => text.replace(/\s+/g, ' ').trim();
            const shown = normalise(box.textContent ?? '');
            return shows && !shown.includes(normalise(shows)) ? `shows:${shown}` : 'ready';
        }
        if (Date.now() >= deadline) return 'waiting';
        await new Promise(resolve => requestAnimationFrame(resolve));
    }
}

/**
 * `readStory`'s question for one turn, as a `waitForFunction` predicate: is a
 * story box showing (and which kind of line), or is the floor quiet, the
 * leader's prompt OPEN with input free? `seen` is the call's own argument
 * object, which the poller keeps across frames: the first check only counts,
 * so the answer always comes from a real rendered frame after the call.
 *
 * Answers 'quiet', 'journal' (its Read the Wiki reply is showing), or, with
 * the line captured as `awaitStoryLine` captures it, 'typing' / 'ready'.
 * Visibility is Playwright's own test (`isVisible`): visible by style and a
 * non-empty box. A box on the coach's Journal tip waits for its replies.
 */
export function storyTurnState(seen: { frames?: number; journalLine: string; readLabel: string }): string | false {
    seen.frames = (seen.frames ?? 0) + 1;
    if (seen.frames === 1) return false;
    const visible = (el: Element | null | undefined): boolean => {
        if (!el) return false;
        const style = getComputedStyle(el);
        if (style.display === 'contents') return Array.from(el.children).some(child => visible(child));
        if ((el as any).checkVisibility && !(el as any).checkVisibility()) return false;
        if (style.visibility !== 'visible') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    };
    const box = document.querySelector('app-story-text-dialog');
    if (visible(box)) {
        const name = (el: Element) => Array.from(el.childNodes)
            .filter(node => !(node instanceof Element && node.getAttribute('aria-hidden') === 'true'))
            .map(node => node.textContent ?? '').join('').replace(/\s+/g, ' ').trim();
        const read = Array.from(box!.querySelectorAll('button')).some(button =>
            (button.getAttribute('aria-label') ?? name(button)) === seen.readLabel && visible(button));
        const line = box!.querySelector('.story-line-sizer');
        const text = line?.getAttribute('data-text') ?? null;
        if (read) return 'journal';
        if (text === seen.journalLine) return false;
        const button = box!.querySelector('button.advance-hint');
        if (!visible(button) || text === null) return false;
        // A prompt line types out untouched, as `awaitStoryLine` leaves it.
        if (button!.hasAttribute('data-prompt')) return false;
        (window as any).__pmdStoryLine = { box, line, before: text, serial: line!.getAttribute('data-line'), button };
        if (document.activeElement !== button) (button as HTMLElement).focus();
        return button!.classList.contains('ready') ? 'ready' : 'typing';
    }
    const api = (window as any).__pmdTestApi;
    const player = api.shopCheckoutDiagnostics()?.scene?.player;
    return !!player && !player.uiCaptured && api.playerPromptOpen() && api.dungeonState().phase === 'player' ? 'quiet' : false;
}
