import { expect, type Page } from '@playwright/test';
import EN from '../../public/i18n/en.json';

/**
 * The floor's own staircase asks before it leaves (#5511): "Proceed to the
 * next floor?", a confirm dialog with Proceed and Cancel (`stairsPrompt`,
 * `TurnEngine.onConfirmStairs`). A party is asked too (ticket
 * stairs-prompt-party), with the vote's countdown in a note while one is open.
 *
 * Found by its title, the English pack's own row, so a spec never matches
 * the hidden or sealed staircase's prompts (those have titles of their own).
 */
export const STAIRS_PROMPT_TITLE: string = EN.story.dungeon.stairs.title;
const PROCEED: string = EN.story.dungeon.stairs.proceed;
const CANCEL: string = EN.story.dungeon.stairs.cancel;

/**
 * The in-page test, run by `stairsPromptOpen`. A `waitForFunction` that reads
 * other state in the same round trip repeats this one line with the title
 * passed in (a page function cannot call one defined out here).
 */
function stairsPromptOpenInPage(title: string): boolean {
    return [...document.querySelectorAll('app-confirm-dialog h2.title')]
        .some(heading => heading.textContent?.trim() === title);
}

/** Is the stairs prompt up right now? */
export function stairsPromptOpen(page: Page): Promise<boolean> {
    return page.evaluate(stairsPromptOpenInPage, STAIRS_PROMPT_TITLE);
}

/** Answer the open stairs prompt, and wait for it to close. */
export async function answerStairsPrompt(page: Page, answer: 'proceed' | 'cancel'): Promise<void> {
    const dialog = page.locator('app-confirm-dialog').filter({
        has: page.getByRole('heading', { name: STAIRS_PROMPT_TITLE, exact: true }),
    });
    await dialog.getByRole('button', { name: answer === 'proceed' ? PROCEED : CANCEL, exact: true }).click();
    await expect(dialog).toBeHidden();
}

/** The four steps a press makes, and where each lands from the leader. */
const STEP_KEYS = [
    { key: 'ArrowRight', dx: 1, dy: 0 },
    { key: 'ArrowLeft', dx: -1, dy: 0 },
    { key: 'ArrowDown', dx: 0, dy: 1 },
    { key: 'ArrowUp', dx: 0, dy: -1 },
] as const;

/** A staircase laid beside the leader, and the press that steps onto it. */
export interface PlacedStairs {
    key: string;
    at: { x: number; y: number };
}

/**
 * Lay an ordinary staircase one step from the leader, on THIS client only
 * (`__pmdTestApi.placeStairs`; stairs are not shared floor state, and a
 * party's vote carries only the floor number). Of the four tiles a press
 * reaches, the one farthest from every `avoid` tile that the leader can
 * step onto: another player's tile, or their staircase, so two players'
 * steps never meet. Throws when none of the four is open.
 */
export async function placeStairsBeside(
    page: Page, avoid: readonly { x: number; y: number }[] = [],
): Promise<PlacedStairs> {
    const placed = await page.evaluate(({ steps, avoid }) => {
        const api = (window as any).__pmdTestApi;
        const at = api.dungeonState().player?.position as { x: number; y: number } | undefined;
        if (!at) return null;
        const away = (dx: number, dy: number) => avoid.length === 0 ? 0 : Math.min(...avoid.map(tile =>
            Math.max(Math.abs(at.x + dx - tile.x), Math.abs(at.y + dy - tile.y))));
        for (const step of [...steps].sort((p, q) => away(q.dx, q.dy) - away(p.dx, p.dy))) {
            const tile = api.placeStairs(step.dx, step.dy) as { x: number; y: number } | null;
            if (tile) return { key: step.key, at: tile };
        }
        return null;
    }, { steps: STEP_KEYS, avoid });
    if (!placed) throw new Error('no open tile beside the leader to lay a staircase on');
    return placed;
}

/** Wait for the stairs prompt in the page; with a bound, false when it ran out. */
function waitForStairsPrompt(page: Page, timeout?: number): Promise<boolean> {
    return page.waitForFunction(
        (title: string) => [...document.querySelectorAll('app-confirm-dialog h2.title')]
            .some(heading => heading.textContent?.trim() === title),
        STAIRS_PROMPT_TITLE,
        timeout === undefined ? {} : { timeout },
    ).then(() => true, error => {
        if (timeout === undefined) throw error;
        return false;
    });
}

/** How long a press may take to be taken before it is pressed again (`stepOntoStairs`'s bound). */
const PRESS_TAKEN_MS = 3_000;

/**
 * Step onto `stairs` with its press and wait for the stairs prompt it asks.
 * Returns the prompt's note: the party vote's countdown while one is open,
 * '' when there is none.
 *
 * The press goes in at the leader's open prompt. One that has not been
 * taken within the retry bound (the prompt still open) is pressed again; one
 * that was taken is the step, and the prompt is waited for on the test's own
 * clock, never pressed twice, since a second press would be the step AFTER
 * the answer.
 */
export async function stepToStairsPrompt(page: Page, stairs: PlacedStairs): Promise<string> {
    for (;;) {
        await page.waitForFunction(() => (window as any).__pmdTestApi.playerPromptOpen() === true);
        await page.keyboard.press(stairs.key);
        const taken = await page.waitForFunction(
            (title: string) => !(window as any).__pmdTestApi.playerPromptOpen() ||
                [...document.querySelectorAll('app-confirm-dialog h2.title')]
                    .some(heading => heading.textContent?.trim() === title),
            STAIRS_PROMPT_TITLE,
            { timeout: PRESS_TAKEN_MS },
        ).then(() => true, () => false);
        if (taken) break;
    }
    await waitForStairsPrompt(page);
    return stairsPromptNote(page);
}

/**
 * Ask the staircase under the leader again (#5511 part 2): Talk, `E`, on the
 * walk-up prompt's `[E] Use the stairs`. Asking spends no turn, and a Talk
 * with no spot prompted yet (the prompt follows the sprite onto the tile)
 * does nothing, so a press the prompt has not answered within the bound is
 * pressed again. Returns the prompt's note, as `stepToStairsPrompt` does.
 */
export async function askStairsAgain(page: Page): Promise<string> {
    do {
        await page.keyboard.press('e');
    } while (!(await waitForStairsPrompt(page, PRESS_TAKEN_MS)));
    return stairsPromptNote(page);
}

/** The open stairs prompt's note ('' without one). */
async function stairsPromptNote(page: Page): Promise<string> {
    const dialog = page.locator('app-confirm-dialog').filter({
        has: page.getByRole('heading', { name: STAIRS_PROMPT_TITLE, exact: true }),
    });
    const note = dialog.locator('.note');
    return (await note.count()) > 0 ? (await note.first().textContent())?.trim() ?? '' : '';
}
