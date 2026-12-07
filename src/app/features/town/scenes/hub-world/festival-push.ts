/**
 * The square's push toward the Lantern Festival (#5705): Jirachi's Week day
 * 4 plays at the Landing, and only there, so a player who never walks south
 * never sees it, and days 5–7 never start. While day 4 is due the square
 * says so, with a short line from Jirachi on the stone and an offer to walk
 * to the Landing (`HubWorldScene.maybePushFestival`).
 *
 * This file only DECIDES: pure, no Angular, no Phaser.
 *
 * - The first square entry of a game day on which day 4 is due pushes.
 * - While it stays due, every square entry after a dungeon run pushes again.
 * - Never twice in one square visit, and never on an entry another story
 *   beat already had.
 *
 * The game day last pushed lives in the story record's choices map
 * (`FESTIVAL_PUSH_CHOICE_ID`), so a reload is not a "first entry" again.
 */

import { JIRACHI_FESTIVAL_DAY, jirachiFestivalDue } from '../../../story/lib/jirachi-week';

/**
 * Where the game day of the last push is kept (`StoryStateService.getChoice`
 * / `setChoiceOwned`). Under `act2-` so a scoped story reset of Act 2 drops
 * it with the act's other choices.
 */
export const FESTIVAL_PUSH_CHOICE_ID = 'act2-festival-pushed-on';

/** The day of Jirachi's Week the push is for: the Lantern Festival at the Landing. */
export const FESTIVAL_DAY = JIRACHI_FESTIVAL_DAY;

/** What the push reads of the Week (`StoryDirectorService.jirachiWeek()`). */
export interface FestivalWeek {
    readonly next: number | null;
    readonly waiting: string | null;
}

export interface FestivalPushInput {
    /** The Week as it stands, or null with no Act 2. */
    readonly week: FestivalWeek | null;
    /** Today's game day (`storyDirector.clockReading().today`). */
    readonly today: string;
    /** The game day the square last pushed, or null when it never has. */
    readonly lastPushedDay: string | null;
    /** This entry came up from a dungeon (`arrivedFrom === 'dungeon'`). */
    readonly fromDungeon: boolean;
    /** This square visit (`hubVisitId`) already pushed. */
    readonly pushedThisVisit: boolean;
    /** Another story beat played on this entry (`maybePlayStoryCutscenes` was not null). */
    readonly otherBeat: boolean;
}

/** Day 4 is due right now: the Week's next day, and nothing to wait for. */
export function festivalDue(week: FestivalWeek | null): boolean {
    return jirachiFestivalDue(week);
}

/** Push now? */
export function shouldPushFestival(input: FestivalPushInput): boolean {
    if (input.otherBeat || input.pushedThisVisit) return false;
    if (!festivalDue(input.week)) return false;
    if (input.lastPushedDay !== input.today) return true;
    return input.fromDungeon;
}
