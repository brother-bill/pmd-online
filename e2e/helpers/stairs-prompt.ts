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
