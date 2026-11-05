import { BALANCE } from '../../../shared/config/balance.config';
import { bossEncounter } from '../../../shared/config/boss-encounters.config';
import type { PortraitLoaderService } from '../../../shared/lib/dungeon/dungeon-player/portrait-loader.service';
import { bounded } from '../base/camera-fade';

/**
 * A boss cutscene's downloads (owner playtest 2026-11-04: on a slow link
 * the party stood frozen ~15 s before a Keeper's intro).
 *
 * The intro used to queue every speaker's portraits (every emotion, ~110
 * files) on the scene's Phaser loader and wait for its COMPLETE, which is
 * the whole queue's: the floor's enemy sprites first, with no bound. The
 * Phaser textures were never read (the story box shows the portrait
 * service's decoded blob URLs), so the portraits now go straight through
 * `PortraitLoaderService`, which fetches them in parallel on their own and
 * shares each file between every caller asking for it.
 */

/**
 * Warm every emotion of `dexNos`' portraits and wait for them at most `ms`.
 * The warm keeps going past the bound, so later lines find their faces
 * ready; a line whose face is not in yet loads that one file itself
 * (`StoryTextDialogComponent.loadPortrait`). Never throws.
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

/** Who stands on a story Keeper's stage besides the Keeper (both its scenes), by species and dex number. */
export function keeperCastOf(dungeonId: string): { species: string[]; dexNos: number[] } {
    const story = bossEncounter(dungeonId).story;
    const members = [...(story?.first.cast ?? []), ...(story?.revisit.cast ?? [])];
    return {
        species: [...new Set(members.map(member => member.species))],
        dexNos: [...new Set(members.map(member => member.dexNo))],
    };
}
