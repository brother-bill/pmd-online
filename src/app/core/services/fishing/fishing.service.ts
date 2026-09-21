import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { localDayKey, utcDayKey } from '@singularity/pmd-contracts';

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
} from '../../../shared/config/fishing.config';
import { FISHING_POOLS } from '../../../shared/config/fishing-pools.generated';
import { getItemDef } from '../../../shared/config/item-registry';
import {
    FishingMachine,
    type FishingPhase,
    type FishingSnapshot,
} from '../../../shared/lib/fishing/fishing-machine';
import {
    DRAWS_PER_ROLL,
    type FishingCatch,
    rollBite,
} from '../../../shared/lib/fishing/fishing-roll';
import {
    applyCatch,
    applyLineFound,
    applyRod,
    buyPrize,
    claimContest,
    awardTickets,
    fishingPrizeGrantId,
    furnitureOwed,
} from '../../../shared/lib/fishing/fishing-records';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { rankForRp } from '../../../shared/lib/dungeon/progression';
import { getDefaultMoveset } from '../../../shared/lib/dungeon/turn-system/entity-stats-factory';
import { ProgressService } from '../progress/progress.service';
import { PartySessionService } from '../party/party-session.service';
import { SaveService } from '../save/save.service';
import { ItemGrantService, type GrantResult } from '../grant/item-grant.service';
import { StoryStateService } from '../story/story-state.service';
import { TownRecordsService } from '../town-records/town-records.service';

/** Overlay-facing phase: machine phases plus idle and cancellable preparation. */
export type FishingUiPhase = 'idle' | 'starting' | FishingPhase;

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
 * What the overlay puts on the catch card — a PRESENTATION projection of the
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
    /** Pokémon only — the overlay resolves the portrait from this. */
    species?: string;
    shiny?: boolean;
    sizeCm?: number;
    tier?: FishTier;
    /** Junk berry only: CDN `item/<texture>.png`. */
    itemTexture?: string;
    /** Junk shape for the drawn fallback icon (pearl, crate, line). */
    junkKind?: FishingJunkKind;
}

const TICK_MS = 33;

