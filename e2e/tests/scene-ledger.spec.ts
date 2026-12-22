import { test, expect } from '../helpers/fixtures';
import type { Locator, Page } from '@playwright/test';
import { HUB_ENTRY_BEATS } from '../helpers/boot';
import { advanceReadyLine } from '../helpers/tutorial-story';

/**
 * The Team Log's scene ledger replays a scene on its stage (owner playtest
 * 2026-11-29: "the scenes should replay the entire cutscene the same way the
 * dev scene editor panel does it"), and changes nothing.
 *
 * What only a browser shows is the seam: the ledger opened the player's way
 * and a row pressed by keyboard, the real save parked over real IndexedDB,
 * the throwaway save written and the scene's own map or arena entered, the
 * real scene code putting its cast on stage, and then the real save imported
 * back and the player walked to where they stood, with the ledger reopened.
 * The save is compared before and after (`exportSave`, the blob the cloud
 * would get), as `story-dev-panel.spec.ts` and `map-browser.spec.ts` do.
 *
 * Two scenes: Team Alakazam passing through the square (a town scene, A1-3)
 * and Bidoof at Tiny Woods (a boss scene: its intro on the arena, the fight
 * won for the replay on the leader's first turn, its outro).
 *
 * And a seen scene's Lines with Suggest on one (#6273), walked by keyboard
 * alone as a guest: Tab to Lines, a line's Suggest, typing, the language
 * changed by key, Send (the sign-in message, and no request leaves),
 * Escape, and focus back on Lines. What each answer says, Back, and the
 * form in a build with no server are `scene-lines-dialog.component.spec.ts`.
 *
 * The list's
 * folding, counts, locked rows and remembered sections are
 * `scene-ledger-dialog.component.spec.ts`; the park, write, put-back and walk
 * home in order are `scene-ledger-stage.service.spec.ts`.
 */

test.describe.configure({ mode: 'serial' });

// Past the guild induction, The Square Remembers opens, and its two scenes
// that push on any square entry (Ampharos's founding ledger, Persian's plot)
// are spent too, so the square is quiet when the ledger opens on it.
test.use({
    resetOptions: {
        beats: [...HUB_ENTRY_BEATS, 'act1.bidoof', 'act1.alakazam-sighting', 'act1.guild-induction', 'square.charter', 'square.plot'],
    },
});

interface ReplayReadout {
    phase: 'staging' | 'playing' | 'returning' | null;
    parked: boolean;
    scene: string | null;
    actors: string[];
}

function replayState(page: Page): Promise<ReplayReadout> {
    return page.evaluate(() => (window as any).__pmdTestApi.sceneReplay());
}

function exportSave(page: Page): Promise<Record<string, unknown>> {
    return page.evaluate(async () => {
        const { savedAt: _savedAt, ...content } = await (window as any).__pmdTestApi.exportSave();
        // Time played is the one thing a replay may add (and it keeps
        // counting while the test looks around), so that field and its
        // row's stamp are left out, as in story-dev-panel.spec.ts.
        const withoutPlaytime = (value: unknown): unknown => {
            if (Array.isArray(value)) return value.map(withoutPlaytime);
            if (value === null || typeof value !== 'object') return value;
            const row = value as Record<string, unknown>;
            const isTownRecords = 'pendingRunReports' in row;
            return Object.fromEntries(
                Object.entries(row)
                    .filter(([key]) => !(isTownRecords && (key === 'playtime' || key === 'updatedAt')))
                    .map(([key, inner]) => [key, withoutPlaytime(inner)]),
            );
        };
        return withoutPlaytime(content) as Record<string, unknown>;
    });
}

function walkerAt(page: Page): Promise<{ x: number; y: number } | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.playerPos());
}

/**
 * The square entered once more on the real save, so `before` is a save the
 * square owes nothing: the warm reset writes its beats with the square
 * already standing, and the next square entry runs the camp ledger pass
 * over them (`SaveService.ensureCampLedger`: `camp.ledger` and the starter's
 * camp), then the once-per-save orphan pass right after it
 * (`SaveService.pruneFreedPokemonRecords`: `roster.freedRecordsPruned`). The
 * replay's walk home is such an entry; those writes are the square's on any
 * entry, not the replay's. Both flags are waited for: reading the save between
 * the two passes failed the nightly of 2026-12-21.
 */
