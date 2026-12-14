/**
 * The vows (doc 13 §8, doc 68 §3.4, doc 70 §9, doc 71 §13.2), in ONE table:
 * the three questions the campaign asks the hero in their own words, and
 * the one thing the hero keeps at the bottom of the Chasm.
 *
 * Owned by `story`, not by the dungeon's keeper scenes that ask them,
 * because the Team Log (this feature) reads them back and may not import
 * `dungeon` (`pmd/feature-order`). The keeper scenes import these ids and
 * options and ask under them, on the Vow page (`keeper-scenes.act2.ts`,
 * `.act3.ts`, `.act4.ts`), and `vows.config.spec.ts` pins them to the
 * literal values a save already records.
 *
 * Every key is written out whole, never built from an id: the key checks
 * (`validate:story-keys`, `i18n-keys.spec.ts`) read literals.
 */

/** Vow 1, Azelf at the lake (A2, doc 68 §2.7): "Would you still have come?" */
export const FIRST_VOW_CHOICE_ID = 'vow-1';
export const FIRST_VOW_OPTIONS = ['yes', 'later', 'silent'] as const;

/** Vow 2, Arceus on the mountain of wells (A3, doc 70 §9): "The wish, or the one who answered it?" */
export const SECOND_VOW_CHOICE_ID = 'vow-2';
export const SECOND_VOW_OPTIONS = ['answered', 'both', 'look'] as const;

/** Vow 3, the hero's goodbye as they fade (A4-5d, doc 71 §13.2). */
export const THIRD_VOW_CHOICE_ID = 'vow-3';
export const THIRD_VOW_OPTIONS = ['remember', 'thanks', 'count'] as const;

/**
 * "Keep it." (A4-5c, doc 71 §13.2): a prompt with one option, so it records
 * no choice. The beat after it is the record: the unbinding is stamped once
 * the hero has said it.
 */
export const KEPT_BEAT = 'act4.unbinding';

/** A vow: the choice that asked it, and each option's words as the prompt showed them. */
export interface VowRow {
    readonly kind: 'vow';
    readonly id: string;
    readonly promptKey: string;
    /** The Team Log's heading for it ("What you said at the lake"). */
    readonly headingKey: string;
    /** Option → the label the prompt showed for it (`<promptKey>-opt.<option>`). */
    readonly answerKeys: Readonly<Record<string, string>>;
}

/** What the hero kept: shown once its beat is on the save, in the prompt's one option's words. */
export interface KeptRow {
    readonly kind: 'kept';
    readonly id: 'kept';
    readonly beat: string;
    readonly headingKey: string;
    readonly answerKey: string;
}

export type VowTableRow = VowRow | KeptRow;

/** The Story page section's heading, "In your own words" (doc 68 §3.4, doc 70 §14 item 13, doc 71 §15 item 12). */
export const VOW_LOG_HEADING_KEY = 'story.square.log.story.vows.heading';

/**
 * The table, in story order: the lake (Act 2), the mountain of wells
 * (Act 3), then the Chasm's floor, where "Keep it." (A4-5c) is said before
 * the goodbye (A4-5d).
 */
export const VOW_TABLE: readonly VowTableRow[] = [
    {
        kind: 'vow',
        id: FIRST_VOW_CHOICE_ID,
        promptKey: 'story.keeper.azelf.first.vow.ask',
        headingKey: 'story.square.log.story.vows.lake',
        answerKeys: {
            yes: 'story.keeper.azelf.first.vow.ask-opt.yes',
            later: 'story.keeper.azelf.first.vow.ask-opt.later',
            silent: 'story.keeper.azelf.first.vow.ask-opt.silent',
        } satisfies Record<(typeof FIRST_VOW_OPTIONS)[number], string>,
    },
    {
        kind: 'vow',
        id: SECOND_VOW_CHOICE_ID,
        promptKey: 'story.keeper.arceus.first.vow.ask',
        headingKey: 'story.square.log.story.vows.wells',
        answerKeys: {
            answered: 'story.keeper.arceus.first.vow.ask-opt.answered',
            both: 'story.keeper.arceus.first.vow.ask-opt.both',
            // Carries `{{partner}}`: "(Look at {{partner}}.)".
            look: 'story.keeper.arceus.first.vow.ask-opt.look',
        } satisfies Record<(typeof SECOND_VOW_OPTIONS)[number], string>,
    },
    {
        kind: 'kept',
        id: 'kept',
        beat: KEPT_BEAT,
        headingKey: 'story.square.log.story.vows.kept',
        answerKey: 'story.act4.pecharunt.first.keep-ask-opt.go',
    },
    {
        kind: 'vow',
        id: THIRD_VOW_CHOICE_ID,
        promptKey: 'story.act4.vow-3.ask',
        headingKey: 'story.square.log.story.vows.left',
        answerKeys: {
            remember: 'story.act4.vow-3.ask-opt.remember',
            thanks: 'story.act4.vow-3.ask-opt.thanks',
            count: 'story.act4.vow-3.ask-opt.count',
        } satisfies Record<(typeof THIRD_VOW_OPTIONS)[number], string>,
    },
];
