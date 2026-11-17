import { Injectable, inject } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import {
    HOME_TIERS,
    PLOT_GRANT_BEAT,
    homeGateSatisfied,
    homeTier,
} from '../../../shared/config/home.config';
import type { HomeTierDef } from '../../../shared/config/home.config';
import { starterTerrainFor } from '../../../shared/config/home/starter-home.config';
import { StoryStateService } from '../../story/services/story-state.service';
import { UnlockLedgerStore } from '../../../core/services/unlock-ledger/unlock-ledger.store';

/**
 * Persian's deeds (design doc 22 §1.1, T2b): the four loans that turn a
 * campsite into a yard.
 *
 * "The loan is a purchase, not debt: there is no repayment schedule, no
 * interest, no nagging — Animal Crossing's mortgage is the JOKE, not the
 * mechanic, and Persian tells it himself." So this service has exactly one
 * verb, `buy`, and no ledger.
 *
 * Payment comes out of the BANK (doc 22 §9), never carried Poké: you cannot
 * lose a deed to a collapse.
 */

export type DeedRefusal = 'no-next-tier' | 'gate-locked' | 'not-enough-banked';

export type DeedResult =
    | { ok: true; tier: HomeTierDef }
    | { ok: false; reason: DeedRefusal };

export function deedRefusalKey(reason: DeedRefusal): string {
    return `story.home.deed.refused.${reason}`;
}

/** What the bank counter needs to render one row. */
export interface DeedOffer {
    def: HomeTierDef;
    price: number;
    /** Gate satisfied AND the vault covers it. */
    affordable: boolean;
    unlocked: boolean;
}

@Injectable({ providedIn: 'root' })
export class HomeDeedsService {
    private readonly save = inject(SaveService);
    private readonly db = inject(DatabaseService);
    private readonly sync = inject(SyncService);
    private readonly story = inject(StoryStateService);
    private readonly unlockLedger = inject(UnlockLedgerStore);

    /** Highest tier owned; -1 before Persian grants the plot at all. */
    async ownedTier(): Promise<number> {
        const home = await this.save.getHome();
        return home.tier ?? -1;
    }

    /**
     * Repair for saves the town registry damaged (audit 2026-09-11 §F1):
     * `FeatureGateService.evaluate()` used to stamp `square.plot` as a side
     * effect of reading it, which ate Persian's grant cutscene — and that
     * scene is the only writer of `home.tier`. The beat says the plot is
     * the player's; the missing tier says they have no home; `nextTier()`
     * then offers the campsite forever and the cabin never unlocks.
     *
     * So: beat set + tier unset => stamp tier 0, exactly what the grant
     * scene stamps. A lazy runtime backfill on hub entry, doc 21 §3.5's
     * pattern (`StoryStateService.cast()` is the model) — deliberately not
     * a migration, because a save is only damaged if it met a build that
     * had the bug, and only RxDB knows that.
     *
     * Idempotent (the second call finds a tier and does nothing) and it
     * cannot fire for a player who legitimately has no plot yet: without
     * the grant beat there is nothing to heal, and a stamped tier — 0
     * included — is never rewritten. Returns whether it healed.
     */
    async healGrantedPlot(): Promise<boolean> {
        const home = await this.save.getHome();
        if (home.tier !== undefined) return false;
        if (!(await this.story.hasBeat(PLOT_GRANT_BEAT))) return false;
        // The grant scene stamps visibility too; match it, so a healed save
        // and a granted one are the same save — which is now a property of
        // there being ONE writer rather than of two of them agreeing.
        await this.grantPlot();
        this.sync.markDirty();
        return true;
    }

    /** Tutorial reward handoff: grant the tent and open the existing road gate. */
    async grantTutorialPlot(isActive: () => boolean = () => true): Promise<void> {
        const generation = this.db.saveGeneration;
        const alive = () => this.db.saveGeneration === generation && isActive();
        if (!alive()) return;
        const home = await this.save.getHomeIfOwned(alive);
        if (!home || !alive()) return;
        // A reset/restore can retire the visit before any grant write starts.
        await this.db.withSaveMutation(generation, alive, async owned => {
            await this.grantPlot(owned);
            if (!owned()) return;
            await this.story.markBeat(PLOT_GRANT_BEAT, owned);
            if (owned()) this.sync.markDirty();
        });
    }

