import type { Page } from '@playwright/test';

/**
 * The scene on screen: built, and its main camera at full alpha with no fade
 * running. Read as ONE state in one frame, because neither half says it
 * alone.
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
 * The camera alone does not say the build is done. `currentScene()` turns
 * to the new scene in `init`, and Phaser gives a starting scene a fresh
 * camera at alpha 1 with no fade, which only drops to alpha 0 part-way into
 * `create`. So all through the preload it reads as "revealed". The scene's
 * own lifecycle list (`resetLifecycleState`) holds `pre-create` from `init`
 * and `create` until `onCreate` returns, which is the moment the fade
 * starts: with neither pending, alpha 1 and no fade means the fade is over
 * (the same read as `base-ground-migration`'s arrival wait).
 *
 * Bounded by the arrival, as `waitForChatLayer` bounds the square's.
 */
export async function waitForSceneRevealed(page: Page, where: string): Promise<void> {
    try {
        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                const key = api.currentScene();
                const scenes = api.resetLifecycleState() as { key: string; pending: string[] }[];
                const scene = scenes.find(entry => entry.key === key);
                const building = (scene?.pending ?? []).some(label => label === 'pre-create' || label === 'create');
                const effects = api.cameraEffects();
                return !!scene && !building && effects?.alpha === 1 && !effects.fading;
            },
            undefined,
            { timeout: 60_000 },
        );
    } catch {
        const last = await page
            .evaluate(() => {
                const api = (window as any).__pmdTestApi;
                const key = api.currentScene();
                return {
                    scene: key,
                    camera: api.cameraEffects(),
                    pending: (api.resetLifecycleState() as { key: string; pending: string[] }[])
                        .find(entry => entry.key === key)?.pending ?? null,
                };
            })
            .catch(() => null);
        throw new Error(`${where}: the scene was not built and revealed in 60 s (last ${JSON.stringify(last)})`);
    }
}
