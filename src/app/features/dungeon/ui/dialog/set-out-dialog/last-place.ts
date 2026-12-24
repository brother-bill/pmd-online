import { getDungeonById } from '../../../../../shared/config/dungeon-registry';
import { placementFor } from '../../../../../shared/config/regions/regions.config';
import type { CampaignRouteAct, RouteActState } from '../../../../story/lib/campaigns/campaign-route';
import { actItemId } from './set-out-rows';

/**
 * The dungeon the player last went to, as the place the gate opens on (owner
 * 2026-12-23): its group unfolded and its row selected. A player going back
 * for one more run had to unfold and find it again every time.
 */
export interface LastPlace {
    readonly dungeonId: string;
    readonly regionId: string;
}

/** The last dungeon while it can still be entered; null for one that is locked, gone or on no region. */
export function lastPlace(
    dungeonId: string | null | undefined,
    save: { isUnlocked: (id: string) => boolean; isRegionArrived: (id: string) => boolean },
): LastPlace | null {
    if (!dungeonId || !getDungeonById(dungeonId)) return null;
    const regionId = placementFor(dungeonId)?.regionId;
    if (!regionId || !save.isUnlocked(dungeonId) || !save.isRegionArrived(regionId)) return null;
    return { dungeonId, regionId };
}

/**
 * The act to unfold for it on the Story tab: the one in progress when it
 * lists the dungeon, else the latest act done that does. Null when no act of
 * the line that can be unfolded lists it.
 */
export function lastPlaceAct(
    last: LastPlace | null,
    acts: readonly CampaignRouteAct[],
    stateOf: (act: CampaignRouteAct) => RouteActState | undefined,
): CampaignRouteAct | null {
    if (!last) return null;
    const listing = acts.filter(act => act.dungeonIds.includes(last.dungeonId));
    return (
        listing.find(act => stateOf(act) === 'current') ??
        listing.filter(act => stateOf(act) === 'done').at(-1) ??
        null
    );
}

/** Its item's id in the list: under its act on the Story tab, on its own in Free Exploration. */
export function lastPlaceItemId(last: LastPlace, act: CampaignRouteAct | null): string {
    return act ? `${actItemId(act)}/${last.dungeonId}` : last.dungeonId;
}
