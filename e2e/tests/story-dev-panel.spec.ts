import { test, expect } from '../helpers/fixtures';
import type { Locator, Page } from '@playwright/test';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../src/app/features/story/lib/campaigns';
import EN from '../../public/i18n/en.json';
import { advanceReadyLine, plainStoryText } from '../helpers/tutorial-story';

/**
 * Dev tools → Story → Story browser (owner, 2026-10-26): the panel opens
 * from F3 → Dev tools behind `?dev`, jumps to story points across Act 1 and the
 * Square on the dev save slot, and Restore gives the real save back
 * unchanged.
 *
 * What only a browser shows is the seam: the gate read off the live URL, the
 * F3 into the hub, the hub's row and the lazy dialog, each jump's whole save write over real
 * IndexedDB with Phaser asleep, and the restore (`exportSave`, the blob the
 * cloud would get) before and after. The story line itself, its dependency
 * chains and the overview's counts are unit-pinned in
 * `story-timeline.spec.ts`, `story-dev-catalog.spec.ts` and
 * `game-overview.spec.ts`.
 *
 * Play's travel (a cutscene where it plays, a boss floor, an injected room, a
 * square entry, an interaction) was two more tests here until 2026-11-05.
 * Each kind of travel is `story-dev.service.spec.ts` ("Play travels where
 * the point plays"), the banner is `story-dev-banner.component.spec.ts`, and
 * the scenes it reached are their own specs: Team Alakazam and the evening
 * bell in `team-alakazam-cutscene.spec.ts` / `vignette-bell-cutscene.spec.ts`,
 * the graypatch room in `graypatch-room.spec.ts`, the wrongness posting in
 * `board-wrongness.spec.ts`.
 *
 * The one travel still here is "Play the outro" (R78), because its subject
 * is the seam between two features: the story browser's jump, the real boss
 * floor and its intro read in the real box, Dev tools → Dungeon's "Defeat
 * every enemy" pressed on the leader's first turn (R79), and the real outro
 * that the win plays and records. The service's waits are
 * `story-dev.service.spec.ts`'s; the fight itself is `lugia-finale.spec.ts`'s.
 *
 * The second outro is Latios's (owner playtest 2026-11-29: "Pikachu talks
 * to Chime in the outro and their sprite isn't there"): its subject is the
 * story guest across that same seam. The jump meets Chime on Northern Range
 * 1F as a player does, its join read in the real box. Chime then comes down
 * the stairs into the Keeper's room with the team, and is on the floor,
 * drawn and on camera, for the line the Partner says to it after the win.
 * Who is on stage for every Keeper line is `keeper-scene-presence.spec.ts`'s.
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
        // Time played keeps counting while the test looks around (PlaytimeService
        // flushes it into the town records row and stamps that row), so the
        // comparison leaves out exactly that field and that row's stamp. Every
        // other field of the row, and of the save, is still compared.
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

/** The team's levels by role, read off the live save. */
function teamLevels(page: Page): Promise<{ hero: number | undefined; partner: number | undefined }> {
    return page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const profile = await api.getProfile();
        const roster: { id: string; level: number }[] = await api.getRoster();
        const level = (id: string) => roster.find(entry => entry.id === id)?.level;
        return { hero: level(profile.heroRosterId), partner: level(profile.partnerRosterId) };
    });
}

/** Dev tools -> Progress, as the owner raised the team (R75): both members' levels in the slot. */
function raiseTeam(page: Page, level: number): Promise<void> {
    return page.evaluate(async to => {
        const api = (window as any).__pmdTestApi;
        const profile = await api.getProfile();
        for (const id of [profile.heroRosterId, profile.partnerRosterId]) await api.updateRosterEntry(id, { level: to });
    }, level);
}

/** The live floor's Chimecho ally (`__pmdTestApi.floorAllies`), or null. */
function chimeOnFloor(page: Page): Promise<{ id: string; shown: boolean; onCamera: boolean } | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.floorAllies().find((ally: { species: string }) => ally.species === 'Chimecho') ?? null);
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
    // F3 opens the Dev tools hub (behind `?dev` in this build), then the
    // hub's button. The hub's listener is the overlay's: wait for it.
    await expect(page.locator('app-debug-menu')).toBeAttached();
    await page.keyboard.press('F3');
    await expect(page.getByTestId('dev-tools-hub')).toBeVisible();
    await page.getByTestId('open-story-browser').click();
    const panel = page.locator('app-story-dev-dialog');
    await expect(panel).toBeVisible();
    return panel;
}

/**
 * "Set only": the save written to just before a point, the panel left up.
 * The wait names THIS point's number: the status keeps the last jump's
 * "Save set to just before point N." until the new write finishes, so a bare
 * "Save set to just before point" matched the previous jump at once and the
 * reads after it raced the write (2026-11-29, seen under load).
 */
