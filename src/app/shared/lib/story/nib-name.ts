/**
 * `{{nib}}` (doc 70 §14 item 9): the name the team gave Nib at A3-4a
 * (`nib-nickname`), for every later line and the square's chatter.
 *
 * Before A3-4a (or on a save that never answered) it is "Nib", the name it
 * had: a line that says `{{nib}}` early still reads right. Pure, so the
 * story state, the script builders and the chatter all agree.
 *
 * After A4-7a (`epilogue.names`, doc 71 §12) it is "Nib" again: the name
 * came back, and every later line and the chatter say it.
 */
export const NIB_NICKNAME_CHOICE_ID = 'nib-nickname';
export const NIB_NICKNAMES = ['keepsake', 'tag', 'hey-you'] as const;
export type NibNicknameId = (typeof NIB_NICKNAMES)[number];

/** A4-7a's beat: Nib's name back (`act4-epilogue.campaign.ts`). */
export const NIB_NAME_RETURNED_BEAT = 'epilogue.names';

/** The nickname's key (`story.act3.nib.name.<id>`), or null when there is none yet. */
export function nibNicknameKey(choice: string | null): string | null {
    return (NIB_NICKNAMES as readonly string[]).includes(choice ?? '') ? `story.act3.nib.name.${choice}` : null;
}

/** `{{nib}}`: the nickname, or Nib's own name before it lost it and after it came back. */
export function nibName(choice: string | null, t: (key: string) => string, nameReturned = false): string {
    if (nameReturned) return 'Nib';
    const key = nibNicknameKey(choice);
    return key ? t(key) : 'Nib';
}
