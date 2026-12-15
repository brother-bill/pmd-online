import { getTownFeature } from '../../../shared/config/town/town-features';
import { CHARIZARD_LETTER_BEAT, OVERDUE_CHARTER_BEAT } from '../../story/lib/campaigns/act3-epilogue.campaign';

/**
 * Generic bulletin-board notices (doc 13 §7's notice kind, made data —
 * doc 14 P1 #5): pinned paper notes on the daily tab, above the missions.
 * A notice is TEXT, never an acceptable mission — the A1-8 wrongness
 * posting (`initWrongness`) is the hand-rolled precedent this generalises.
 *
 * The note body is the `${keyBase}.notice` i18n key;
 * `validate-story-keys` reads this module and requires it in en/es/ja.
 *
 * A notice may carry ONE action (doc 70 item 15, #6490): a button on the
 * card that hands the board to a story beat whose campaign home is the
 * board (`{ kind: 'board' }`), as A1-8's wrongness note hands it to the
 * Partner's reply. The beat's scene is registered in `BOARD_BEAT_SCENES`
 * (`lib/board-notice/board-beat-scenes.ts`); the board shows the button
 * only while that beat is due and has a scene.
 */

/**
 * What a notice's button does.
 *
 * - `read`: the beat is read from the board (a letter, a posting's P.S.).
 * - `pay`: the notice is a fee owed somewhere in town. The board names no
 *   price and takes no money; it says the fee is paid at the counter the
 *   notice names, and the payment is the beat's scene's to take.
 *
 * `labelKey` is the button's i18n key, in en, es and ja
 * (`NOTICE_ACTION_LABELS` are the stock ones).
 */
export type NoticeAction =
    | { kind: 'read'; beat: string; labelKey: string }
    | { kind: 'pay'; beat: string; labelKey: string };

/** The stock button labels, one per action kind. */
export const NOTICE_ACTION_LABELS: Readonly<Record<NoticeAction['kind'], string>> = {
    read: 'story.board.notice-action.read',
    pay: 'story.board.notice-action.pay',
};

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
    /** The card's one button, when it has one (see `NoticeAction`). */
    action?: NoticeAction;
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
        // §10.1 (doc 70 item 15, #6490): Charizard's letter, pinned up the
        // morning after Act 3's card, until it is read. Its button hands
        // over to the square's scene at the board, which reads the P.S. by
        // `north-dragon` (`playCharizardLetter`).
        id: 'act3-charizard-letter',
        keyBase: 'story.act3.letter',
        requires: { beats: ['act3.complete'], notBeats: [CHARIZARD_LETTER_BEAT] },
        action: { kind: 'read', beat: CHARIZARD_LETTER_BEAT, labelKey: NOTICE_ACTION_LABELS.read },
    },
    {
        // §10.1: the OVERDUE charter, pinned under the letter until it is
        // settled. Its button hands over to the square's scene at Persian's
        // bank, which asks pay or leave and takes the fee
        // (`playCharter`, `alakazam-charter`): the board takes no money.
        id: 'act3-overdue-charter',
        keyBase: 'story.act3.charter',
        requires: { beats: [CHARIZARD_LETTER_BEAT], notBeats: [OVERDUE_CHARTER_BEAT] },
        action: { kind: 'pay', beat: OVERDUE_CHARTER_BEAT, labelKey: NOTICE_ACTION_LABELS.pay },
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
    {
        // A4-7e (doc 71 §10, #6497): Kyurem's Refrain is home, so Vast Ice
        // Mountain sings at night, and Cubchoo pins it up, once, after
        // Act 4's epilogue. A notice is plain text: Cubchoo's sniffle is
        // spelled into the word ("Ala-snf-kazam"), as at the observatory.
        id: 'act4-cubchoo',
        keyBase: 'story.act4.epilogue.cubchoo',
        requires: { beats: ['act4.epilogue.complete'] },
        once: true,
    },
];

/**
 * The notices a board visit shows, pure: beats are service-level ids
 * (no `spine.` prefix), `seen` holds ids whose `noticeSeenFlag` is set.
 * `notices` is the shipped list unless the board was given another
 * (`BOARD_NOTICE_ROWS`, a spec's fixture row).
 */
export function availableNotices(
    state: {
        beats: ReadonlySet<string>;
        rankTier: number;
        seen: ReadonlySet<string>;
    },
    notices: readonly NoticeDef[] = BOARD_NOTICES,
): NoticeDef[] {
    return notices.filter(notice => {
        const req = notice.requires;
        if (notice.once && state.seen.has(notice.id)) return false;
        if (req.minRankTier !== undefined && state.rankTier < req.minRankTier) return false;
        if (req.beats?.some(beat => !state.beats.has(beat))) return false;
        if (req.notBeats?.some(beat => state.beats.has(beat))) return false;
        return true;
    });
}
