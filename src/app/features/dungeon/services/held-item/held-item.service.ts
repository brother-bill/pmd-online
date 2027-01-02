import { Injectable, inject } from '@angular/core';
import { SaveService, type ItemSpendStep } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { fusionLinks } from '../../../../shared/lib/pokemon-data/fusions';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';

/** Where a given item comes from: the bag's loose copies, storage, or its locked bin. */
export type HeldItemSource = ItemSpendStep['from'];

/** Why a give or a take did nothing. Nothing moved for any of these. */
export type HeldItemRefusal =
    /** Not a held item. */
    | 'not-held'
    /** The Pokémon is not on the roster any more. */
    | 'no-member'
    /** A Sticky Trap glued its held item on (doc 30 §1.4). */
    | 'stuck'
    /** No copy left where it was taken from. */
    | 'missing'
    /** No bag slot for the item coming off (the bag's rank cap). */
    | 'no-room'
    /** It is the partner inside a fusion (doc 113 §3): what it holds stays in its hands. */
    | 'fused'
    /** Its team fell and waits for a rescue: what it holds is at stake with the bag (`collapse-hands.ts`). */
    | 'awaiting-rescue'
    /** A take from a Pokémon holding nothing. */
    | 'nothing';

export type HeldItemOutcome =
    | {
          kind: 'given';
          name: string;
          itemId: string;
          /** What it held before, now in the bag; null when it held nothing. */
          swapped: string | null;
      }
    | { kind: 'took'; name: string; itemId: string }
    | {
          kind: 'refused';
          reason: HeldItemRefusal;
          name: string;
          /** The item it holds, for the stuck and no-room lines. */
          held: string | null;
          /** The Pokémon it is fused into, by name, for the `fused` line. */
          into?: string;
      };

/** Is this item one a Pokémon can hold (category `held`)? */
export function isHoldable(itemId: string): boolean {
    return getItemDef(itemId)?.category === 'held';
}

/**
 * Giving a Pokémon a held item, and taking it back: Chansey's Give and
 * Take, and Give from the town Bag and Kangaskhan's counter (owner,
 * 2026-12-06), all through here, so every door swaps the same way.
 *
 * - **A swap**: whatever it held goes back into the bag, cap-checked, with
 *   the make-room offer once (`ItemGrantService.offerRoomFor`). It used to
 *   bypass the cap, which quietly grew the bag past its rank, and dropping
 *   the item is not a trade the player agreed to; so when there is no room
 *   the give is undone and says so.
 * - **The order** depends on the source. From the bag, the given copy
 *   leaves FIRST, so a last copy frees its own slot for what comes off
 *   (the order Chansey always used). From storage nothing in the bag
 *   frees, so what comes off goes into the bag first, and the spend from
 *   storage follows; a spend that fails then takes it back out.
 * - **Stuck items** (doc 30 §1.4) never come off, by a give or a take.
 * - **The partner inside a fusion** (doc 113 §3) keeps what it holds, and is
 *   given nothing, until the two are separated.
 * - **A team that waits for a rescue** keeps what it holds, while a collapse
 *   takes held items (`BALANCE.collapseTakesHeldItems`): an item taken off
 *   here first would dodge what giving up the SOS costs.
 * - **The leader**: a stone given or taken changes the forme teammates see
 *   (`PeerPresence.tm`), so presence is re-derived after the leader's item
 *   changes.
 */
