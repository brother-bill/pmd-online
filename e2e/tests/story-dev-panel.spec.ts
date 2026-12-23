import { test, expect } from '../helpers/fixtures';
import type { ConsoleMessage, Locator, Page } from '@playwright/test';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../src/app/features/story/lib/campaigns';
import EN from '../../public/i18n/en.json';
import { advanceReadyLine, plainStoryText } from '../helpers/tutorial-story';
import { bossRewardLine } from '../helpers/boss-reward';
import { requirePlayerPos, waitForPlayerControl, walkTo } from '../helpers/walk';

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
 * Meteor Cave has a second outro test: Deoxys is fought as three formes
 * (owner R82), and the win must fell all three before its outro can play
 * (owner playtest 2026-11-29). Every other row's travel and press is a row of
 * the service spec's table.
 *
 * The third test is Dev tools → Time and previews → Square weather, pinned to
 * a rain day, and the square entered under it (owner playtest 2026-11-29:
 * the rain "flashes over the scene once it loads in"). Its subject is a real
 * scene entry: the square holds its fade-in until the rain is falling over
 * the whole view, which only the reveal on a live Phaser loop can show. The
 * drop math (the rain keeping to the cobbles while the camera follows the
 * leader) and the gate's cap are unit-pinned in `rain-field.spec.ts`,
 * `rain-layer.spec.ts`, `square-weather-gate.spec.ts` and
 * `square-weather-look.spec.ts`.
 *
 * The second outro is Latios's (owner playtest 2026-11-29: "Pikachu talks
 * to Chime in the outro and their sprite isn't there"): its subject is the
 * story guest across that same seam. The jump meets Chime on Northern Range
 * 1F as a player does, its join read in the real box. Chime then comes down
 * the stairs into the Keeper's room with the team, and is on the floor,
 * drawn and on camera, for the line the Partner says to it after the win.
 * Who is on stage for every Keeper line is `keeper-scene-presence.spec.ts`'s.
 * The same walk reads the team's questions to Latios (Act 2 review
 * 2026-11-29) and checks the hero's thought is drawn as one in the real box.
 *
 * The last test jumps story points MID-CUTSCENE (Sentry PMD-ONLINE-S/T/V/W,
 * 2026-11-29: four cutscene steps ran on a scene that had already shut
 * down, and each threw). Play the pond's unlock on the Landing, and while
 * its first line is up, Play the Charter in the square, and while THAT one's
 * first line is up, Restore. Its subject is the seam only a browser has:
 * real scene shutdowns under real stories, Phaser's camera manager dropping
 * `main`, the real story box. It asserts the page logged no error and that
 * the walker walks afterwards. Each path's own state (the beat not recorded,
 * the box shut, the party bit down) is unit-pinned in
 * `district-story-interrupted.spec.ts`, `boss-intro-interrupted.spec.ts` and
 * `cutscene-run.spec.ts`.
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

