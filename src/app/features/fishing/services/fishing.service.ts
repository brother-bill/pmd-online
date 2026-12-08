import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { gameDayKey } from '@singularity/pmd-contracts';

import { BALANCE } from '../../../shared/config/balance.config';
import {
    FISHING_PRIZES,
    bestRod,
    contestSpeciesForDayKey,
    type FishTier,
    type FishingJunkKind,
    type FishingRodId,
    type RodGateContext,
    rodUnlocked,
} from '../../../shared/config/fishing/fishing.config';
import { FISHING_POOLS } from '../config/fishing-pools.generated';
import { getItemDef } from '../../../shared/config/item-registry';
import {
    type Fish3dTier,
    FishingMachine3d,
    type FishingPhase3d,
    type FishingSnapshot3d,
    fishingMachine3dConfig,
} from '../lib/fishing-machine-3d';
import {
    type FishingCatch,
    catchLevel,
    fishingProgressLevel,
    rollBite,
} from '../lib/fishing-roll';
import {
    applyCatch,
    applyLineFound,
    applyRod,
    buyPrize,
    claimContest,
    awardTickets,
    fishingCatchGrantId,
    fishingPrizeGrantId,
    furnitureOwed,
    isFishingGrantId,
} from '../../../shared/lib/fishing-records/fishing-records';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { rankForRp } from '../../dungeon/lib/progression';
import { getDefaultMoveset } from '../../dungeon/lib/turn-system/entity-stats-factory';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { ItemGrantService, type GrantResult } from '../../../core/services/grant/item-grant.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { mintId } from '../../../shared/lib/util/mint-id';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { RegistryService } from '../../../core/services/registry/registry.service';

/**
 * Session phase: the lake machine's phases plus idle and cancellable
 * preparation.
 */
export type FishingUiPhase = 'idle' | 'starting' | FishingPhase3d;

/**
 * What came of a prize-wall purchase.
 *
 * `owed` is not a failure: the tickets are spent, the prize is recorded, and
 * the piece is waiting in the grant ledger because the bag and the storeroom
 * were both full. It is a distinct answer from `bought` only so the wall can
 * say where the thing actually is.
 */
export type FishingPurchase = 'refused' | 'bought' | 'owed';

/**
 * Where an ITEM catch ended up, once the save says so: the bag, Kangaskhan
 * Storage, or neither — owed in the grant ledger, which the player is told
 * as "Whiscash is holding it for you". There is no fourth answer; a catch
 * that is none of these is the bug this type exists to rule out (owner,
 * 2026-09-23: "the catch message plays, the item is nowhere").
 */
export type CatchDestination = 'bag' | 'storage' | 'held';

/** An item Whiscash is holding (owed, no room yet) — the pond overlay's notice. */
export interface FishingHeldItem {
    itemId: string;
    qty: number;
    /** Already-translated display name. */
    name: string;
}

/**
 * What the lake puts on the catch card — a PRESENTATION projection of the
 * roll, never a second source of truth for it.
 *
 * It carries only what a card can draw (a label, a portrait id, a rarity
 * word, a size) and deliberately nothing the save side keys on: the roll
 * itself still lands through `resolveLanding`, and this is set from the same
 * `FishingCatch` on the way past. Nothing reads it back — dropping it would
 * change no rule, which is the property that keeps it presentation.
 */
export interface FishingCatchView {
    kind: 'pokemon' | 'junk';
    /** Already-translated one-line name for the card. */
    label: string;
    /** Pokémon only — the lake resolves the portrait from this. */
    species?: string;
    shiny?: boolean;
    sizeCm?: number;
    tier?: FishTier;
    /** Junk berry or material only: CDN `item/<texture>.png`. */
    itemTexture?: string;
    /** Junk shape for the drawn fallback icon (pearl, crate, line). */
    junkKind?: FishingJunkKind;
    /**
     * Item catches only, and only once the save write it names has been
     * AWAITED: absent while the landing is still settling, so the card never
     * says "in your bag" ahead of the bag.
     */
    landedIn?: CatchDestination;
    /**
     * Pokémon only, and only once its roster write has landed: `open` while
     * the card offers Keep or Let it go, then what the player chose. Absent
     * when nothing joined (the storage was full). A card left open is a
     * catch KEPT: casting again or leaving never loses one.
     */
    choice?: CatchChoice;
}

/** The catch card's keep-or-release state (`FishingCatchView.choice`). */
export type CatchChoice = 'open' | 'kept' | 'released';

const TICK_MS = 33;

/** The lake's row for a roll: the bite's tier, or junk. */
export function catchTier(caught: FishingCatch): Fish3dTier {
    return caught.kind === 'pokemon' ? caught.tier : 'junk';
}