/**
 * Whiscash Pond session orchestration (doc 27, T3). Owns the minigame
 * machine, resolves the bite roll into save-side effects (roster, records,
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

    private castId = 0;
    private machine: FishingMachine | null = null;
    private timer: ReturnType<typeof setInterval> | null = null;
    private pendingCatch: FishingCatch | null = null;
    private lastPhase: FishingPhase | null = null;
    private resolving = false;

    private readonly _phase = signal<FishingUiPhase>('idle');
    private readonly _snapshot = signal<FishingSnapshot | null>(null);
    private readonly _messages = signal<readonly string[]>([]);
    private readonly _rod = signal<FishingRodId | null>(null);
    private readonly _patient = signal(false);
    private readonly _simpleReel = signal(false);
    private readonly _lastCatch = signal<FishingCatchView | null>(null);

    /** The minigame is on screen (hub scene locks player input on this). */
    readonly active = computed(() => this._phase() !== 'idle');
    readonly phase = this._phase.asReadonly();
    readonly snapshot = this._snapshot.asReadonly();
    /** Session log — the overlay renders this as its live region. */
    readonly messages = this._messages.asReadonly();
    readonly rod = this._rod.asReadonly();
    readonly patientFishing = this._patient.asReadonly();
    readonly simpleReel = this._simpleReel.asReadonly();
    /** What the last landing put on the hook — the overlay's catch card. */
    readonly lastCatch = this._lastCatch.asReadonly();

    constructor() {
        this.destroyRef.onDestroy(() => this.stopTimer());
    }

    // ─── Settings (profile.settings — synced, no schema change needed) ───

    /** Load both toggles; Patient fishing defaults ON for coarse pointers. */
    async loadSettings(): Promise<void> {
        const profile = await this.save.getProfile();
        const settings = profile.settings ?? {};
        const coarse =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(pointer: coarse)').matches;
        this._patient.set(
            typeof settings['patientFishing'] === 'boolean'
                ? (settings['patientFishing'] as boolean)
                : coarse,
        );
        this._simpleReel.set(settings['simpleReel'] === true);
    }

    async setPatientFishing(on: boolean): Promise<void> {
        this._patient.set(on);
        await this.persistSetting('patientFishing', on);
    }

    async setSimpleReel(on: boolean): Promise<void> {
        this._simpleReel.set(on);
        await this.persistSetting('simpleReel', on);
    }

    private async persistSetting(key: string, value: boolean): Promise<void> {
        // Read inside the lock: the settings map is shared with chat's mutes
        // and unlock list, and a spread of a stale map drops their keys.
        await this.save.mutateProfile(current => ({
            patch: { settings: { ...current.settings, [key]: value } },
            result: null,
        }));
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

    /** Cast the line. Resolves the rod from live progress; no-op if none. */
    async start(): Promise<void> {
        if (this.active()) return;
        const castId = ++this.castId;
        this._phase.set('starting');
        this._messages.set([]);
        try {
            await this.prepareCast(castId);
        } catch (error) {
            if (castId === this.castId) this.end();
            console.error('[Fishing] cast failed', error);
        }
    }

    private async prepareCast(castId: number): Promise<void> {
        await this.progress.whenLoaded();
        if (castId !== this.castId) return;
        await this.loadSettings();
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
        this.machine = new FishingMachine(
            {
                waitMinMs: BALANCE.fishWaitMinMs,
                waitMaxMs: BALANCE.fishWaitMaxMs,
                strikeWindowMs: BALANCE.fishStrikeWindowMs,
                reelDurationMs: BALANCE.fishReelDurationMs,
                tensionBreak: BALANCE.fishTensionBreak,
                pullBursts: BALANCE.fishPullBursts,
                pullBurstMs: BALANCE.fishPullBurstMs,
                tensionRisePerSec: BALANCE.fishTensionRisePerSec,
                tensionDecayPerSec: BALANCE.fishTensionDecayPerSec,
                reelTimeoutMs: BALANCE.fishReelTimeoutMs,
                patient: this._patient(),
                simpleReel: this._simpleReel(),
            },
            performance.now(),
        );
        this._phase.set('wait');
        this._snapshot.set(this.machine.snapshot());
        this.session.updateLocalStatus({ fs: 1 });
        this.timer = setInterval(() => this.step(), TICK_MS);
    }

    press(): void {
        if (!this.machine) return;
        const now = performance.now();
        // An input may be the first update after the wait. Publish the bite
        // (and roll its catch) before the same press moves on to reel/landed.
        this.onPhase(this.machine.tick(now));
        this.onPhase(this.machine.press(now));
        this._snapshot.set(this.machine.snapshot());
    }

    release(): void {
        if (!this.machine) return;
        this.onPhase(this.machine.release(performance.now()));
    }

    /** Leave the pond / dismiss a result. Always safe to call. */
    end(): void {
        this.castId++;
        this.stopTimer();
        this.machine = null;
        this.pendingCatch = null;
        this.lastPhase = null;
        this._lastCatch.set(null);
        this._phase.set('idle');
        this._snapshot.set(null);
        this.session.updateLocalStatus({ fs: 0 });
    }

    private stopTimer(): void {
        if (this.timer !== null) clearInterval(this.timer);
        this.timer = null;
    }

    private step(): void {
        if (!this.machine) return;
        this.onPhase(this.machine.tick(performance.now()));
        this._snapshot.set(this.machine.snapshot());
    }

    private onPhase(phase: FishingPhase): void {
        if (!this.machine || phase === this.lastPhase) {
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
                this.pushMessage(this.t('story.fishing.msg.reel'));
                this.session.updateLocalStatus({ fs: 1 });
                break;
            case 'missed':
                this.stopTimer();
                this.pendingCatch = null;
                this.pushMessage(this.t('story.fishing.msg.missed'));
                this.session.updateLocalStatus({ fs: 1 });
                break;
            case 'escaped':
                this.stopTimer();
                this.pendingCatch = null;
                this.pushMessage(this.t('story.fishing.msg.escaped'));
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
        const dayKey = utcDayKey(new Date());
        const contest = contestSpeciesForDayKey(dayKey, {
            common: FISHING_POOLS.common,
            uncommon: FISHING_POOLS.uncommon,
        });
        this.pendingCatch = rollBite({
            rod,
            pools: FISHING_POOLS,
            isKeeperFreed: id => this.progress.isCleared(id),
            contestSpecies: contest?.species ?? null,
        });
    }

    /** Today's contest species (Log tab shows it; identical offline). */
    contestSpeciesToday(): string | null {
        return (
            contestSpeciesForDayKey(utcDayKey(new Date()), {
                common: FISHING_POOLS.common,
                uncommon: FISHING_POOLS.uncommon,
            })?.species ?? null
        );
    }

    // ─── Landing → save effects ───

    private async resolveLanding(): Promise<void> {
        const caught = this.pendingCatch;
        this.pendingCatch = null;
        if (!caught || this.resolving) return;
        // The card is published BEFORE the save work: everything below here
        // awaits RxDB, and a player who landed a Feebas should see it the
        // frame the line clears the water, not when the roster write returns.
        this._lastCatch.set(this.toCatchView(caught));
        this.resolving = true;
        try {
            if (caught.kind === 'junk') await this.resolveJunk(caught);
            else await this.resolvePokemon(caught);
        } catch (error) {
            console.error('[Fishing] landing resolution failed', error);
        } finally {
            this.resolving = false;
        }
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

    private async resolvePokemon(
        caught: Extract<FishingCatch, { kind: 'pokemon' }>,
    ): Promise<void> {
        const { entry, shiny, sizeCm, isContest } = caught;

        // Refuse, never silently lose: the pond checks the roster-storage cap.
        const roster = await this.save.getRoster();
        const stored = roster.filter(r => r.partySlot === -1).length;
        if (stored >= BALANCE.rosterStorageCap) {
            this.pushMessage(
                this.t('story.fishing.msg.storageFull', { species: entry.species }),
            );
            return;
        }

        // All catches are level 5 (doc 27 §5) with the level-5 learnset.
        const moves = await getDefaultMoveset(entry.species, 5);
        await this.save.addToRoster(entry.species, 5, {
            moves,
            shiny,
            toStorage: true,
            origin: 'pond',
        });

        // The whole landing — catch, tickets, contest bonus — is ONE
        // serialised town-records mutation: the read it is computed from and
        // the write that stores it cannot be split by the dojo or the yard.
        const now = new Date();
        const landed = await this.records.mutateFishing(before => {
            let rec = applyCatch(before, entry.species, sizeCm, shiny);

            // The earn cap paces one player, so it counts the player's LOCAL
            // day; the contest bonus below is stamped on the shared UTC day,
            // because the species it pays for is generated from that day.
            const ticketResult = awardTickets(
                rec,
                localDayKey(now),
                BALANCE.fishTicketsPerCatch,
                BALANCE.fishTicketCapPerDay,
            );
            rec = ticketResult.rec;

            let contestClaimed = false;
            if (isContest) {
                const contest = claimContest(rec, utcDayKey(now));
                rec = contest.rec;
                contestClaimed = contest.claimed;
                // The once-a-day bonus deliberately ignores the daily cap.
                if (contestClaimed) {
                    rec = { ...rec, tickets: rec.tickets + BALANCE.fishContestBonus };
                }
            }
            return { rec, result: { rec, awarded: ticketResult.awarded, contestClaimed } };
        }, now);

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
        if (landed.contestClaimed) {
            this.pushMessage(
                this.t('story.fishing.msg.contest', {
                    species: entry.species,
                    n: String(BALANCE.fishContestBonus),
                }),
            );
        }

        await this.announceRodUnlocks();
    }

    private async resolveJunk(caught: Extract<FishingCatch, { kind: 'junk' }>): Promise<void> {
        const { junk, berryItemId } = caught;
        switch (junk.kind) {
            case 'money': {
                await this.save.earnMoney(junk.money ?? 0);
                this.pushMessage(
                    this.t(junk.nameKey, { n: String(junk.money ?? 0) }),
                );
                break;
            }
            case 'berry': {
                const itemId = berryItemId ?? 'oran_berry';
                // A full bag offers the make-room panel before the catch is
                // written off (owner, 2026-09-12) — the refusal line below
                // is still there for a player who declines it.
                let added = await this.save.addToBag(itemId, 1, { enforceCap: true });
                if (!added && (await this.grants.offerRoomFor(itemId, 1, 'fishing'))) {
                    added = await this.save.addToBag(itemId, 1, { enforceCap: true });
                }
                const name = getItemDef(itemId)?.name ?? itemId;
                this.pushMessage(
                    added
                        ? this.t(junk.nameKey, { item: name })
                        : this.t('story.fishing.junk.berryFull', { item: name }),
                );
                break;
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
                if (kept) {
                    // The receipt is written first and the piece handed over
                    // second, on purpose: the grant ledger is durable and
                    // keyed on the prize, so a tab that dies in the gap has
                    // the piece re-offered by the next pond visit
                    // (`reconcileFurniture`) rather than losing it.
                    const placed = await this.grantFurniture(junk.id, junk.furnitureId);
                    const item = this.furnitureName(junk.furnitureId);
                    // No make-room panel mid-cast (the overlay owns the
                    // screen), so a full bag AND a full storeroom means the
                    // piece is owed rather than held — and the log says so
                    // instead of claiming a bag it did not reach.
                    this.pushMessage(
                        placed === 'bag' || placed === 'storage' || placed === 'already-granted'
                            ? this.t(junk.nameKey, { item })
                            : this.t('story.fishing.junk.furnitureOwed', { item }),
                    );
                } else {
                    // A duplicate piece: Whiscash trades it for pearl money.
                    await this.save.earnMoney(BALANCE.fishPearlMoney);
                    this.pushMessage(
                        this.t('story.fishing.junk.furnitureDup', {
                            n: String(BALANCE.fishPearlMoney),
                        }),
                    );
                }
                break;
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
                break;
            }
        }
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
     * Called when the pond dialog opens, which is both where the receipts are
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

    /** A piece's keyed display name, for the log line and the catch card. */
    private furnitureName(furnitureId: string | undefined): string {
        const def = furnitureId ? getFurnitureDef(furnitureId) : undefined;
        return def ? this.t(def.nameKey) : (furnitureId ?? '');
    }

    // ─── Helpers ───

    /** Draws consumed per bite roll — exposed for the determinism spec. */
    static readonly drawsPerRoll = DRAWS_PER_ROLL;

    private pushMessage(text: string): void {
        this._messages.set([...this._messages(), text].slice(-8));
    }

    private t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