async function settledSave(page: Page): Promise<Record<string, unknown>> {
    expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
    await page.waitForFunction(() => (window as any).__pmdTestApi.playerPos() !== null);
    await expect.poll(async () => {
        const flags = await page.evaluate(() => (window as any).__pmdTestApi.getStoryFlags());
        return flags?.['camp.ledger'] === true && flags?.['roster.freedRecordsPruned'] === true;
    }, { message: "the square's camp ledger and freed-records passes ran" }).toBe(true);
    return exportSave(page);
}

/** The Team Log → Story → Scenes, by keyboard, with Act 1 and `chapter` open. */
async function openLedgerAt(page: Page, chapter: string): Promise<Locator> {
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('log'));
    const log = page.locator('.pmd-dialog-pane').last();
    const scenes = log.locator('[data-testid="team-log-scenes"]');
    const ledger = page.locator('[data-testid="scene-ledger"]');
    // A dialog just opened ignores a confirm for a moment (DialogService's
    // confirm grace), so each press the grace ate is pressed again, until
    // what it opens is there.
    // Each press is bounded (an action inside `toPass` has no timeout of
    // its own), and a press is only repeated once the last one is known not
    // to have landed.
    const pressUntil = async (control: Locator, done: () => Promise<boolean>) =>
        expect(async () => {
            if (!(await done())) await control.press('Enter', { timeout: 5_000 });
            await expect.poll(done, { timeout: 2_000 }).toBe(true);
        }).toPass({ intervals: [500, 1_000], timeout: 30_000 });
    const story = log.getByRole('tab', { name: 'Story' });
    await pressUntil(story, async () => (await story.getAttribute('aria-selected', { timeout: 5_000 })) === 'true');
    await expect(scenes).toBeVisible();
    await pressUntil(scenes, () => ledger.isVisible());
    for (const section of ['act:1', chapter]) {
        const toggle = ledger.locator(`[data-toggle="${section}"]`);
        await pressUntil(toggle, async () => (await toggle.getAttribute('aria-expanded')) === 'true');
    }
    return ledger;
}

/** Press Tab until one of `target` holds focus; a walk that never gets there fails by name. */
async function tabUntil(page: Page, target: Locator, what: string): Promise<void> {
    for (let presses = 0; presses < 80; presses++) {
        if (await target.evaluateAll(controls => controls.some(control => control === document.activeElement))) return;
        await page.keyboard.press('Tab');
    }
    throw new Error(`Tab never reached ${what}`);
}

/**
 * Press `beatId`'s row and read its scene through, answering any choice
 * with its first option, until the replay has put everything back. Returns
 * every scene key and species the stage stood up while it played.
 */
