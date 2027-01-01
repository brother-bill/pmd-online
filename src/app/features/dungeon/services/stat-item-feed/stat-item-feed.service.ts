import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MOVE_REPLACE_DIALOG } from '../../../../core/dialogs/move-replace.dialog';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService, type ItemSpendStep } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import type { PermanentStat } from '../../../../shared/config/item-registry';
import { entryMoveUser, getPMDMove } from '../../../../shared/lib/pokemon-data';
import { pokemonName } from '../../../../shared/lib/team/pokemon-nickname';
import { boostCopiesThatCount, countedBoost } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { MAX_LEVEL } from '../../../../shared/types/pokemon';
import { normalizeMoveLinks, xpForLevel } from '../../lib/progression';
import {
    juiceBarEffect,
    ppAfterSeedMoves,
    seedLevel,
    walkSeedMoves,
} from './stat-item-feed';

/** Where the item comes from: the bag's loose copies, storage, or its locked bin. */
export type StatItemSource = ItemSpendStep['from'];

/** Why a feed did nothing. Nothing is spent for any of these. */
export type StatItemFeedRefusal =
    /** Not a juice bar item (`isJuiceBarItem`): a Doom Seed, a berry, anything else. */
    | 'unusable'
    /** The Pokémon is not on the roster any more. */
    | 'no-member'
    /** Fewer copies left where they were taken from than the feed needs. */
    | 'missing'
    /** A raising seed for a Pokémon already at `MAX_LEVEL`. */
    | 'level-max'
    /** A vitamin or the Life Seed for a stat at its limit (`boost-limits.ts`). */
    | 'stat-max'
    /** Its level or moves changed while the keep-4 prompt was up. */
    | 'stale';

export type StatItemFeedOutcome =
    | {
          /** A vitamin or the Life Seed. */
          kind: 'boosted';
          /** What the team calls it (`pokemonName`). */
          name: string;
          itemId: string;
          stat: PermanentStat;
          /** Copies asked for; more than `eaten` when the stat reached its limit first. */
          asked: number;
          /** Copies drunk. */
          eaten: number;
          /** The stat's total rise. */
          amount: number;
      }
    | {
          /** A Joy or Golden Seed. */
          kind: 'leveled';
          name: string;
          itemId: string;
          levelBefore: number;
          levelAfter: number;
          /** Moves that went into a free slot. */
          learned: string[];
          /** Moves swapped in through the keep-4 prompt. */
          replaced: { forgot: string; move: string }[];
          /** Moves offered to a full moveset and turned down. */
          kept: string[];
      }
    | { kind: 'refused'; reason: StatItemFeedRefusal };

/** Asks which move to forget for `move`; null keeps the moveset. */
export type ChooseForget = (member: PmdRosterEntry, move: string) => Promise<string | null>;

export interface StatItemFeedOptions {
    /** Vitamins and the Life Seed by the handful; a seed is always one. Default 1. */
    qty?: number;
    /** The keep-4 prompt (doc 03 §5); the default opens the dungeon's own. */
    chooseForget?: ChooseForget;
}

/**
 * Feeds one roster member a vitamin, the Life Seed or a Joy or Golden Seed
 * from the bag, storage or storage's locked bin: Spinda's Café juice bar
 * (owner, 2026-12-09, #6030). It gives exactly what eating the item in a
 * dungeon gives (`stat-item-feed.ts`), on the roster entry the dungeon
 * would write back at the end of the run.
 *
 * - A vitamin or the Life Seed: `qty` copies in one spend, the stat raised
 *   by the registry's amount for each, stopping at the stat's limit
 *   (`boost-limits.ts`) as a Gummi feed stops at the IQ cap. At the limit it
 *   is refused.
 * - A Joy or Golden Seed: one copy, the level raised by its delta up to
 *   `MAX_LEVEL`, the XP set to that level's, and every level crossed walked
 *   for its moves, keep-4 prompt and all. At `MAX_LEVEL` it is refused.
 *
 * ## The order of the writes
 *
 * One `SaveService.spendItems` per feed, with the roster write as its
 * `record`, as `GummiFeedService` and the town's TM do: the copies are
 * checked against a fresh read, then the Pokémon is changed, then the
 * copies leave. A tab dying between the two errs toward the player.
 *
 * The keep-4 prompts are asked BEFORE the spend, never inside it: the spend
 * runs on the save's storage queue, and a dialog waiting on a player would
 * hold every bag and storage write behind it. So the record re-reads the
 * member and refuses (`stale`) when its level or moves are not the ones the
 * walk was planned on.
 */
