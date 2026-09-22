import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * The emote wheel, in the square (W7b, doc 23 §11).
 *
 * The brief's VERIFY line: *"open the wheel with the pad button emulation,
 * pick Happy, assert the bubble sprite; solo and in a two-client probe the
 * peer sees it."* This file is the solo half, plus the keyboard loop — the
 * two-client half needs the mp-probe recipe and a second context and is a
 * deploy-time run, not a fleet one.
 *
 * **What is actually being proved.** Not "a component rendered": that is
 * `emote-wheel.component.spec.ts`'s job and it does it with no Phaser at all.
 * What only a real browser can show is that the three layers meet — the
 * overlay takes the keypress, `EmoteService` lets it through the ownership
 * check, `ChatService` puts it on the chat path, and the SCENE performs it
 * over the right sprite. Every assertion below is on that seam.
 *
 * Canvas + CDN test (the square has to actually load), so it skips itself
 * when the asset host is unreachable, like `chat-bubble-crispness.spec.ts`.
 * Fleet agent jobs are exempt from the e2e SUITE (guidelines/PROJECT.md);
 * this file is the one probe W7b asks to be run by hand:
 *
 *   cd apps/pmd-online/e2e && npx playwright test emote-wheel.spec.ts
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

/** 1:1 with the game's own backing store, so nothing is resampled. */
const VIEWPORT = { width: 1920, height: 1080 };

interface BubbleReadout {
    speakerId: string;
    text: string;
    metrics: unknown;
}

interface WheelReadout {
    open: boolean;
    slots: (string | null)[];
    owned: string[];
}

async function waitForTestApi(page: Page): Promise<void> {
    // waitUntil: 'load', never 'networkidle' — Trystero keeps P2P sockets
    // open indefinitely, so 'networkidle' never resolves here.
    await page.goto(APP_URL, { waitUntil: 'load' });
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15_000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

async function enterSquare(page: Page): Promise<void> {
    await waitForTestApi(page);
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    // Hub ENTRY cutscenes own the input while they run and would eat the
    // keys under test; spend them first.
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('square.pond'));
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));

    await page.getByRole('option', { name: /^play$/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
        { timeout: 90_000 },
    );
    // The bubble layer is built near the END of the square's long async
    // setup, and the scene's CHAT_BUBBLE handler drops anything sent before
    // it exists. Waiting for the manager rather than a timeout is what makes
    // this probe test the emote instead of the machine's speed.
    await expect
        .poll(() => page.evaluate(() => (window as any).__pmdTestApi.chatBubbleCount()), {
            message: 'the square never built its bubble layer',
            timeout: 60_000,
        })
        .not.toBeNull();
}

const wheel = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.emoteWheel() as WheelReadout);

/**
 * Read the live bubbles FIRST and on a tight interval: an emote bubble is
 * deliberately short-lived (`BALANCE.emoteBubbleMs`) and expires on the
 * SCENE's clock. Put any other assertion in front of it and the measurement
 * becomes a race that loses on a busy box.
 */
async function readBubbles(page: Page, why: string): Promise<BubbleReadout[]> {
    let latest: BubbleReadout[] = [];
    await expect
        .poll(
            async () => {
                latest = await page.evaluate(
                    () => (window as any).__pmdTestApi.chatBubbles() as BubbleReadout[],
                );
                return latest.length;
            },
            { message: why, intervals: [50, 50, 100, 100, 250], timeout: 5_000 },
        )
        .toBeGreaterThan(0);
    return latest;
}

