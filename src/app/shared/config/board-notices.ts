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
        requires: { beats: ['square.chat'] },
        once: true,
    },
    {
        id: 'pond-open',
        keyBase: 'story.square.pond',
        requires: { beats: ['square.pond'] },
        once: true,
    },
    {
        id: 'yard-open',
        keyBase: 'story.square.yard',
        requires: { beats: ['square.yard'] },
        once: true,
    },
    {
        id: 'dojo-open',
        keyBase: 'story.square.dojo',
        requires: { beats: ['square.dojo'] },
        once: true,
    },
    {
        id: 'plot-open',
        keyBase: 'story.square.plot',
        requires: { beats: ['square.plot'] },
        once: true,
    },
    {
        id: 'post-open',
        keyBase: 'story.square.post',
        requires: { beats: ['square.post'] },
        once: true,
    },
    {
        id: 'restaurant-open',
        keyBase: 'story.square.restaurant',
        requires: { beats: ['square.restaurant'] },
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
