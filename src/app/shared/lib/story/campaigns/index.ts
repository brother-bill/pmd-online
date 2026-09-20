/**
 * The built-in campaigns (doc 35 §7 step 3).
 *
 * A campaign that ships with the game is registered here; a downloadable one
 * calls `registerStoryCampaign()` from its own bundle on load, which is why
 * the registry is a map and not this array.
 *
 * `installBuiltInStoryCampaigns()` is idempotent (registration replaces by
 * id), so a spec that cleared the registry to test a fixture campaign
 * restores the shipped ones by calling it again — module singletons are
 * shared between spec files in this builder, so leaving the registry empty
 * would fail somebody else's file.
 */
import { registerStoryCampaign } from '../campaign-registry';
import { ACT1_CAMPAIGN } from './act1.campaign';
import { SQUARE_CAMPAIGN } from './square.campaign';

export const BUILT_IN_STORY_CAMPAIGNS = [ACT1_CAMPAIGN, SQUARE_CAMPAIGN] as const;

export function installBuiltInStoryCampaigns(): void {
    for (const campaign of BUILT_IN_STORY_CAMPAIGNS) registerStoryCampaign(campaign);
}

installBuiltInStoryCampaigns();

export { ACT1_CAMPAIGN, SQUARE_CAMPAIGN };
