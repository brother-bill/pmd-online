import type { InputDevice } from '../../../core/services/input/input-device.service';

/** Dialogue keys for the Tiny Woods tutorial rescue, grouped by scene and speaker. */
export const TUTORIAL_LINES = {
    plea: {
        parentArrival: 'story.act1.tutorial.plea.parent-arrival',
        parentSearch: 'story.act1.tutorial.plea.parent-search',
        parentWorry: 'story.act1.tutorial.plea.parent-worry',
        parentRequest: 'story.act1.tutorial.plea.parent-request',
        partnerReady: 'story.act1.tutorial.plea.partner-ready',
        partnerReassure: 'story.act1.tutorial.plea.partner-reassure',
        choice: 'story.act1.tutorial.plea.choice',
        choiceOptions: {
            go: 'story.act1.tutorial.plea.choice-opt.go',
            no: 'story.act1.tutorial.plea.choice-opt.no',
        },
        /**
         * Each "no" (the plea offers no way out): the Partner's next guilt
         * line, escalating and then repeating the last, and the parent asks
         * again before the choice comes back.
         */
        refusal: {
            partnerFirst: 'story.act1.tutorial.plea.refusal.partner.1',
            partnerSecond: 'story.act1.tutorial.plea.refusal.partner.2',
            partnerLast: 'story.act1.tutorial.plea.refusal.partner.3',
            parent: 'story.act1.tutorial.plea.refusal.parent',
        },
    },
    floorEntry: {
        partner: 'story.act1.tutorial.floor-entry.partner',
    },
    room: {
        childFound: 'story.act1.tutorial.room.child-found',
        partnerQuestion: 'story.act1.tutorial.room.partner-question',
        childTask: 'story.act1.tutorial.room.child-task',
        childMemory: 'story.act1.tutorial.room.child-memory',
        hero: 'story.act1.tutorial.room.hero',
        childHome: 'story.act1.tutorial.room.child-home',
        partnerHome: 'story.act1.tutorial.room.partner-home',
    },
    return: {
        placeholder: 'story.act1.tutorial.return.placeholder',
        parentReunion: 'story.act1.tutorial.return.parent-reunion',
        childApology: 'story.act1.tutorial.return.child-apology',
        parentRelief: 'story.act1.tutorial.return.parent-relief',
        parentGratitude: 'story.act1.tutorial.return.parent-gratitude',
        childThanks: 'story.act1.tutorial.return.child-thanks',
        partnerReply: 'story.act1.tutorial.return.partner-reply',
        parentGift: 'story.act1.tutorial.return.parent-gift',
        parentThanks: 'story.act1.tutorial.return.parent-thanks',
        childFarewell: 'story.act1.tutorial.return.child-farewell',
    },
    rank: {
        up: 'story.act1.tutorial.rank-up',
        reward: 'story.act1.tutorial.rank-reward',
    },
    retry: {
        parent: 'story.act1.tutorial.retry.parent',
    },
    partyDeferral: {
        parent: 'story.act1.tutorial.party-deferral.parent',
    },
} as const;

export type TutorialTipId =
    | 'turns'
    | 'levels'
    | 'belly'
    | 'oran'
    | 'reviver'
    | 'coop'
    | 'journal'
    | 'enemy-near'
    | 'facing'
    | 'wait';

/**
 * The coach emits these ids; each maps to one partner line. A tip that
 * names a control has one line per input device instead, each taking the
 * control's glyph as `{{button}}` (`tutorialTipLine` picks the row); the
 * wait tip names two, Sprint as `{{sprint}}` and the attack as `{{attack}}`.
 */
export const TUTORIAL_TIPS = {
    turns: 'story.act1.tutorial.tips.turns',
    levels: 'story.act1.tutorial.tips.levels',
    belly: 'story.act1.tutorial.tips.belly',
    oran: 'story.act1.tutorial.tips.oran',
    reviver: 'story.act1.tutorial.tips.reviver',
    coop: 'story.act1.tutorial.tips.coop',
    journal: 'story.act1.tutorial.tips.journal',
    'enemy-near': 'story.act1.tutorial.tips.enemy-near',
    facing: {
        keyboard: 'story.act1.tutorial.tips.facing.keyboard',
        gamepad: 'story.act1.tutorial.tips.facing.gamepad',
        touch: 'story.act1.tutorial.tips.facing.touch',
    },
    wait: {
        keyboard: 'story.act1.tutorial.tips.wait.keyboard',
        gamepad: 'story.act1.tutorial.tips.wait.gamepad',
        touch: 'story.act1.tutorial.tips.wait.touch',
    },
} as const satisfies Record<TutorialTipId, string | Readonly<Record<InputDevice, string>>>;

/** The wait tip on a keyboard or a pad whose player gave Rest a control of its own (`{{rest}}`). */
export const TUTORIAL_WAIT_OWN_TIP = 'story.act1.tutorial.tips.wait.own';
