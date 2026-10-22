import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

/**
 * Canvas text a player reads, measured where it lands (owner 2026-10-22:
 * prompts "very hard to read" on the north side of town on a phone).
 *
 * `__pmdTestApi.worldTextSizes()` lists every world label the live scene
 * holds with its glyph box's on-screen height in CSS px; every label held to
 * the readable floor (`makeWorldTextReadable`) must reach the floor times the
 * player's text size. Hidden labels count: the walk-up prompt is rastered for
 * its size whether or not an NPC is in reach, so this needs no walk.
 *
 * The arithmetic is unit-tested (`readable-world-text.spec.ts`,
 * `district-prompt-readable.spec.ts`); this is the browser agreeing with it —
 * a real canvas box, a real `displayScale`, a real render scale.
 */
interface WorldTextSizeReport {
    scene: string;
    zoom: number;
    cssPxPerGamePx: number | null;
    minCssPx: number;
    texts: { text: string; visible: boolean; readable: boolean; requestedWorldPx: number; cssPx: number | null }[];
}

/** Rounding slack: one CSS px of the glyph box is several device px on a phone. */
const SLACK_CSS_PX = 0.01;

/**
 * Assert every readable label in the live scene reads at or above the floor,
 * and that there are at least `atLeast` of them (the scene really built its
 * prompt). Returns the report for anything more a caller wants to say.
 */
export async function expectReadableWorldText(
    page: Page,
    where: string,
    atLeast = 1,
): Promise<WorldTextSizeReport> {
    const read = async () =>
        (await page.evaluate(() =>
            (window as unknown as { __pmdTestApi: { worldTextSizes(): Promise<unknown> } }).__pmdTestApi.worldTextSizes(),
        )) as WorldTextSizeReport | null;
    // A district builds its prompt at the END of its create (after the
    // walker has control), so wait for the labels rather than read the
    // first frame. This is also what makes a walk out of the map safe to
    // start: a held key before that is dropped (measured: a walk from
    // `spawn-south` straight after `waitForPlayerControl` never moved).
    await expect
        .poll(async () => (await read())?.texts.filter(t => t.readable).length ?? 0, {
            message: `${where}: fewer readable labels than expected`,
            timeout: 30_000,
        })
        .toBeGreaterThanOrEqual(atLeast);
    const report = await read();
    expect(report, `${where}: no scene to measure`).not.toBeNull();
    const { texts, minCssPx, cssPxPerGamePx } = report!;
    expect(cssPxPerGamePx, `${where}: the canvas could not be measured`).not.toBeNull();
    const readable = texts.filter(t => t.readable);
    // Printed for the PR table: these are the measured numbers.
    console.log(
        `[readable] ${where} (${report!.scene}, zoom ${report!.zoom}, ${cssPxPerGamePx!.toFixed(4)} CSS px/game px): ` +
            readable
                .map(t => `"${t.text.slice(0, 16)}" ${t.requestedWorldPx}wpx → ${t.cssPx!.toFixed(1)}css`)
                .join('; '),
    );
    for (const t of readable) {
        expect(t.cssPx!, `${where}: "${t.text}" (${t.requestedWorldPx} world px) reads below the floor`)
            .toBeGreaterThanOrEqual(minCssPx - SLACK_CSS_PX);
    }
    return report!;
}

/**
 * The title screen ("Press START"), measured: the suite boots past it, so
 * this brings it up over the live scene, measures its lines (byline, prompt,
 * footer, and the graphics hint when it fits), and confirms it with Enter —
 * which goes on to the main menu, as on a real load.
 */
export async function expectReadableTitleScreen(page: Page, where: string): Promise<void> {
    const started = await page.evaluate(() =>
        (window as unknown as { __pmdTestApi: { showTitleScreen(): boolean } }).__pmdTestApi.showTitleScreen(),
    );
    expect(started, `${where}: no scene to start the title from`).toBe(true);
    await page.waitForFunction(
        () => (window as unknown as { __pmdTestApi: { currentScene(): string | null } }).__pmdTestApi.currentScene() === 'TitleScene',
    );
    // Byline, prompt and the legal line at least; the hint gives way where
    // the four do not fit (`title-layout.ts`).
    const report = await expectReadableWorldText(page, `${where}: the title screen`, 3);
    expect(
        report.texts.some(t => t.readable && t.visible && /friends/i.test(t.text)),
        `${where}: the byline was not drawn`,
    ).toBe(true);
    await page.keyboard.press('Enter');
    await page.waitForFunction(
        () => (window as unknown as { __pmdTestApi: { currentScene(): string | null } }).__pmdTestApi.currentScene() === 'MainMenuScene',
        undefined,
        { timeout: 30_000 },
    );
}