    /**
     * Stamp the campsite (home.config tier 0) — Persian's gift, the moment
     * the `square.plot` scene ends.
     *
     * The one writer of tier 0, called by that scene and by the heal above.
     * It was two identical `updateHome({ tier: 0, visibility: 'private' })`
     * lines in two files until the unlock audit ledger gave them a second
     * thing to keep in step (owner 2026-09-21), and two call sites that must
     * now agree on two writes is one call site.
     *
     * Tier 0 is audited here rather than in `buy`, which never sells it:
     * `offers()` filters `loanPoke === 0` out of the counter. Without this row
     * the first deed BOUGHT would read as a jump from nothing to tier 1 with
     * no tier 0 behind it — which is exactly what `home-tier-skipped` is for,
     * and it would be wrong every single time.
     *
     * The campsite also stands on the camp nearest the PARTNER's friend
     * area (owner 2026-10-13, 2026-11-05; `starterTerrainFor`), written in
     * the same patch, but only onto a save with no ground yet. A ground
     * already chosen (a paid re-pick, a legacy camp, an old home zone) is
     * never rewritten and still gets its tier; a partner whose zone the
     * registry does not know writes none, and Persian's free deed pick asks
     * as before.
     */
    async grantPlot(isActive?: () => boolean): Promise<void> {
        const owned = isActive ?? (() => true);
        if (!owned()) return;
        // Recheck after preparation, and again inside the actual queued writer.
        const home = isActive ? await this.save.getHomeIfOwned(owned) : await this.save.getHome();
        if (!home || !owned() || home.tier !== undefined) return;
        const terrain = home.terrain === undefined
            ? starterTerrainFor((await this.story.cast())?.original.partner.species)
            : undefined;
        if (!owned()) return;
        const profile = await this.save.getProfile();
        if (!owned()) return;
        const snapshot = await this.unlockLedger.snapshot(profile);
        if (!owned()) return;
        await this.unlockLedger.record('home-tier', '0', snapshot, { isActive: owned });
        if (!owned()) return;
        const patch = { tier: 0, visibility: 'private' as const };
        if (terrain) {
            const after = await this.save.updateHomeIfOwned(
                { ...patch, terrain },
                owned,
                current => current.tier === undefined && current.terrain === undefined,
            );
            // A null result means the save/account ownership retired, even
            // without a caller callback. Never fall back into the replacement
            // save. Otherwise a ground was chosen while this grant was
            // in flight — that choice is the player's, so stamp the tier alone.
            if (after === null || after.tier !== undefined) return;
        }
        if (isActive) await this.save.updateHomeIfOwned(patch, owned, current => current.tier === undefined);
        else await this.save.updateHome(patch);
    }

    /**
     * Give back the loan for a deed the player paid for and never received
     * (doc 22 §1.1).
     *
     * A purchase is a bank debit and a home write in two RxDB documents, and
     * a process killed between them used to leave the money gone and the
     * house unchanged — `SaveService` only ever compensated a layout write
     * that REFUSED. The debit now carries a receipt in the same document
     * write, and this is the pass that reads it back: the deed either landed
     * (the receipt is torn up) or it did not (the vault is made whole).
     *
     * Called on hub entry, next to `healGrantedPlot()`, so the refund is
     * already in the vault before Persian's counter quotes a balance — and
     * again inside every purchase, so no new receipt can bury an old one.
     * Reports what it did, so the caller can log a repair nobody asked for.
     */
    async recoverInterruptedPurchase(): Promise<'completed' | 'refunded' | null> {
        const outcome = await this.save.recoverDeedPurchase();
        if (outcome === 'refunded') this.sync.markDirty();
        return outcome;
    }