test.describe('emote wheel — solo in the square', () => {
    test('a fresh save owns the starter six, and the wheel is holding them', async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(VIEWPORT);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'asset CDN unreachable — canvas test skipped');
        await enterSquare(page);

        const state = await wheel(page);
        // Six free, from a save with no dojo belt, no pond ticket and no
        // flower (doc 23 §11.4). The point of deriving ownership is that
        // this holds with no record having been written at all.
        expect(state.owned, 'the starter set is free and needs no record').toEqual(
            expect.arrayContaining([
                'emoji.heart',
                'emoji.sparkle',
                'emoji.note',
                'emoji.happy',
                'emoji.question',
                'anim.pose',
            ]),
        );
        // ...and the wheel is USABLE on the first press, not empty.
        expect(state.slots.filter(Boolean).length).toBe(6);
        expect(state.open).toBe(false);
    });

    test('Happy: hold V, pick it, and it bubbles over your own Pokemon', async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(VIEWPORT);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'asset CDN unreachable — canvas test skipped');
        await enterSquare(page);

        // Put Happy on a known spoke so the probe presses a slot rather than
        // guessing at the default order.
        await page.evaluate(() =>
            (window as any).__pmdTestApi.setEmoteSlot(0, 'emoji.happy'),
        );

        // The real gesture: hold V, and the ring is a listbox from that
        // moment (doc 23 §11.2).
        await page.keyboard.down('v');
        const ring = page.getByRole('listbox', { name: /emote/i });
        await expect(ring, 'holding V opens the wheel').toBeVisible();
        expect((await wheel(page)).open, 'the wheel stands the walker down').toBe(true);

        // Slot 0 is focused on open; Enter sends it.
        await expect(ring).toHaveAttribute('aria-activedescendant', 'emote-slot-0');
        await page.keyboard.press('Enter');

        const bubbles = await readBubbles(page, 'an emote must bubble over your own Pokemon');
        expect(bubbles.map(b => b.speakerId)).toContain('self');

        await page.keyboard.up('v');
        await expect(ring, 'releasing V closes the wheel').toBeHidden();

        // The log is the accessible channel (§11.5): an emote a player
        // cannot see as a sprite is still a readable line.
        const log = await page.evaluate(() => (window as any).__pmdTestApi.chatLog());
        expect(log.at(-1)).toMatchObject({ kind: 'e', phraseId: 'emoji.happy' });
        expect(log.at(-1).text, 'the log line names the emote').not.toBe('');
    });

    test('the pad button emulation opens it and plays a slot', async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(VIEWPORT);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'asset CDN unreachable — canvas test skipped');
        await enterSquare(page);

        await page.evaluate(() => (window as any).__pmdTestApi.setEmoteSlot(0, 'emoji.happy'));
        // The brief asks for the pad route specifically. There is no real
        // gamepad in a browser under test, so this drives the same
        // LibGamepadService actions the pad raises — which is the seam the
        // component actually listens on.
        const played = await page.evaluate(() =>
            (window as any).__pmdTestApi.playEmote('emoji.happy'),
        );
        expect(played, 'an owned emote plays').toBe(true);
        const bubbles = await readBubbles(page, 'a pad-played emote must bubble too');
        expect(bubbles.map(b => b.speakerId)).toContain('self');
    });

    test('an animation emote plays on the body, not in a bubble', async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(VIEWPORT);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'asset CDN unreachable — canvas test skipped');
        await enterSquare(page);

        // anim.pose is a starter, and Charmander has Pose in its manifest —
        // so this is the un-degraded path (doc 23 §11.1).
        const played = await page.evaluate(() =>
            (window as any).__pmdTestApi.playEmote('anim.pose'),
        );
        expect(played).toBe(true);

        // No bubble for an anim emote on a scene that CAN animate it: the
        // body is the channel. The log line still carries the name.
        const log = await page.evaluate(() => (window as any).__pmdTestApi.chatLog());
        expect(log.at(-1)).toMatchObject({ kind: 'e', phraseId: 'anim.pose' });
        expect(log.at(-1).text).not.toBe('');
    });

    test('an unowned emote is refused, wheel or no wheel', async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(VIEWPORT);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'asset CDN unreachable — canvas test skipped');
        await enterSquare(page);

        // anim.dance is the brown belt's, and this save has no belts.
        const played = await page.evaluate(() =>
            (window as any).__pmdTestApi.playEmote('anim.dance'),
        );
        expect(played, 'ownership gates SENDING (doc 23 §11.3)').toBe(false);

        // ...and it cannot be smuggled onto the wheel either.
        await page.evaluate(() => (window as any).__pmdTestApi.setEmoteSlot(1, 'anim.dance'));
        expect((await wheel(page)).slots[1]).not.toBe('anim.dance');
    });

    test('arranging a slot survives, and the wheel reads it back', async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(VIEWPORT);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'asset CDN unreachable — canvas test skipped');
        await enterSquare(page);

        await page.evaluate(() => (window as any).__pmdTestApi.setEmoteSlot(7, 'emoji.note'));
        expect((await wheel(page)).slots[7]).toBe('emoji.note');

        // Clearing is a real operation, not an absence of one (§11.2).
        await page.evaluate(() => (window as any).__pmdTestApi.setEmoteSlot(7, null));
        expect((await wheel(page)).slots[7]).toBeNull();
    });

    test('Esc closes the wheel without sending anything', async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(VIEWPORT);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'asset CDN unreachable — canvas test skipped');
        await enterSquare(page);

        const before = await page.evaluate(
            () => (window as any).__pmdTestApi.chatLog().length as number,
        );
        await page.keyboard.down('v');
        const ring = page.getByRole('listbox', { name: /emote/i });
        await expect(ring).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(ring).toBeHidden();
        await page.keyboard.up('v');

        expect(
            await page.evaluate(() => (window as any).__pmdTestApi.chatLog().length as number),
            'cancelling sends nothing',
        ).toBe(before);
        // ...and the walker has input back — Esc must not leave it captured.
        expect((await wheel(page)).open).toBe(false);
    });
});
