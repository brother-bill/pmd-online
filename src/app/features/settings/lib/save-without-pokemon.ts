import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { withoutFreedRecords } from '../../../core/services/save/freed-pokemon-records';
import { partySlotRepairs } from '../../../core/services/save/party-slots';

/**
 * `blob` without the Pokémon `ids` names, the way the save itself lets one go
 * (`SaveService.dropAwayElsewhere`): what the profile holds for each goes
 * with it, and somebody still leads. What they hold goes too, being in the
 * slot that keeps them.
 *
 * The hero and the partner are no exception, so their anchors are cleared,
 * and with the hero's the nature that was the hero's alone. The story then
 * picks its cast from who is left, as it does for a save from before the
 * anchors (`StoryStateService.cast`).
 */
export function saveWithoutPokemon(blob: PmdSaveBlob, ids: ReadonlySet<string>): PmdSaveBlob {
    if (ids.size === 0) return blob;
    const left = blob.roster.filter(entry => !ids.has(entry.id));
    if (left.length === blob.roster.length) return blob;
    const { heroRosterId, partnerRosterId } = blob.profile;
    const heroGone = !!heroRosterId && ids.has(heroRosterId);
    const moved = new Map(partySlotRepairs(left, heroGone ? null : (heroRosterId ?? null), []).map(({ id, partySlot }) => [id, partySlot]));
    return {
        ...blob,
        profile: {
            ...blob.profile,
            ...withoutFreedRecords(blob.profile, [...ids]),
            ...(heroGone ? { heroRosterId: null, quizNature: null } : {}),
            ...(partnerRosterId && ids.has(partnerRosterId) ? { partnerRosterId: null } : {}),
        },
        roster: left.map(entry => (moved.has(entry.id) ? { ...entry, partySlot: moved.get(entry.id)! } : entry)),
    };
}
