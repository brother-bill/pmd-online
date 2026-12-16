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
import { getTownFeature } from '../../../../shared/config/town/town-features';
import type { Gate } from '../../../../shared/lib/progression-gate/gate';
import { defineCampaign } from '../campaign';

/**
 * A town feature's DOOR as a gate: its row's anchor or its slow path, the
 * two fresh roads `isFeatureRemembered` reads beside the beat. A beat whose
 * scene plays only behind that door requires it, so the director never
 * nudges a player toward a place that is still shut (R76).
 */
function doorOf(id: 'pond'): Gate {
    const row = getTownFeature(id);
    return { kind: 'any', of: [row.unlock, row.slowPath] };
}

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
            //
            // The Landing plays it only once the pond's door is open
            // (`isRemembered('pond')`: the first graypatch plus Tiny Woods,
            // or Bronze rank), so the beat waits for that door too. Before
            // R76 it was due from Frosty Forest on, with the door still shut:
            // the square nudged players down to a closed pond, and the story
            // browser's S-4 landed on Whiscash's "zzz". Frosty Forest stays,
            // the owner's order for the square (doc 19 §3.1, 2026-11-03).
            // `square-doors.spec.ts` holds this row to `town-features.ts`.
            id: 'square.pond',
            requires: {
                kind: 'all',
                of: [
                    { kind: 'beat', beat: 'square.charter' },
                    { kind: 'cleared', dungeonId: 'frosty-forest' },
                    doorOf('pond'),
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
            // Pelipper's introduction at the Pelipper Post Office's counter,
            // on the Guild Grounds since doc 87 §2 (G-5). A courier who has
            // to be visited is a joke the game was not making on purpose.
            id: 'square.post-intro',
            requires: { kind: 'beat', beat: 'square.charter' },
            home: { kind: 'district', id: Scenes.PostOffice },
            patience: 2,
            priority: 30,
            nudgeKey: 'story.campaign.nudge.post-intro',
            summonsKey: 'story.campaign.summons.post-intro',
        },
    ],
});