async function setOnly(page: Page, panel: Locator, pointId: string): Promise<void> {
    await panel.getByTestId('story-dev-tab-story').click();
    const row = panel.locator(`[data-point-id="${pointId}"]`);
    const number = (await row.locator('.idx').textContent())?.trim().replace(/\.$/, '');
    expect(number, `the row number of ${pointId}`).toMatch(/^\d+$/);
    await row.locator(`[data-set-point="${pointId}"]`).click();
    await expect(panel.getByTestId('story-dev-status')).toHaveText(`Save set to just before point ${number}.`, { timeout: 30_000 });
    await expect(row).toHaveClass(/\bhere\b/);
}

test.describe('the developer story browser', () => {
    test('counts the game, jumps across Act 1 and the Square on the dev slot, and restores the real save', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            const before = await exportSave(page);
            const panel = await openStoryBrowser(page);

            // The hub's lead button opens on the Story tab (dev tools hub,
            // 2026-11-13); the overview is the registries' count. Acts are
            // the shipped campaigns (the acts, the Square and each epilogue).
            await panel.getByTestId('story-dev-tab-overview').click();
            await expect(panel.locator('[data-count-id="dungeons"] .count-n')).toHaveText('104');
            await expect(panel.locator('[data-count-id="acts"] .count-n')).toHaveText(String(BUILT_IN_STORY_CAMPAIGNS.length));
            await expect(panel.getByTestId('story-dev-slot')).toContainText('dev save slot');

            // Act 1: just before the guild induction. Everything it needs
            // is played, it is not, and the slot is up.
            await setOnly(page, panel, 'beat:act1.guild-induction');
            const act1 = await beatsPlayed(page);
            expect(act1).toEqual(expect.arrayContaining(['act1.awakening', 'act1.tutorial', 'act1.alakazam-sighting']));
            // The camp welcome plays once, straight after the tutorial
            // family's thanks, as Play does (owner playtest 2026-11-29): the
            // tutorial's row names it as the same sitting, it has no point
            // of its own (it was point 10, and walking home from any point
            // after the tutorial said it a second time), and a jump past the
            // tutorial writes it heard, with the tent's `square.plot`.
            await expect(panel.locator('[data-point-id="beat:act1.tutorial"]')).toContainText('Same sitting: then A1-H');
            await expect(panel.locator('[data-point-id="beat:home.arrival"]')).toHaveCount(0);
            await expect(panel.locator('[data-point-id="beat:square.plot"]')).toHaveCount(0);
            expect(act1).toEqual(expect.arrayContaining(['square.plot', 'home.arrival']));
            expect(act1).not.toContain('act1.guild-induction');
            expect(await cleared(page, 'tiny-woods')).toBe(true);
            expect(await slotParked(page)).toBe(true);
            await expect(panel.getByTestId('story-dev-restore')).toBeVisible();
            // The banner steps aside while the panel owns the screen.
            await expect(page.getByTestId('story-dev-banner')).toHaveCount(0);

            // R75 / R77: levels raised in the slot hold across a jump to
            // the first graypatch (it recommends Lv. 5), and the jump after
            // a square-entry ledger pass does not report the Partner's camp
            // flag as cleared.
            await raiseTeam(page, 30);
            await setOnly(page, panel, 'beat:act1.first-graypatch');
            expect(await teamLevels(page)).toEqual({ hero: 30, partner: 30 });
            const change = panel.getByTestId('story-dev-change');
            await expect(change).toContainText('Team levels:');
            await expect(change).toContainText('Lv. 30 (kept from the slot');
            await expect(change).not.toContainText('camp.owned.');

            // The Square: just before the Play Yard, after Frosty Forest and
            // Mt. Thunder fell on the way.
            await setOnly(page, panel, 'beat:square.yard');
            const square = await beatsPlayed(page);
            expect(square).toEqual(expect.arrayContaining(['act1.guild-induction', 'square.charter', 'square.pond']));
            expect(square).not.toContain('square.yard');
            expect(await cleared(page, 'mt-thunder')).toBe(true);
            expect(await cleared(page, 'mt-blaze')).toBe(false);
            expect((await teamLevels(page)).hero).toBe(30);
            await expect(panel.getByTestId('story-dev-change')).not.toContainText('camp.owned.');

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

    test("Play the outro on the Act 1 finale: the intro read, the fight won for you, and the finale's post-battle scene plays and records it (R78)", async ({ game }) => {
        // The dev slot's whole write, two floor builds (the gate's floor, then
        // the arena) and twelve story lines read through the real box, with
        // the three-second heal between two of them: `lugia-finale`'s own
        // reason for its test.slow(), and the same floor and lines.
        test.slow();
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            const copy = EN.story.act1.lugia;
            const panel = await openStoryBrowser(page);
            await panel.getByTestId('story-dev-tab-story').click();
            await panel.locator('[data-play-outro="beat:act1.lugia"]').click();
            await expect(panel).toHaveCount(0);
            // A line is read on the scene it began on: wait for the arena first.
            await expect
                .poll(() => page.evaluate(() => (window as any).__pmdTestApi.bossEncounter()), { timeout: 60_000 })
                .toMatchObject({ dungeonId: 'surrounded-sea', firstVisit: true });

            // The intro, as Play shows it: nothing is skipped but the fight.
            for (const line of [copy.approach['1'], copy.challenge['1'], copy.challenge['2'], copy.challenge['3'], copy.challenge['4']]) {
                expect(await advanceReadyLine(page, { shows: plainStoryText(line) })).toBe('read');
            }
            // No move is submitted: the leader's first prompt is where the
            // win is pressed, and the outro's first line is next in the box.
            const sizer = page.locator('app-story-text-dialog .story-line-sizer');
            await expect(sizer).toHaveAttribute('data-text', plainStoryText(copy.aftermath['1']), { timeout: 30_000 });
            // The whole outro, every line by its pack key, in the order the
            // scene plays it (`lugia-finale.spec.ts` owns that order): the
            // aftermath, the heal, Lugia on the healed sea, the Partner's
            // last aftermath line, then the reward.
            const outro = [
                ...(['1', '2', '3', '4', '5'] as const).map(key => copy.aftermath[key]),
                ...(['1', '2', '3', '4'] as const).map(key => copy.healed[key]),
                copy.aftermath['6'],
                copy.reward['1'],
            ];
            for (const line of outro) {
                expect(await advanceReadyLine(page, { shows: plainStoryText(line) })).toBe('read');
            }
            // Recorded as the win records it: the finale and Act 1's end.
            await expect.poll(() => beatsPlayed(page), { timeout: 30_000 }).toEqual(expect.arrayContaining(['act1.lugia', 'act1.complete']));
            expect(await slotParked(page)).toBe(true);
        } finally {
            await setDevQuery(page, false);
        }
    });

    test('Play the outro at Latios: Chime joins on Northern Range 1F, walks onto the summit with the team, and stands there for the line said to it', async ({ game }) => {
        // Chime's join on floor 1, two floor builds and a Keeper scene of
        // fifteen lines read through the real box, around a won fight: the
        // Act 1 finale test's reasons for its test.slow().
        test.slow();
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            const join = EN.story.act2.chime.northern.join;
            const latios = EN.story.keeper.latios.first;
            const panel = await openStoryBrowser(page);
            await panel.getByTestId('story-dev-tab-story').click();
            await panel.locator('[data-play-outro="beat:act2.latios"]').click();
            await expect(panel).toHaveCount(0);

            // Floor 1, as a player meets Chime: the jump waits for its join to
            // be read. A line is read on the scene it began on: the dungeon first.
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('DungeonScene');
            for (const key of ['1', '2', '3', '4', '5'] as const) {
                expect(await advanceReadyLine(page, { shows: plainStoryText(join[key]) })).toBe('read');
            }
            await expect
                .poll(() => page.evaluate(() => (window as any).__pmdTestApi.bossEncounter()), { timeout: 60_000 })
                .toMatchObject({ dungeonId: 'northern-range', firstVisit: true });
            // On the summit with the team, drawn and in the picture.
            await expect.poll(() => chimeOnFloor(page), { timeout: 30_000 }).toMatchObject({ id: 'story-guest-chime', shown: true, onCamera: true });

            // The scene as the slot's save plays it (Latias stayed home), the
            // fight won for the leader between the challenge and the outro.
            const lines = [
                latios.intro['1'], latios.intro['2'], latios.intro['3'], latios.intro['4'],
                latios.stay['1'], latios.stay['2'], latios.stay['3'], latios.intro['5'],
                latios.challenge['1'],
                latios.outro['1'], latios.outro['2'], latios.outro.stay['1'], latios.outro.stay['2'],
                latios.reward,
            ];
            for (const line of lines) {
                expect(await advanceReadyLine(page, { shows: plainStoryText(line) })).toBe('read');
            }
            // The Partner's line to Chime: Chime is there to hear it.
            const sizer = page.locator('app-story-text-dialog .story-line-sizer');
            await expect(sizer).toHaveAttribute('data-text', plainStoryText(latios.after.chime), { timeout: 30_000 });
            expect(await chimeOnFloor(page)).toMatchObject({ id: 'story-guest-chime', shown: true, onCamera: true });
            expect(await advanceReadyLine(page, { shows: plainStoryText(latios.after.chime) })).toBe('read');
            await expect.poll(() => beatsPlayed(page), { timeout: 30_000 }).toContain('act2.latios');
        } finally {
            await setDevQuery(page, false);
        }
    });
});
