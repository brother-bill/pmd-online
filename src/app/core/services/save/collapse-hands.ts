import { hashString } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { unitHash } from '../../../shared/lib/util/rng';
import { runLootKey } from './run-loot-round';
import type { CollapseTaken, PmdPitPartyMember, PmdRunPartyMember, PmdRunState } from '../database/database.service';

/**
 * What a collapse takes from the hands of the team that fell (owner,
 * 2027-01-02; doc 03 §4), behind `BALANCE.collapseTakesHeldItems`.
 *
 * - **The chance** is the bag's share (`collapseItemLossPct`), drawn for each
 *   held item by itself. The bag's own rule would be wrong here: it keeps half
 *   of a row, rounded down, and a hand holds one item, so half of it is none
 *   and every held item would go every time.
 * - **Once.** The draw is a hash of the settlement and the holder, not a roll,
 *   and it is written on the run's row before anything is taken (`taken`). So a
 *   page that dies on the way finishes the same draw, and a second caller finds
 *   it made.
 * - **A run's own name** (`collapseSettlement`) goes into the hash with its
 *   seed, because a seed can be played again, and a draw that came back with it
 *   could be learned by trying.
 * - **Who.** Everyone who set out and did not go home: the leader, the partners
 *   on their feet and the ones that fainted on the way (`fallen`). Never a
 *   teammate's Pokémon, and never one sent home.
 * - **No Pokémon is ever taken.** The two writes there are empty one held slot
 *   and take one fusion note off (`SaveService.takeDrawn`). The form an item
 *   gave goes with it, since it is read off the hand (`held-formes.ts`).
 * - **A fusion tool** is not held. One lost from the bag ends the fusions it
 *   made: the two stand apart again, both complete (doc 113 §4).
 */

/** An item a collapse took out of a hand. No name: a Pit copy's whose Pokémon had left the team. */
export interface HandLost {
    readonly itemId: string;
    readonly name?: string;
    readonly rosterId?: string;
}

/** A fusion a collapse ended, because it took the tool. */
export interface FusionLost {
    readonly itemId: string;
    readonly name: string;
    readonly partner: string;
}

export interface CollapseLosses {
    readonly hands: readonly HandLost[];
    readonly fusions: readonly FusionLost[];
}

/**
 * The name a live collapse is drawn under. `salt` is the run's own
 * (`DungeonRunService.coatSalt`): rolled as it sets out, kept by its saved row.
 */
export function collapseSettlement(activityId: string, runSeed: number, round: number, salt: number): string {
    return `${runLootKey(activityId, runSeed, round)}:${salt}`;
}

/** Does the collapse `settlement` names take what `hand` holds? The same answer however often it is asked. */
export function handIsLost(settlement: string, hand: string, lossPct: number = BALANCE.collapseItemLossPct): boolean {
    return unitHash(hashString(settlement), hashString(`collapse-hand:${hand}`)) < lossPct;
}

/** The members a frozen run's collapse takes from, by roster id. */
export function teamThatFell({ party = [], sentHome = [] }: Pick<PmdRunState, 'party' | 'sentHome'>): string[] {
    const ids = party.flatMap(({ rosterId, fallen = [] }) => [rosterId, ...fallen]);
    return [...new Set(ids)].filter(id => !sentHome.includes(id));
}

/** Has this run's collapse been drawn already? */
export function isDrawn({ party = [] }: Pick<PmdRunState, 'party'>): boolean {
    return party.some(member => member.taken !== undefined);
}

/** The run's vitals with what was drawn for each member; one that has no row yet gets one. */
export function withDraw(party: readonly PmdRunPartyMember[], drawn: ReadonlyMap<string, CollapseTaken>): PmdRunPartyMember[] {
    const rows = new Set(party.map(({ rosterId }) => rosterId));
    return [
        ...party.map(member => ({ ...member, taken: drawn.get(member.rosterId) ?? {} })),
        ...[...drawn].filter(([id]) => !rows.has(id)).map(([rosterId, taken]) => ({ rosterId, hp: 0, maxHp: 0, pp: [], taken })),
    ];
}

/** The fusion tools that were in the bag and are in none of what is left of it. */
export function toolsLost(before: readonly { readonly itemId: string }[], after: readonly { readonly itemId: string }[]): string[] {
    const left = new Set(after.map(({ itemId }) => itemId));
    return [...new Set(before.map(({ itemId }) => itemId))].filter(id => !left.has(id) && getItemDef(id)?.formeFusion !== undefined);
}

/**
 * The Pit's copies after the draw on the items no roster slot has
 * (`parked-hands.ts`, `ownHandItems`): a lost one never goes to storage.
 */
export function withoutLostOwnHands(
    party: readonly PmdPitPartyMember[],
    settlement: string,
): { pitParty: PmdPitPartyMember[]; lost: HandLost[] } {
    const lost: HandLost[] = [];
    const goes = (itemId: string, hand: string, name?: string): boolean => {
        const gone = handIsLost(settlement, hand);
        if (gone) lost.push({ itemId, ...(name ? { name } : {}) });
        return gone;
    };
    const pitParty = party.map(copy => ({
        ...copy,
        ...(copy.handOwn && copy.heldItem && goes(copy.heldItem, copy.rosterId, copy.species) ? { heldItem: null } : {}),
        ...(copy.fallenHands
            ? { fallenHands: copy.fallenHands.filter((itemId, place) => !goes(itemId, `${copy.rosterId}:fallen:${place}`)) }
            : {}),
    }));
    return { pitParty, lost };
}
