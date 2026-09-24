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
    fishingMachineConfig,
} from '../../../shared/lib/fishing/fishing-machine';
import {
    type Fish3dTier,
    FishingMachine3d,
    type FishingPhase3d,
    type FishingSnapshot3d,
    type RodPull3d,
    type SwimDir3d,
    fishingMachine3dConfig,
    resolveTimingWindowScale,
} from '../../../shared/lib/fishing/fishing-machine-3d';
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
    fishingCatchGrantId,
    fishingPrizeGrantId,
    furnitureOwed,
    isFishingGrantId,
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

/**
 * Which reel a cast plays (doc 44 §1.1): the 2D pond vignette's hold-and-let-go
 * reel, or the Lakeside 3D view's wrangle + timing bar. The bite, the roll and
 * the landing are the same either way — only the machine differs.
 */
export type FishingReel = '2d' | '3d';

/**
 * Session phase: machine phases plus idle and cancellable preparation. The 2D
 * reel's middle phase is `reel`; the 3D reel's are `wrangle` then `timing`.
 */
export type FishingUiPhase = 'idle' | 'starting' | FishingPhase | FishingPhase3d;

/**
 * The settings hint (owner, 2026-09-24): rarer fish stay genuinely harder on
 * the Lakeside reel for a slower player BECAUSE Patient fishing and Simple
 * reel give the same odds without the fight — so after this many rare-or-
 * better fish lost on the 3D reel in one session, the lake says so.
 */
const SETTINGS_HINT_AFTER_LOSSES = 2;
const HINT_TIERS: readonly Fish3dTier[] = ['rare', 'veryRare', 'legendary'];
/** Profile settings key: the hint was dismissed, and never comes back. */
const SETTINGS_HINT_DISMISSED = 'fish3dSettingsHintDismissed';

/** Explicit, so every key is greppable (validate:story-keys). */
const SWIM_KEYS: Readonly<Record<SwimDir3d, string>> = {
    left: 'story.fishing.msg.lake.swim.left',
    right: 'story.fishing.msg.lake.swim.right',
    away: 'story.fishing.msg.lake.swim.away',
};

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

/** An item Whiscash is holding (owed, no room yet) — the pond dialog's notice. */
export interface FishingHeldItem {
    itemId: string;
    qty: number;
    /** Already-translated display name. */
    name: string;
}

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
    /**
     * Item catches only, and only once the save write it names has been
     * AWAITED: absent while the landing is still settling, so the card never
     * says "in your bag" ahead of the bag.
     */
    landedIn?: CatchDestination;
}

const TICK_MS = 33;

/** The 3D reel's row for a roll: the bite's tier, or junk (doc 44 §2.3). */
export function catchTier(caught: FishingCatch): Fish3dTier {
    return caught.kind === 'pokemon' ? caught.tier : 'junk';
}

