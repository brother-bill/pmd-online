/**
 * The Square Remembers (doc 19), as the second campaign (doc 35 §6).
 *
 * These beats were always a separate arc — the town learning what it used to
 * be — and they were always gated behind Act 1's guild induction. That
 * dependency previously lived inside five `if` conditions across three
 * scenes; here it is the campaign gate, written once.
 *
 * Five of the six beats waited at a place the player had to find (doc 35 §1),
 * which is what makes this campaign the clearest beneficiary of patience.
 */
import { Scenes } from '../../../../shared/enums/scenes';
import { defineCampaign } from '../campaign';

export const SQUARE_CAMPAIGN = defineCampaign({
    id: 'square',
    order: 10,
    nameKey: 'story.campaign.square.name',
    blurbKey: 'story.campaign.square.blurb',
    gate: { kind: 'beat', beat: 'act1.guild-induction' },
    completionBeat: 'square.complete',
    beats: [
        {
            // Ampharos asks Kangaskhan for the founding ledger. Pushes on
            // hub entry today; unchanged.
            id: 'square.charter',
            spawn: 'plaza',
            home: { kind: 'hub' },
            patience: 0,
            priority: 60,
        },
        {
            // The Quick Chat badge (doc 23 §7) — handed over at the guild
            // desk, which is exactly the walk this campaign stops requiring.
            id: 'square.chat-intro',
            requires: { kind: 'beat', beat: 'square.charter' },
            home: { kind: 'station', id: 'guild' },
            patience: 1,
            priority: 40,
            nudgeKey: 'story.campaign.nudge.chat-intro',
            summonsKey: 'story.campaign.summons.chat-intro',
        },
        {
            // Persian grants the west-road plot. Pushes on hub entry today.
            id: 'square.plot',
            spawn: 'plaza',
            requires: { kind: 'beat', beat: 'square.charter' },
            home: { kind: 'hub' },
            patience: 0,
            priority: 50,
        },
        {
            // Whiscash Pond moved to the Landing's pier (doc 32 §6 H3), so
            // its home is a district rather than a square station.
            id: 'square.pond',
            requires: {
                kind: 'all',
                of: [
                    { kind: 'beat', beat: 'square.charter' },
                    { kind: 'cleared', dungeonId: 'frosty-forest' },
                ],
            },
            home: { kind: 'district', id: Scenes.DistrictSouth },
            patience: 2,
            priority: 30,
            nudgeKey: 'story.campaign.nudge.pond',
            summonsKey: 'story.campaign.summons.pond',
        },
        {
            id: 'square.yard',
            requires: {
                kind: 'all',
                of: [
                    { kind: 'beat', beat: 'square.charter' },
                    { kind: 'cleared', dungeonId: 'mt-thunder' },
                ],
            },
            home: { kind: 'district', id: Scenes.DistrictNorth },
            patience: 2,
            priority: 30,
            nudgeKey: 'story.campaign.nudge.yard',
            summonsKey: 'story.campaign.summons.yard',
        },
        {
            // Pelipper's introduction at the post station. A courier who has
            // to be visited is a joke the game was not making on purpose.
            id: 'square.post-intro',
            requires: { kind: 'beat', beat: 'square.charter' },
            home: { kind: 'district', id: Scenes.DistrictSouth },
            patience: 2,
            priority: 30,
            nudgeKey: 'story.campaign.nudge.post-intro',
            summonsKey: 'story.campaign.summons.post-intro',
        },
    ],
});
