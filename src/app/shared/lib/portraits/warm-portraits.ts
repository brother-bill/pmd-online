import { bounded } from '../../../core/scenes/base/camera-fade';
import { BALANCE } from '../../config/balance.config';
import type { PortraitLoaderService } from './portrait-loader.service';

/**
 * Warm every emotion of `dexNos`' portraits and wait for them at most `ms`.
 * The warm keeps going past the bound, so later lines find their faces
 * ready; a line whose face is not in yet loads that one file itself
 * (`StoryTextDialogComponent.loadPortrait`). Never throws.
 *
 * Every scene that holds the walker, or the party, for its portraits waits
 * through this: a portrait request has no time limit of its own.
 */
export async function warmPortraitsBounded(
    portraits: Pick<PortraitLoaderService, 'preloadPortraitsFor'>,
    dexNos: readonly number[],
    ms: number = BALANCE.cutsceneAssets.portraitWaitMs,
): Promise<'ready' | 'timeout'> {
    const warm = portraits.preloadPortraitsFor([...new Set(dexNos)]).then(
        () => 'ready' as const,
        () => 'ready' as const,
    );
    return (await bounded(warm, ms)) ?? 'timeout';
}
