import type { ScenePack } from '@singularity/pmd-contracts';

/**
 * A player's story shown to their party (doc 90 §9, PS-12): the wire.
 *
 * Any party member may offer one of their stories; the one who offers is its
 * HOST for that sitting, whoever hosts a floor. Each guest opts in (owner,
 * Q8: the pack holds another player's own words), and each client plays the
 * pack locally at its own reading pace. What the party shares is the order:
 *
 *   spPhase (host → party)   `offer`, then `start`, then `phase` as the host
 *                            reaches each scene and choice, then `end`
 *   spHave  (guest → host)   the guest's answer to an offer: watch (send me
 *                            the pack), have (I hold that hash), or decline
 *   spPack  (host → guest)   the pack's canonical JSON, once, to a guest
 *                            that asked for it, checked against its hash on
 *                            receive (`parseScenePackOffer`)
 *
 * Choices go through the party vote (`pVote`, `party-vote.ts`) under
 * `storyVoteId`; a `local` choice is asked on each client alone, and the
 * validator keeps everything that could move a client off the party's path
 * out of it (`splitsParty`).
 *
 * Nothing here credits anyone with anything: there is no beat, flag, choice
 * or reward on the host or on a guest (doc 90 §2).
 */

/** The three channels. Trystero caps an action id at 12 bytes. */
export const STORY_SHARE_ACTIONS = { pack: 'spPack', have: 'spHave', phase: 'spPhase' } as const;

/** Most watchers a `start` or `phase` names: a party, never more. */
export const STORY_SHARE_MAX_WATCHERS = 8;

/** Most premises a `start` carries: the contract's own bound (`SCENE_PACK_LIMITS.premises`). */
export const STORY_SHARE_MAX_PREMISES = 16;

/** A story's title as an offer carries it: one of our keys, or the player's own words and their language. */
export type StoryShareTitle = { readonly key: string } | { readonly text: string; readonly lang?: string };

/**
 * The host's ordered stream, broadcast on `spPhase`.
 *
 * - `offer`: what the prompt says ("Team Ana wants to show you a story:
 *   *Title* (4 scenes)"). Nothing plays from it.
 * - `start`: the sitting begins, with the host's premise answers (every
 *   client must play the same pack the same way) and who is watching (the
 *   vote's voters).
 * - `phase`: the host has reached `step`, the count of blocks its sitting
 *   has taken (`PackRuntime.blocksPlayed`), in scene `scene`. `step` only
 *   grows, so it orders a sitting even across a `goto` back to an earlier
 *   scene, which a scene id alone cannot (`advanceStoryPhase`).
 * - `end`: the host's sitting is over (finished, ended or left) at `step`.
 *   A guest still reading plays on to there, and no further.
 */
export type StorySharePhase =
    | { readonly k: 'offer'; readonly hash: string; readonly title: StoryShareTitle; readonly scenes: number }
    | {
          readonly k: 'start';
          readonly hash: string;
          readonly premises: Readonly<Record<string, string>>;
          readonly watchers: readonly string[];
      }
    | { readonly k: 'phase'; readonly hash: string; readonly scene: string; readonly step: number; readonly watchers: readonly string[] }
    | { readonly k: 'end'; readonly hash: string; readonly step: number };

/** A guest's answer to an offer, to the host alone on `spHave`. */
export type StoryShareAnswer = 'watch' | 'have' | 'decline';

export interface StoryShareHave {
    readonly hash: string;
    readonly answer: StoryShareAnswer;
}

/** The pack itself, to one guest on `spPack`: its canonical JSON, as the hash was taken over. */
export interface StorySharePackWire {
    readonly hash: string;
    readonly pack: string;
}

/** A pack offer read on receive: its hash checked, the contract's reader passed. */
export interface StorySharePack {
    readonly hash: string;
    readonly pack: ScenePack;
}

/** Where the host has got to, as a guest holds it. */
export interface StoryPhaseState {
    readonly hash: string;
    readonly scene: string;
    readonly step: number;
}

/**
 * The reducer's rule (`scene-sync.ts`'s `advanceScene`, for a story): a
 * sitting only moves FORWARD. A phase of the same story at a later step
 * replaces the one held; a duplicate, a delayed older one, or one of
 * another story leaves it as it is. Pure.
 *
 * Unlike a floor's scene, the step is the whole sitting's, not a scene's: a
 * story may `goto` an earlier scene, and a scene id going "back" there is
 * still the host moving on.
 */
export function advanceStoryPhase(current: StoryPhaseState | null, next: StoryPhaseState): StoryPhaseState | null {
    if (!current) return { ...next };
    if (current.hash !== next.hash || next.step <= current.step) return current;
    return { ...next };
}

/**
 * The party vote's id for a choice (doc 90 §9): the story, the choice and
 * which time it is asked (`visit`, from 1), so a looped choice is a new
 * vote. The story is named by its hash's first 16 hex digits, because a
 * `pVote` id is bounded at 128 characters and a choice id may take 64.
 */
export function storyVoteId(hash: string, choiceId: string, visit: number): string {
    return `sp:${hash.slice(0, 16)}:${choiceId}:${visit}`;
}

/** The seed a story's tied votes are broken on: the hash's first 32 bits, the same on every client. */
export function storyVoteSeed(hash: string): number {
    return Number.parseInt(hash.slice(0, 8), 16);
}
