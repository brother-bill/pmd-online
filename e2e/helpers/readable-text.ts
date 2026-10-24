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

interface CameraApi {
    __pmdTestApi: { cameraZoom(): number | null; tuneCamera(opts: { zoom: number }): boolean };
}

/** Rounding slack: one CSS px of the glyph box is several device px on a phone. */
const SLACK_CSS_PX = 0.01;

/**
 * Assert every readable label in the live scene reads at or above the floor,
 * and that there are at least `atLeast` of them (the scene really built its
 * prompt). Returns the report for anything more a caller wants to say.
 */
async function readSizes(page: Page): Promise<WorldTextSizeReport | null> {
    return (await page.evaluate(() =>
        (window as unknown as { __pmdTestApi: { worldTextSizes(): Promise<unknown> } }).__pmdTestApi.worldTextSizes(),
    )) as WorldTextSizeReport | null;
}

/** How a caller reads the scene's labels: `readSizes`, or one that makes a short-lived label first. */
export type WorldTextReader = () => Promise<WorldTextSizeReport | null>;

export async function expectReadableWorldText(
    page: Page,
    where: string,
    atLeast = 1,
    read: WorldTextReader = () => readSizes(page),
): Promise<WorldTextSizeReport> {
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

/**
 * The same, with the live scene's camera pulled out to `zoom` first (owner
 * 2026-10-22: text readable at ANY zoom, proved at the most zoomed-out
 * camera in the game — `BALANCE.dungeonZoom.min`). A readable label follows
 * the camera's live zoom before each frame is drawn, so this waits for the
 * frame rather than reading the one the zoom was set in, then puts the
 * camera back where it was.
 */
export async function expectReadableAtZoom(
    page: Page,
    where: string,
    zoom: number,
    opts: {
        /**
         * Reads the labels where none stands on its own (a dungeon floor):
         * `readWithLeaderDamageNumber`, which makes its label and measures
         * it in one call, as that label lives only a second.
         */
        read?: WorldTextReader;
    } = {},
): Promise<void> {
    const read = opts.read ?? (() => readSizes(page));
    const cameraZoom = () => page.evaluate(() => (window as unknown as CameraApi).__pmdTestApi.cameraZoom());
    const before = await cameraZoom();
    expect(before, `${where}: no camera`).not.toBeNull();
    await page.evaluate(z => (window as unknown as CameraApi).__pmdTestApi.tuneCamera({ zoom: z }), zoom);
    try {
        // A scene that pins its zoom (a dungeon without Farsight Specs) would
        // put it straight back; that is a setup fault, not a text one.
        await expect.poll(cameraZoom, { message: `${where}: the camera would not stay at zoom ${zoom}` }).toBe(zoom);
        await expect
            .poll(
                async () => {
                    const report = await read();
                    if (!report || report.zoom !== zoom) return -Infinity;
                    const sizes = report.texts.filter(t => t.readable).map(t => t.cssPx ?? -Infinity);
                    return sizes.length ? Math.min(...sizes) - report.minCssPx : -Infinity;
                },
                { message: `${where}: a readable label stayed under the floor at zoom ${zoom}`, timeout: 15_000 },
            )
            .toBeGreaterThanOrEqual(-SLACK_CSS_PX);
        await expectReadableWorldText(page, `${where} at zoom ${zoom}`, 1, read);
    } finally {
        await page.evaluate(z => (window as unknown as CameraApi).__pmdTestApi.tuneCamera({ zoom: z }), before!);
    }
}

/**
 * A dungeon floor at the most zoomed-out camera in the game: the leader is
 * given Farsight Specs (the held item that unlocks the dungeon's wheel and
 * pinch, doc 06 §3.8) BEFORE the floor is entered, and once the camera is
 * out a real damage number is drawn over the leader to measure
 * (`readWithLeaderDamageNumber`: the scene's own `showDamageNumber`, no HP moved).
 */
export async function holdFarsightSpecs(page: Page): Promise<void> {
    await page.evaluate(async () => {
        const api = (window as unknown as {
            __pmdTestApi: {
                saveLeader(): Promise<{ id: string } | null>;
                updateRosterEntry(id: string, patch: { heldItem: string }): Promise<void>;
            };
        }).__pmdTestApi;
        const leader = await api.saveLeader();
        if (!leader) throw new Error('no save leader to hand the Specs to');
        await api.updateRosterEntry(leader.id, { heldItem: 'farsight_specs' });
    });
}

/**
 * A dungeon floor's labels with a fresh damage number over the leader, drawn
 * and measured in ONE page call. The number lives a second (its rise tween,
 * then it is destroyed), so popping it in one call and measuring in the next
 * raced it: on the CI runner (run 40047409163) the pop took 456 ms and the
 * first read 1 s, by when the label was gone and every read came back empty.
 * Here the probe module is loaded first, the number popped, two animation
 * frames let it follow the camera's zoom (it does so before each frame is
 * drawn), and the read follows in the same call: a few frames, not
 * round trips. Null off a floor.
 */
export function readWithLeaderDamageNumber(page: Page): WorldTextReader {
    return () =>
        page.evaluate(async () => {
            const api = (window as unknown as {
                __pmdTestApi: { popLeaderDamageNumber(damage: number): boolean; worldTextSizes(): Promise<unknown> };
            }).__pmdTestApi;
            // Loads the probe's chunk, so the measurement below waits on nothing.
            await api.worldTextSizes();
            if (!api.popLeaderDamageNumber(12)) return null;
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            return api.worldTextSizes();
        }) as Promise<WorldTextSizeReport | null>;
}
