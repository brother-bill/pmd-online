import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { waitForChatLayer } from '../helpers/boot';

/**
 * The emote wheel, in the square (W7b, doc 23 §11).
 *
 * The brief's VERIFY line: *"open the wheel with the pad button emulation,
 * pick Happy, assert the bubble sprite; solo and in a two-client probe the
 * peer sees it."* This file is the solo half, plus the keyboard loop — the
 * two-client half needs the mp-probe recipe and a second context and is a
 * deploy-time run, not an automated agent's.
 *
 * **What is actually being proved.** Not "a component rendered": that is
 * `emote-wheel.component.spec.ts`'s job and it does it with no Phaser at all.
 * What only a real browser can show is that the three layers meet — the
 * overlay takes the keypress, `EmoteService` lets it through the ownership
 * check, `ChatService` puts it on the chat path, and the SCENE performs it
 * over the right sprite, on the right body, and says it to a screen reader.
 * Every assertion below is on that seam.
 *
 * Since 2026-12-03 (owner: "emotes from the emote wheel don't need to show up
 * in chat") an emote writes no chat line; the scene that performs it
 * announces it through the CDK live region in the line's old words, and an
 * animation emote really plays on the walker (it used to be cut off by the
 * walker's next frame of standing still). `anim-emotes-on-body.spec.ts` walks
 * every animation row over three species without a browser.
 *
 * Canvas + CDN test (the square has to actually load), so it skips itself
 * when the asset host is unreachable, like the rest of the canvas suite.
 * Automated agent jobs are exempt from the e2e SUITE;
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

const wheel = (page: Page) =>
    page.evaluate(() => (window as any).__pmdTestApi.emoteWheel() as WheelReadout);

/** The CDK live region every `LiveAnnouncer.announce` writes into. */
const liveRegion = (page: Page) => page.locator('.cdk-live-announcer-element');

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

/**
 * One square for the whole file: seven tests used to boot the app FIFTEEN
 * times between them (each called `waitForTestApi` itself, and then again
 * from inside its own `enterSquare`). Serial, because the shared page is
 * worker-scoped and `mode: 'serial'` is what keeps these tests in one worker.
 *
 * Two tests now, not seven (2026-09-22). The five that went asserted the
 * wheel's own bookkeeping, which the unit suite already pins without a
 * browser — every one of them is listed where it lives:
 *
 *   - a fresh save owns the starter six and the wheel holds six of them:
 *     `emote-slots.spec.ts` "fills a fresh wheel with the free starters…" and
 *     "gives a brand-new save exactly the starters, with no record at all";
 *     `emote-registry.spec.ts` "gives a brand-new save six free emotes…".
 *   - the pad route: `emote-wheel.component.spec.ts` "completes the whole
 *     loop on the pad alone" (it only ever called `playEmote` here — no pad).
 *   - set a slot, clear it, read it back: `emote-slots.spec.ts` "clears a
 *     slot with null" and "round-trips through the stored string…".
 *   - Esc sends nothing: `emote-wheel.component.spec.ts` "Esc cancels: nothing
 *     is sent, and the wheel closes" — and folded into the keyboard test
 *     below, because the walker getting its keys back IS a seam.
 *   - the anim emote and the ownership refusal were separate tests over one
 *     service call each; they are one test below.
 */
test.describe.configure({ mode: 'serial' });

/**
 * The square, at the size this file measures at, with its bubble layer up.
 *
 * The viewport is 1:1 with the backing store and the fixture hands the page
 * back at the project default, so it is re-applied per test rather than once
 * — a resize the staged square absorbs, where a stale 1920×1080 page handed
 * to the NEXT file would not be absorbed at all.
 */
async function square(game: { page: Page; skipWithoutAssets(): void }): Promise<Page> {
    game.skipWithoutAssets();
    await game.page.setViewportSize(VIEWPORT);
    await waitForChatLayer(game.page);
    return game.page;
}

