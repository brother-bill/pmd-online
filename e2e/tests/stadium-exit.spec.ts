import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterNorth } from '../helpers/boot';
import { nextFrame, playerPos, requirePlayerPos, waitForPlayerControl, walkTo } from '../helpers/walk';

/**
 * Leaving the Stadium puts you OUTSIDE it (owner 2026-09-23, prod).
 *
 * The bug: every way out of the club landed the player back in it. The press
 * that used the doorway was still down when the Guild Grounds' stations began
 * listening, the landing point (76,544) was inside the door's own walk-up
 * radius, and the district read that same press as a new one:
 *
 * - the touch deck's X (and a pad's) is POLLED, and each visit's poll began
 *   believing the button was up — so a finger still on it read as a tap;
 * - a key is event-driven, and Phaser emits `keydown-E` for every OS
 *   auto-repeat — so an E held past the repeat delay fired the door again.
 *
 * Both held-input cases reproduced it on the build before the fix: back in
 * `ClubScene` within two seconds of leaving it. Fixed twice over:
 *
 * - `stadium-door` is a real point on `north.json`, outside the prompt;
 * - `InteractEdge` makes every district's interact wait for the input to be
 *   seen up after an arrival, and ignores key auto-repeat.
 *
 * Why this needs a browser: the seam IS the subject — real keyboard events
 * through Phaser's window listeners, across a real scene transition. The
 * unit halves are `interact-edge.spec.ts` (the frames, including "does not
 * take a pad/touch button held across the arrival") and the two district
 * specs (where the landing is).
 *
 * The touch deck's X held through the exit was a third case here until
 * 2026-11-05 (owner-approved test audit): it cost a second club entry and
 * a doorway placement under touch emulation, for the polled-button half
 * `interact-edge.spec.ts` already pins. The E case keeps the real keyboard
 * seam. Esc no longer leaves (2026-12-01: it is the game's menu key, and
 * opens the town menu here as everywhere); the test presses it in the club
 * and proves it opens the menu and leaves the player on the floor, then
 * leaves by the doorway with one fresh E.
 *
 * The hold is a COMMAND, not a wait: the input goes down at the club's door
 * and stays down until the grounds' station input is live and polling (see
 * `waitForGrounds`), whatever the box's clock.
 * "Two seconds later" is counted in rendered frames for the same reason.
 */

/** Bellossom's post — the station anchor the walk-up radius is measured from. */
const STADIUM = { x: 106, y: 512 };
/** `stadium-door` on `north.json` — where leaving the club lands. */
const STADIUM_DOOR = { x: 106, y: 572 };
/** `BALANCE.walkUpPromptRadiusPx`. */
const PROMPT_RADIUS = 56;
/** The club's `leave` target is its doorway at (210,1000); the walker's floor stops at y 984. */
const CLUB_DOORWAY = { x: 210, y: 980 };
/** ~2s at 60fps, counted in frames rather than on the wall clock. */
const SETTLE_FRAMES = 120;

function currentScene(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.currentScene());
}

function waitForScene(page: Page, key: string): Promise<unknown> {
    return page.waitForFunction(
        (want: string) => (window as any).__pmdTestApi.currentScene() === want,
        key,
    );
}

/** Into the club from the Guild Grounds, through the station's real handler. */
async function intoClubAtDoor(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));
    await enterNorth(page);
    await waitForPlayerControl(page, 30_000);
    // Not awaited: the handler resolves after the transition it starts.
    await page.evaluate(() => {
        void (window as any).__pmdTestApi.openDistrictStation('stadium');
    });
    await waitForScene(page, 'ClubScene');
    await requirePlayerPos(page, 'the club floor');
    await waitForPlayerControl(page, 30_000);
    await standAtClubDoorway(page);
}

/**
 * On the club's doorway, by `placeWalker` rather than a walk. The club's
 * spawn is (700,930), ~490px from the door, and the test used to walk it
 * twice: about 16s each at a CI runner's 30px/s, for a route that is not
 * this spec's subject (the held press through the exit is). Placed, then a
 * frame for the feet box and the door's prompt to follow the body.
 */
async function standAtClubDoorway(page: Page): Promise<void> {
    expect(await page.evaluate(
        (at: { x: number; y: number }) => (window as any).__pmdTestApi.placeWalker(at.x, at.y),
        CLUB_DOORWAY,
    )).toBe(true);
    await nextFrame(page);
    await nextFrame(page);
    const at = await requirePlayerPos(page, "the club's doorway");
    expect(Math.hypot(at.x - CLUB_DOORWAY.x, at.y - CLUB_DOORWAY.y), `stood at (${at.x},${at.y})`).toBeLessThan(8);
}

