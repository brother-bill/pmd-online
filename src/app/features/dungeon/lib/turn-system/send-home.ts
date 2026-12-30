/**
 * Party → Send home (owner, 2026-12-29, doc 03 §3): one of the player's own
 * members leaves the floor and the team for Kangaskhan Storage, for the rest
 * of the run. The menu offers the row and the scene refuses on this one rule.
 */

/** What is asked of the body (`DungeonEntity`, or its store snapshot). */
export interface SendHomeMember {
    readonly isPlayer: boolean;
    readonly isAlly: boolean;
    readonly isRemotePeer?: boolean;
    /** Off the player's own roster: never a story guest, a client or a decoy. */
    readonly isRosterMember?: boolean;
    readonly stats: { readonly hp: number };
}

/** What is asked of the run (`DungeonRunService`). */
export interface SendHomeRun {
    isPit(): boolean;
    isDojo(): boolean;
    isTutorial?(): boolean;
    isSeeded?(): boolean;
}

/**
 * Can this member be sent home at all? Only a member of the player's own that
 * is on its feet and not in the lead, and only on a run whose team is the
 * roster's: the Daily, the Weekly, the Pit and the dojo field copies, which
 * have nowhere to go, and the tutorial's partner is its story's.
 */
export function canSendHome(member: SendHomeMember, run: SendHomeRun): boolean {
    const own = member.isRosterMember === true && member.isAlly && !member.isPlayer && !member.isRemotePeer;
    if (!own || member.stats.hp <= 0) return false;
    return fieldsRosterTeam(run);
}

/**
 * Is the team on this run the roster's own? The same runs a plain wild may
 * join on, so the Team page's recruit switch shows on these alone.
 */
export function fieldsRosterTeam(run: SendHomeRun): boolean {
    return !(run.isPit() || run.isDojo() || run.isTutorial?.() || run.isSeeded?.());
}

/** Why it did not go. Every one of these is said in the log. */
export type SendHomeRefusal = 'not-your-turn' | 'not-stored';

/** The log's line for a refusal; `not-stored` names the member. */
export const SEND_HOME_REFUSAL_KEYS: Readonly<Record<SendHomeRefusal, string>> = {
    'not-your-turn': 'story.party.switch.refuse.not-your-turn',
    'not-stored': 'story.party.home.not-stored',
};