@Injectable({ providedIn: 'root' })
export class StatItemFeedService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly dialogs = inject(DialogService);

    /** Feed `itemId` from `source` to `memberId`. */
    async feed(
        memberId: string,
        itemId: string,
        source: StatItemSource,
        options: StatItemFeedOptions = {},
    ): Promise<StatItemFeedOutcome> {
        const effect = juiceBarEffect(itemId);
        if (!effect) return refused('unusable');
        const member = await this.member(memberId);
        if (!member) return refused('no-member');
        if (effect.kind === 'permanent-stat') {
            return this.boost(member, itemId, source, effect.stat, effect.amount, options.qty ?? 1);
        }
        const chooseForget = options.chooseForget ?? ((who, move) => this.askForget(who, move));
        return this.raiseLevel(member, itemId, source, effect.delta, chooseForget);
    }

    private async boost(
        member: PmdRosterEntry,
        itemId: string,
        source: StatItemSource,
        stat: PermanentStat,
        each: number,
        qty: number,
    ): Promise<StatItemFeedOutcome> {
        const asked = Number.isFinite(qty) ? Math.max(1, Math.floor(qty)) : 1;
        const countingFor = (who: PmdRosterEntry) => boostCopiesThatCount(who.species, stat, who.statBoosts?.[stat], each);
        const eaten = Math.min(asked, countingFor(member));
        if (eaten < 1) return refused('stat-max');
        let reason: StatItemFeedRefusal = 'missing';
        let amount = 0;
        const spent = await this.save.spendItems([{ itemId, from: source, qty: eaten }], {
            record: async () => {
                const fresh = await this.member(member.id);
                if (!fresh) {
                    reason = 'no-member';
                    return false;
                }
                if (countingFor(fresh) < eaten) {
                    reason = 'stat-max';
                    return false;
                }
                const before = fresh.statBoosts?.[stat] ?? 0;
                amount = countedBoost(fresh.species, stat, before + each * eaten) - countedBoost(fresh.species, stat, before);
                await this.save.applyStatBoost(member.id, stat, each * eaten);
                return true;
            },
        });
        if (!spent) return refused(reason);
        this.sync.markDirty();
        return { kind: 'boosted', name: pokemonName(member), itemId, stat, asked, eaten, amount };
    }

    private async raiseLevel(
        member: PmdRosterEntry,
        itemId: string,
        source: StatItemSource,
        delta: number,
        chooseForget: ChooseForget,
    ): Promise<StatItemFeedOutcome> {
        // Refused, not eaten: in a dungeon the seed is still swallowed for
        // nothing at the cap, but here nothing is spent on a refusal.
        if (member.level >= MAX_LEVEL) return refused('level-max');
        // Nothing asked when there is no copy to spend: a prompt that ends
        // in "it was gone" is a question for nothing.
        if ((await this.available(itemId, source)) < 1) return refused('missing');

        const levelBefore = member.level;
        const levelAfter = seedLevel(levelBefore, delta);
        // The prompt shows the moveset as the walk has left it so far.
        const walk = await walkSeedMoves(member.species, member.moves, levelBefore, levelAfter, (moves, move) =>
            chooseForget({ ...member, moves: [...moves] }, move),
        );

        let reason: StatItemFeedRefusal = 'missing';
        const spent = await this.save.spendItems([{ itemId, from: source, qty: 1 }], {
            record: async () => {
                const fresh = await this.member(member.id);
                if (!fresh) {
                    reason = 'no-member';
                    return false;
                }
                if (fresh.level !== levelBefore || !sameMoves(fresh.moves, member.moves)) {
                    reason = 'stale';
                    return false;
                }
                const changedMoves = walk.learned.length + walk.replaced.length > 0;
                const pp = ppAfterSeedMoves(fresh.pp, walk.replaced, move => getPMDMove(move).pp);
                await this.save.updateRosterEntry(fresh.id, {
                    level: levelAfter,
                    // The dungeon's seed writes the curve's XP for the level
                    // reached (`item-use-handler.ts`), the same function the
                    // level-cap repair uses for a roster row.
                    xp: xpForLevel(levelAfter),
                    ...(changedMoves
                        ? {
                              moves: walk.moves,
                              // Replaced in place, so the links the player set
                              // stay on their gaps; `normalizeMoveLinks` trims
                              // the rest.
                              moveLinks: normalizeMoveLinks(walk.moves, fresh.moveLinks),
                              ...(pp ? { pp } : {}),
                          }
                        : {}),
                });
                return true;
            },
        });
        if (!spent) return refused(reason);
        this.sync.markDirty();
        return {
            kind: 'leveled',
            name: pokemonName(member),
            itemId,
            levelBefore,
            levelAfter,
            learned: walk.learned,
            replaced: walk.replaced.map(({ forgot, move }) => ({ forgot, move })),
            kept: walk.kept,
        };
    }

    /** Copies `source` holds that a feed may spend (stuck bag copies cannot be). */
    private async available(itemId: string, source: StatItemSource): Promise<number> {
        if (source === 'bag') {
            const row = (await this.save.getBag()).find(entry => entry.itemId === itemId);
            return row ? Math.max(0, row.qty - row.stickyQty) : 0;
        }
        const row = (await this.save.getStorage()).find(entry => entry.itemId === itemId);
        if (!row) return 0;
        return source === 'storage' ? row.qty : row.lockedQty;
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

function refused(reason: StatItemFeedRefusal): StatItemFeedOutcome {
    return { kind: 'refused', reason };
}

function sameMoves(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((move, i) => move === b[i]);
}
