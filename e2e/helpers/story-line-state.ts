/*
 * The page side of `advanceReadyLine` (`tutorial-story.ts`), on its own with
 * no imports: it is serialised into the page by `page.evaluate` /
 * `page.waitForFunction`, so it may close over nothing, and a unit spec can
 * read it against a hand-built box (`src/testing/story-line-state.spec.ts`).
 */

/** A captured story line: its box, the line, its text then, and its Continue. */
export interface LineOwner {
    box: Element | null;
    line: Element | null;
    before: string | null;
    button: Element | null;
}

/** What `want: 'read'` answers. */
export interface LineRead {
    progressed: boolean;
    ready: boolean;
    before: string | null;
}

/**
 * Read in the page: has this Continue stopped owning its line (a choice, a new
 * line, a retired or idle box), and has the line finished typing? `want`
 * turns it into the predicate a press waits on: `typed` after the press that
 * finishes the crawl, `answered` after the press that acknowledges the line
 * (consecutive identical lines can reuse every DOM node and text, so a ready
 * line restarting its typewriter is a new generation too).
 */
export function lineState({ owner, want }: { owner: LineOwner; want: 'read' | 'typed' | 'answered' }) {
    const { box, line, before, button } = owner;
    const progressed = !box?.isConnected || document.querySelector('app-story-text-dialog') !== box ||
        !line?.isConnected || box.querySelector('.story-line-sizer') !== line ||
        line.getAttribute('data-text') !== before || !!box.querySelector('.choice-option') ||
        !button?.isConnected || box.querySelector('button.advance-hint') !== button;
    const ready = !progressed && button!.classList.contains('ready');
    if (want === 'typed') return progressed || ready;
    if (want === 'answered') return progressed || !ready;
    const read: LineRead = { progressed, ready, before };
    return read;
}