/**
 * Whiscash Pond session orchestration (doc 27, T3). Owns the lake's
 * wait, strike and reel machine, resolves the bite roll into save-side effects (roster, records,
 * tickets, junk), narrates every outcome through story.fishing.* keys, and
 * mirrors the pose into presence `fs` (0 none / 1 line in water / 2 splash).
 *
 * Owner-authoritative, doc 10 bucket 2: everything a catch changes is OUR
 * save; peers only ever see the cosmetic pose (MP-1).
 */
@Injectable({ providedIn: 'root' })
export class FishingService {
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly records = inject(TownRecordsService);
    private readonly progress = inject(ProgressService);
    private readonly storyState = inject(StoryStateService);
    private readonly session = inject(PartySessionService);
    private readonly trans = inject(TranslationService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly serverClock = inject(ServerClock);
    private readonly crashReports = inject(CrashReportService);
    private readonly registry = inject(RegistryService);

    private castId = 0;
    private machine3d: FishingMachine3d | null = null;
    private timer: ReturnType<typeof setInterval> | null = null;
    private pendingCatch: FishingCatch | null = null;
    private lastPhase: FishingPhase3d | null = null;
    /**
     * The landing still being written to the save, if any. Landings queue
     * behind each other rather than the second being dropped (it used to be
     * a `resolving` flag that returned early — a catch lost to timing), and
     * the next cast and `leave()` both wait on it.
     */
    private resolution: Promise<void> | null = null;
    /**
     * An item caught this visit had no room and is owed. `leave()` offers the
     * make-room panel for it once the pond overlay has handed the screen back —
     * never mid-cast, where the lake owns the screen and the panel would open
     * under a player still acting on a bite.
     */
    private heldThisVisit = false;
    /**
     * Catches a probe queued for the next bites (`__pmdTestApi.pinFishingCatch`,
     * debug/e2e builds only). Each replaces ONE roll outright — no seeded
     * draw is taken for it — so nothing a player can reach ever fills this.
     */
    private readonly pinnedCatches: FishingCatch[] = [];
    /**
     * The Pokémon the catch card is asking about: its card (compared by
     * identity, so a later cast's card is never mistaken for it) and the
     * roster entry Keep or Let it go decides. Null once decided.
     */
    private choosable: { view: FishingCatchView; rosterId: string; species: string } | null = null;
    /** Test seam (`__pmdTestApi.fishingAutoReel`, specs): the reference controller reels. */
    private autoReel = false;

    private readonly _phase = signal<FishingUiPhase>('idle');
    private readonly _snapshot3d = signal<FishingSnapshot3d | null>(null);
    private readonly _messages = signal<readonly string[]>([]);
    private readonly _rod = signal<FishingRodId | null>(null);
    private readonly _lastCatch = signal<FishingCatchView | null>(null);

    /** Fishing is active (the hub scene locks player input on this). */
    readonly active = computed(() => this._phase() !== 'idle');
    readonly phase = this._phase.asReadonly();
    /** The game day the ticket cap counts (`ServerClock.gameDay`), for the pond's bar. */
    readonly gameDay = this.serverClock.gameDay;
    /** Current catch tier and phase for the lake presentation. */
    readonly snapshot3d = this._snapshot3d.asReadonly();
    /** Session log — the lake presents this as its live region. */
    readonly messages = this._messages.asReadonly();
    readonly rod = this._rod.asReadonly();
    /** What the last landing put on the hook — the lake's catch card. */
    readonly lastCatch = this._lastCatch.asReadonly();

    constructor() {
        this.destroyRef.onDestroy(() => this.stopTimer());
    }

    // ─── Rod / gate context ───

    async gateContext(): Promise<RodGateContext> {
        const [profile, fishing, pondUnlocked, hasLinesBeat] = await Promise.all([
            this.save.getProfile(),
            this.records.getFishing(),
            this.storyState.hasBeat('square.pond'),
            this.storyState.hasBeat('square.pond.lines'),
        ]);
        return {
            pondUnlocked,
            rankTier: rankForRp(profile.rankPoints).tier,
            totalCatches: fishing.totalCatches,
            hasLinesBeat,
        };
    }

    // ─── Session ───

    /**
     * The player's Cast: a fresh line from the lake at rest, or after a
     * result card. Nothing casts on its own (owner playtest 2026-09-27: "right
     * now it's just playing itself") — this is the only way a line goes out
     * in play, and a line already in the water is left alone.
     */
    async cast(): Promise<void> {
        const phase = this._phase();
        if (phase === 'landed' || phase === 'missed') this.end();
        await this.start();
    }

    /**
     * Cast the line. Resolves the rod from live progress; no-op if none.
     * The rod, bite roll and landing share one authority in this service;
     * the lake view only presents the machine's state.
     */
    async start(): Promise<void> {
        if (this.active()) return;
        const castId = ++this.castId;
        this._phase.set('starting');
        this._messages.set([]);
        try {
            await this.prepareCast(castId);
        } catch (error) {
            if (castId === this.castId) this.end();
            this.crashReports.reportRejection('fishing/cast')(error);
        }
    }

    private async prepareCast(castId: number): Promise<void> {
        // A "Cast again" pressed while the last landing is still writing:
        // let it finish first, so its log lines land in ITS log and not in
        // the fresh one this cast is about to start.
        await this.settled();
        if (castId !== this.castId) return;
        await this.progress.whenLoaded();
        if (castId !== this.castId) return;
        const ctx = await this.gateContext();
        if (castId !== this.castId) return;
        const rod = bestRod(ctx);
        if (!rod) {
            this.end();
            return;
        }
        // The ladder is progress-derived; keep the Log's rod field current.
        // `applyRod` hands the record straight back when the ladder did not
        // move, and an updater that does that writes nothing — so casting a
        // line does not upsert the town doc on every cast.
        await this.records.updateFishing(rec => applyRod(rec, rod));
        if (castId !== this.castId) return;
        this._rod.set(rod);
        this._messages.set([this.t('story.fishing.msg.cast')]);
        this._lastCatch.set(null);
        this.pendingCatch = null;
        this.lastPhase = null;
        this.machine3d = new FishingMachine3d(
            fishingMachine3dConfig({ rod }),
            performance.now(),
        );
        this.machine3d.setAutoReel(this.autoReel);
        this._snapshot3d.set(this.machine3d.snapshot());
        this._phase.set('wait');
        this.session.updateLocalStatus({ fs: 1 });
        this.timer = setInterval(() => this.step(), TICK_MS);
    }

    /**
     * The strike: during the bite window it hooks the shared roll and the
     * reel begins (hold to land it — `setReelHold`).
     */
    press(): void {
        if (!this.machine3d) return;
        const now = performance.now();
        // If this is the first update after the wait, publish the bite before
        // the same configured strike advances to landed.
        this.onPhase(this.machine3d.tick(now));
        this.onPhase(this.machine3d.press(now));
        this.publish3d();
    }

    /**
     * The reel's hold, from whatever the player is holding it with (the view
     * merges keys, pointers and the pad). Ignored outside the reel.
     */
    setReelHold(on: boolean): void {
        if (!this.machine3d) return;
        this.onPhase(this.machine3d.setHold(on, performance.now()));
        this.publish3d();
    }

    /** Test seam: the reference controller reels every cast from now on (or stops). */
    autoReelForTest(on: boolean): void {
        this.autoReel = on;
        this.machine3d?.setAutoReel(on);
    }

    /**
     * Advance the cast to now and publish it. The session's own interval does
     * this ~30 times a second; the Lakeside view also calls it once a frame,
     * so its timing marker is drawn where the machine has it, not up to a
     * tick behind. Idempotent: the machines are time-stepped.
     */
    advance(): void {
        this.step();
    }

    /**
     * The player leaves the lake (Leave, Ⓑ, the leave key). Ends the
     * session, then — once the landing has settled and the pond overlay is gone —
     * offers the make-room panel if something caught this visit had nowhere
     * to go. Declining it, or closing it, leaves the item owed: the pond
     * dialog keeps saying Whiscash has it, hub entry offers it again, and
     * freeing a slot at the storage counter delivers it.
     */
    async leave(): Promise<void> {
        const settling = this.settled();
        this.end();
        await settling;
        if (!this.heldThisVisit || this.active()) return;
        this.heldThisVisit = false;
        try {
            await this.grants.drain({ interactive: true });
        } catch (error) {
            this.crashReports.reportRejection('fishing/held-catch-room')(error);
        }
    }

    /** Resolves once every landing so far has been written to the save. */
    settled(): Promise<void> {
        return this.resolution ?? Promise.resolve();
    }

    /** Leave the pond / dismiss a result. Always safe to call. */
    end(): void {
        this.castId++;
        this.stopTimer();
        this.machine3d = null;
        this.pendingCatch = null;
        this.choosable = null;
        this.lastPhase = null;
        this._lastCatch.set(null);
        this._phase.set('idle');
        this._snapshot3d.set(null);
        this.session.updateLocalStatus({ fs: 0 });
    }

    private stopTimer(): void {
        if (this.timer !== null) clearInterval(this.timer);
        this.timer = null;
    }

    private step(): void {
        if (this.machine3d) {
            this.onPhase(this.machine3d.tick(performance.now()));
            this.publish3d();
        }
    }

    /** Publish the lake state for the presentation layer. */
    private publish3d(): void {
        const machine = this.machine3d;
        if (!machine) return;
        this._snapshot3d.set(machine.snapshot());
    }

    private onPhase(phase: FishingPhase3d): void {
        if (!this.machine3d || phase === this.lastPhase) {
            this._phase.set(phase);
            return;
        }
        this.lastPhase = phase;
        this._phase.set(phase);
        switch (phase) {
            case 'bite':
                // Rarity is decided NOW, independent of the player's reaction.
                void this.rollAtBite();
                this.pushMessage(this.t('story.fishing.msg.bite'));
                this.session.updateLocalStatus({ fs: 2 });
                break;
            case 'reel':
                this.pushMessage(this.t('story.fishing.msg.hooked'));
                break;
            case 'missed':
                this.stopTimer();
                this.pendingCatch = null;
                this.pushMessage(
                    this.t(this.machine3d.snapshot().escaped ? 'story.fishing.msg.escaped' : 'story.fishing.msg.missed'),
                );
                this.session.updateLocalStatus({ fs: 1 });
                break;
            case 'landed':
                this.stopTimer();
                this.session.updateLocalStatus({ fs: 2 });
                void this.resolveLanding();
                break;
            default:
                break;
        }
    }

    private async rollAtBite(): Promise<void> {
        const rod = this._rod();
        if (!rod) return;
        const contest = contestSpeciesForDayKey(this.serverClock.gameDay(), {
            common: FISHING_POOLS.common,
            uncommon: FISHING_POOLS.uncommon,
        });
        this.pendingCatch =
            this.pinnedCatches.shift() ??
            rollBite({
                rod,
                pools: FISHING_POOLS,
                progressLevel: fishingProgressLevel(this.progress.clearedIds()),
                contestSpecies: contest?.species ?? null,
            });
        // The fish is rolled at the bite, before the configured strike can
        // land it. The presentation receives that same tier.
        const caught = this.pendingCatch;
        this.machine3d?.setTier(catchTier(caught), caught.kind === 'pokemon' ? caught.entry.species : null);
    }

    /** Test seam: the next bite lands exactly this (see `pinnedCatches`). */
    pinNextCatch(caught: FishingCatch): void {
        this.pinnedCatches.push(caught);
    }

    // ─── Landing → save effects ───

    private resolveLanding(): Promise<void> {
        const caught = this.pendingCatch;
        this.pendingCatch = null;
        if (!caught) return this.settled();
        // The card is published BEFORE the save work: everything below here
        // awaits RxDB, and a player who landed a Feebas should see it the
        // frame the line clears the water, not when the roster write returns.
        const view = this.toCatchView(caught);
        this._lastCatch.set(view);
        const run = async () => {
            try {
                if (caught.kind === 'junk') {
                    const landedIn = await this.resolveJunk(caught);
                    // Where it went goes on the card only now, after the write,
                    // and only if the card is still this catch's.
                    if (landedIn && this._lastCatch() === view) {
                        this._lastCatch.set({ ...view, landedIn });
                    }
                    return;
                }
                const joined = await this.resolvePokemon(caught);
                // Keep or Let it go is offered only for a Pokémon that is
                // really on the roster, and only on its own card.
                if (joined && this._lastCatch() === view) {
                    const open: FishingCatchView = { ...view, choice: 'open' };
                    this._lastCatch.set(open);
                    this.choosable = { view: open, rosterId: joined.id, species: joined.species };
                }
            } catch (error) {
                this.crashReports.reportRejection('fishing/landing')(error);
            }
        };
        const next = this.settled().then(run);
        this.resolution = next;
        void next.finally(() => {
            if (this.resolution === next) this.resolution = null;
        });
        return next;
    }

    /**
     * Roll → card. Junk gets a SHORT label (the log already carries
     * Whiscash's sentence about it), a berry gets its registry name and
     * texture, and everything else falls back to a drawn glyph keyed on
     * `junkKind` so a card is never blank.
     */
    private toCatchView(caught: FishingCatch): FishingCatchView {
        if (caught.kind === 'pokemon') {
            return {
                kind: 'pokemon',
                label: caught.entry.species,
                species: caught.entry.species,
                shiny: caught.shiny,
                sizeCm: caught.sizeCm,
                tier: caught.tier,
            };
        }
        const { junk, berryItemId } = caught;
        if (junk.kind === 'berry') {
            const def = getItemDef(berryItemId ?? 'oran_berry');
            return {
                kind: 'junk',
                junkKind: 'berry',
                label: def?.name ?? (berryItemId ?? 'oran_berry'),
                itemTexture: def?.texture,
            };
        }
        if (junk.kind === 'material') {
            const itemId = berryItemId ?? junk.itemIds?.[0] ?? 'wood';
            const def = getItemDef(itemId);
            return {
                kind: 'junk',
                junkKind: 'material',
                label: this.t('story.fishing.ui.catch.material', {
                    item: def?.name ?? itemId,
                    n: String(junk.qty ?? 1),
                }),
                itemTexture: def?.texture,
            };
        }
        // Furniture names itself: the card says "Driftwood Table", not
        // "Flotsam", because the piece is now a thing you own and will go
        // looking for in the editor's palette under exactly that name.
        if (junk.kind === 'furniture' && junk.furnitureId) {
            return {
                kind: 'junk',
                junkKind: 'furniture',
                label: this.furnitureName(junk.furnitureId),
            };
        }
        const labelKey =
            junk.kind === 'money'
                ? junk.id === 'big-pearl'
                    ? 'story.fishing.ui.catch.bigPearl'
                    : 'story.fishing.ui.catch.pearl'
                : junk.kind === 'lines'
                  ? 'story.fishing.ui.catch.lines'
                  : 'story.fishing.ui.catch.furniture';
        return { kind: 'junk', junkKind: junk.kind, label: this.t(labelKey) };
    }

    /**
     * Keep the Pokémon on the card (Discord 2026-12-08). Nothing to write:
     * it joined the moment it landed, so this only closes the question.
     */
    keepCatch(): boolean {
        const pick = this.pendingChoice();
        if (!pick) return false;
        this.choosable = null;
        this._lastCatch.set({ ...pick.view, choice: 'kept' });
        this.pushMessage(this.t('story.fishing.msg.kept', { species: pick.species }));
        return true;
    }

    /**
     * Let the Pokémon on the card go (Discord 2026-12-08: every pond catch
     * then asked the square for a camp, five of one species included). The
     * player's own Set free (`releaseFromRoster`), so it is off the roster
     * and never asks for a home; a catch the register already sealed is
     * surrendered there too. The pond's records, tickets and Log keep the
     * catch: it was caught.
     */
    async releaseCatch(): Promise<boolean> {
        const pick = this.pendingChoice();
        if (!pick) return false;
        this.choosable = null;
        try {
            const outcome = await this.save.releaseFromRoster([pick.rosterId]);
            await this.registry.release(outcome.freed);
            if (outcome.freed.length === 0) {
                // Refused (it was made leader meanwhile, or is gone): it stays as it is.
                if (this._lastCatch() === pick.view) this._lastCatch.set({ ...pick.view, choice: 'kept' });
                return false;
            }
            this.pushMessage(this.t('story.fishing.msg.released', { species: pick.species }));
            if (this._lastCatch() === pick.view) this._lastCatch.set({ ...pick.view, choice: 'released' });
            return true;
        } catch (error) {
            this.crashReports.reportRejection('fishing/release-catch')(error);
            if (this._lastCatch() === pick.view) this._lastCatch.set({ ...pick.view, choice: 'kept' });
            return false;
        }
    }

    /** The card's open question, if the card on show is still the one that asked it. */
    private pendingChoice(): FishingService['choosable'] {
        const pick = this.choosable;
        return pick && this._lastCatch() === pick.view ? pick : null;
    }

    /** Lands a Pokémon catch; resolves to the roster entry it became, or null when storage was full. */
    private async resolvePokemon(
        caught: Extract<FishingCatch, { kind: 'pokemon' }>,
    ): Promise<PmdRosterEntry | null> {
        const { entry, shiny, sizeCm, isContest } = caught;

        // Refuse, never silently lose: the pond checks the roster-storage cap.
        const roster = await this.save.getRoster();
        const stored = roster.filter(r => r.partySlot === -1).length;
        if (stored >= BALANCE.rosterStorageCap) {
            this.pushMessage(
                this.t('story.fishing.msg.storageFull', { species: entry.species }),
            );
            return null;
        }

        // Every catch is level 5 (doc 27 §5.4), never above the leader
        // (owner, 2026-12-06), with that level's learnset.
        const level = catchLevel(roster.find(r => r.partySlot === 0)?.level);
        const moves = await getDefaultMoveset(entry.species, level);
        const joined = await this.save.addToRoster(entry.species, level, {
            moves,
            shiny,
            toStorage: true,
            origin: 'pond',
        });

        // The whole landing — catch, tickets, contest bonus — is ONE
        // serialised town-records mutation: the read it is computed from and
        // the write that stores it cannot be split by the dojo or the yard.
        // One game day for the cap and the contest bonus (#1453): the species
        // the bonus pays for is generated from it, and the cap rolls with it.
        // `now()` rather than the `gameDay()` signal, so the key is the one
        // `mutateFishing` heals the record against, even on a rollover's tick.
        const dayKey = gameDayKey(this.serverClock.now());
        const landed = await this.records.mutateFishing(before => {
            let rec = applyCatch(before, entry.species, sizeCm, shiny);

            const ticketResult = awardTickets(
                rec,
                dayKey,
                BALANCE.fishTicketsPerCatch,
                BALANCE.fishTicketCapPerDay,
            );
            rec = ticketResult.rec;

            let contestClaimed = false;
            if (isContest) {
                const contest = claimContest(rec, dayKey);
                rec = contest.rec;
                contestClaimed = contest.claimed;
                // The once-a-day bonus deliberately ignores the daily cap.
                if (contestClaimed) {
                    rec = { ...rec, tickets: rec.tickets + BALANCE.fishContestBonus };
                }
            }
            return { rec, result: { rec, awarded: ticketResult.awarded, contestClaimed } };
        });

        this.pushMessage(
            this.t('story.fishing.msg.landed', {
                species: entry.species,
                size: String(sizeCm),
            }),
        );
        if (shiny) this.pushMessage(this.t('story.fishing.msg.shiny'));
        if (landed.awarded > 0) {
            this.pushMessage(this.t('story.fishing.msg.tickets', { n: String(landed.awarded) }));
        }
        // The cap said out loud (Discord, 2026-12-06: a catch that paid no
        // ticket read as a bug): on the catch that reaches it, and on every
        // catch it then stops from earning one.
        const cap = String(BALANCE.fishTicketCapPerDay);
        if (landed.awarded === 0) {
            this.pushMessage(this.t('story.fishing.msg.ticketCapReached', { cap }));
        } else if ((landed.rec.ticketsToday ?? 0) >= BALANCE.fishTicketCapPerDay) {
            this.pushMessage(this.t('story.fishing.msg.ticketCapHit', { cap }));
        }
        if (landed.contestClaimed) {
            this.pushMessage(
                this.t('story.fishing.msg.contest', {
                    species: entry.species,
                    n: String(BALANCE.fishContestBonus),
                }),
            );
        }

        await this.announceRodUnlocks();
        return joined;
    }

    /**
     * Junk → save effects. Resolves to where an ITEM went (null for money
     * and lines, which have no place to be looked for).
     *
     * Every item goes through the grant ledger, which is the only path that
     * cannot lose one: bag if it fits, Kangaskhan Storage if the bag does
     * not, and otherwise OWED — a durable row that survives a reload, shows
     * on the pond overlay as held by Whiscash, and is delivered by the next
     * drain (leaving the pond, hub entry, a freed slot at the storage
     * counter). The berry used to call `addToBag` and, on a full bag, open
     * the make-room panel mid-cast; a dismissed panel — or one that only
     * found room in STORAGE, which the retry never tried — sent the berry
     * "back into the pond" (owner, 2026-09-23).
     */
    private async resolveJunk(
        caught: Extract<FishingCatch, { kind: 'junk' }>,
    ): Promise<CatchDestination | null> {
        const { junk, berryItemId } = caught;
        switch (junk.kind) {
            case 'money': {
                await this.save.earnMoney(junk.money ?? 0);
                this.pushMessage(
                    this.t(junk.nameKey, { n: String(junk.money ?? 0) }),
                );
                return null;
            }
            case 'berry': {
                const itemId = berryItemId ?? 'oran_berry';
                const grantId = fishingCatchGrantId(mintId());
                const placed = await this.grants.grant({ id: grantId, itemId, source: 'fishing' });
                const landedIn = await this.destinationOf(placed, grantId);
                const item = getItemDef(itemId)?.name ?? itemId;
                this.pushMessage(
                    this.t(
                        landedIn === 'bag'
                            ? junk.nameKey
                            : landedIn === 'storage'
                              ? 'story.fishing.junk.berryStored'
                              : 'story.fishing.junk.held',
                        { item },
                    ),
                );
                return landedIn;
            }
            case 'material': {
                // A crafting material (doc 53 §2.2): the berry's ledger path,
                // with the row's fixed quantity.
                const itemId = berryItemId ?? junk.itemIds?.[0] ?? 'wood';
                const qty = junk.qty ?? 1;
                const grantId = fishingCatchGrantId(mintId());
                const placed = await this.grants.grant({ id: grantId, itemId, qty, source: 'fishing' });
                const landedIn = await this.destinationOf(placed, grantId);
                const item = getItemDef(itemId)?.name ?? itemId;
                this.pushMessage(
                    landedIn === 'bag'
                        ? this.t(junk.nameKey, { item, n: String(qty) })
                        : landedIn === 'storage'
                          ? this.t('story.fishing.junk.materialStored', { item, n: String(qty) })
                          : this.t('story.fishing.junk.held', { item }),
                );
                return landedIn;
            }
            case 'furniture': {
                const kept = await this.records.mutateFishing(rec => {
                    const owned = rec.prizesOwned ?? [];
                    if (owned.includes(junk.id)) return { rec, result: false };
                    return {
                        rec: { ...rec, prizesOwned: [...owned, junk.id] },
                        result: true,
                    };
                });
                if (!kept) {
                    // A duplicate piece: Whiscash trades it for pearl money.
                    await this.save.earnMoney(BALANCE.fishPearlMoney);
                    this.pushMessage(
                        this.t('story.fishing.junk.furnitureDup', {
                            n: String(BALANCE.fishPearlMoney),
                        }),
                    );
                    return null;
                }
                // The receipt is written first and the piece handed over
                // second, on purpose: the grant ledger is durable and keyed
                // on the prize, so a tab that dies in the gap has the piece
                // re-offered by the next pond visit (`reconcileFurniture`)
                // rather than losing it.
                const placed = await this.grantFurniture(junk.id, junk.furnitureId);
                // `null` is a piece this build does not know — nothing was
                // owed, so there is nowhere to name.
                if (placed === null) return null;
                const landedIn = await this.destinationOf(placed, fishingPrizeGrantId(junk.id));
                const item = this.furnitureName(junk.furnitureId);
                this.pushMessage(
                    this.t(
                        landedIn === 'bag'
                            ? junk.nameKey
                            : landedIn === 'storage'
                              ? 'story.fishing.junk.furniture.stored'
                              : 'story.fishing.junk.held',
                        { item },
                    ),
                );
                return landedIn;
            }
            case 'lines': {
                const result = await this.records.mutateFishing(rec => {
                    const found = applyLineFound(rec, BALANCE.fishLinesTotal);
                    return { rec: found.rec, result: found };
                });
                if (result.found) {
                    this.pushMessage(
                        this.t('story.fishing.junk.lines', {
                            n: String(result.rec.linesFound),
                            total: String(BALANCE.fishLinesTotal),
                        }),
                    );
                    if (result.complete) {
                        await this.storyState.markBeat('square.pond.lines');
                        this.pushMessage(this.t('story.fishing.msg.linesComplete'));
                    }
                } else {
                    // All lines already found — the pond gives pearls instead.
                    await this.save.earnMoney(BALANCE.fishPearlMoney);
                    this.pushMessage(
                        this.t('story.fishing.junk.furnitureDup', {
                            n: String(BALANCE.fishPearlMoney),
                        }),
                    );
                }
                return null;
            }
        }
    }

    /**
     * A grant's answer as a place the player can look. `already-granted`
     * cannot come from a fresh berry id; for a prize it means an earlier
     * delivery settled it (a reconcile that ran first), so the place is read
     * off the ledger row rather than guessed.
     */
    private async destinationOf(placed: GrantResult, grantId: string): Promise<CatchDestination> {
        const outcome = placed === 'already-granted' ? await this.grants.outcomeOf(grantId) : placed;
        if (outcome === 'bag' || outcome === 'storage') return outcome;
        // `pending` is no room. `declined` cannot come from here (the pond
        // never asks mid-cast), and a pruned tombstone reads as null — both
        // are "not in the bag or storeroom", and saying held is the answer
        // that sends the player to the pond overlay rather than a bag that
        // does not have it.
        this.heldThisVisit = true;
        return 'held';
    }

    /** After a catch, tell the player when a better rod just opened. */
    private async announceRodUnlocks(): Promise<void> {
        const ctx = await this.gateContext();
        const unlockKeys = {
            good: 'story.fishing.msg.rodUnlocked.good',
            super: 'story.fishing.msg.rodUnlocked.super',
        } as const;
        // One mutation for both rungs: the ladder only moves up, so applying
        // them in order inside the lock gives the same record as two writes
        // and cannot be interleaved between them.
        const unlocked = await this.records.mutateFishing(before => {
            let rec = before;
            const announced: ('good' | 'super')[] = [];
            for (const rod of ['good', 'super'] as const) {
                if (!rodUnlocked(rod, ctx)) continue;
                const upgraded = applyRod(rec, rod);
                if (upgraded !== rec) {
                    rec = upgraded;
                    announced.push(rod);
                }
            }
            return { rec, result: announced };
        });
        for (const rod of unlocked) this.pushMessage(this.t(unlockKeys[rod]));
    }

    // ─── Prizes ───

    async buyPrize(prizeId: string): Promise<FishingPurchase> {
        const prize = FISHING_PRIZES.find(p => p.id === prizeId);
        if (!prize) return 'refused';
        const bought = await this.records.mutateFishing(rec => {
            const result = buyPrize(rec, prize.id, prize.costTickets);
            return { rec: result.rec, result: result.bought };
        });
        if (!bought) return 'refused';
        // A furniture prize is an OBJECT, not a line in a record: the piece
        // goes to the bag (or the storeroom) the moment it is paid for, which
        // is what the home editor's palette reads.
        //
        // Non-interactive on purpose. The make-room panel offers "leave it
        // behind", which settles the grant for good — and a player who left
        // a 100-ticket aquarium behind from inside the shop that just sold it
        // to them would be back to owning a prize with no object, the exact
        // bug this lane closes. With no room the piece stays OWED, and the
        // drain at hub entry offers it where declining is a considered
        // choice rather than a click to clear a dialog.
        if (prize.kind === 'furniture') {
            const placed = await this.grantFurniture(prize.id, prize.furnitureId);
            if (placed !== 'bag' && placed !== 'storage' && placed !== 'already-granted') {
                return 'owed';
            }
        }
        return 'bought';
    }

    /**
     * Hand over every placeable prize this save already says it owns.
     *
     * The backfill for the bug the wiki caught: prizes bought (and junk
     * hauled up) before the pond handed anything over are recorded as owned
     * with no object behind them. Grant ids are deterministic
     * (`fishingPrizeGrantId`), so this is idempotent — a player who already
     * has their aquarium gets `already-granted` and nothing moves.
     *
     * Called when the pond overlay opens, which is both where the receipts are
     * visible and the one place every owner is guaranteed to pass through.
     * Non-interactive: a make-room panel ambushing someone who opened a
     * station to read their catch log would be worse than owing them the
     * piece, and what is owed is re-offered by the next `drain` (hub entry).
     */
    async reconcileFurniture(): Promise<void> {
        const rec = await this.records.getFishing();
        for (const owed of furnitureOwed(rec)) {
            await this.grantFurniture(owed.prizeId, owed.furnitureId);
        }
    }

    /**
     * What Whiscash is holding for the player: every pond grant (a prize or a
     * single catch) still owed because the bag and storeroom were full. Runs
     * the backfill and a silent drain first, so anything that fits NOW is
     * delivered rather than listed — the list is only ever what is genuinely
     * waiting for room.
     */
    async heldForYou(): Promise<FishingHeldItem[]> {
        await this.reconcileFurniture();
        await this.grants.drain();
        return (await this.grants.owed())
            .filter(row => isFishingGrantId(row.id))
            .map(row => ({ itemId: row.itemId, qty: row.qty, name: this.itemName(row.itemId) }));
    }

    /**
     * Deliver one furniture prize. A prize whose row names no piece — a rod
     * skin, an emote — is not furniture and never reaches here; an id that
     * names a piece this build does not have is skipped rather than granted
     * as a phantom item (`fishing-prizes-placeable.spec.ts` is what keeps
     * that branch unreachable).
     */
    private async grantFurniture(
        prizeId: string,
        furnitureId: string | undefined,
        opts: { interactive?: boolean } = {},
    ): Promise<GrantResult | null> {
        if (!furnitureId || !getFurnitureDef(furnitureId)) return null;
        return this.grants.grant({
            id: fishingPrizeGrantId(prizeId),
            itemId: furnitureId,
            source: 'fishing',
            interactive: opts.interactive ?? false,
        });
    }

    /** Any pond item's display name: a furniture piece's keyed name, else the registry's. */
    private itemName(itemId: string): string {
        return getFurnitureDef(itemId) ? this.furnitureName(itemId) : (getItemDef(itemId)?.name ?? itemId);
    }

    /** A piece's keyed display name, for the log line and the catch card. */
    private furnitureName(furnitureId: string | undefined): string {
        const def = furnitureId ? getFurnitureDef(furnitureId) : undefined;
        return def ? this.t(def.nameKey) : (furnitureId ?? '');
    }

    // ─── Helpers ───

    private pushMessage(text: string): void {
        this._messages.set([...this._messages(), text].slice(-8));
    }

    private t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
