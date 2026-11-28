import { getRegion } from '../../../../../../shared/config/regions/regions.config';
import type { CampaignRouteAct } from '../../../../../story/lib/campaigns/campaign-route';
import type { GateTranslate } from '../../dungeon-select-dialog/gate-rows';
import type { ActRow, RegionVisitRow, StoryRunRow } from '../set-out-rows';
import type { GateDetail, GateKicker } from './gate-detail';

/**
 * The detail pane for the row kinds `gate-rows.ts` does not have: an act of
 * the story (G5), a region to visit (R2) and a story run left for later
 * (R74). Pure, like `gateDetail`.
 */

const EMPTY = { tiles: [], flags: [], rules: [], storyQuests: [], partyCapNote: null } as const;

function regionName(t: GateTranslate, regionId: string): string {
    const region = getRegion(regionId);
    return region ? t(`${region.keyBase}.name`) : regionId;
}

/** An act: its state, how much of it is done, and the regions it passes through. */
export function actDetail(t: GateTranslate, row: ActRow, act: CampaignRouteAct): GateDetail {
    const regions = act.stops.map(stop => regionName(t, stop.regionId)).join(', ');
    const kickers: GateKicker[] = [{ key: 'story', text: t('set_out.detail.kicker.story') }];
    if (row.state === 'locked') kickers.push({ key: 'locked', text: t('set_out.detail.kicker.locked') });
    const lines = [row.band, row.blurb, t('set_out.story.regions_line', { regions })];
    return {
        ...EMPTY,
        kind: row.state === 'locked' ? 'locked' : 'group',
        title: row.label,
        subtitle: t('set_out.story.required_line', { met: row.met, needed: row.needed, total: act.dungeonIds.length }),
        regionId: row.regionId,
        kickers,
        lines,
        foldHint: row.state === 'current' || row.state === 'done',
    };
}

/** A region on the Regions tab: its actions, or why it is shut. */
export function visitDetail(t: GateTranslate, row: RegionVisitRow): GateDetail {
    const base = {
        ...EMPTY,
        title: row.label,
        subtitle: row.band,
        regionId: row.regionId,
        kickers: [{ key: 'region' as const, text: t('set_out.detail.kicker.region') }],
    };
    if (!row.open) {
        return {
            ...base,
            kind: 'locked',
            kickers: [...base.kickers, { key: 'locked', text: t('set_out.detail.kicker.locked') }],
            lines: [row.blurb, t('set_out.detail.locked_line', { reason: row.lockLabel })],
        };
    }
    return {
        ...base,
        kind: 'group',
        lines: [row.mapSceneKey ? t('set_out.regions.visit_line', { region: row.label }) : t('set_out.regions.no_map_line')],
        actions: {
            regionId: row.regionId,
            visit: row.mapSceneKey
                ? {
                      label: t('set_out.regions.visit', { region: row.label }),
                      aria: t('set_out.regions.visit_aria', { region: row.label }),
                  }
                : null,
            browse: {
                label: t('set_out.regions.browse'),
                aria: t('set_out.regions.browse_aria', { region: row.label }),
            },
        },
    };
}

/**
 * A story run left for later (R74): what waits, how deep it is and that it
 * is solo. In a party the pane says why Enter is off; `actLabel` is the
 * act's own line ("Act 2 · The Toll").
 */
export function storyRunDetail(t: GateTranslate, row: StoryRunRow, actLabel: string): GateDetail {
    const lines = [
        row.blocked ? t('set_out.story_run.party') : row.blurb,
        t('set_out.story_run.floors', { floors: row.floors }),
        t('set_out.story_run.solo'),
    ];
    return {
        ...EMPTY,
        kind: 'group',
        title: row.label,
        subtitle: actLabel,
        regionId: null,
        kickers: [{ key: 'story', text: t('set_out.detail.kicker.story') }],
        lines,
    };
}
