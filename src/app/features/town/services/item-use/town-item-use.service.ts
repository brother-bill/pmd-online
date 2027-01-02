import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { MOVE_REPLACE_DIALOG } from '../../../../core/dialogs/move-replace.dialog';
import { getItemDef, type ItemDef } from '../../../../shared/config/item-registry';
import { entryMoveUser, getPMDMove } from '../../../../shared/lib/pokemon-data';
import type { TmLearnability } from '../../../../shared/lib/items/item-target';
import { canLearnMove, normalizeMoveLinks, ppAfterTm, teachMoveFromTm } from '../../../dungeon/lib/progression';
import { townUseKind, type TownItemSource } from './town-item-use';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { GummiFeedService, type GummiFeedOutcome } from '../../../dungeon/services/gummi-feed/gummi-feed.service';
import { StatItemFeedService, type StatItemFeedOutcome } from '../../../dungeon/services/stat-item-feed/stat-item-feed.service';
import { GenderItemService, type GenderUseOutcome } from './gender-item.service';
import type { GenderBlocks } from './gender-use';
import { FusionService, type FusionOutcome } from '../../../dungeon/services/fusion/fusion.service';
import type { FusionTeam } from '../../../dungeon/services/fusion/fusion-use';
import { HeldItemService, type HeldItemOutcome } from '../../../dungeon/services/held-item/held-item.service';

/** Why a use did nothing. Nothing is spent for any of these. */
export type TownUseRefusal =
    /** Not an item with a use in town (`townUseKind`). */
    | 'unusable'
    /** The Pokémon is not on the roster any more. */
    | 'no-member'
    /** The TM's move is already known. */
    | 'knows'
    /** The species cannot learn the TM's move. */
    | 'cannot'
    /** A full moveset, and the player chose to keep it. */
    | 'kept'
    /** No copy left where it was taken from (used up, moved, all stuck). */
    | 'missing'
    /** The Pokémon's moves changed while the keep-4 prompt was up. */
    | 'stale'
    /** A vitamin for a stat at its limit. */
    | 'stat-max'
    /** A give: its own held item is stuck fast (doc 30 §1.4). */
    | 'stuck'
    /** A give: no bag slot for the item it was holding. */
    | 'no-room'
    /** Its team waits for a rescue, and keeps what it holds (`HeldItemService`). */
    | 'awaiting-rescue'
    /** A give: it already holds one of these. */
    | 'same'
    /** A give: it is the partner inside a fusion (doc 113 §3). */
    | 'fused';

export type TownUseOutcome =
    | Extract<GummiFeedOutcome, { kind: 'fed' }>
    | Extract<StatItemFeedOutcome, { kind: 'boosted' }>
    | { kind: 'learned'; name: string; move: string; forgot: string | null }
    | Extract<HeldItemOutcome, { kind: 'given' }>
    | Exclude<GenderUseOutcome, { kind: 'refused' }>
    | Exclude<FusionOutcome, { kind: 'refused' }>
    | {
          kind: 'refused';
          reason: TownUseRefusal;
          /** A give's or a vitamin's refusal: who, and what it holds (the stuck and no-room lines). */
          name?: string;
          held?: string | null;
          /** The `fused` line's: the Pokémon it is fused into. */
          into?: string;
      };

/** Asks which move to forget for `move`; null keeps the moveset. */
export type ChooseForget = (member: PmdRosterEntry, move: string) => Promise<string | null>;

/**
 * Uses a Gummi, a TM, a vitamin or the Mirror Ribbon on one roster member
 * from town, a fusion tool on two, or gives one a held item: the bag, storage
 * or storage's locked bin (`town-item-use.ts` says why only those six, and
 * whose rules they follow).
 *
 * ## The order of the writes
 *
 * One `SaveService.spendItems` per use, with the roster write as its
 * `record`: the copy is checked against a fresh read, then the Pokémon is
 * changed, then the copy leaves. A refusal at any step writes nothing. RxDB
 * has no transaction across the roster and the bag, so the order decides
 * which way a tab dying between the two errs, and this one errs toward the
 * player (the change made, the copy kept) rather than a Gummi eaten for
 * nothing, as crafting does with its output.
 *
 * The keep-4 prompt is asked BEFORE that, never inside it: the spend runs on
 * the save's storage queue, and a dialog waiting on a player would hold every
 * bag and storage write behind it. So the record re-reads the member and
 * refuses (`stale`) when its moves are not the ones the prompt showed.
 */