@Injectable({ providedIn: 'root' })
export class HeldItemService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly grants = inject(ItemGrantService);
    private readonly session = inject(PartySessionService);

    /** A Sticky Trap glued this member's held item on (doc 30 §1.4). */
    isStuck(member: PmdRosterEntry): boolean {
        return member.heldItemSticky === true && !!member.heldItem;
    }

    /** Give one `itemId` from `source` to `memberId`, swapping out what it holds. */
    async give(memberId: string, itemId: string, source: HeldItemSource = 'bag'): Promise<HeldItemOutcome> {
        const member = await this.member(memberId);
        if (!member) return refused('no-member', null);
        if (!isHoldable(itemId)) return refused('not-held', member);
        const into = await this.fusedInto(member);
        if (into) return { ...refused('fused', member), into };
        // Refused BEFORE anything moves: a swap is a removal of what is
        // already held, and a stuck item does not come off.
        if (this.isStuck(member)) return refused('stuck', member);
        if (await this.isDown(member)) return refused('awaiting-rescue', member);
        const old = member.heldItem ?? null;

        if (source === 'bag') {
            if (!(await this.save.removeFromBag(itemId, 1))) return refused('missing', member);
            if (old && !(await this.intoBag(old))) {
                // The stack just taken from is still there, or left a free
                // slot, so putting the copy back always fits.
                await this.save.addToBag(itemId, 1);
                return refused('no-room', member);
            }
        } else {
            if (!(await this.hasCopy(itemId, source))) return refused('missing', member);
            if (old && !(await this.intoBag(old))) return refused('no-room', member);
            if (!(await this.save.spendItems([{ itemId, from: source, qty: 1 }]))) {
                if (old) await this.save.removeFromBag(old, 1);
                return refused('missing', member);
            }
        }
        await this.save.updateRosterEntry(member.id, { heldItem: itemId });
        await this.afterChange(member);
        return { kind: 'given', name: pokemonName(member), itemId, swapped: old };
    }

    /** Take `memberId`'s held item back into the bag. */
    async take(memberId: string): Promise<HeldItemOutcome> {
        const member = await this.member(memberId);
        if (!member) return refused('no-member', null);
        const held = member.heldItem;
        if (!held) return refused('nothing', member);
        const into = await this.fusedInto(member);
        if (into) return { ...refused('fused', member), into };
        if (this.isStuck(member)) return refused('stuck', member);
        if (await this.isDown(member)) return refused('awaiting-rescue', member);
        // Cap-checked rather than cap-bypassing: refusing is honest and
        // recoverable (the item stays held), where overfilling was neither.
        // Not a ledger grant: unequipping repeats, so it has no once-ever
        // id to settle against.
        if (!(await this.intoBag(held))) return refused('no-room', member);
        await this.save.updateRosterEntry(member.id, { heldItem: null });
        await this.afterChange(member);
        return { kind: 'took', name: pokemonName(member), itemId: held };
    }

    /** The name of the Pokémon `member` is fused into, or null. */
    private async fusedInto(member: PmdRosterEntry): Promise<string | null> {
        const base = fusionLinks(await this.save.getRoster()).insideOf.get(member.id);
        return base ? pokemonName(base) : null;
    }

    /** Is it where its team fell, with what it holds at stake? */
    private async isDown(member: PmdRosterEntry): Promise<boolean> {
        return BALANCE.collapseTakesHeldItems && this.save.waitsForRescue(member.id);
    }

    /** Into the bag under its cap, offering the make-room panel once. */
    private async intoBag(itemId: string): Promise<boolean> {
        if (await this.save.addToBag(itemId, 1, { enforceCap: true })) return true;
        if (!(await this.grants.offerRoomFor(itemId, 1, 'held'))) return false;
        return this.save.addToBag(itemId, 1, { enforceCap: true });
    }

    private async hasCopy(itemId: string, source: Exclude<HeldItemSource, 'bag'>): Promise<boolean> {
        const row = (await this.save.getStorage()).find(entry => entry.itemId === itemId);
        return ((source === 'storage' ? row?.qty : row?.lockedQty) ?? 0) > 0;
    }

    private async afterChange(member: PmdRosterEntry): Promise<void> {
        this.sync.markDirty();
        if (member.partySlot === 0) await this.session.reannounceIdentity();
    }

    private async member(id: string): Promise<PmdRosterEntry | undefined> {
        return (await this.save.getRoster()).find(entry => entry.id === id);
    }
}

function refused(reason: HeldItemRefusal, member: PmdRosterEntry | null): Extract<HeldItemOutcome, { kind: 'refused' }> {
    return {
        kind: 'refused',
        reason,
        name: member ? pokemonName(member) : '',
        held: member?.heldItem ?? null,
    };
}
