import { expect, type Locator } from '@playwright/test';

/**
 * Press an answer of a question about the save until it is taken. One that
 * has just come up ignores every press for a moment
 * (`BALANCE.confirmGraceMs`), and a spec can be quicker than that.
 */
export async function answerSaveQuestion(answer: Locator): Promise<void> {
    await expect(async () => {
        if (await answer.isVisible()) await answer.click({ timeout: 1_000 });
        await expect(answer).toBeHidden({ timeout: 1_000 });
    }).toPass();
}
