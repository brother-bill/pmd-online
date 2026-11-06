import type { Page } from '@playwright/test';

/**
 * The scene on screen: its main camera at full alpha with no fade running.
 *
 * Neither walker control nor a chat layer is that moment. A district mounts
 * its chat layer and hands the walker its input in `create`, then awaits
 * `onDistrictReady` and its lighting before it lifts the camera from alpha 0
 * and fades in (`DistrictScene`'s anti-pop-in), and Phaser draws nothing of
 * a camera at alpha 0. The fade is 400ms of GAME time, which a loaded runner
 * holds to 16.7ms a frame (`game-clock.ts`): 24 frames, so at 1–2fps it
 * outlasts a 15s retry by itself. That is why it is waited on here, as
 * state, before anything that reads a frame for pixels.
 *
 * Bounded by the arrival, as `waitForChatLayer` bounds the square's.
 */
export async function waitForSceneRevealed(page: Page, where: string): Promise<void> {
    try {
        await page.waitForFunction(
            () => {
                const effects = (window as any).__pmdTestApi.cameraEffects();
                return effects?.alpha === 1 && !effects.fading;
            },
            undefined,
            { timeout: 60_000 },
        );
    } catch {
        const effects = await page
            .evaluate(() => (window as any).__pmdTestApi.cameraEffects())
            .catch(() => null);
        throw new Error(`${where}: the camera never finished its reveal in 60 s (last ${JSON.stringify(effects)})`);
    }
}
