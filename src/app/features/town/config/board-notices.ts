import { getTownFeature } from '../../../shared/config/town/town-features';

/**
 * Generic bulletin-board notices (doc 13 §7's notice kind, made data —
 * doc 14 P1 #5): pinned paper notes on the daily tab, above the missions.
 * A notice is TEXT, never an acceptable mission — the A1-8 wrongness
 * posting (`initWrongness`) is the hand-rolled precedent this generalises.
 *
 * The note body is the `${keyBase}.notice` i18n key;
 * `validate-story-keys` reads this module and requires it in en/es/ja.
 */

export interface NoticeDef {
    id: string;
    /** i18n subtree root; the rendered line is `${keyBase}.notice`. */
    keyBase: string;
    requires: {
        beats?: readonly string[];
        notBeats?: readonly string[];
        minRankTier?: number;
    };
    /** Show on one board visit only (seen state rides a story flag). */
    once?: boolean;
}

/** storyFlag recording that a `once` notice was displayed. */
export function noticeSeenFlag(id: string): string {
    return `board-notice-${id}`;
}

export const BOARD_NOTICES: readonly NoticeDef[] = [
    // The guildmaster asking after the founding ledger — points inducted
    // players at the charter scene; retires once the ledger is home.
    {
        id: 'charter',
        keyBase: 'story.square.charter',
        requires: { beats: ['act1.guild-induction'], notBeats: ['square.charter'] },
    },
    // One reopening announcement per town feature, once it is remembered.
    {
        id: 'chat-open',
        keyBase: 'story.square.chat',
        requires: { beats: [getTownFeature('chat').beat] },
        once: true,
    },
    {
        id: 'pond-open',
        keyBase: 'story.square.pond',
        requires: { beats: [getTownFeature('pond').beat] },
        once: true,
    },
    {
        id: 'yard-open',
        keyBase: 'story.square.yard',
        requires: { beats: [getTownFeature('yard').beat] },
        once: true,
    },
    {
        id: 'dojo-open',
        keyBase: 'story.square.dojo',
        requires: { beats: [getTownFeature('dojo').beat] },
        once: true,
    },
    {
        id: 'plot-open',
        keyBase: 'story.square.plot',
        requires: { beats: [getTownFeature('plot').beat] },
        once: true,
    },
    {
        id: 'post-open',
        keyBase: 'story.square.post',
        requires: { beats: [getTownFeature('post').beat] },
        once: true,
    },
    {
        id: 'restaurant-open',
        keyBase: 'story.square.restaurant',
        requires: { beats: [getTownFeature('restaurant').beat] },
        once: true,
    },
    {
        // Persian files the well's water rights (doc 68 A2-5e), first.
        id: 'oldwell-open',
        keyBase: 'story.square.oldwell',
        requires: { beats: [getTownFeature('oldwell').beat] },
        once: true,
    },
    {
        // A3-0c (doc 70 §3): the Wingull twins' gossip, Corsola giving its
        // shells away. From the Refrain until Corsola is freed mid-run in
        // Spacial Rift (§8.1), or Palkia's fight, whichever comes first.
        id: 'act3-corsola',
        keyBase: 'story.act3.corsola',
        requires: { beats: ['act3.briefing'], notBeats: ['act3.palkia', 'act3.corsola-bound'] },
    },
    {
        // Corsola back home (doc 70 §8.1): the twins' gossip, once.
        id: 'act3-twins-corsola',
        keyBase: 'story.act3.twins-corsola',
        requires: { beats: ['act3.corsola-bound'] },
        once: true,
    },
    {
        // The Wingull twin back home (§8.1): one notice each, contradicting
        // each other, pinned side by side on the same visit.
        id: 'act3-twin-delivering',
        keyBase: 'story.act3.twin-delivering',
        requires: { beats: ['act3.wingull-bound'] },
        once: true,
    },
    {
        id: 'act3-twin-awake',
        keyBase: 'story.act3.twin-awake',
        requires: { beats: ['act3.wingull-bound'] },
        once: true,
    },
    {
        // Magnemite has no station (doc 70 §10.2): its file on Team Rascal,
        // reclassified once the gang joins the town openly (A3-4a), is a
        // notice on the board.
        id: 'act3-magnemite-file',
        keyBase: 'story.act3.magnemite-file',
        requires: { beats: ['act3.nib'] },
        once: true,
    },
    {
        // R34: A1-8's client, D, remembered an old road that had gone
        // (`story.act1.wrongness1.cancel`). Pecharunt's opened hands sent
        // everything it took home, so D's road is back: a notice once the
        // hero is home too (A4-6c), for a save that read the cancellation.
        id: 'act4-road-home',
        keyBase: 'story.act4.road-home',
        requires: { beats: ['act4.return', 'act1.wrongness-1'] },
        once: true,
    },
];

/**
 * The notices a board visit shows, pure: beats are service-level ids
 * (no `spine.` prefix), `seen` holds ids whose `noticeSeenFlag` is set.
 */
export function availableNotices(state: {
    beats: ReadonlySet<string>;
    rankTier: number;
    seen: ReadonlySet<string>;
}): NoticeDef[] {
    return BOARD_NOTICES.filter(notice => {
        const req = notice.requires;
        if (notice.once && state.seen.has(notice.id)) return false;
        if (req.minRankTier !== undefined && state.rankTier < req.minRankTier) return false;
        if (req.beats?.some(beat => !state.beats.has(beat))) return false;
        if (req.notBeats?.some(beat => state.beats.has(beat))) return false;
        return true;
    });
}