/**
 * The grounds are fully staged, station input and all — the far end of a
 * held press.
 *
 * NOT "the walker is under control": that is true ~1.3s before the stations
 * listen, because `onDistrictCreate` awaits a CDN sheet per keeper first, and
 * a press released inside that window never reaches them. Measured on the
 * build before the fix: X released at 0.5s or 1s after the exit stayed
 * outside, X held for 3s was back in the club at 1.8s. `promptReady` is the
 * `[E]` text object, which `DistrictScene` builds in the same task that runs
 * `onDistrictReady` → `installStationInput`, so once it reads true the
 * station input exists; the frames after it are its polls running.
 */
async function waitForGrounds(page: Page): Promise<void> {
    await waitForScene(page, 'DistrictNorthScene');
    await requirePlayerPos(page, 'the Guild Grounds');
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.districtStations()?.promptReady === true,
        undefined,
        { timeout: 30_000 },
    );
    for (let i = 0; i < 5; i++) await nextFrame(page);
}

/**
 * Outside, by the door, and still outside `SETTLE_FRAMES` frames later —
 * with every one of those frames checked, so a bounce into the club and back
 * cannot hide between two reads.
 */
async function expectOutsideTheStadium(page: Page, how: string): Promise<void> {
    const scenes = await page.evaluate(
        (frames: number) =>
            new Promise<string[]>(resolve => {
                const seen = new Set<string>();
                let n = 0;
                const tick = () => {
                    seen.add(String((window as any).__pmdTestApi.currentScene()));
                    if (++n >= frames) resolve([...seen]);
                    else requestAnimationFrame(tick);
                };
                requestAnimationFrame(tick);
            }),
        SETTLE_FRAMES,
    );
    expect(scenes, `${how}: the grounds handed the player back into the club`).toEqual([
        'DistrictNorthScene',
    ]);
    const at = await playerPos(page);
    expect(at, `${how}: no player on the grounds`).not.toBeNull();
    expect(
        Math.hypot(at!.x - STADIUM_DOOR.x, at!.y - STADIUM_DOOR.y),
        `${how}: landed at (${at!.x},${at!.y}), not by the stadium's door`,
    ).toBeLessThan(48);
    expect(
        Math.hypot(at!.x - STADIUM.x, at!.y - STADIUM.y),
        `${how}: landed inside the door prompt, where a held press re-enters`,
    ).toBeGreaterThanOrEqual(PROMPT_RADIUS);
}

/** From the grounds by the door, back into the club with one fresh E. */
async function reenterByE(page: Page): Promise<void> {
    await walkTo(page, { x: STADIUM.x, y: STADIUM.y + 30 }, 'the stadium door');
    await page.keyboard.press('e');
    await waitForScene(page, 'ClubScene');
    await requirePlayerPos(page, 'the club floor');
    await waitForPlayerControl(page, 30_000);
}

test.describe.configure({ mode: 'serial' });
test.describe('leaving the Stadium (owner 2026-09-23)', () => {
    // ONE test, ONE club entry: a reset from INSIDE the club currently throws
    // in `ClubScene.updateReflections`, so the test ends on the grounds.
    // Each proof names its input in every assertion message, so a failure
    // says which one bounced.
    test('E held (auto-repeating) through the exit does not re-open the door; Esc opens the menu and the doorway leaves', async ({
        game,
    }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/district/north.png']);
        await intoClubAtDoor(page);

        // ── E, held through the exit and auto-repeating ──
        await page.keyboard.down('e');
        await waitForGrounds(page);
        // The OS's auto-repeat, arriving on the grounds: Playwright marks a
        // `down` of a key that is already down `repeat: true`, as a browser
        // does. Each is a COMMAND followed by a frame, not a wait.
        for (let i = 0; i < 6; i++) {
            await page.keyboard.down('e');
            await nextFrame(page);
        }
        await page.keyboard.up('e');

        await expectOutsideTheStadium(page, 'E held');
        // …and the door still works: back into range, one fresh press.
        await reenterByE(page);

        // ── Esc: the game's menu key here as everywhere (2026-12-01) ──
        // It opens the town menu over the dance floor and does NOT leave;
        // a second Esc closes the menu and the player is still in the club.
        await page.waitForFunction(() => (window as any).__pmdTestApi.hubMenu().canOpen, undefined, { timeout: 30_000 });
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => (window as any).__pmdTestApi.hubMenu().open, undefined, { timeout: 10_000 });
        for (let i = 0; i < 5; i++) await nextFrame(page);
        expect(await currentScene(page), 'Esc opens the menu, it does not leave').toBe('ClubScene');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !(window as any).__pmdTestApi.hubMenu().open, undefined, { timeout: 10_000 });
        expect(await currentScene(page), 'closing the menu leaves the player on the floor').toBe('ClubScene');

        // ── The doorway, the club's way out: one fresh E ──
        // It lands outside too. It also hands the page back on the grounds:
        // the shared page's reset from INSIDE the club throws (see above) and
        // costs a re-boot.
        await waitForPlayerControl(page, 30_000);
        await standAtClubDoorway(page);
        await page.keyboard.press('e');
        await waitForGrounds(page);
        await expectOutsideTheStadium(page, 'the doorway');
        expect(await currentScene(page)).toBe('DistrictNorthScene');
    });
});
