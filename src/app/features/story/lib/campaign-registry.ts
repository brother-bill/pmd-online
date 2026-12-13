/**
 * The campaign registry (doc 35 §6/§7).
 *
 * A mutable map rather than a static array, because that is what makes a
 * downloadable campaign possible: a lazily loaded bundle calls
 * `registerStoryCampaign()` on load and the director picks it up at the next
 * moment — no rebuild of a frozen list, no schema migration, no change here.
 *
 * Registration is idempotent by id: re-registering replaces, which is how a
 * content patch ships a corrected campaign without a second entry.
 */
import type { StoryBeatDef, StoryCampaign } from './campaign';

const registry = new Map<string, StoryCampaign>();

/**
 * Add (or replace) a campaign. Returns the campaign so a module can do
 * `export const ACT1 = registerStoryCampaign(defineCampaign({...}))`.
 *
 * Throws when another campaign already holds this one's (line, act): a
 * story line has one campaign per act, or the picker cannot say which to play.
 *
 * Throws on a duplicate beat id ACROSS campaigns: beat ids are the save's
 * primary key for "did this happen", so two campaigns claiming one would make
 * completion of either unanswerable. Better to fail at module load, where the
 * stack names the offender, than to ship a story that quietly finishes itself.
 */
export function registerStoryCampaign(campaign: StoryCampaign): StoryCampaign {
    for (const other of registry.values()) {
        if (other.id === campaign.id) continue;
        if (campaign.line && other.line?.id === campaign.line.id && other.line.act === campaign.line.act) {
            throw new Error(
                `[StoryCampaign] act ${campaign.line.act} of story line '${campaign.line.id}' ` +
                    `is claimed by both '${other.id}' and '${campaign.id}'`,
            );
        }
        for (const beat of campaign.beats) {
            if (other.beats.some(existing => existing.id === beat.id)) {
                throw new Error(
                    `[StoryCampaign] beat '${beat.id}' is claimed by both ` +
                        `'${other.id}' and '${campaign.id}'`,
                );
            }
        }
    }
    const seen = new Set<string>();
    for (const beat of campaign.beats) {
        if (seen.has(beat.id)) {
            throw new Error(
                `[StoryCampaign] '${campaign.id}' declares beat '${beat.id}' twice`,
            );
        }
        seen.add(beat.id);
    }
    registry.set(campaign.id, campaign);
    return campaign;
}

/** Remove a campaign — for specs and for unloading a DLC bundle. */
export function unregisterStoryCampaign(id: string): void {
    registry.delete(id);
}

/** Every registered campaign, in `order` then id (a stable total order). */
export function storyCampaigns(): readonly StoryCampaign[] {
    return [...registry.values()].sort(
        (a, b) => a.order - b.order || a.id.localeCompare(b.id),
    );
}

/**
 * The campaigns real play runs: every released one, plus the unreleased ones
 * while `preview` is on (the dev story slot). The story browser and the
 * timeline keep reading `storyCampaigns()`, so unfinished acts stay visible
 * to the people building them.
 */
export function playableStoryCampaigns(opts: { preview: boolean }): readonly StoryCampaign[] {
    return storyCampaigns().filter(campaign => opts.preview || campaign.released !== false);
}

export function storyCampaign(id: string): StoryCampaign | undefined {
    return registry.get(id);
}

/** The campaign that owns a beat id, if any. */
export function campaignOfBeat(beatId: string): StoryCampaign | undefined {
    for (const campaign of storyCampaigns()) {
        if (campaign.beats.some(beat => beat.id === beatId)) return campaign;
    }
    return undefined;
}

/** A beat by id, across every campaign. */
export function storyBeat(beatId: string): StoryBeatDef | undefined {
    for (const campaign of storyCampaigns()) {
        const beat = campaign.beats.find(candidate => candidate.id === beatId);
        if (beat) return beat;
    }
    return undefined;
}

/**
 * Drop everything. Specs that register a fixture campaign call this in
 * `afterEach` — module singletons are shared across spec files in this
 * builder (see the app CLAUDE.md), so a fixture left behind is a failure in
 * somebody else's file.
 */
export function clearStoryCampaigns(): void {
    registry.clear();
}
