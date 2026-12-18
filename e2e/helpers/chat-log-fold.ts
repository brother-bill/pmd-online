import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect } from '@playwright/test';
import EN from '../../public/i18n/en.json';

/** The pages whose log `foldChatLog` folded, until `unfoldChatLog` puts it back. */
const foldedBy = new WeakSet<Page>();

/**
 * The resting chat log folded the way a player folds it, and unfolded again
 * when the test is over.
 *
 * Off a floor the docked log used to fade to its footer after
 * `BALANCE.chatIdleFadeMs` whatever its fold, so a spec clicking the canvas
 * in the bottom-left corner (the café's chef table, the Stadium's doorway)
 * found it clear. Since #6941 (owner 2026-12-17: "While expanded it must not
 * collapse after inactivity") only a FOLDED log fades, so an expanded one
 * stays over that corner, and so does `elementFromPoint`. A player there
 * folds it with the corner arrow, and so does `foldChatLog`: the real
 * button, which takes no focus (its mousedown is canceled), so nothing in
 * the panel holds the fade off. The caller waits for what it needs
 * uncovered (the fade is a real-time `chatIdleFadeMs` after the fold), as
 * `elementFromPoint` reads it.
 *
 * The fold is a stored preference (`dungeonHudPrefs().log`, one fold for the
 * square and the floor) that `__pmdTestApi.resetGame` does not clear, so a
 * spec that folds it registers `unfoldChatLog` in its `afterEach`, or the
 * next test on the shared page starts with a folded log (the moved-chat
 * probe in `ui-scale-probe` then reads a folded height). It is not put back
 * inside the test: the log is not drawn while a story box, the café's shift
 * or a scene handoff holds the screen, so there is often no arrow to press
 * until the test has ended back on the Guild Grounds.
 */
export async function foldChatLog(page: Page): Promise<void> {
    const { collapse, expand } = arrows(page);
    // Already folded, or no docked log at all: nothing to do or undo.
    if ((await collapse.count()) === 0 || !(await collapse.first().isVisible())) return;
    await collapse.first().click();
    await expect(expand.first(), 'the chat log did not fold').toBeVisible();
    foldedBy.add(page);
}

/**
 * Unfolds the log `foldChatLog` folded on `page`, once it is drawn again;
 * nothing when it folded nothing. After a failed test it is best effort: the
 * failure is the one to report, and a page left mid-scene may never draw
 * the log.
 */
export async function unfoldChatLog(page: Page, testInfo: TestInfo): Promise<void> {
    if (!foldedBy.delete(page) || page.isClosed()) return;
    const put = async () => {
        const { collapse, expand } = arrows(page);
        await expect(expand.first(), 'the folded chat log never came back to unfold').toBeVisible({ timeout: 15_000 });
        await expand.first().click();
        await expect(collapse.first(), 'the chat log did not unfold again').toBeVisible();
    };
    if (testInfo.status === testInfo.expectedStatus) await put();
    else await put().catch(() => undefined);
}

function arrows(page: Page): { collapse: Locator; expand: Locator } {
    const dock = page.locator('app-hud-dock');
    return {
        collapse: dock.getByRole('button', { name: EN.dungeon.hud.log.collapse, exact: true }),
        expand: dock.getByRole('button', { name: EN.dungeon.hud.log.expand, exact: true }),
    };
}