/** The real save is parked (`STORY_DEV_BACKUP_KEY`): the dev slot is up. */
function chimeOnFloor(page: Page): Promise<{ id: string; shown: boolean; onCamera: boolean } | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.floorAllies().find((ally: { species: string }) => ally.species === 'Chimecho') ?? null);
}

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
    await page.getByTestId('dev-hub-tabs').getByRole('tab', { name: 'Story' }).click();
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
                bossRewardLine(copy.reward['1'], 'surrounded-sea'),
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

    test("Play the outro on Meteor Cave: all three of Deoxys's formes fall for you, no forme change is said, and its outro plays (R82)", async ({ game }) => {
        // As the finale's: the dev slot's write, two floor builds and the
        // intro's ten lines through the real box, then three formes stood
        // and felled in turn (each forme's moveset and sprite load first).
        test.slow();
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            const copy = EN.story.keeper.deoxys;
            const panel = await openStoryBrowser(page);
            await panel.getByTestId('story-dev-tab-story').click();
            await panel.locator('[data-play-outro="boss:meteor-cave"]').click();
            await expect(panel).toHaveCount(0);
            await expect
                .poll(() => page.evaluate(() => (window as any).__pmdTestApi.bossEncounter()), { timeout: 60_000 })
                .toMatchObject({ dungeonId: 'meteor-cave', firstVisit: true });

            const intro = (['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const).map(key => copy.first.intro[key]);
            for (const line of [...intro, copy.first.challenge['1']]) {
                expect(await advanceReadyLine(page, { shows: plainStoryText(line) })).toBe('read');
            }
            // The win is pressed on the first prompt and goes through every
            // forme: the next line in the box is the outro's, not a forme
            // change's (those are behind Dev tools -> Dungeon's switch).
            const sizer = page.locator('app-story-text-dialog .story-line-sizer');
            await expect(sizer).toHaveAttribute('data-text', plainStoryText(copy.first.outro['1']), { timeout: 60_000 });
            // Every forme fell as a landed blow fells it, the last one last.
            const log: string[] = await page.evaluate(() => (window as any).__pmdTestApi.combatTrace().log);
            const fainted = ['Deoxys-Defense', 'Deoxys-Attack', 'Deoxys-Speed'].map(name => log.indexOf(`${name} fainted!`));
            expect(fainted.every(at => at >= 0), `each forme fainted in the log: ${JSON.stringify(log.slice(-20))}`).toBe(true);
            expect([...fainted].sort((a, b) => a - b)).toEqual(fainted);
            // The outro, then the win's reward (the sum a real win at Meteor Cave pays).
            for (const line of [copy.first.outro['1'], copy.first.outro['2'], bossRewardLine(copy.first.reward, 'meteor-cave')]) {
                expect(await advanceReadyLine(page, { shows: plainStoryText(line) })).toBe('read');
            }
            // Whatever the floor says after it, read through to the run's results.
            const results = page.locator('app-expedition-results-dialog');
            for (let lines = 0; !(await results.count()); lines++) {
                expect(lines, 'the win reached the results within 24 lines').toBeLessThan(24);
                const read = await advanceReadyLine(page, { opens: 'app-expedition-results-dialog' });
                if (read === 'choice') await page.locator('app-story-text-dialog .choice-option').first().press('Enter');
            }
            await expect(results).toContainText('Dungeon cleared!');
            // Recorded as a win records it: the first meeting and the clear.
            await expect.poll(() => cleared(page, 'meteor-cave'), { timeout: 60_000 }).toBe(true);
            expect(await slotParked(page)).toBe(true);
        } finally {
            await setDevQuery(page, false);
        }
    });

    test('Square weather pinned to rain: the square fades in only once its rain is falling (owner playtest 2026-11-29)', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            await expect(page.locator('app-debug-menu')).toBeAttached();
            await page.keyboard.press('F3');
            await expect(page.getByTestId('dev-tools-hub')).toBeVisible();
            const rain = page.getByTestId('dev-square-weather-rain');
            await page.getByTestId('dev-hub-tabs').getByRole('tab', { name: 'World' }).click();
            await rain.click();
            await expect(rain).toHaveAttribute('aria-pressed', 'true');
            await page.keyboard.press('F3');
            await expect(page.getByTestId('dev-tools-hub')).toHaveCount(0);

            // Enter the square again under the pin, as a walk in from a road would.
            expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
            await page.waitForFunction(() => {
                const entry = (window as any).__pmdTestApi.squareWeatherEntry();
                return entry?.revealAt != null;
            }, null, { timeout: 60_000 });
            const entry = await page.evaluate(() => (window as any).__pmdTestApi.squareWeatherEntry());
            expect(entry).toMatchObject({ weather: 'rain', gate: 'ready' });
            // The fade-in began after the weather was ready, never before it.
            expect(entry.readyAt).toBeLessThanOrEqual(entry.revealAt);
            // …on rain already falling: drops across the view and rings where some landed.
            expect(entry.rain.drops).toBeGreaterThan(50);
            expect(entry.rain.splashes).toBeGreaterThan(0);
            expect(await page.evaluate(() => (window as any).__pmdTestApi.sceneSprites('square-weather:rain').length)).toBe(1);
        } finally {
            await page.evaluate(() => (window as any).__pmdTestApi.pinSquareWeather(null));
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

            // The scene as the slot's save plays it (Latias stayed home, and
            // the Partner says why), the team asking why he fights and why the
            // mountain stayed (Act 2 review 2026-11-29), the fight won for the
            // leader between the challenge and the outro.
            const lines = [
                latios.intro['1'], latios.intro['1b'], latios.intro['2'], latios.intro['3'], latios.intro['4'],
                latios.stay['1'], latios.stay['2'], latios.stay['3'], latios.intro['5'],
                latios.intro['6'], latios.intro['7'], latios.intro['8'], latios.intro['9'],
                latios.challenge['1'],
                latios.outro['1'], latios.outro['2'], latios.outro['3'], latios.outro['4'], latios.outro['5'],
                latios.outro['6'], latios.outro['7'], latios.outro.stay['1'], latios.outro.stay['2'],
                bossRewardLine(latios.reward, 'northern-range'),
            ];
            const box = page.locator('app-story-text-dialog');
            for (const line of lines) {
                if (line === latios.intro['6']) {
                    // The hero's thought (doc 14 §4a): drawn as a thought, and its
                    // tag says so, in the real box over the real floor.
                    await expect(box.locator('.story-line-sizer')).toHaveAttribute('data-text', plainStoryText(line), { timeout: 30_000 });
                    await expect(box.locator('.line-slot')).toHaveClass(/\bthought\b/);
                    await expect(box.locator('.speaker-name')).toHaveText(/, thinking$/);
                }
                // A line naming the Partner ({{partner}}) is matched on the words after the name.
                const shows = plainStoryText(line).split('}}').at(-1)!;
                expect(await advanceReadyLine(page, { shows })).toBe('read');
                if (line === latios.intro['6']) await expect(box.locator('.line-slot.thought')).toHaveCount(0);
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

    test('a jump mid-cutscene leaves no error and the walker free: the pond cut short by the Charter, the Charter by Restore (PMD-ONLINE-S/T/V/W)', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        // Everything the page says is wrong from here on: an uncaught throw, or
        // a console error. Not the browser's own line for a refused request:
        // the e2e server answers GET and HEAD only, so a background POST to
        // `/api` (the presence heartbeat) is a 405 whenever it falls due
        // (`community-build.spec.ts` leaves those out the same way).
        const errors: string[] = [];
        const onConsole = (message: ConsoleMessage) => {
            if (message.type() === 'error' && !/^Failed to load resource/.test(message.text())) errors.push(message.text());
        };
        const onPageError = (error: Error) => void errors.push(`${error.name}: ${error.message}`);
        page.on('console', onConsole);
        page.on('pageerror', onPageError);
        await setDevQuery(page, true);
        try {
            const sizer = page.locator('app-story-text-dialog .story-line-sizer');
            // With a story line up, its box's backdrop covers the screen and
            // the Dev tools hub under it takes no pointer: the hub's own keys
            // open the browser, as a keyboard player presses any button.
            const openOverStory = async (): Promise<Locator> => {
                await page.keyboard.press('F3');
                // By attribute: the open box hides the hub from the role queries.
                const story = page.getByTestId('dev-hub-tabs').locator('[role="tab"]', { hasText: 'Story' });
                await story.focus();
                await page.keyboard.press('Enter');
                const open = page.getByTestId('open-story-browser');
                await expect(open).toBeVisible();
                await open.focus();
                await page.keyboard.press('Enter');
                const panel = page.locator('app-story-dev-dialog');
                await expect(panel).toBeVisible();
                return panel;
            };
            const playPoint = async (pointId: string, overStory: boolean) => {
                const panel = overStory ? await openOverStory() : await openStoryBrowser(page);
                await panel.getByTestId('story-dev-tab-story').click();
                await panel.locator(`[data-play-point="${pointId}"]`).click();
                await expect(panel).toHaveCount(0);
            };

            // The pond's unlock plays on the Landing, as on a player's arrival.
            await playPoint('beat:square.pond', false);
            await expect(sizer).toHaveAttribute('data-text', plainStoryText(EN.story.square.pond.unlock.narrator), { timeout: 60_000 });
            // Mid-scene, the next point: the Landing shuts down under the pond's open line.
            await playPoint('beat:square.charter', true);
            await expect(sizer).toHaveAttribute('data-text', plainStoryText(EN.story.square.charter['1']), { timeout: 60_000 });
            // …and the Charter cut short in its turn: Restore takes the real save back to the square.
            const panel = await openOverStory();
            await panel.getByTestId('story-dev-restore').click();
            await expect.poll(() => slotParked(page), { timeout: 60_000 }).toBe(false);
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('HubWorldScene');

            // Nothing left stuck: no story box over the square, input back, and the walker walks.
            await expect(page.locator('app-story-text-dialog')).toHaveCount(0);
            await waitForPlayerControl(page);
            const from = await requirePlayerPos(page, 'the square after the jumps');
            await walkTo(page, { x: from.x + 48, y: from.y }, 'a step east of the spawn');
            expect(errors).toEqual([]);
        } finally {
            page.off('console', onConsole);
            page.off('pageerror', onPageError);
            await setDevQuery(page, false);
        }
    });
});
