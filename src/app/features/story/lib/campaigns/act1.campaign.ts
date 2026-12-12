/**
 * Act 1 — "Wake Up" (doc 15), migrated onto the campaign registry as the
 * first campaign (doc 35 §4/§6).
 *
 * Every beat id here is the id the shipped scenes already pass to
 * `markBeat()`/`hasBeat()`; this file declares the story, it does not rename
 * it. `campaign-registry.spec.ts` holds that correspondence.
 *
 * Patience is the only new number. A beat that already fires on hub entry
 * today declares `patience: 0` and is therefore unchanged; the six beats that
 * previously waited at a station or a board are the whole behavioural delta
 * (doc 35 §4).
 */
import { Scenes } from '../../../../shared/enums/scenes';
import { defineCampaign } from '../campaign';
import { MAIN_STORY_LINE_ID } from '../story-lines';

export const ACT1_CAMPAIGN = defineCampaign({
    id: 'act1',
    order: 0,
    // Act 1 of the main story (`story-lines.ts`).
    line: { id: MAIN_STORY_LINE_ID, act: 1 },
    nameKey: 'story.campaign.act1.name',
    blurbKey: 'story.campaign.act1.blurb',
    // No gate: Act 1 is the story a new save is already in.
    completionBeat: 'act1.complete',
    beats: [
        {
            // A1-1, the beach cold open (`BeachIntroScene`). The id is the one
            // the square's old cold open wrote, kept on purpose: every save
            // that already saw that scene carries `spine.act1.awakening`, and
            // that is what keeps a returning player off the beach.
            //
            // The cast is what gates it (null pre-quiz, or a save with no
            // Partner); there is no gate expression for "the Partner exists",
            // so `beachOwed()` keeps that check. Never PUSHED: the menu, the
            // quiz and the square route a player who owes it to the beach
            // before any moment is raised, so its home is the only place it
            // is ever handed out.
            id: 'act1.awakening',
            home: { kind: 'district', id: Scenes.BeachIntro },
            pushAt: [],
            patience: 0,
            priority: 100,
            dismissible: false,
        },
        {
            id: 'act1.tutorial',
            // The plea plays on the beach right after the awakening
            // (`BeachIntroScene`, routed by `beachOwed()`, never by a
            // moment). Once the child is found it is settled at home: the
            // family's thanks and the reward play there and record it
            // (`PlotScene`). The square is handed it only to send a save
            // that still owes those thanks home.
            requires: { kind: 'beat', beat: 'act1.awakening' },
            home: { kind: 'hub' },
            patience: 0,
            priority: 95,
            dismissible: false,
            required: false,
        },
        {
            // The welcome is scene-owned, never a town summons; legacy completion stays valid.
            id: 'home.arrival',
            requires: { kind: 'beat', beat: 'square.plot' },
            home: { kind: 'district', id: Scenes.Plot },
            pushAt: [],
            required: false,
        },
        {
            // A1-2. The boss fight IS the beat — nothing to dismiss.
            id: 'act1.bidoof',
            home: { kind: 'boss', dungeonId: 'tiny-woods' },
            pushAt: ['boss-floor'],
            patience: 0,
            dismissible: false,
        },
        {
            // A1-3. Hub entry once Tiny Woods has fallen.
            id: 'act1.alakazam-sighting',
            spawn: 'plaza',
            requires: { kind: 'cleared', dungeonId: 'tiny-woods' },
            home: { kind: 'hub' },
            patience: 0,
            priority: 90,
        },
        {
            // A1-4 — THE one that mattered (doc 35 §1). Every town feature
            // hangs off this beat, and it used to wait at a desk forever.
            id: 'act1.guild-induction',
            requires: { kind: 'beat', beat: 'act1.alakazam-sighting' },
            home: { kind: 'station', id: 'guild' },
            patience: 1,
            priority: 80,
            nudgeKey: 'story.campaign.nudge.guild-induction',
            summonsKey: 'story.campaign.summons.guild-induction',
        },
        {
            // A1-5. An injected room inside dungeon 3 — unavoidable by
            // construction, and the only beat whose home is a floor.
            id: 'act1.first-graypatch',
            home: { kind: 'floor', dungeonId: 'mt-thunder', floor: 3 },
            pushAt: ['floor-enter'],
            patience: 0,
            dismissible: false,
        },
        {
            id: 'act1.vignette-bell',
            spawn: 'plaza',
            requires: { kind: 'cleared', dungeonId: 'mt-blaze' },
            home: { kind: 'hub' },
            patience: 0,
            priority: 70,
        },
        {
            id: 'act1.mewtwo',
            home: { kind: 'boss', dungeonId: 'western-cave' },
            pushAt: ['boss-floor'],
            patience: 0,
            dismissible: false,
        },
        {
            // A1-8. The board posts it, the board cancels it. Two beats, and
            // only the SECOND one closes the thread — so the first is not
            // required for completion (a player who read the cancellation
            // without ever seeing the posting still finished A1-8).
            id: 'act1.wrongness-posted',
            // The board's own precondition is `highestUnlockedIndex() >= 6`,
            // which the `Gate` union cannot express today; the nearest
            // expressible approximation is used here and the board keeps its
            // own check as the authority until an `unlocked` gate kind exists.
            requires: { kind: 'beat', beat: 'act1.vignette-bell' },
            home: { kind: 'board' },
            patience: 2,
            priority: 20,
            required: false,
            nudgeKey: 'story.campaign.nudge.wrongness',
            summonsKey: 'story.campaign.summons.wrongness',
        },
        {
            id: 'act1.wrongness-1',
            requires: { kind: 'beat', beat: 'act1.wrongness-posted' },
            home: { kind: 'board' },
            patience: 2,
            priority: 20,
            required: false,
            nudgeKey: 'story.campaign.nudge.wrongness',
            summonsKey: 'story.campaign.summons.wrongness',
        },
        {
            id: 'act1.lugia',
            home: { kind: 'boss', dungeonId: 'surrounded-sea' },
            pushAt: ['boss-floor'],
            patience: 0,
            dismissible: false,
        },
    ],
});
