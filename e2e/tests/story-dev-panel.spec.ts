import { test, expect } from '../helpers/fixtures';
import { advanceReadyLine, readUntilBeat } from '../helpers/tutorial-story';
import { hubMenuRow, openHubMenu } from '../helpers/hub-menu';
import type { Locator, Page } from '@playwright/test';
import EN from '../../public/i18n/en.json';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../src/app/shared/lib/story/campaigns';

/**
 * Settings → Developer → Story browser (owner, 2026-10-26): the panel opens
 * from Settings behind `?dev`, jumps to story points across Act 1 and the Square on the
 * dev save slot, plays a cutscene where it plays, and Restore gives the real
 * save back unchanged.
 *
 * What only a browser shows is the seam: the gate read off the live URL, the
 * Settings row and the lazy dialog, each jump's whole save write over real
 * IndexedDB with Phaser asleep, the travel into the square or a boss floor,
 * the real cutscene picking its beat up there, the banner, and the restore
 * (`exportSave`, the blob the cloud would get) before and after. The story
 * line itself, its dependency chains and the overview's counts are
 * unit-pinned in `story-timeline.spec.ts`, `story-dev-catalog.spec.ts` and
 * `game-overview.spec.ts`.
 *
 * `?dev` is added with `history.replaceState` rather than a reload, as in
 * `map-browser.spec.ts`.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

test.describe.configure({ mode: 'serial' });

function exportSave(page: Page): Promise<Record<string, unknown>> {
    return page.evaluate(async () => {
        const { savedAt: _savedAt, ...content } = await (window as any).__pmdTestApi.exportSave();
        return content;
    });
}

function currentScene(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.currentScene());
}

function beatsPlayed(page: Page): Promise<string[]> {
    return page.evaluate(async () => {
        const record = await (window as any).__pmdTestApi.getStoryRecord();
        return Object.entries(record?.beats ?? {})
            .filter(([, on]) => on === true)
            .map(([key]) => key.replace(/^spine\./, ''))
            .sort();
    });
}

function cleared(page: Page, dungeonId: string): Promise<boolean> {
    return page.evaluate(id => (window as any).__pmdTestApi.isDungeonCleared(id), dungeonId);
}

/** The real save is parked (`STORY_DEV_BACKUP_KEY`): the dev slot is up. */
function slotParked(page: Page): Promise<boolean> {
    return page.evaluate(() => localStorage.getItem('pmd.storyDev.realSave.v1') !== null);
}

async function setDevQuery(page: Page, on: boolean): Promise<void> {
    await page.evaluate(value => {
        const url = new URL(window.location.href);
        if (value) url.searchParams.set('dev', '');
        else url.searchParams.delete('dev');
        history.replaceState(history.state, '', url);
    }, on);
}

async function openStoryBrowser(page: Page): Promise<Locator> {
    await openHubMenu(page);
    await hubMenuRow(page, 'Settings').click();
    await page.getByTestId('open-story-browser').click();
    const panel = page.locator('app-story-dev-dialog');
    await expect(panel).toBeVisible();
    return panel;
}

/** "Set only": the save written to just before a point, the panel left up. */
async function setOnly(page: Page, panel: Locator, pointId: string): Promise<void> {
    await panel.getByTestId('story-dev-tab-story').click();
    await panel.locator(`[data-set-point="${pointId}"]`).click();
    await expect(panel.getByTestId('story-dev-status')).toHaveText(/Save set to just before point/, { timeout: 30_000 });
}