async function replayScene(page: Page, ledger: Locator, beatId: string): Promise<{ scenes: Set<string>; actors: Set<string> }> {
    await ledger.locator(`[data-beat="${beatId}"]`).press('Enter');
    await expect.poll(async () => (await replayState(page)).parked, { message: 'the real save is parked for the replay' }).toBe(true);
    // Parked is not yet replaced: the backup is written first, and until the
    // throwaway save is written over it the save still holds the real one's
    // beat. A reader asking for `beat` in that window is told the scene is over
    // and leaves its first line up, unread. Once gone, the beat comes back only
    // when the scene read below writes it.
    await expect.poll(() => page.evaluate(async id =>
        (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.[`spine.${id}`] === true, beatId),
    { message: `the throwaway save, without ${beatId}, is written` }).toBe(false);
    const scenes = new Set<string>();
    const actors = new Set<string>();
    for (let lines = 0; ; lines++) {
        expect(lines, `the ${beatId} replay ended within 80 lines`).toBeLessThan(80);
        const state = await replayState(page);
        if (state.phase === 'playing') {
            if (state.scene) scenes.add(state.scene);
            for (const actor of state.actors) actors.add(actor);
        }
        if (state.phase === null || state.phase === 'returning') break;
        const read = await advanceReadyLine(page, { beat: beatId });
        if (read === 'choice') await page.locator('app-story-text-dialog .choice-option').first().press('Enter');
        if (read === 'settled') break;
    }
    await expect.poll(async () => (await replayState(page)).phase, { message: 'the replay put everything back', timeout: 60_000 }).toBeNull();
    return { scenes, actors };
}

test.describe('the scene ledger replays a scene on its stage', () => {
    test('Team Alakazam passes through the square again, and the save is unchanged', async ({ game }) => {
        await game.skipWithoutAssets();
        test.slow(); // the whole scene read at the player's pace, with a save parked and put back around it
        const page = game.page;
        const before = await settledSave(page);
        const stoodAt = await walkerAt(page);
        const ledger = await openLedgerAt(page, 'chapter:act1');

        const { scenes, actors } = await replayScene(page, ledger, 'act1.alakazam-sighting');
        expect([...scenes], 'staged on the square').toContain('HubWorldScene');
        expect([...actors], 'Team Alakazam on stage').toContain('Alakazam');

        expect(await replayState(page)).toMatchObject({ phase: null, parked: false, scene: 'HubWorldScene' });
        const back = await walkerAt(page);
        expect(back, 'the walker is back where it stood').not.toBeNull();
        if (stoodAt && back) {
            expect(Math.abs(back.x - stoodAt.x)).toBeLessThanOrEqual(2);
            expect(Math.abs(back.y - stoodAt.y)).toBeLessThanOrEqual(2);
        }
        // The ledger is up again, on the row the player chose.
        await expect(page.locator('[data-testid="scene-ledger"]')).toBeVisible();
        await expect(page.locator('[data-beat="act1.alakazam-sighting"]')).toBeFocused();
        await expect(page.locator('[data-testid="scene-ledger-status"]')).not.toBeEmpty();
        expect(await exportSave(page)).toEqual(before);
    });

    test('Bidoof at Tiny Woods replays on its arena without a fight, and the save is unchanged', async ({ game }) => {
        await game.skipWithoutAssets();
        test.slow(); // a boss floor entered and left, its intro and outro read, around a parked save
        const page = game.page;
        const before = await settledSave(page);
        const ledger = await openLedgerAt(page, 'chapter:act1');

        const { scenes, actors } = await replayScene(page, ledger, 'act1.bidoof');
        expect([...scenes], 'staged on the boss floor').toContain('DungeonScene');
        expect([...actors], 'Bidoof on stage').toContain('Bidoof');

        expect(await replayState(page)).toMatchObject({ phase: null, parked: false, scene: 'HubWorldScene' });
        expect(await page.evaluate(() => (window as any).__pmdTestApi.isDungeonCleared('tiny-woods')), 'the replay\'s clear was not kept').toBe(false);
        expect(await exportSave(page)).toEqual(before);
    });
});

test.describe('Lines and Suggest on a seen scene (#6273)', () => {
    test('a guest walks the suggest form by keyboard: the sign-in message, nothing sent, and focus back on Lines', async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        const sent: string[] = [];
        const route = '**/api/pmd/story/suggestions';
        await page.route(route, request => {
            sent.push(request.request().method());
            return request.fulfill({ status: 503, body: '{}' });
        });
        try {
            const ledger = await openLedgerAt(page, 'chapter:act1');
            const lines = ledger.locator('[data-lines="act1.alakazam-sighting"]');
            await tabUntil(page, lines, 'the Lines of Team Alakazam passes through');
            await page.keyboard.press('Enter');

            const dialog = page.locator('[data-testid="scene-lines"]');
            const suggest = dialog.locator('[data-suggest]');
            await expect(suggest.first()).toBeVisible();
            await tabUntil(page, suggest, "a line's Suggest");
            await page.keyboard.press('Space');

            const text = dialog.locator('[data-field="text"]');
            await expect(text, 'the form opens on the box').toBeFocused();
            await page.keyboard.type('A better line: ');
            await expect(text).toHaveValue(/A better line: /);

            // The language, one field up, changed by key; the wording typed stays.
            const locale = dialog.locator('[data-field="locale"]');
            await page.keyboard.press('Shift+Tab');
            await expect(locale).toBeFocused();
            await expect(locale).toHaveValue('en');
            await page.keyboard.press('ArrowDown');
            await expect(locale).toHaveValue('es');
            await expect(text).toHaveValue(/A better line: /);

            const send = page.locator('[data-action="send"]');
            await tabUntil(page, send, 'Send');
            await page.keyboard.press('Enter');
            await expect(page.locator('[data-testid="scene-lines-status"]')).toHaveText(/not signed in/);
            await expect(text, 'the wording is kept to send after signing in').toHaveValue(/A better line: /);

            await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);
            await expect(lines, 'focus is back on Lines').toBeFocused();
            expect(sent, 'no suggestion left the page').toEqual([]);
        } finally {
            await page.unroute(route);
            await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
        }
    });
});
