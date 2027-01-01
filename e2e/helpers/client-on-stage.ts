import type { Page } from '@playwright/test';
import { waitBudget } from './test-clock';

/**
 * The turn-in's own signals (`__pmdTestApi.sceneReplay`), waited on before
 * anything looks for what follows them. The job's client comes on stage once
 * the square is up and its sheets have arrived, then walks up on the game's
 * clock, and walks off again after the last line. A busy computer stretches
 * each of those, and none of them is the box's or the summary's to answer
 * for. Bounded by what the test has left.
 */
export async function clientOnStage(page: Page, want: 'arrived' | 'gone'): Promise<void> {
    await page.waitForFunction(
        on => {
            const { scene, actors, moving } = (window as any).__pmdTestApi.sceneReplay();
            return scene === 'HubWorldScene' && !moving && (actors.length > 0) === on;
        },
        want === 'arrived',
        { timeout: waitBudget() },
    );
}
