/**
 * A Lycanroc's form is permanent (owner 2026-12-19, decision page option B).
 *
 * The form a Rockruff evolves into at the Luminous Spring is the one it
 * keeps. A Lycanroc the player already had before the hour rule (#6648,
 * #6871) gets ONE free change into the form of the hour at the Spring, and
 * then its form is fixed too. This replaced #6651's free change "as often
 * as wanted".
 *
 * Two facts decide it, both on the cloud save:
 *
 *  - **Before the rule** is the roster entry's `recruitedAt` (the arrival
 *    stamp every recruit, Post withdrawal and Bring gets from
 *    `nextRecruitedAt`), earlier than `HOUR_RULE_SINCE`. The save never
 *    recorded WHEN a Rockruff evolved, so the arrival is the nearest fact it
 *    holds: anything that joined after the rule shipped became a Lycanroc
 *    under it. A Rockruff that joined before and evolved after is the one
 *    case it cannot tell, and it gets the change too (it could change form
 *    freely since #6651 anyway). A Rockruff that evolves at the Spring from
 *    now on is marked fixed when it evolves.
 *  - **Spent** is a profile story flag keyed by the roster id
 *    (`hourFormFixedFlag`), the way a raid claim rides `storyFlags`
 *    (`raidClaimFlag`): the profile's flag map is in the save contract
 *    today, so the mark survives a cloud round trip with no new contract
 *    field and no api-time redeploy. `SaveService.adoptRegisteredId` moves
 *    it with the row when the Guild Register re-keys it.
 *
 * Pure, and free of feature imports so the save service can re-key the flag.
 */

/**
 * The first release that carried the hour rule: the 12-18 deploy
 * ("Ship 12-18", 46194ee4a), at midnight New York time on 2026-12-18. The
 * rule merged on 2026-12-14 (b84357e62); the later boundary is generous on
 * purpose, since a Lycanroc wrongly given one change costs nothing a player
 * did not already have under #6651, and one wrongly refused it is the
 * player the owner's option B is for.
 */
export const HOUR_RULE_SINCE = '2026-12-18T05:00:00.000Z';

const FIXED_FLAG_PREFIX = 'hour-form-fixed:';

/** The profile story flag that says this roster entry's form is fixed: its one free change is spent, or it evolved under the rule. */
export function hourFormFixedFlag(rosterId: string): string {
    return `${FIXED_FLAG_PREFIX}${rosterId}`;
}

/**
 * Whether this roster entry still has its one free change of form: it
 * joined before `HOUR_RULE_SINCE` and nothing has fixed its form since. Says
 * nothing about the species; the Spring asks only for a Lycanroc.
 * An unreadable `recruitedAt` counts as after the rule (no change).
 */
export function hourFormChangeOpen(
    member: { readonly id: string; readonly recruitedAt?: string },
    storyFlags: Readonly<Record<string, boolean>> | undefined,
): boolean {
    if (storyFlags?.[hourFormFixedFlag(member.id)] === true) return false;
    const joined = Date.parse(member.recruitedAt ?? '');
    return Number.isFinite(joined) && joined < Date.parse(HOUR_RULE_SINCE);
}
