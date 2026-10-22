import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';

/**
 * Persistence e2e (doc 11 §4 quiz/persistence flows): the real app in a
 * real browser with real IndexedDB. Uses the dev-only window.__pmdTestApi
 * hook (doc 11 §1) to assert game state instead of pixel-guessing.
 *
 * The reload is the assertion, and it is a real one: `openApp` is a `goto`
 * on the shared page, so everything after it is a new Angular, RxDB open and
 * Phaser boot over the same IndexedDB a returning player's browser keeps. A save that survives `resetGame` would prove nothing about
 * a save that survives the browser; a save that survives a reload does. What
 * it does NOT need is a cold context: that bought a second boot before the
 * one under test, and a fresh IndexedDB that `resetSave` gives the shared
 * page in place. The fixture's next reset walks in from the main menu this
 * leaves behind (`helpers/fixtures.ts`).
 *
 * ONE reload for every collection, because the reload is the only thing
 * here a unit spec cannot do. This used to be three tests and six page loads
 * (the quiz pair, the money/bag pair and `mission-board.spec.ts`); what each
 * write MEANS is unit-pinned — the quiz rules (doc 09 §4) in the quiz specs,
 * the mission ledger's accept/duplicate/claim rules in `mission-ledger.spec.ts`,
 * and the board's real Accept button in `hub.spec.ts`.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

test.describe('save persistence (RxDB through a real browser)', () => {
    test('the starter, money, bag and an accepted mission all survive a reload', { tag: '@smoke' }, async ({ game }) => {
        const { page } = game;

        // A fresh install's save, not the fixture's: no starter, no beats.
        // The arrangement below is written on the live page, so the reload
        // is the only thing between the writes and the reads.
        await page.evaluate(() => (window as any).__pmdTestApi.resetSave());

        // Fresh profile: quiz pending
        expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(false);

        // Shortcut the quiz (doc 09 §4 rules are unit-tested; e2e covers persistence)
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
        expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(true);

        const roster = await page.evaluate(() => (window as any).__pmdTestApi.getRoster());
        expect(roster).toHaveLength(1);
        expect(roster[0].species).toBe('Charmander');
        expect(roster[0].partySlot).toBe(0); // starter is the leader

        await page.evaluate(() => (window as any).__pmdTestApi.earnMoney(1234));
        await page.evaluate(() => (window as any).__pmdTestApi.addToBag('oran_berry', 3));
        const missionId = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            const board = api.todaysBoard();
            const result = await api.acceptMission(board[0]);
            return result === 'accepted' ? (board[0].id as string) : `not accepted: ${result}`;
        });
        expect(missionId).not.toMatch(/^not accepted/);

        // Reload: IndexedDB persistence carries everything across sessions
        await openApp(page);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.isQuizCompleted())).toBe(true);
        const rosterAfter = await page.evaluate(() => (window as any).__pmdTestApi.getRoster());
        expect(rosterAfter[0].species).toBe('Charmander');

        const profile = await page.evaluate(() => (window as any).__pmdTestApi.getProfile());
        expect(profile.money).toBeGreaterThanOrEqual(1234);
        const bag = await page.evaluate(() => (window as any).__pmdTestApi.getBag());
        expect(bag.find((e: { itemId: string }) => e.itemId === 'oran_berry')?.qty).toBe(3);

        const missions = await page.evaluate(() => (window as any).__pmdTestApi.getMissions());
        expect(
            missions.some(
                (m: { id: string; status: string }) => m.id === missionId && m.status === 'accepted',
            ),
        ).toBe(true);
    });
});