test.describe('emote wheel — solo in the square', () => {
    test('hold V: Esc cancels, then Happy bubbles over your own Pokemon', async ({ game }) => {
        const page = await square(game);

        // Put Happy on a known spoke so the probe presses a slot rather than
        // guessing at the default order.
        await page.evaluate(() =>
            (window as any).__pmdTestApi.setEmoteSlot(0, 'emoji.happy'),
        );
        const ring = page.getByRole('listbox', { name: /emote/i });
        const logLength = () =>
            page.evaluate(() => (window as any).__pmdTestApi.chatLog().length as number);
        const bubbleCount = () =>
            page.evaluate(() => (window as any).__pmdTestApi.chatBubbles().length as number);

        // Cancel first: Esc must send nothing and hand the walker its keys
        // back — a wheel that stays "open" to the scene strands the player.
        const before = await logLength();
        await page.keyboard.down('v');
        await expect(ring).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(ring).toBeHidden();
        await page.keyboard.up('v');
        expect(await bubbleCount(), 'cancelling sends nothing').toBe(0);
        expect((await wheel(page)).open, 'Esc gives the walker its input back').toBe(false);

        // The real gesture: hold V, and the ring is a listbox from that
        // moment (doc 23 §11.2).
        await page.keyboard.down('v');
        await expect(ring, 'holding V opens the wheel').toBeVisible();
        expect((await wheel(page)).open, 'the wheel stands the walker down').toBe(true);

        // Slot 0 is focused on open; Enter sends it.
        await expect(ring).toHaveAttribute('aria-activedescendant', 'emote-slot-0');
        await page.keyboard.press('Enter');

        const bubbles = await readBubbles(page, 'an emote must bubble over your own Pokemon');
        expect(bubbles.map(b => b.speakerId)).toContain('self');

        await page.keyboard.up('v');
        await expect(ring, 'releasing V closes the wheel').toBeHidden();

        // The emote is the message: no chat line. A screen reader hears it
        // through the live region instead, in the words the line used to say.
        expect(await logLength(), 'an emote writes no chat line').toBe(before);
        await expect(liveRegion(page)).toHaveText(/^.+: Happy$/);
    });

    test('an owned animation emote plays on the body, with no chat line; an unowned one is refused', async ({ game }) => {
        const page = await square(game);

        // anim.pose is a starter, and Charmander has Pose in its manifest —
        // so this is the un-degraded path (doc 23 §11.1). Pose is not in the
        // walker's narrowed load, so this also fetches the sheet first.
        const logBefore = await page.evaluate(() => (window as any).__pmdTestApi.chatLog().length as number);
        const played = await page.evaluate(() =>
            (window as any).__pmdTestApi.playEmote('anim.pose'),
        );
        expect(played).toBe(true);

        // The body is the channel: the walker strikes its Pose and holds it
        // through frames of standing still, which used to put Idle straight
        // back. Read on a tight interval: a one-shot ends on the scene clock.
        await expect
            .poll(() => page.evaluate(() => (window as any).__pmdTestApi.walkerAnimation() as string | null), {
                message: 'the Pose plays on your own Pokemon',
                intervals: [50, 50, 100, 100, 250],
                timeout: 10_000,
            })
            .toBe('Pose');
        // No chat line; the live region names it.
        expect(await page.evaluate(() => (window as any).__pmdTestApi.chatLog().length as number)).toBe(logBefore);
        await expect(liveRegion(page)).toHaveText(/^.+: Show Off$/);

        // anim.dance is the brown belt's, and this save has no belts.
        const refused = await page.evaluate(() =>
            (window as any).__pmdTestApi.playEmote('anim.dance'),
        );
        expect(refused, 'ownership gates SENDING (doc 23 §11.3)').toBe(false);

        // ...and it cannot be smuggled onto the wheel either.
        await page.evaluate(() => (window as any).__pmdTestApi.setEmoteSlot(1, 'anim.dance'));
        expect((await wheel(page)).slots[1]).not.toBe('anim.dance');
    });
});