    /** The single deed Persian is willing to sell next, if any. */
    async nextTier(): Promise<HomeTierDef | undefined> {
        const owned = await this.ownedTier();
        return HOME_TIERS.find(t => t.tier === owned + 1);
    }

    /** The whole ladder, for the Charter page and the bank counter. */
    async offers(): Promise<DeedOffer[]> {
        const [owned, profile, ctxBeats] = await Promise.all([
            this.ownedTier(),
            this.save.getProfile(),
            this.heldGateBeats(),
        ]);
        const banked = profile.bankMoney ?? 0;
        const offers: DeedOffer[] = [];
        for (const def of HOME_TIERS) {
            if (def.tier <= owned) continue;
            // The campsite is Persian's GIFT, not his stock (doc 22 §1.1) —
            // it arrives with the `square.plot` scene, so it never appears
            // at the counter, locked or otherwise.
            if (def.loanPoke === 0) continue;
            const unlocked = homeGateSatisfied(def.unlock, {
                hasBeat: beat => ctxBeats.has(beat),
                ownedTier: owned,
            });
            offers.push({
                def,
                price: def.loanPoke,
                unlocked,
                affordable: unlocked && banked >= def.loanPoke,
            });
        }
        return offers;
    }

    /**
     * Buy the next deed. The save serialises the tier/layout purchase and
     * refunds the bank debit if writing the expanded home fails.
     */
    async buy(tier: number): Promise<DeedResult> {
        const def = homeTier(tier);
        const owned = await this.ownedTier();
        if (!def || def.tier !== owned + 1) return { ok: false, reason: 'no-next-tier' };

        const held = await this.heldGateBeats();
        const satisfied = homeGateSatisfied(def.unlock, {
            hasBeat: beat => held.has(beat),
            ownedTier: owned,
        });
        if (!satisfied) return { ok: false, reason: 'gate-locked' };

        // The audit row goes in BEFORE the tier moves (owner 2026-09-21), so
        // its snapshot names the tier that was OWNED rather than the one being
        // bought — the server's rule is "a deed is one step above what you
        // had", and a snapshot taken afterwards would be one step above
        // itself. A row for a purchase that then fails is the cheap direction:
        // an unsupported `home-tier 3` following an unbroken 0-1-2 reads as
        // exactly what it is, and the ledger never claims a purchase landed.
        await this.unlockLedger.record(
            'home-tier',
            String(def.tier),
            await this.unlockLedger.snapshot(await this.save.getProfile(), { homeTier: owned }),
        );

        const purchase = await this.save.buyHomeDeed(def.tier, def.loanPoke);
        if (purchase === 'stale') return { ok: false, reason: 'no-next-tier' };
        if (purchase === 'short') return { ok: false, reason: 'not-enough-banked' };
        // The standing axis moves +1 toward Persian on each deed (doc 22 §1.1)
        try {
            await this.story.markBeat(`home.deed.${def.tier}`);
        } catch {
            // A story-record hiccup must never cost a deed already paid for
        }
        this.sync.markDirty();
        return { ok: true, tier: def };
    }

    /**
     * Which of the ladder's beat anchors this save holds. `homeGateSatisfied`
     * is synchronous and `hasBeat` is not, so every beat the config names is
     * resolved up front — the whole set, not just `square.plot`, so the day a
     * tier gains a second anchor it works instead of silently locking (which
     * is what the hardwired `hasBeat: () => false` stub did; audit §F11).
     */
    private async heldGateBeats(): Promise<ReadonlySet<string>> {
        const anchors = [
            ...new Set(
                HOME_TIERS.map(t => t.unlock).flatMap(gate =>
                    gate.kind === 'beat' ? [gate.beat] : [],
                ),
            ),
        ];
        const held = await Promise.all(anchors.map(beat => this.story.hasBeat(beat)));
        return new Set(anchors.filter((_, index) => held[index]));
    }

    /** Persian's line for a tier: one on purchase, one standing at the bank. */
    purchaseLineKey(tier: number): string {
        return `story.home.persian.tier${tier}.buy`;
    }

    standingLineKey(tier: number): string {
        return `story.home.persian.tier${tier}.hint`;
    }
}
