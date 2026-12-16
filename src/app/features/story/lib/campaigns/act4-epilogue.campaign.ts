/**
 * Act 4's epilogue, Movement 7 of doc 71 (§10): the days after the return.
 *
 * Its own small campaign, gated on `act4.complete`, for the reason Acts 2
 * and 3's epilogues are (`act3-epilogue.campaign.ts`): a complete campaign
 * hands out nothing more, and doc 13 §4 keeps the spine append-only. One
 * scene per square entry. The Story page marks the first campaign Complete
 * once this one's three key scenes are seen (doc 71 §9, A4-6c).
 *
 * The beat ids are the `epilogue.*` ones the build already reads:
 * `party-post-keeper.ts` hands the post back to Chime at `epilogue.post`
 * (`PARTY_POST_RETURN_BEAT`), and the square's chatter keeps Chime `away`
 * from `act3.empty-post` until it.
 *
 * Built and released with Act 4 (part 2, 2026-11-03): the square plays all
 * four (`act4-square-cutscenes.ts`). Evensong is told over its painting,
 * the well at dusk in the square (no set yet, doc 71 §15 item 20). Since
 * 2026-12-14 the square hands A4-7a to the walkable guild hall
 * (`guild-hall-story.ts`), and tells it over the hall's painting only when
 * that will not load.
 */
import type { Gate } from '../../../../shared/lib/progression-gate/gate';
import { defineCampaign } from '../campaign';
import { PARTY_POST_RETURN_BEAT } from '../../../../shared/lib/party-post-keeper/party-post-keeper';

/** The epilogue opens once Act 4's completion beat is stamped (after the return). */
export const ACT4_EPILOGUE_GATE: Gate = { kind: 'beat', beat: 'act4.complete' };

export const ACT4_EPILOGUE_BEATS = {
    names: 'epilogue.names',
    post: PARTY_POST_RETURN_BEAT,
    evensong: 'epilogue.evensong',
    well: 'epilogue.well',
} as const;

const E = ACT4_EPILOGUE_BEATS;
const beat = (id: string): Gate => ({ kind: 'beat', beat: id });

export const ACT4_EPILOGUE_CAMPAIGN = defineCampaign({
    id: 'act4-epilogue',
    // After Act 4 (40): a tie-break only.
    order: 45,
    nameKey: 'story.campaign.act4-epilogue.name',
    blurbKey: 'story.campaign.act4-epilogue.blurb',
    gate: ACT4_EPILOGUE_GATE,
    completionBeat: 'act4.epilogue.complete',
    beats: [
        {
            // A4-7a (E, core, key): Nib's name, said by everyone, in the
            // guild hall. `{{nib}}` is "Nib" again from here.
            id: E.names,
            home: { kind: 'hub' },
            patience: 0,
            priority: 40,
            dismissible: false,
            key: true,
        },
        {
            // A4-7b (E, core, key): Chime asks for the post back
            // (`chime-post`); the post's keeper is Chime again.
            id: E.post,
            requires: beat(E.names),
            home: { kind: 'hub' },
            patience: 0,
            priority: 38,
            dismissible: false,
            key: true,
        },
        {
            // A4-7c (S, core, key): Evensong at dusk, someone small on the
            // blue step, the tower singing. Raised in the square, told in
            // Evensong itself (R85, `evensong-region-cutscene.ts`); over the
            // `partner-town-dusk` painting only when the town's will not load.
            id: E.evensong,
            requires: beat(E.post),
            home: { kind: 'hub' },
            patience: 0,
            priority: 36,
            dismissible: false,
            key: true,
        },
        {
            // A4-7d (A, trimmable): Ho-Oh at the Old Well, once, at dusk.
            // Only when the cracked bell hangs there (`faraway-ember` =
            // `take`): the scene reads the choice and plays nothing (and
            // records the beat) when it is not, as Act 3's scenes read theirs.
            // Between the post and Evensong (37): the campaign completes on
            // Evensong, and an optional beat still due then is never handed out.
            id: E.well,
            requires: beat(E.names),
            home: { kind: 'hub' },
            patience: 0,
            priority: 37,
            required: false,
        },
        // A4-7e, the ambient epilogue, is chatter and board lines: no beat.
    ],
});
