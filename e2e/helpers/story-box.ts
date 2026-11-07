import { expect, type Page } from '@playwright/test';

/** A painted box, CSS px. */
interface Box {
    name: string;
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** The story box's painted parts and the touch controls they cover. */
export interface StoryBoxOverDeck {
    box: Box[];
    controls: Box[];
    covered: string[];
}

/**
 * In the page: the open story box (its frame and its face, wherever the face
 * is placed) against every touch control (`app-touch-controls`' buttons and
 * the RESTING stick base). `covered` names each control a part of the box
 * overlaps; empty is the pass. Two boxes that only share an edge do not
 * overlap. Serialised into the page, so it closes over nothing.
 */
export function readStoryBoxOverDeck(): StoryBoxOverDeck {
    const painted = (el: Element, name: string) => {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === 'hidden') return null;
        return { name, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const box = Array.from(document.querySelectorAll('app-story-text-dialog app-pmd-dialog-frame, app-story-text-dialog .portrait-frame'))
        .map(el => painted(el, el.classList.contains('portrait-frame') ? 'face' : 'box'))
        .filter(b => b !== null);
    const controls = Array.from(document.querySelectorAll('app-touch-controls button, app-touch-controls .stick-base:not(.planted)'))
        .map(el => painted(el, el.getAttribute('aria-label') ?? el.className.toString()))
        .filter(b => b !== null);
    const covered = controls
        .filter(c => box.some(b => Math.min(b.right, c.right) - Math.max(b.left, c.left) > 0 && Math.min(b.bottom, c.bottom) - Math.max(b.top, c.top) > 0))
        .map(c => c.name);
    return { box, controls, covered };
}

/**
 * In the page, polled each frame: true once the story box and the deck read
 * the same on two frames running (the entry animation scales the pane; a
 * resize moves the deck, then the band the deck publishes, then the box).
 */
export function storyBoxAndDeckSettled(): boolean {
    const w = window as unknown as { __storyDeckSignature?: string };
    const parts = Array.from(document.querySelectorAll('app-story-text-dialog app-pmd-dialog-frame, app-touch-controls button, app-touch-controls .stick-base'));
    const signature = JSON.stringify([
        innerWidth,
        innerHeight,
        parts.length,
        ...parts.map(el => {
            const r = el.getBoundingClientRect();
            return [r.left, r.top, r.width, r.height].map(Math.round);
        }),
    ]);
    const same = w.__storyDeckSignature === signature && parts.length > 0;
    w.__storyDeckSignature = signature;
    return same;
}

/**
 * Open a story box (`__pmdTestApi.sayStory`) on the touch deck at the page's
 * current viewport, assert it covers no touch control, and close it.
 */
export async function expectStoryBoxClearOfDeck(page: Page, where: string): Promise<void> {
    await page.evaluate(() =>
        (window as unknown as { __pmdTestApi: { sayStory(lines: string[]): boolean } }).__pmdTestApi.sayStory([
            'The guild is just up the hill, past the square. Talk to Chatot when you are ready to sign up.',
        ]),
    );
    const box = page.locator('app-story-text-dialog');
    await expect(box).toBeVisible();
    await page.waitForFunction(storyBoxAndDeckSettled, undefined, { polling: 'raf' });
    const read = await page.evaluate(readStoryBoxOverDeck);
    expect(read.controls.length, `${where}: no touch deck on screen`).toBeGreaterThan(0);
    expect(read.box.length, `${where}: no story box painted`).toBeGreaterThan(0);
    expect(read.covered, `${where}: the story box ${JSON.stringify(read.box)} covers touch controls`).toEqual([]);
    // Opened as flavour text is (dismissable), so ESC closes it.
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
}
