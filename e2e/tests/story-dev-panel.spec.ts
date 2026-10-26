import { test, expect } from '../helpers/fixtures';
import { readUntilBeat } from '../helpers/tutorial-story';
import type { Locator, Page } from '@playwright/test';

/**
 * Settings → Developer → Story browser (owner, 2026-10-26): the panel opens
 * from Settings behind `?dev`, jumps to story points across both acts on the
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
    const settings = page.locator('app-hub-menu button.menu-item', { hasText: /^\s*Settings\s*$/ });
    await expect(async () => {
        if (!(await settings.isVisible())) await page.keyboard.press('Tab');
        await expect(settings).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await settings.click();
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
    test('counts the game, jumps across both acts on the dev slot, and restores the real save', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            const before = await exportSave(page);
            const panel = await openStoryBrowser(page);

            // The overview is the registries' count, opened on.
            await expect(panel.locator('[data-count-id="dungeons"] .count-n')).toHaveText('104');
            await expect(panel.locator('[data-count-id="acts"] .count-n')).toHaveText('2');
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
});
