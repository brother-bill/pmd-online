import { storySfxKey } from '../../../story/config/story-sound.config';
import type { HeldKeyItem, StoryKeyItemId } from '../../../../shared/config/story-key-items.config';

/**
 * The held bell rings when its holder emotes in town (doc 71 §15 item 15:
 * "Each rings when its holder emotes, as a small cosmetic").
 *
 * Which body on a town map rings which bell, by the chat layer's speaker key
 * ('self' is the local walker):
 *
 * - **The Partner's bell** (`partner-bell`, held by the hero from A4-5d) rings
 *   on the player's own walker.
 * - **Chime's bell** (`chime-bell`, the Partner's from the party post's
 *   return) rings on nobody (Behavior, decided). The Partner has no emote
 *   path in town: no walker of their own, never a speaker on the chat layer,
 *   and no townsfolk row performs an emote for them. It stays a listed item
 *   in the Team Log until a town map stands the Partner up as a speaker,
 *   when that key goes in this table.
 *
 * Only this player's own bodies ring. A peer's ghost never does: whether a
 * peer holds a bell is not on the wire, and the cosmetic is not worth a field.
 * The dungeon's emote stage is not given the hook.
 */
const BELL_RINGER: Readonly<Partial<Record<StoryKeyItemId, string | null>>> = {
    'partner-bell': 'self',
    'chime-bell': null,
};

/**
 * The sound a town speaker's emote rings with, or null: the bell's key
 * (`STORY_SFX.bell`, its stand-in until the file ships) when that speaker
 * holds a bell now. A bell passed on rings for nobody.
 */
export function emoteBellSfx(
    speakerId: string,
    items: readonly HeldKeyItem[],
    bellKey: string | null = storySfxKey('bell'),
): string | null {
    if (!bellKey) return null;
    const rings = items.some(
        item => item.state === 'held' && BELL_RINGER[item.def.id] === speakerId,
    );
    return rings ? bellKey : null;
}
