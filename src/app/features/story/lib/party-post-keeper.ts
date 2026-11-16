/**
 * Who keeps the square's party post (doc 70 §14 item 6, doc 68 §1.1).
 *
 * Chime, from the start of the game. From Act 3's empty post (A3-3a,
 * `act3.empty-post`) Zangoose keeps it, until Act 4's epilogue gives it back
 * (`epilogue.post`, doc 71 A4-7b). Per-client: each player sees the keeper
 * their own save has reached, and the post works the same for both (Play
 * Together is the station's job, not the keeper's). Pure: the caller says
 * which beats the save holds.
 */
export const PARTY_POST_HANDOVER_BEAT = 'act3.empty-post';
export const PARTY_POST_RETURN_BEAT = 'epilogue.post';

export type PartyPostKeeper = 'chime' | 'zangoose';

export const PARTY_POST_KEEPERS: Readonly<Record<PartyPostKeeper, { species: string; dexNo: number; npcId: string }>> = {
    chime: { species: 'Chimecho', dexNo: 358, npcId: '0358' },
    zangoose: { species: 'Zangoose', dexNo: 335, npcId: '0335' },
};

export function partyPostKeeper(hasBeat: (beat: string) => boolean): PartyPostKeeper {
    return hasBeat(PARTY_POST_HANDOVER_BEAT) && !hasBeat(PARTY_POST_RETURN_BEAT) ? 'zangoose' : 'chime';
}
