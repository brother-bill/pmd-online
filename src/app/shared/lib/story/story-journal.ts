/**
 * The Team Log's Story page (doc 68 §3.6): every campaign, with a status
 * chip each, so a player knows when an act is complete and whether there
 * is any story left to unlock.
 *
 * - **Complete**: its completion beat is stamped, or every required beat
 *   is satisfied (a key scene counts once witnessed, doc 68 §3.8).
 * - **In progress**: its gate is open.
 * - **Locked**: its gate is shut (the act before it is not finished).
 * - **Coming soon**: declared by the registry but not released to this
 *   save (`released: false` outside the dev story slot): it is computed,
 *   never written by hand.
 *
 * Pure: no Angular. The director hands it the campaigns and a snapshot.
 */
import type { StoryCampaign, StorySnapshot } from './campaign';
import { isBeatSatisfied, isCampaignActive, isCampaignComplete, requiredBeats } from './campaign';

export type StoryJournalStatus = 'complete' | 'in-progress' | 'locked' | 'coming-soon';

export interface StoryJournalRow {
    id: string;
    nameKey: string;
    blurbKey?: string;
    status: StoryJournalStatus;
    /** Required beats satisfied, and how many there are. */
    done: number;
    total: number;
}

export function storyJournalRows(
    campaigns: readonly StoryCampaign[],
    snapshot: StorySnapshot,
    opts: { preview: boolean },
): StoryJournalRow[] {
    return [...campaigns]
        .sort((a, b) => a.order - b.order)
        .map(campaign => {
            const required = requiredBeats(campaign);
            const done = required.filter(beat => isBeatSatisfied(beat, snapshot)).length;
            return {
                id: campaign.id,
                nameKey: campaign.nameKey,
                ...(campaign.blurbKey ? { blurbKey: campaign.blurbKey } : {}),
                status: journalStatus(campaign, snapshot, opts),
                done,
                total: required.length,
            };
        });
}

function journalStatus(campaign: StoryCampaign, snapshot: StorySnapshot, opts: { preview: boolean }): StoryJournalStatus {
    if (campaign.released === false && !opts.preview) return 'coming-soon';
    const stamped = campaign.completionBeat ? snapshot.beats.has(campaign.completionBeat) : false;
    if (stamped || isCampaignComplete(campaign, snapshot)) return 'complete';
    return isCampaignActive(campaign, snapshot) ? 'in-progress' : 'locked';
}