@Injectable({ providedIn: 'root' })
export class TownItemUseService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly dialogs = inject(DialogService);
    private readonly gummis = inject(GummiFeedService);
    private readonly stats = inject(StatItemFeedService);
    private readonly held = inject(HeldItemService);
    private readonly gender = inject(GenderItemService);
    private readonly fusion = inject(FusionService);

    /** A Mirror Ribbon's use is waiting for the Guild Register. */
    readonly asking = this.gender.asking;

    /** The IQ this Gummi gives this member: the dungeon's own math. */
    gainFor(member: PmdRosterEntry, itemId: string): number {
        return this.gummis.gainFor(member, itemId);
    }

    /** Copies `source` holds that a use may spend (stuck bag copies cannot be). */
    async available(itemId: string, source: TownItemSource): Promise<number> {
        if (source === 'bag') {
            const row = (await this.save.getBag()).find(entry => entry.itemId === itemId);
            return row ? Math.max(0, row.qty - row.stickyQty) : 0;
        }
        const row = (await this.save.getStorage()).find(entry => entry.itemId === itemId);
        if (!row) return 0;
        return source === 'storage' ? row.qty : row.lockedQty;
    }

    /**
     * Which members can learn this TM's move, by member id. One learnset
     * read per SPECIES, so a register of two hundred Pokémon with forty
     * species costs forty. Anything else answers an empty map.
     */
    async learnability(def: ItemDef, roster: readonly PmdRosterEntry[]): Promise<TmLearnability> {
        const effect = def.effect;
        if (effect.kind !== 'teach-move') return {};
        const bySpecies = new Map<string, Promise<boolean>>();
        const answers = await Promise.all(
            roster.map(async entry => {
                let read = bySpecies.get(entry.species);
                if (!read) {
                    read = canLearnMove(entry.species, effect.move);
                    bySpecies.set(entry.species, read);
                }
                return [entry.id, await read] as const;
            }),
        );
        return Object.fromEntries(answers);
    }

    /** Who a Mirror Ribbon cannot change now, by member id; empty for any other item. */
    async genderBlocks(def: ItemDef, roster: readonly PmdRosterEntry[]): Promise<GenderBlocks> {
        return def.genderItem ? this.gender.blocks(roster) : {};
    }

    /** What a fusion tool's rows are read from; null for any other item. */
    async fusionTeam(def: ItemDef, roster: readonly PmdRosterEntry[]): Promise<FusionTeam | null> {
        return def.formeFusion ? this.fusion.team(roster) : null;
    }

    /** Fuse `baseId` with `partnerId` by the `itemId` in `source`, asked first (`FusionService`). */
    async fuse(itemId: string, source: TownItemSource, baseId: string, partnerId: string): Promise<TownUseOutcome> {
        return asTownOutcome(await this.fusion.fuse(itemId, source, baseId, partnerId));
    }

    /**
     * Use `itemId` from `source` on `memberId`: `qty` Gummis or vitamins
     * (one summary for the lot, `GummiFeedService` / `StatItemFeedService`),
     * or one TM, one Mirror Ribbon (`GenderItemService`, which asks the player
     * first), or one held item given to hold. A fusion tool here separates the
     * fused `memberId`; fusing names a second Pokémon (`fuse`).
     * `chooseForget` is the keep-4 prompt (doc 03 §5); the default opens the
     * dungeon's own.
     */
    async use(
        itemId: string,
        source: TownItemSource,
        memberId: string,
        chooseForget: ChooseForget = (member, move) => this.askForget(member, move),
        qty = 1,
    ): Promise<TownUseOutcome> {
        const def = getItemDef(itemId);
        const kind = townUseKind(def);
        if (!def || !kind) return refused('unusable');
        const member = (await this.save.getRoster()).find(entry => entry.id === memberId);
        if (!member) return refused('no-member');
        if (kind === 'gummi') return this.eatGummis(itemId, source, member, qty);
        if (kind === 'vitamin') return this.drinkVitamins(itemId, source, member, qty);
        if (kind === 'gender') return this.gender.use(itemId, source, memberId);
        if (kind === 'fuse') return asTownOutcome(await this.fusion.separate(memberId));
        if (kind === 'give') return this.give(itemId, source, member);
        if (def.effect.kind !== 'teach-move') return refused('unusable');
        return this.teach(itemId, source, member, def.effect.move, chooseForget);
    }

    /**
     * Gummis: IQ only. Their belly in a dungeon (`GUMMI_DUNGEON_BELLY`) is
     * the run's, and there is no run here. A feed stops at the IQ cap.
     */
    private async eatGummis(
        itemId: string,
        source: TownItemSource,
        member: PmdRosterEntry,
        qty: number,
    ): Promise<TownUseOutcome> {
        const outcome = await this.gummis.feed(member.id, itemId, source, qty);
        return outcome.kind === 'fed' ? outcome : refused(outcome.reason);
    }

    /** Vitamins: the stat only, for good. As with a Gummi, their belly is a run's. */
    private async drinkVitamins(
        itemId: string,
        source: TownItemSource,
        member: PmdRosterEntry,
        qty: number,
    ): Promise<TownUseOutcome> {
        const outcome = await this.stats.feed(member.id, itemId, source, { qty });
        if (outcome.kind === 'boosted') return outcome;
        // `leveled` and `level-max` are a seed's answers, never a vitamin's.
        if (outcome.kind !== 'refused' || outcome.reason === 'level-max') return refused('unusable');
        if (outcome.reason === 'stat-max') return { kind: 'refused', reason: 'stat-max', name: pokemonName(member) };
        return refused(outcome.reason);
    }

    /** A held item, given to hold through Chansey's own swap (`HeldItemService`). */
    private async give(itemId: string, source: TownItemSource, member: PmdRosterEntry): Promise<TownUseOutcome> {
        // Its own item already: there is nothing to swap, and nothing spent.
        if (member.heldItem === itemId && !this.held.isStuck(member)) {
            return { kind: 'refused', reason: 'same', name: pokemonName(member), held: itemId };
        }
        const outcome = await this.held.give(member.id, itemId, source);
        if (outcome.kind === 'given') return outcome;
        if (outcome.kind !== 'refused') return refused('unusable');
        const reason: TownUseRefusal =
            outcome.reason === 'not-held' || outcome.reason === 'nothing' ? 'unusable' : outcome.reason;
        return { kind: 'refused', reason, name: outcome.name, held: outcome.held, ...(outcome.into ? { into: outcome.into } : {}) };
    }

    private async teach(
        itemId: string,
        source: TownItemSource,
        member: PmdRosterEntry,
        move: string,
        chooseForget: ChooseForget,
    ): Promise<TownUseOutcome> {
        // Nothing asked when there is no copy to spend: a prompt that ends in
        // "it was gone" is a question for nothing.
        if ((await this.available(itemId, source)) < 1) return refused('missing');
        const outcome = await teachMoveFromTm(
            { speciesName: member.species, moves: member.moves },
            move,
            () => chooseForget(member, move),
        );
        if (outcome.kind !== 'learned') return refused(outcome.kind);

        let stale = false;
        const spent = await this.save.spendItems([{ itemId, from: source, qty: 1 }], {
            record: async () => {
                const fresh = await this.member(member.id);
                if (!fresh || !sameMoves(fresh.moves, member.moves)) {
                    stale = true;
                    return false;
                }
                const moves = outcome.moves;
                const forgotIndex = outcome.forgot ? fresh.moves.indexOf(outcome.forgot) : -1;
                const pp = ppAfterTm(fresh.pp, forgotIndex, getPMDMove(move).pp);
                await this.save.updateRosterEntry(fresh.id, {
                    moves,
                    // Replaced in place, so the links the player set stay
                    // on their gaps; `normalizeMoveLinks` trims the rest.
                    moveLinks: normalizeMoveLinks(moves, fresh.moveLinks),
                    ...(pp ? { pp } : {}),
                });
                return true;
            },
        });
        if (!spent) return refused(stale ? 'stale' : 'missing');
        this.sync.markDirty();
        return { kind: 'learned', name: pokemonName(member), move, forgot: outcome.forgot };
    }

    /** The dungeon's keep-4 prompt, by key, with the confirm grace a prompt gets. */
    private async askForget(member: PmdRosterEntry, move: string): Promise<string | null> {
        const ref = this.dialogs.openDialog(
            MOVE_REPLACE_DIALOG,
            { data: { speciesName: pokemonName(member), newMove: move, currentMoves: [...member.moves], user: entryMoveUser(member) } },
            // The A that picked the Pokémon may still be down when it opens.
            { prompt: true },
        );
        return (await firstValueFrom(ref.closed)) ?? null;
    }

    private async member(id: string): Promise<PmdRosterEntry | undefined> {
        return (await this.save.getRoster()).find(entry => entry.id === id);
    }
}

function refused(reason: TownUseRefusal): TownUseOutcome {
    return { kind: 'refused', reason };
}

function asTownOutcome(outcome: FusionOutcome): TownUseOutcome {
    return outcome.kind === 'refused' ? refused(outcome.reason) : outcome;
}

function sameMoves(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((move, i) => move === b[i]);
}
