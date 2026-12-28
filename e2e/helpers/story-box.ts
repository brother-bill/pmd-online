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
 * the RESTING stick base) and the chat's icon in the HUD dock. `covered` names each control a part of the box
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
    const controls = Array.from(document.querySelectorAll('app-touch-controls button, app-touch-controls .stick-base:not(.planted), app-hud-dock button.chat-icon'))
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

/** What `readPartyChoiceFit` measures in the open story box. */
export interface PartyChoiceFit {
    /** Each choice button, and whether it is painted inside the frame's visible body. */
    options: { label: string; inside: boolean }[];
    /** The vote readout's lines under the choices (`.party-status`), by class. */
    lines: string[];
    /** Every scroller in the box whose content overflows it, with by how much. */
    overflowing: { name: string; overflowPx: number }[];
    /** The focused element, when it is a choice, and its ring (on-screen px). */
    focused: { label: string; outlineStyle: string; outlineWidth: number; outlineColor: string } | null;
}

/**
 * In the page: whether the open party choice fits its story box. Every
 * element under the box that scrolls (overflow auto or scroll) must hold its
 * content without scrolling, and every choice button must lie inside the
 * frame and inside the viewport. Serialised into the page.
 */
export function readPartyChoiceFit(): PartyChoiceFit {
    const root = document.querySelector('app-story-text-dialog');
    const frame = root?.querySelector('app-pmd-dialog-frame')?.getBoundingClientRect();
    const overflowing: PartyChoiceFit['overflowing'] = [];
    for (const el of Array.from(root?.querySelectorAll('*') ?? [])) {
        const { overflowY } = getComputedStyle(el);
        if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
        const over = el.scrollHeight - el.clientHeight;
        if (over > 1) overflowing.push({ name: `${el.tagName.toLowerCase()}.${el.className}`, overflowPx: over });
    }
    const options = Array.from(root?.querySelectorAll<HTMLElement>('.choice-option') ?? []).map(el => {
        const r = el.getBoundingClientRect();
        const inside = !!frame && r.top >= frame.top - 0.5 && r.bottom <= frame.bottom + 0.5 &&
            r.top >= 0 && r.bottom <= innerHeight + 0.5;
        return { label: el.textContent?.trim() ?? '', inside };
    });
    const lines = Array.from(root?.querySelector('.choice-list + .party-status')?.children ?? []).map(el => el.className);
    const active = document.activeElement as HTMLElement | null;
    // The ring in on-screen px: inside the zoomed pane the computed outline
    // is in the element's own un-zoomed units (ui-scale-probe's PAD_STEP).
    const zoom = (active as (HTMLElement & { currentCSSZoom?: number }) | null)?.currentCSSZoom ?? 1;
    const focused = active?.classList.contains('choice-option')
        ? {
            label: active.textContent?.trim() ?? '',
            outlineStyle: getComputedStyle(active).outlineStyle,
            outlineWidth: Math.round(Number.parseFloat(getComputedStyle(active).outlineWidth) * zoom * 100) / 100,
            outlineColor: getComputedStyle(active).outlineColor,
        }
        : null;
    return { options, lines, overflowing, focused };
}

/**
 * Both options inside the box, and nothing in it scrolling, once the frame
 * has come to rest. Polled: the frame holds its height through a quiet spell
 * after its content changes and then eases (`FrameHeightSmoother`), and a
 * held frame overflows for that moment by design. A box that never fits
 * fails with what it last measured.
 */
async function expectFits(page: Page, where: string): Promise<void> {
    await expect
        .poll(async () => {
            const fit = await page.evaluate(readPartyChoiceFit);
            return { overflowing: fit.overflowing, outside: fit.options.filter(o => !o.inside).map(o => o.label) };
        }, { message: `${where}: the story box scrolls its choices` })
        .toEqual({ overflowing: [], outside: [] });
}

/**
 * R72 (owner): the party vote's lines under a story choice ("0 of 2 have
 * chosen", the seconds left, the wait) once carried the browser's default
 * margins, and the box scrolled its two options out of view at its height
 * cap. Open the Bidoof savings choice as a party choice through the existing
 * `__pmdTestApi.sayStory` (a `StoryLine` built in the page: the hook hands
 * its lines to the box as they are), hold both options inside the box with
 * nothing scrolling and the focused option ringed, pick one by keyboard, hold
 * it again with the waiting line added, then settle the vote, which closes
 * the box.
 */
export async function expectPartyChoiceFits(page: Page, where: string): Promise<void> {
    await page.evaluate(() => {
        const w = window as unknown as {
            __pmdTestApi: { sayStory(lines: unknown[]): boolean };
            __partyProbe?: { voted: number; settle(option: string): void };
        };
        let settle!: (option: string) => void;
        const result = new Promise<string>(resolve => { settle = resolve; });
        const probe = { voted: 0, settle };
        w.__partyProbe = probe;
        const deadlineAt = Date.now() + 60_000;
        w.__pmdTestApi.sayStory([{
            text: 'Take Bidoof’s life savings?',
            speaker: { dexNo: 399, name: 'Bidoof' },
            choice: {
                id: 'savings',
                options: [
                    { key: 'take', label: 'Take it. (270 Poké)' },
                    { key: 'refuse', label: 'Refuse. Keep your savings, Bidoof.' },
                ],
                party: {
                    progress: () => ({ deadlineAt, voted: probe.voted, expected: 2 }),
                    result,
                    choose: () => { probe.voted = 1; },
                },
            },
        }]);
    });
    const box = page.locator('app-story-text-dialog');
    await expect(box).toBeVisible();
    await expect(box.locator('.choice-option')).toHaveCount(2);
    await expectFits(page, where);
    const before = await page.evaluate(readPartyChoiceFit);
    expect(before.lines, `${where}: the vote readout`).toEqual(['party-progress', 'party-time']);
    expect(before.focused, `${where}: no choice has focus`).not.toBeNull();
    expect(before.focused!.outlineStyle, `${where}: the focused choice has no ring`).toBe('solid');
    expect(before.focused!.outlineColor, `${where}: the ring is not --pmd-gold`).toBe('rgb(255, 215, 106)');
    expect(before.focused!.outlineWidth, `${where}: ring under 2px`).toBeGreaterThanOrEqual(2);

    await page.keyboard.press('Enter');
    await expect(box.locator('.party-waiting')).toBeVisible();
    expect((await page.evaluate(readPartyChoiceFit)).lines, `${where}: the vote readout after a pick`)
        .toEqual(['party-progress', 'party-time', 'party-waiting']);
    await expectFits(page, `${where}, after a pick`);

    await page.evaluate(() => (window as unknown as { __partyProbe: { settle(option: string): void } }).__partyProbe.settle('take'));
    await expect(box).toHaveCount(0);
}