/** A fresh per-landing token for a berry's grant id (`fishingCatchGrantId`). */
function newLandingToken(): string {
    const uuid = globalThis.crypto?.randomUUID;
    if (typeof uuid === 'function') return globalThis.crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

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
    /** The Lakeside reel's machine, when the cast is a 3D one (never both). */
    private machine3d: FishingMachine3d | null = null;
    /** The last 3D snapshot narrated, so a swim turn or a stop is said once. */
    private told3d: FishingSnapshot3d | null = null;
    private timer: ReturnType<typeof setInterval> | null = null;
    private pendingCatch: FishingCatch | null = null;
    private lastPhase: FishingPhase | FishingPhase3d | null = null;
    /**
     * The landing still being written to the save, if any. Landings queue
     * behind each other rather than the second being dropped (it used to be
     * a `resolving` flag that returned early — a catch lost to timing), and
     * the next cast and `leave()` both wait on it.
     */
    private resolution: Promise<void> | null = null;
    /**
     * An item caught this visit had no room and is owed. `leave()` offers the
     * make-room panel for it once the overlay has handed the screen back —
     * never mid-cast, where the overlay owns the screen and the panel would
     * open under a player still holding the reel button.
     */
    private heldThisVisit = false;
    /**
     * Catches a probe queued for the next bites (`__pmdTestApi.pinFishingCatch`,
     * debug/e2e builds only). Each replaces ONE roll outright — no seeded
     * draw is taken for it — so nothing a player can reach ever fills this.
     */
    private readonly pinnedCatches: FishingCatch[] = [];

    private readonly _phase = signal<FishingUiPhase>('idle');
    private readonly _reel = signal<FishingReel>('2d');
    private readonly _snapshot = signal<FishingSnapshot | null>(null);
    private readonly _snapshot3d = signal<FishingSnapshot3d | null>(null);
    private readonly _messages = signal<readonly string[]>([]);
    private readonly _rod = signal<FishingRodId | null>(null);
    private readonly _patient = signal(false);
    private readonly _simpleReel = signal(false);
    private readonly _timingWindowScale = signal<number>(BALANCE.fish3dTimingWindowScales[0]);
    private readonly _lastCatch = signal<FishingCatchView | null>(null);
    /** Rare-or-better fish lost on the 3D reel since the app loaded (not saved). */
    private readonly _rareLost3d = signal(0);
    private readonly _settingsHintDismissed = signal(false);

    /** The minigame is on screen (hub scene locks player input on this). */
    readonly active = computed(() => this._phase() !== 'idle');
    /** Which reel the session plays; '2d' whenever no 3D cast is out. */
    readonly reel = this._reel.asReadonly();
    /**
     * The 2D pond vignette owns the screen: a session is on and it is not the
     * Lakeside view's. The overlay renders (and takes the pad) on this alone,
     * so a 3D cast inside the pond dialog never draws a second pond under it.
     */
    readonly pondActive = computed(() => this.active() && this._reel() === '2d');
    readonly phase = this._phase.asReadonly();
    /** The 2D reel's gauges; null during a 3D cast. */
    readonly snapshot = this._snapshot.asReadonly();
    /** The 3D reel's wrangle and timing bar; null during a 2D cast. */
    readonly snapshot3d = this._snapshot3d.asReadonly();
    /** Session log — the overlay renders this as its live region. */
    readonly messages = this._messages.asReadonly();
    readonly rod = this._rod.asReadonly();
    readonly patientFishing = this._patient.asReadonly();
    readonly simpleReel = this._simpleReel.asReadonly();
    /** Lakeside 3D timing-bar zone scale, ×1 / ×1.5 / ×2 (doc 44 §2.4). */
    readonly timingWindowScale = this._timingWindowScale.asReadonly();
    /** What the last landing put on the hook — the overlay's catch card. */
    readonly lastCatch = this._lastCatch.asReadonly();
    /**
     * The Lakeside view's one-line hint that Patient fishing and Simple reel
     * give the same odds without the timing fight: shown after
     * `SETTINGS_HINT_AFTER_LOSSES` rare-or-better fish lost on the 3D reel
     * this session, and never once it has been dismissed or either setting
     * is on.
     */
    readonly settingsHint = computed(
        () =>
            this._rareLost3d() >= SETTINGS_HINT_AFTER_LOSSES &&
            !this._settingsHintDismissed() &&
            !this._patient() &&
            !this._simpleReel(),
    );

    constructor() {
        this.destroyRef.onDestroy(() => this.stopTimer());
    }

    // ─── Settings (profile.settings — synced, no schema change needed) ───

    /**
     * Load the reel settings. Patient fishing defaults ON, and the 3D timing
     * window to ×1.5, for coarse pointers (doc 27 §4.2, doc 44 §2.4).
     */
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
        this._settingsHintDismissed.set(settings[SETTINGS_HINT_DISMISSED] === true);
        this._timingWindowScale.set(
            resolveTimingWindowScale(settings['fish3dTimingWindowScale'], coarse),
        );
    }

    async setPatientFishing(on: boolean): Promise<void> {
        this._patient.set(on);
        await this.persistSetting('patientFishing', on);
    }

    /** The player closed the settings hint: it is not shown again, on any device. */
    async dismissSettingsHint(): Promise<void> {
        this._settingsHintDismissed.set(true);
        await this.persistSetting(SETTINGS_HINT_DISMISSED, true);
    }

    async setSimpleReel(on: boolean): Promise<void> {
        this._simpleReel.set(on);
        await this.persistSetting('simpleReel', on);
    }

    /** One of BALANCE.fish3dTimingWindowScales; anything else is ignored. */
    async setTimingWindowScale(scale: number): Promise<void> {
        const scales: readonly number[] = BALANCE.fish3dTimingWindowScales;
        if (!scales.includes(scale)) return;
        this._timingWindowScale.set(scale);
        await this.persistSetting('fish3dTimingWindowScale', scale);
    }

    private async persistSetting(key: string, value: boolean | number): Promise<void> {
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

    /**
     * Cast the line. Resolves the rod from live progress; no-op if none.
     * `reel` picks the machine (the pond vignette's, or the Lakeside view's);
     * everything else — the rod, the bite roll, the landing — is shared.
     */
    async start(reel: FishingReel = '2d'): Promise<void> {
        if (this.active()) return;
        const castId = ++this.castId;
        // Set before the phase leaves idle, so the 2D overlay never draws a
        // frame of a cast that belongs to the lake.
        this._reel.set(reel);
        this._phase.set('starting');
        this._messages.set([]);
        try {
            await this.prepareCast(castId, reel);
        } catch (error) {
            if (castId === this.castId) this.end();
            console.error('[Fishing] cast failed', error);
        }
    }

    private async prepareCast(castId: number, reel: FishingReel): Promise<void> {
        // A "Cast again" pressed while the last landing is still writing:
        // let it finish first, so its log lines land in ITS log and not in
        // the fresh one this cast is about to start.
        await this.settled();
        if (castId !== this.castId) return;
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
        this.told3d = null;
        // The one place the two reels differ: which machine plays the cast.
        if (reel === '3d') {
            this.machine3d = new FishingMachine3d(
                fishingMachine3dConfig({
                    patient: this._patient(),
                    simpleReel: this._simpleReel(),
                    timingWindowScale: this._timingWindowScale(),
                }),
                performance.now(),
            );
            this._snapshot3d.set(this.machine3d.snapshot());
        } else {
            this.machine = new FishingMachine(
                fishingMachineConfig({ patient: this._patient(), simpleReel: this._simpleReel() }),
                performance.now(),
            );
            this._snapshot.set(this.machine.snapshot());
        }
        this._phase.set('wait');
        this.session.updateLocalStatus({ fs: 1 });
        this.timer = setInterval(() => this.step(), TICK_MS);
    }

    /** Confirm: the strike; on the 2D reel, the reel-hold; on the 3D one, a timing stop. */
    press(): void {
        if (this.machine3d) {
            const now = performance.now();
            // As below: publish the bite (and hand its tier over) first.
            this.onPhase(this.machine3d.tick(now));
            this.onPhase(this.machine3d.press(now));
            this.publish3d();
            return;
        }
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

    /**
     * The 3D rod's direction from now on (null = slack) — the wrangle's input
     * (doc 44 §2.2). A no-op on the 2D reel and outside the wrangle.
     */
    setPull(pull: RodPull3d | null): void {
        if (!this.machine3d) return;
        if (this.machine3d.snapshot().pull === pull) return;
        this.onPhase(this.machine3d.setPull(pull, performance.now()));
        this.publish3d();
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
     * The player walks away from the pond (Leave, Ⓑ, the leave key). Ends the
     * session, then — once the landing has settled and the overlay is gone —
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
            console.error('[Fishing] offering room for a held catch failed', error);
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
        this.machine = null;
        this.machine3d = null;
        this.told3d = null;
        this.pendingCatch = null;
        this.lastPhase = null;
        this._lastCatch.set(null);
        this._phase.set('idle');
        this._reel.set('2d');
        this._snapshot.set(null);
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
            return;
        }
        if (!this.machine) return;
        this.onPhase(this.machine.tick(performance.now()));
        this._snapshot.set(this.machine.snapshot());
    }

    /**
     * Publish the 3D snapshot, and narrate what changed inside a phase (doc
     * 44 §3.4): the fish turning — once per swim segment at most, so a fast
     * fish cannot flood a screen reader — and each timing stop's result with
     * the count still to go. Phase EDGES are `onPhase`'s, as on the 2D reel.
     */
    private publish3d(): void {
        const machine = this.machine3d;
        if (!machine) return;
        const now = machine.snapshot();
        const was = this.told3d;
        this.told3d = now;
        this._snapshot3d.set(now);
        if (now.phase === 'wrangle' && now.swim && now.swim !== was?.swim) {
            this.pushMessage(this.t(SWIM_KEYS[now.swim]));
        }
        const stopsBefore = was && was.phase === 'timing' ? was.stopsTotal - was.stopsLeft + was.misses : 0;
        const stopsNow = now.stopsTotal - now.stopsLeft + now.misses;
        // A stop that ended the cast is said by the landing or the escape.
        if (now.phase === 'timing' && was?.phase === 'timing' && stopsNow > stopsBefore) {
            this.pushMessage(this.t(now.lastStop === 'hit' ? 'story.fishing.msg.lake.hit' : 'story.fishing.msg.lake.miss'));
            this.pushStopLine(now);
        }
    }

    /** "Timing: stop 2 of 3." — which stop the next press is. */
    private pushStopLine(snap: FishingSnapshot3d): void {
        this.pushMessage(
            this.t('story.fishing.msg.lake.stop', {
                n: String(snap.stopsTotal - snap.stopsLeft + 1),
                total: String(snap.stopsTotal),
            }),
        );
    }

    private onPhase(phase: FishingPhase | FishingPhase3d): void {
        if ((!this.machine && !this.machine3d) || phase === this.lastPhase) {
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
            case 'wrangle':
                // The first swim direction follows from publish3d.
                this.pushMessage(this.t('story.fishing.msg.lake.hooked'));
                this.session.updateLocalStatus({ fs: 1 });
                break;
            case 'timing': {
                const snap = this.machine3d?.snapshot();
                this.pushMessage(this.t('story.fishing.msg.lake.timing'));
                if (snap) this.pushStopLine(snap);
                break;
            }
            case 'missed':
                this.stopTimer();
                this.countRareLoss();
                this.pendingCatch = null;
                this.pushMessage(this.t('story.fishing.msg.missed'));
                this.session.updateLocalStatus({ fs: 1 });
                break;
            case 'escaped':
                this.stopTimer();
                this.countRareLoss();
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

    /**
     * A fish that got away on the 3D reel — a missed strike or a lost fight
     * — counts towards the settings hint when it was rare or better. What
     * bit is known from the bite, so a missed strike counts as well.
     */
    private countRareLoss(): void {
        if (!this.machine3d || !this.pendingCatch) return;
        if (HINT_TIERS.includes(catchTier(this.pendingCatch))) this._rareLost3d.update(n => n + 1);
    }

    private async rollAtBite(): Promise<void> {
        const rod = this._rod();
        if (!rod) return;
        const dayKey = utcDayKey(new Date());
        const contest = contestSpeciesForDayKey(dayKey, {
            common: FISHING_POOLS.common,
            uncommon: FISHING_POOLS.uncommon,
        });
        this.pendingCatch =
            this.pinnedCatches.shift() ??
            rollBite({
                rod,
                pools: FISHING_POOLS,
                isKeeperFreed: id => this.progress.isCleared(id),
                contestSpecies: contest?.species ?? null,
            });
        // The 3D reel's pace and stamina come from what was rolled — never
        // the other way round (doc 44 §2.1). Synchronous with the bite edge,
        // so the strike that follows it plays the right fish.
        this.machine3d?.setTier(catchTier(this.pendingCatch));
    }

    /** Test seam: the next bite lands exactly this (see `pinnedCatches`). */
    pinNextCatch(caught: FishingCatch): void {
        this.pinnedCatches.push(caught);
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
                const landedIn =
                    caught.kind === 'junk'
                        ? await this.resolveJunk(caught)
                        : (await this.resolvePokemon(caught), null);
                // Where it went goes on the card only now, after the write,
                // and only if the card is still this catch's.
                if (landedIn && this._lastCatch() === view) {
                    this._lastCatch.set({ ...view, landedIn });
                }
            } catch (error) {
                console.error('[Fishing] landing resolution failed', error);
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

    /**
     * Junk → save effects. Resolves to where an ITEM went (null for money
     * and lines, which have no place to be looked for).
     *
     * Every item goes through the grant ledger, which is the only path that
     * cannot lose one: bag if it fits, Kangaskhan Storage if the bag does
     * not, and otherwise OWED — a durable row that survives a reload, shows
     * on the pond dialog as held by Whiscash, and is delivered by the next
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
                const grantId = fishingCatchGrantId(newLandingToken());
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
        // that sends the player to the pond dialog rather than a bag that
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
