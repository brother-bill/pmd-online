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
import { MAIN_STORY_LINE, registerStoryLine } from '../story-lines';
import { ACT1_CAMPAIGN } from './act1.campaign';
import { ACT2_CAMPAIGN } from './act2.campaign';
import { ACT2_EPILOGUE_CAMPAIGN } from './act2-epilogue.campaign';
import { ACT3_CAMPAIGN } from './act3.campaign';
import { ACT3_EPILOGUE_CAMPAIGN } from './act3-epilogue.campaign';
import { ACT4_CAMPAIGN } from './act4.campaign';
import { ACT4_EPILOGUE_CAMPAIGN } from './act4-epilogue.campaign';
import { SQUARE_CAMPAIGN } from './square.campaign';

export const BUILT_IN_STORY_CAMPAIGNS = [
    ACT1_CAMPAIGN,
    SQUARE_CAMPAIGN,
    ACT2_CAMPAIGN,
    ACT2_EPILOGUE_CAMPAIGN,
    ACT3_CAMPAIGN,
    ACT3_EPILOGUE_CAMPAIGN,
    ACT4_CAMPAIGN,
    ACT4_EPILOGUE_CAMPAIGN,
] as const;

/** The story lines the built-in act campaigns belong to (`story-lines.ts`). */
export const BUILT_IN_STORY_LINES = [MAIN_STORY_LINE] as const;

/** Registers the built-in campaigns and the story lines they are acts of. */
export function installBuiltInStoryCampaigns(): void {
    for (const line of BUILT_IN_STORY_LINES) registerStoryLine(line);
    for (const campaign of BUILT_IN_STORY_CAMPAIGNS) registerStoryCampaign(campaign);
}

installBuiltInStoryCampaigns();

export {
    ACT1_CAMPAIGN,
    ACT2_CAMPAIGN,
    ACT2_EPILOGUE_CAMPAIGN,
    ACT3_CAMPAIGN,
    ACT3_EPILOGUE_CAMPAIGN,
    ACT4_CAMPAIGN,
    ACT4_EPILOGUE_CAMPAIGN,
    SQUARE_CAMPAIGN,
};