test.describe('the developer story browser', () => {
    test('counts the game, jumps across Act 1 and the Square on the dev slot, and restores the real save', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            const before = await exportSave(page);
            const panel = await openStoryBrowser(page);

            // The overview is the registries' count, opened on. Acts are the
            // shipped campaigns (the acts, the Square and each epilogue).
            await expect(panel.locator('[data-count-id="dungeons"] .count-n')).toHaveText('104');
            await expect(panel.locator('[data-count-id="acts"] .count-n')).toHaveText(String(BUILT_IN_STORY_CAMPAIGNS.length));
            await expect(panel.getByTestId('story-dev-slot')).toContainText('dev save slot');

            // Act 1: just before the guild induction. Everything it needs
            // is played, it is not, and the slot is up.
            await setOnly(page, panel, 'beat:act1.guild-induction');
            const act1 = await beatsPlayed(page);
            expect(act1).toEqual(expect.arrayContaining(['act1.awakening', 'act1.tutorial', 'act1.alakazam-sighting']));
            expect(act1).not.toContain('act1.guild-induction');
            expect(await cleared(page, 'tiny-woods')).toBe(true);
            expect(await slotParked(page)).toBe(true);
            await expect(panel.getByTestId('story-dev-restore')).toBeVisible();
            // The banner steps aside while the panel owns the screen.
            await expect(page.getByTestId('story-dev-banner')).toHaveCount(0);

            // The Square: just before the Play Yard, after Frosty Forest and
            // Mt. Thunder fell on the way.
            await setOnly(page, panel, 'beat:square.yard');
            const square = await beatsPlayed(page);
            expect(square).toEqual(expect.arrayContaining(['act1.guild-induction', 'square.charter', 'square.pond']));
            expect(square).not.toContain('square.yard');
            expect(await cleared(page, 'mt-thunder')).toBe(true);
            expect(await cleared(page, 'mt-blaze')).toBe(false);

            // Late Act 1: just before the Lugia finale, the whole line but it.
            await setOnly(page, panel, 'beat:act1.lugia');
            const late = await beatsPlayed(page);
            expect(late).toEqual(expect.arrayContaining(['act1.mewtwo', 'act1.wrongness-1', 'square.yard']));
            expect(late).not.toContain('act1.lugia');
            expect(await cleared(page, 'northwind-field')).toBe(true);

            // Restore: the real save, exactly, and the slot gone.
            await panel.getByTestId('story-dev-restore').click();
            await expect.poll(() => slotParked(page), { timeout: 60_000 }).toBe(false);
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('HubWorldScene');
            expect(await exportSave(page)).toEqual(before);
        } finally {
            await setDevQuery(page, false);
        }
    });

    test('plays a cutscene where it plays, and goes to a boss floor', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            const before = await exportSave(page);
            let panel = await openStoryBrowser(page);

            // Team Alakazam's sighting: Play closes the panel, writes the
            // save to just before it and enters the square, where the
            // director hands the scene its beat.
            await panel.getByTestId('story-dev-tab-story').click();
            await panel.locator('[data-play-point="beat:act1.alakazam-sighting"]').click();
            await expect(panel).toHaveCount(0);
            await readUntilBeat(page, 'act1.alakazam-sighting', 16);
            const flags = await page.evaluate(async () => (await (window as any).__pmdTestApi.getProfile()).storyFlags);
            expect(flags?.['team-alakazam-intro']).toBe(true);
            expect(await beatsPlayed(page)).not.toContain('act1.guild-induction');
            await expect(page.getByTestId('story-dev-banner')).toContainText('Team Alakazam');

            // A story boss: Mewtwo's floor, from the panel the banner opens.
            await page.getByTestId('story-dev-banner-panel').click();
            panel = page.locator('app-story-dev-dialog');
            await expect(panel).toBeVisible();
            await panel.locator('[data-play-point="beat:act1.mewtwo"]').click();
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('DungeonScene');
            await expect(page.getByTestId('story-dev-banner-square')).toBeVisible();

            // Restore from the banner, out of the dungeon: the real save back.
            await page.getByTestId('story-dev-banner-restore').click();
            await expect.poll(() => slotParked(page), { timeout: 60_000 }).toBe(false);
            await expect(page.getByTestId('story-dev-banner')).toHaveCount(0);
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('HubWorldScene');
            expect(await exportSave(page)).toEqual(before);
        } finally {
            await setDevQuery(page, false);
        }
    });

    /**
     * The three kinds of home a Play can travel to, one row each, in one
     * session through the banner (owner 2026-11-01: "why can't i see all
     * these other cutscenes?"). Each ends with the REAL scene code holding
     * the point: the graypatch room armed on Mt. Thunder floor 3 (an
     * injected room — its jump used to land on floor 2 whenever the floor
     * card was still holding, so nothing armed), the evening bell read to
     * its beat (a square entry after a floor), and the board opened on the
     * wrongness posting (an interaction). Nothing is staged by hand.
     */
    test('plays an injected-room point, a square-entry point and an interaction point in turn', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            let panel = await openStoryBrowser(page);
            await panel.getByTestId('story-dev-tab-story').click();

            // A1-5: into Mt. Thunder, floor 3, with the graypatch room armed.
            await panel.locator('[data-play-point="beat:act1.first-graypatch"]').click();
            await expect(panel).toHaveCount(0);
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('DungeonScene');
            await expect
                .poll(
                    () =>
                        page.evaluate(() => {
                            const state = (window as any).__pmdTestApi.dungeonState();
                            return { floor: state.floorNumber, armed: state.graypatchArmed };
                        }),
                    { timeout: 60_000 },
                )
                .toEqual({ floor: 3, armed: true });
            await expect(page.getByTestId('story-dev-banner')).toContainText('graypatch');

            // A1-6: back to the square, where its entry plays the bell.
            await page.getByTestId('story-dev-banner-panel').click();
            panel = page.locator('app-story-dev-dialog');
            await expect(panel).toBeVisible();
            await panel.locator('[data-play-point="beat:act1.vignette-bell"]').click();
            await expect(panel).toHaveCount(0);
            // The bell asks one question on the way ("Whose bell is it?"):
            // Enter takes the focused option, as a player would, and the
            // reading goes on to the beat.
            for (let line = 0; line < 24; line++) {
                const outcome = await advanceReadyLine(page, { beat: 'act1.vignette-bell' });
                if (outcome === 'settled') break;
                if (outcome === 'choice') await page.keyboard.press('Enter');
            }
            await expect.poll(() => beatsPlayed(page), { timeout: 30_000 }).toContain('act1.vignette-bell');
            expect(await beatsPlayed(page)).not.toContain('act1.wrongness-posted');

            // A1-8a: the square again, then the board, posting the wrong job.
            await page.getByTestId('story-dev-banner-panel').click();
            panel = page.locator('app-story-dev-dialog');
            await expect(panel).toBeVisible();
            await panel.locator('[data-play-point="beat:act1.wrongness-posted"]').click();
            await expect(panel).toHaveCount(0);
            const board = page.locator('app-bulletin-board-dialog');
            await expect(board).toBeVisible({ timeout: 60_000 });
            // The posting itself: the board's town-feature notices share its
            // note class, so the class alone matches every pinned note.
            await expect(board.getByRole('note').filter({ hasText: EN.story.act1.wrongness1.post })).toBeVisible();
            await expect.poll(() => beatsPlayed(page)).toContain('act1.wrongness-posted');

            // Restore from the banner once the board is away.
            await page.keyboard.press('Escape');
            await expect(board).toHaveCount(0);
            await page.getByTestId('story-dev-banner-restore').click();
            await expect.poll(() => slotParked(page), { timeout: 60_000 }).toBe(false);
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('HubWorldScene');
        } finally {
            await setDevQuery(page, false);
        }
    });
});
