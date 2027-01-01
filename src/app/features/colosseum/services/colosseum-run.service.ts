import { computed, inject, Injectable, signal } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { PmdProfile, PmdRosterEntry } from '../../../core/services/database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDefaultMoveset } from '../../dungeon/lib/turn-system/entity-stats-factory';
import { GUILD_NIGHT_REPORT } from '../../multiplayer/services/guild-night-report';
import { rosterPickerOrder } from '../../../shared/lib/team/roster-picker-order';
import {
    bankFileName,
    bankMatchesSim,
    drawBankRow,
    parseColosseumBank,
    type ColosseumBank,
    type ColosseumBankRow,
} from '../lib/colosseum-bank';
import { colosseumSimVersion } from '../lib/colosseum-fingerprint';
import { armyLevelFor, armyMatchup, armyMoves, type ArmyOffer, type OwnCopy } from '../lib/colosseum-army';
import { armyGateOpen, finalBetStake } from '../lib/colosseum-army-run';
import {
    COLOSSEUM_ARMY_RUN_KEY,
    COLOSSEUM_DAY_KEY,
    COLOSSEUM_DISCARDED_RUN_KEYS,
    armyCard,
    armyHopInOffer,
    armyHopInsLeft,
    armyOwnPick,
    armyPhase,
    armyRecruitOffer,
    armySpoilsOffer,
    armySpoilsPouch,
    armyStallOffer,
    armyStallStacks,
    armyStarterOffer,
    armyUsePossible,
    buyArmyStallPiece,
    buyArmyStallStack,
    callOffArmyRun,
    cashOutArmyRun,
    chooseArmyOwn,
    chooseArmyStarter,
    closeArmyStall,
    grantArmyItems,
    markArmyTurnSeen,
    openArmyHopIn,
    readArmyReceipt,
    readColosseumDay,
    recordArmyHopOrder,
    recruitArmy,
    sealArmyBout,
    settleArmyBout,
    stageLastRecruit,
    startArmyRunReceipt,
    startDailyRunReceipt,
    takeArmySpoils,
    takeArmySpoilsPouch,
    useArmyConsumable,
    writeArmyReceipt,
    type ArmyExpect,
    type ArmyPhase,
    type ArmyReceipt,
    type ArmyRecruitChoice,
    type ArmyRefusal,
    type ArmySeal,
    type ArmyStep,
    type ArmyStepResult,
    type ColosseumDay,
} from '../lib/colosseum-army-receipt';
import {
    COLOSSEUM_DAILY_KEY,
    EMPTY_DAILY_RECORD,
    dailyCardCode,
    dailyStatus,
    isDailyResult,
    readDailyRecord,
    writeDailyRecord,
    type DailyDayResult,
    type DailyRecord,
    type DailyResult,
    type DailyStatus,
} from '../lib/colosseum-daily';
import type { ArmyOpponent } from '../lib/colosseum-opponents';
import { ownRefusal, ownSeatLeft, type OwnRefusal } from '../lib/colosseum-own';
import type { ConsumableStack } from '../lib/colosseum-consumables';
import { COLOSSEUM_RULES, rulesOf, type ColosseumRules } from '../lib/colosseum-rules';
import { ColosseumSim, type ColosseumBody } from '../lib/colosseum-sim';
import { annotateTurn, type ShownEvent } from './colosseum-shown';
import { orderAction, orderFighter, type ColosseumHop, type HopOrder } from '../lib/colosseum-hop-in';
import type { GridPosition } from '../../../shared/types/grid';
import type {
    ColosseumFighterSpec,
    ColosseumKits,
    ColosseumMatchup,
    ColosseumResult,
    ColosseumSide,
    ConsumableUse,
    KitPiece,
} from '../lib/colosseum-types';
import { ColosseumDailyBoardService } from './colosseum-daily-board.service';
import { ColosseumRenownService, type RenownSettle } from './colosseum-renown.service';

/**
 * Marowak's army run, solo (doc 64 v2). The one door to the Colosseum's
 * Poké: every step is ONE `SaveService.mutateProfile` over the pure v2
 * receipt (`colosseum-army-receipt.ts`), so the entry fee, the payout,
 * `paid`, the day's counter, the Daily Card's record and the Renown a won
 * bout earned (`ColosseumRenownService`) commit together, followed by
 * `SyncService.markDirty()`.
 *
 * The bank is fetched once a session, by this build's sim fingerprint: a
 * bank file for another fingerprint is not this build's, and the arena stays
 * closed rather than deal a card measured on other combat code (§9.3). A run
 * whose card the bank in hand cannot replay (a deploy shipped a new one) is
 * called off on entry and its purse paid (§1.5 R12).
 *
 * The bout itself is simulated HERE, from the sealed seed, both for the
 * presenter's event log and for the settle: the scene plays the log, and
 * whatever it does, the settle is this service's own re-run of the seed.
 * The army is always Red, the west side (§0).
 */

/** The bout as the presenter needs it: who stands where, then what happens. */
export interface ColosseumBoutPlan {
    matchup: ColosseumMatchup;
    seed: number;
    kits: ColosseumKits;
    /** Fighters at the gates before turn 1 (positions, HP, species). */
    opening: readonly ColosseumBody[];
    sides: ReadonlyMap<string, ColosseumSide>;
    /** One entry per turn: that turn's events. */
    turns: readonly ShownEvent[][];
    result: ColosseumResult;
    /** The player's side (the army, Red), when this is a run's bout (not a preview). */
    backed?: ColosseumSide;
}

export type ColosseumBookState = 'loading' | 'open' | 'closed';

/** The recruit screen's offers: three species, and after a win the foes just beaten. */
export interface ColosseumRecruitOffer {
    offers: ArmyOffer[];
    defeated: ArmyOffer[];
}

/** One of the player's own Pokémon at this pick: null when it can come, else why not. */
export interface ColosseumOwnChoice {
    entry: PmdRosterEntry;
    refusal: OwnRefusal | null;
}

/**
 * A roster entry with the moves it would fight with. One that has not been
 * on a floor yet is saved with none, and gets its species' default moves at
 * its own level, as the dungeon gives it (`getDefaultMoveset`). The roster
 * is not written.
 */
async function withKnownMoves(entry: PmdRosterEntry): Promise<PmdRosterEntry> {
    return entry.moves.length > 0 ? entry : { ...entry, moves: await getDefaultMoveset(entry.species, entry.level) };
}

/** Sealed seeds: a whole 32-bit draw from the platform CSPRNG. */
function sealedSeed(): number {
    return globalThis.crypto.getRandomValues(new Int32Array(1))[0]!;
}

/**
 * Simulate a bout and keep its log: synchronous, ~0.1 s at 30v30. With a
 * hop-in, each saved order moves its fighter on its turn (a turn
 * with no saved order is the AI's), and each saved seed or orb lands at the
 * start of its turn (doc 64 §4.3), so the presenter's replay, a reload and
 * the settle all play the same bout. `formation` stands the backed side
 * where the player placed it (doc 64 §2.1). `rules` are the ones a sealed
 * bout was sealed under (`rulesOf`); a bout nobody sealed takes today's.
 */
export function planBout(
    matchup: ColosseumMatchup,
    seed: number,
    kits: ColosseumKits,
    backed?: ColosseumSide,
    hop?: ColosseumHop,
    formation?: readonly GridPosition[],
    uses?: readonly ConsumableUse[],
    rules?: ColosseumRules,
): ColosseumBoutPlan {
    const live = openBout(matchup, seed, kits, () => hop, backed && formation ? { [backed]: formation } : undefined, () => uses, rules);
    const turns: ShownEvent[][] = [];
    while (!live.sim.result) turns.push(live.step());
    // The kitted matchup: an evolution, a tutor or a reinforcement changes
    // who fights, and the presenter draws who fights.
    return { matchup: live.sim.matchup, seed, kits, opening: live.opening, sides: live.sides, turns, result: live.sim.result!, backed };
}

/**
 * A bout stepped one turn at a time (hop-in): the presenter asks for each
 * turn as it plays, and a pilot turn with no saved order waits for one.
 */
export interface LiveBout {
    sim: ColosseumSim;
    opening: readonly ColosseumBody[];
    sides: ReadonlyMap<string, ColosseumSide>;
    /** The turn the next `step()` plays. */
    nextTurn(): number;
    /** Step one turn, giving the pilot its saved order for it (if any). */
    step(): ShownEvent[];
}

/**
 * `hop` and `uses` are read at every step, so an order or a use saved while
 * the bout plays reaches the turn it was saved for. The uses are the army's
 * (Red's), in turn order; each goes to the sim just before the step that
 * resolves it (the bell's, turn 0, with turn 1).
 */
export function openBout(
    matchup: ColosseumMatchup,
    seed: number,
    kits: ColosseumKits,
    hop: () => ColosseumHop | undefined,
    formation?: Partial<Record<ColosseumSide, readonly GridPosition[]>>,
    uses?: () => readonly ConsumableUse[] | undefined,
    rules: ColosseumRules = COLOSSEUM_RULES,
): LiveBout {
    const sim = new ColosseumSim(matchup, { seed, kits, rules, record: true, ...(formation ? { formation } : {}) });
    const opening = sim.entities.map(e => ({ ...e, position: { ...e.position }, stats: { ...e.stats } }));
    const sides = new Map(opening.map(e => [e.id, sim.sideOf(e.id)!] as const));
    let fed = 0;
    return {
        sim,
        opening,
        sides,
        nextTurn: () => sim.turns + 1,
        step: () => {
            const turn = sim.turns + 1;
            const saved = uses?.() ?? [];
            for (; fed < saved.length && saved[fed]!.turn <= turn; fed++) {
                const u = saved[fed]!;
                sim.useConsumable(u.turn, u.item, u.target, 'red');
            }
            const h = hop();
            if (h && turn >= h.at) {
                const order = h.orders.find(o => o.turn === turn);
                const id = orderFighter(h, order);
                const action = orderAction(order);
                if (id && action) sim.order(id, action);
            }
            const before = new Map(sim.entities.map(e => [e.id, Math.max(0, e.stats.hp)] as const));
            const events = sim.step();
            return annotateTurn(events, before, sim.entities, sim.reactions, sim.strikeTypes);
        },
    };
}

/** Did this step end a run that was still open, won, lost or cashed out? One Marowak calls off was not played to an end. */
function endsRun(before: ArmyReceipt | null, { run }: ArmyReceipt): boolean {
    return before !== null && !before.run.over && run.over && run.endReason !== 'calledOff';
}

/** The army's side: Red, always west (doc 64 v2 §0). */
const ARMY: ColosseumSide = 'red';

@Injectable({ providedIn: 'root' })
export class ColosseumRunService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly clock = inject(ServerClock);
    private readonly renown = inject(ColosseumRenownService);
    private readonly guildNight = inject(GUILD_NIGHT_REPORT);

    private readonly _receipt = signal<ArmyReceipt | null>(null);
    private readonly _money = signal(0);
    private readonly _day = signal<ColosseumDay>({ dayKey: '', net: 0 });
    private readonly _daily = signal<DailyRecord>(EMPTY_DAILY_RECORD);
    private readonly _book = signal<ColosseumBookState>('loading');
    private readonly _refusal = signal<ArmyRefusal | 'corrupt' | null>(null);
    private readonly _bank = signal<ColosseumBank | null>(null);
    private bankLoad: Promise<void> | null = null;
    /** The plan of the open bout, by its seed and saved orders (a reload recomputes it). */
    private planCache: { key: string; plan: ColosseumBoutPlan } | null = null;

    readonly receipt = this._receipt.asReadonly();
    readonly money = this._money.asReadonly();
    readonly day = this._day.asReadonly();
    readonly book = this._book.asReadonly();
    readonly refusal = this._refusal.asReadonly();
    /** The run's step, or 'over' once a run has paid out; null with no run ever. */
    readonly phase = computed<ArmyPhase | null>(() => {
        const r = this._receipt();
        return r && !r.paid ? armyPhase(r) : r ? 'over' : null;
    });
    /**
     * Today's net winnings are under the daily cap: a new run may start. The
     * counter was read at the last step, so one from before the rollover is
     * another day's: the gate opens with the new day's card (doc 64 §16.3).
     */
    readonly gateOpen = computed(() => {
        const { dayKey, net } = this._day();
        return dayKey !== this.clock.gameDay() || armyGateOpen(net);
    });

    /**
     * Today's Daily Card (doc 64 §16.3): still to be taken, being played, or
     * played. It follows the game day, so it opens again at the rollover. A
     * run still open then (a normal one, or yesterday's card) refuses the
     * start all the same (`liveRun`).
     */
    readonly dailyStatus = computed<DailyStatus>(() => dailyStatus(this._daily(), this.clock.gameDay()));

    /** The latest Daily Card finished, whatever its day, until the next one is started; else null. */
    readonly dailyLatest = computed<DailyDayResult | null>(() => {
        const { day } = this._daily();
        return isDailyResult(day) ? day : null;
    });

    /** Today's Daily Card once it is played, else null. */
    readonly dailyToday = computed<DailyDayResult | null>(() => {
        const latest = this.dailyLatest();
        return latest?.dayKey === this.clock.gameDay() ? latest : null;
    });

    /** The card code the bank in hand deals the Daily Card under; empty with no bank. */
    readonly dailyCode = computed(() => {
        const bank = this._bank();
        return bank ? dailyCardCode(bank.simVersion) : '';
    });

    /** The best Daily Card finished: more bouts won, then more Poké. */
    readonly dailyBest = computed<DailyResult | null>(() => this._daily().best);

    /** The live run's card against the bank in hand (null: no run, no bank, or a card it cannot replay). */
    private readonly card = computed<ArmyOpponent[] | null>(() => {
        const r = this._receipt();
        const bank = this._bank();
        return r && !r.paid && bank ? armyCard(r, bank) : null;
    });

    /** The next bout's opponent (the scouting card beside every pick, R2). */
    readonly nextOpponent = computed<ArmyOpponent | null>(() => {
        const r = this._receipt();
        const card = this.card();
        return r && card && !r.run.over ? (card[r.run.bout] ?? null) : null;
    });

    /** The next bout as the sim will play it: the army as Red against the opponent. */
    readonly nextMatchup = computed<ColosseumMatchup | null>(() => {
        const r = this._receipt();
        const bank = this._bank();
        const opponent = this.nextOpponent();
        return r && bank && opponent && r.run.army.length > 0 ? armyMatchup(bank, r.run.army, opponent) : null;
    });

    /** The starters on offer while the run waits on its pick (§1.2 R1): the same ones after a reload. */
    readonly starterOffer = computed<ArmyOffer[]>(() => {
        const r = this._receipt();
        const bank = this._bank();
        return r && bank && this.phase() === 'starter' ? armyStarterOffer(r, bank) : [];
    });

    readonly recruitOffer = computed<ColosseumRecruitOffer>(() => {
        const r = this._receipt();
        const bank = this._bank();
        return r && bank && this.phase() === 'recruit' ? armyRecruitOffer(r, bank) : { offers: [], defeated: [] };
    });

    readonly spoilsOffer = computed<KitPiece[]>(() => {
        const r = this._receipt();
        return r && this.phase() === 'spoils' ? armySpoilsOffer(r) : [];
    });

    readonly stallOffer = computed<KitPiece[]>(() => {
        const r = this._receipt();
        return r && this.phase() === 'stall' ? armyStallOffer(r) : [];
    });

    /** The Spoils' third choice: a pouch of one seed or orb (§4.1 S1). */
    readonly spoilsPouch = computed<ConsumableStack | null>(() => {
        const r = this._receipt();
        return r && this.phase() === 'spoils' ? armySpoilsPouch(r) : null;
    });

    /** Kecleon's seeds and orbs, beside the pieces (§4.1 S2). */
    readonly stallStacks = computed<ConsumableStack[]>(() => {
        const r = this._receipt();
        return r && this.phase() === 'stall' ? armyStallStacks(r) : [];
    });

    /** The run's pouch of seeds and orbs (empty with no live run). */
    readonly pouch = computed<readonly ConsumableStack[]>(() => {
        const r = this._receipt();
        return r && !r.paid ? (r.run.items ?? []) : [];
    });

    /** The Final bet's stake when it is on offer (the Final, a purse above 0), else null. */
    readonly finalBet = computed<number | null>(() => {
        const r = this._receipt();
        return r && this.phase() === 'place' ? finalBetStake(r.run) : null;
    });

    constructor() {
        // The friends ranking answers on its own time (§16.7.7), and writes on the record this holds a copy of.
        inject(ColosseumDailyBoardService).onRecord(record => this._daily.set(record));
    }

    /** Load the bank (once) and read the receipt. Safe to call on every entry. */
    async enter(): Promise<void> {
        this.bankLoad ??= this.loadBank();
        await this.bankLoad;
        await Promise.all([this.refresh(), this.renown.enter()]);
    }

    private async loadBank(): Promise<void> {
        const simVersion = colosseumSimVersion();
        let bank: ColosseumBank | null = null;
        try {
            const response = await fetch(`colosseum/${bankFileName(simVersion)}`);
            const parsed = response.ok ? parseColosseumBank(await response.json()) : null;
            bank = parsed && bankMatchesSim(parsed, simVersion) && parsed.rows.length > 0 ? parsed : null;
        } catch {
            bank = null;
        }
        this._bank.set(bank);
        this._book.set(bank ? 'open' : 'closed');
        // A failed fetch may be a blip: the next entry tries again.
        if (!bank) this.bankLoad = null;
    }

    /**
     * Re-read the profile. A live run whose card this bank cannot replay is
     * called off and its purse paid (R12); with no bank in hand nothing is
     * decided, and the run waits for one.
     */
    async refresh(): Promise<void> {
        const dayKey = this.clock.gameDay();
        const bank = this._bank();
        try {
            const result = await this.save.mutateProfile(profile => {
                const receipt = readArmyReceipt(profile.settings);
                const day = readColosseumDay(profile.settings, dayKey);
                const daily = readDailyRecord(profile.settings);
                const calledOff = receipt && bank && !receipt.paid && !armyCard(receipt, bank) ? callOffArmyRun(receipt, bank, day, daily) : null;
                if (calledOff?.ok) return this.commit(profile, calledOff.step);
                return { patch: {}, result: { receipt, money: profile.money, day, daily, wrote: false } };
            });
            this.publish(result);
            if (result.wrote) this.sync.markDirty();
            this._refusal.set(null);
        } catch {
            this._refusal.set('corrupt');
        }
    }

    // ─── Previews ──────────────────────────────────────────────────────────

    /**
     * One of the army's fighters (or an offer's) as it would fight in bout
     * `bout`: the bout's army level and the species' frozen moves (§1.6), or
     * the copy's when it is one of the player's own (§15.3). The picker's
     * cards read it; no frozen moves when the bank is not in hand.
     */
    armyFighter(species: string, bout: number, shiny = false, own?: OwnCopy): ColosseumFighterSpec {
        const bank = this._bank();
        const moves = own ? [...own.moves] : bank ? (armyMoves(bank, species, bout) ?? []) : [];
        return { species, level: armyLevelFor(bout), moves, ...(shiny ? { shiny: true as const } : {}) };
    }

    /** Any ladder row by seed (the exhibitions and the Final showcase; no Poké). */
    previewRow(row: number, seed: number): ColosseumBankRow | null {
        const bank = this._bank();
        return bank ? drawBankRow(bank, row, seed) : null;
    }

    // ─── The open bout ─────────────────────────────────────────────────────

    /** The open bout as sealed: its matchup re-derived, null when it no longer matches the seal. */
    private sealedMatchup(r: ArmyReceipt): ColosseumMatchup | null {
        const record = r.boutRecord;
        const bank = this._bank();
        const opponent = record && bank ? (armyCard(r, bank)?.[record.bout] ?? null) : null;
        if (!record || !bank || !opponent) return null;
        const matchup = armyMatchup(bank, r.run.army, opponent);
        return matchup.id === record.matchupId ? matchup : null;
    }

    /** The open bout, simulated from its sealed seed. */
    openBoutPlan(): ColosseumBoutPlan | null {
        const r = this._receipt();
        const record = r?.boutRecord;
        if (!r || !record) return null;
        const key = `${r.id}:${record.seed}:${JSON.stringify(record.hop ?? null)}:${JSON.stringify(record.uses ?? null)}`;
        if (this.planCache?.key === key) return this.planCache.plan;
        const matchup = this.sealedMatchup(r);
        if (!matchup) return null;
        const plan = planBout(matchup, record.seed, { [ARMY]: r.run.kit }, ARMY, record.hop, record.formation, record.uses, rulesOf(record));
        this.planCache = { key, plan };
        return plan;
    }

    /**
     * The open bout, to be stepped turn by turn (hop-in): replays the saved
     * claim and orders, and leaves the next unsaved order to the player.
     * Null when the bout cannot be replayed.
     */
    openLiveBout(): LiveBout | null {
        const r = this._receipt();
        const record = r?.boutRecord;
        const matchup = r ? this.sealedMatchup(r) : null;
        if (!r || !record || !matchup) return null;
        // The orders and uses are read from the receipt at each step, so
        // one saved mid-bout reaches the turn it was saved for.
        return openBout(
            matchup,
            record.seed,
            { [ARMY]: r.run.kit },
            () => this._receipt()?.boutRecord?.hop,
            record.formation ? { [ARMY]: record.formation } : undefined,
            () => this._receipt()?.boutRecord?.uses,
            rulesOf(record),
        );
    }

    /**
     * The turn the hop-in bell rings before on the open bout, or null. Once
     * answered, the saved turn (a reload replays the bout live from it).
     */
    hopInBellTurn(): number | null {
        const r = this._receipt();
        const record = r?.boutRecord;
        if (!r || !record) return null;
        if (record.hop) return record.hop.at;
        if (this.testBell !== null && armyHopInsLeft(r) > 0) return this.testBell;
        return armyHopInOffer(r);
    }

    /**
     * Tests only (`__pmdTestApi.colosseumHopBell`): open control before
     * this turn of every bout from now on, not before turn 1. Null puts the
     * seed (and `BALANCE`) back in charge. The claim and the orders are saved exactly as in
     * play, so a reload and the settle still replay them.
     */
    useTestHopBell(turn: number | null): void {
        this.testBell = turn;
    }

    private testBell: number | null = null;

    /** The bell rang: open control on the open bout (spends nothing yet). */
    async openHopIn(seed: number): Promise<boolean> {
        const bell = this.testBell ?? undefined;
        return this.step((profile, day) => openArmyHopIn(this.mustRead(profile), seed, day, bell));
    }

    /** Save an order (a fighter's action, or a release) for one turn, before that turn plays. */
    async saveHopOrder(seed: number, order: HopOrder): Promise<boolean> {
        return this.step((profile, day) => recordArmyHopOrder(this.mustRead(profile), seed, order, day));
    }

    /**
     * The turn about to be shown has no input saved for it: saved as watched
     * first (the bout's watermark, and the hop's once its bell has rung).
     */
    async markTurnSeen(seed: number, turn: number): Promise<boolean> {
        return this.step((profile, day) => markArmyTurnSeen(this.mustRead(profile), seed, turn, day));
    }

    /** Use a seed or an orb on the open bout: saved, and taken from the pouch, before its turn plays. */
    async useItem(seed: number, use: ConsumableUse): Promise<boolean> {
        const bank = this._bank();
        if (!bank) return this.refuse('card');
        return this.step((profile, day) => useArmyConsumable(this.mustRead(profile), seed, use, bank, day));
    }

    /** The open bout can still take a use: a token in the pouch, and the cap not reached. */
    usePossible(): boolean {
        const r = this._receipt();
        return !!r && armyUsePossible(r);
    }

    /**
     * Tests only (`__pmdTestApi.colosseumGrantItems`): put stacks of seeds
     * and orbs in the run's pouch between bouts, as the Spoils would.
     */
    async grantTestItems(stacks: readonly ConsumableStack[]): Promise<boolean> {
        return this.step((profile, day) => grantArmyItems(this.mustRead(profile), stacks, day));
    }

    /**
     * Tests only (`__pmdTestApi.colosseumStageLastRecruit`): win up to the
     * Final (or 0-based `bout`) unplayed, and wait on the recruit before it.
     */
    async stageTestLastRecruit(bout?: number): Promise<boolean> {
        const bank = this._bank();
        if (!bank) return this.refuse('card');
        return this.step((profile, day) => stageLastRecruit(this.mustRead(profile), bank, day, bout));
    }

    /** Hop-ins this run has left. */
    hopInsLeft(): number {
        const r = this._receipt();
        return r ? armyHopInsLeft(r) : 0;
    }

    // ─── Steps ─────────────────────────────────────────────────────────────

    /**
     * Start a run: the entry fee leaves carried Poké in the same save as the
     * receipt. Its seed deals the card, the starter offers and every later
     * offer; the run then waits on the starter pick.
     */
    async start(): Promise<boolean> {
        const bank = this._bank();
        if (!bank) return this.refuse('card');
        const runSeed = sealedSeed();
        return this.step((profile, day) => startArmyRunReceipt(readArmyReceipt(profile.settings), day, runSeed, bank, profile.money));
    }

    /**
     * Take today's Daily Card: a run on the day's seed, once a game day, for
     * the same fee. The attempt is spent in the same save.
     */
    async startDaily(): Promise<boolean> {
        const bank = this._bank();
        if (!bank) return this.refuse('card');
        return this.step((profile, day) =>
            startDailyRunReceipt(readArmyReceipt(profile.settings), day, readDailyRecord(profile.settings), bank, profile.money),
        );
    }

    /** Take starter offer `index`: the army's first Pokémon. */
    async chooseStarter(index: number): Promise<boolean> {
        return this.bankStep((r, expect, day, bank) => chooseArmyStarter(r, expect, index, bank, day));
    }

    /** Take the bout's new Pokémon: an offer, or a foe just beaten. */
    async recruit(choice: ArmyRecruitChoice): Promise<boolean> {
        return this.bankStep((r, expect, day, bank) => recruitArmy(r, expect, choice, bank, day));
    }

    /** May the player's own Pokémon take a pick (doc 64 §15)? The launch switch, or a test's. */
    ownOpen(): boolean {
        return this.testOwn() ?? BALANCE.colosseum.ownPokemonOpen;
    }

    /** Tests only: open or close it for this session. Null puts `BALANCE` back in charge. */
    useTestOwn(open: boolean | null): void {
        this.testOwn.set(open);
    }

    private readonly testOwn = signal<boolean | null>(null);

    /**
     * Does the pick the run waits on have a seat for one of the player's own:
     * the feature open, no Daily Card, and this run's one not taken yet? The
     * picker shows Bring your own by it. It reads no roster.
     */
    readonly ownSeat = computed(() => {
        const r = this._receipt();
        const bank = this._bank();
        if (!this.ownOpen() || !r || !bank) return false;
        const pick = armyOwnPick(r, bank);
        return pick !== null && ownSeatLeft(pick.army);
    });

    /**
     * The whole roster in the picker's order, each with why it cannot take
     * the pick the run waits on. Read when called, never on entry. Empty
     * while closed and when no pick is open to one (`armyOwnPick`).
     */
    async ownChoices(): Promise<ColosseumOwnChoice[]> {
        if (!this.ownOpen()) return [];
        const roster = await Promise.all((await this.save.getRoster()).map(withKnownMoves));
        const r = this._receipt();
        const bank = this._bank();
        const pick = r && bank ? armyOwnPick(r, bank) : null;
        return pick ? rosterPickerOrder(roster).map(entry => ({ entry, refusal: ownRefusal(entry, pick) })) : [];
    }

    /**
     * One of the player's own takes the pick: a copy joins, from the entry
     * as the roster holds it now, and the roster is not written. The pick is
     * the one on screen when this was called.
     */
    async chooseOwn(rosterId: string): Promise<boolean> {
        const r = this._receipt();
        const bank = this._bank();
        if (!r) return this.refuse('phase');
        if (!bank) return this.refuse('card');
        if (!this.ownOpen()) return this.refuse('pick');
        const expect: ArmyExpect = { id: r.id, rev: r.rev };
        let entry: PmdRosterEntry | undefined;
        try {
            entry = (await this.save.getRoster()).find(e => e.id === rosterId);
            if (entry) entry = await withKnownMoves(entry);
        } catch {
            // As every step: a save that cannot be read says so.
            this._refusal.set('corrupt');
            return false;
        }
        if (!entry) return this.refuse('pick');
        const own = entry;
        return this.step((profile, day) => chooseArmyOwn(this.mustRead(profile), expect, own, bank, day));
    }

    /** Take Spoils piece `pick` (replacing kit slot `replace` when full), or pass with a negative pick. */
    async spoils(pick: number, replace?: number): Promise<boolean> {
        return this.expectStep((r, expect, day) => takeArmySpoils(r, expect, pick, replace, day));
    }

    async buyStall(pick: number, replace?: number): Promise<boolean> {
        return this.expectStep((r, expect, day) => buyArmyStallPiece(r, expect, pick, replace, day));
    }

    /** Take the Spoils pouch into the run's pouch (replacing stack `replace` when it is full). */
    async spoilsPouchTake(replace?: number): Promise<boolean> {
        return this.expectStep((r, expect, day) => takeArmySpoilsPouch(r, expect, replace, day));
    }

    /** Buy stall stack `pick` from the purse (replacing stack `replace` when the pouch is full). */
    async buyStallStack(pick: number, replace?: number): Promise<boolean> {
        return this.expectStep((r, expect, day) => buyArmyStallStack(r, expect, pick, replace, day));
    }

    async leaveStall(): Promise<boolean> {
        return this.expectStep((r, expect, day) => closeArmyStall(r, expect, day));
    }

    /**
     * Start the bout: seal a fresh seed, the formation (unpriced, §2.1 C1;
     * omitted is the default line-up) and, on the Final, the bet, in one save.
     * A Daily Card seals its day's seed for the bout instead of the fresh one.
     */
    async startBout(seal: Omit<ArmySeal, 'seed'> = {}): Promise<boolean> {
        const seed = sealedSeed();
        const formation = seal.formation?.map(t => ({ x: t.x, y: t.y }));
        return this.bankStep((r, expect, day, bank) =>
            sealArmyBout(r, expect, { seed, ...(formation ? { formation } : {}), ...(seal.finalBet ? { finalBet: true } : {}) }, bank, day),
        );
    }

    /**
     * Settle the open bout. The winner is this service's own run of the
     * sealed seed; `seed` only names WHICH bout the caller watched, so a
     * stale scene (or a second tab) cannot settle a newer one.
     */
    async settle(seed: number): Promise<boolean> {
        const r = this._receipt();
        const record = r?.boutRecord;
        if (!r || !record || record.seed !== seed) return this.refuse('mismatch');
        const plan = this.openBoutPlan();
        const bank = this._bank();
        if (!plan || !bank) return this.refuse('card');
        const winner = plan.result.winner;
        let renown = null as RenownSettle | null;
        const ok = await this.step(
            (profile, day) => settleArmyBout(this.mustRead(profile), seed, winner, bank, day, readDailyRecord(profile.settings)),
            // In the settle's own save, so a bout that settles once earns once.
            (profile, { receipt }) => {
                renown = receipt.last && this.renown.settle(profile, receipt.last);
                return renown?.settings ?? {};
            },
        );
        if (ok) this.planCache = null;
        if (ok && renown) this.renown.settled(renown);
        return ok;
    }

    async cashOut(): Promise<boolean> {
        return this.expectStep((r, expect, day, daily) => cashOutArmyRun(r, expect, day, daily));
    }

    /**
     * Marowak calls the card off (R12): the open bout cannot be replayed on
     * the bank in hand. Refused while the card still resolves.
     */
    async callOff(): Promise<boolean> {
        const bank = this._bank();
        if (!bank) return this.refuse('card');
        return this.step((profile, day) => callOffArmyRun(this.mustRead(profile), bank, day, readDailyRecord(profile.settings)));
    }

    // ─── Plumbing ──────────────────────────────────────────────────────────

    private expectStep(
        fn: (r: ArmyReceipt, expect: ArmyExpect, day: ColosseumDay, daily: DailyRecord) => ArmyStepResult,
    ): Promise<boolean> {
        const r = this._receipt();
        if (!r) return Promise.resolve(this.refuse('phase'));
        const expect = { id: r.id, rev: r.rev };
        return this.step((profile, day) => fn(this.mustRead(profile), expect, day, readDailyRecord(profile.settings)));
    }

    private bankStep(fn: (r: ArmyReceipt, expect: ArmyExpect, day: ColosseumDay, bank: ColosseumBank) => ArmyStepResult): Promise<boolean> {
        const bank = this._bank();
        if (!bank) return Promise.resolve(this.refuse('card'));
        return this.expectStep((r, expect, day) => fn(r, expect, day, bank));
    }

    private mustRead(profile: PmdProfile): ArmyReceipt {
        const r = readArmyReceipt(profile.settings);
        if (!r) throw new Error('No Colosseum run');
        return r;
    }

    private refuse(reason: ArmyRefusal): boolean {
        this._refusal.set(reason);
        return false;
    }

    /** `extra`: more settings to write in the same save. */
    private commit(profile: PmdProfile, { receipt, moneyDelta, day, daily }: ArmyStep, extra: Record<string, string> = {}) {
        const money = profile.money + moneyDelta;
        if (!Number.isSafeInteger(money) || money < 0) throw new Error('Colosseum money out of range');
        const settings = { ...profile.settings };
        // The receipts this one replaces go on the first write (§9.3): no player ever held one.
        for (const key of COLOSSEUM_DISCARDED_RUN_KEYS) delete settings[key];
        return {
            patch: {
                money,
                settings: {
                    ...settings,
                    ...extra,
                    [COLOSSEUM_ARMY_RUN_KEY]: writeArmyReceipt(receipt),
                    [COLOSSEUM_DAY_KEY]: JSON.stringify(day),
                    ...(daily ? { [COLOSSEUM_DAILY_KEY]: writeDailyRecord(daily) } : {}),
                },
            },
            result: { receipt, money, day, daily: daily ?? readDailyRecord(profile.settings), wrote: true },
        };
    }

    private publish(result: { receipt: ArmyReceipt | null; money: number; day: ColosseumDay; daily: DailyRecord }): void {
        this._receipt.set(result.receipt);
        this._money.set(result.money);
        this._day.set(result.day);
        this._daily.set(result.daily);
    }

    private async step(
        fn: (profile: PmdProfile, day: ColosseumDay) => ArmyStepResult,
        extra?: (profile: PmdProfile, step: ArmyStep) => Record<string, string>,
    ): Promise<boolean> {
        const dayKey = this.clock.gameDay();
        let refusal: ArmyRefusal | 'corrupt' | null = null;
        let finished = false;
        try {
            const result = await this.save.mutateProfile(profile => {
                const day = readColosseumDay(profile.settings, dayKey);
                const outcome = fn(profile, day);
                if (!outcome.ok) {
                    refusal = outcome.reason;
                    return {
                        patch: {},
                        result: {
                            receipt: readArmyReceipt(profile.settings),
                            money: profile.money,
                            day,
                            daily: readDailyRecord(profile.settings),
                            wrote: false,
                        },
                    };
                }
                // Against the save, not the signal: another tab may have ended this run already.
                finished = endsRun(readArmyReceipt(profile.settings), outcome.step.receipt);
                return this.commit(profile, outcome.step, extra?.(profile, outcome.step));
            });
            // The friends ranking takes the result with the save (§16.7.7), so the save goes up soon.
            const dailyEnded = isDailyResult(result.daily.day) && !isDailyResult(this._daily().day);
            this.publish(result);
            this._refusal.set(refusal);
            if (result.wrote) this.sync.markDirty(dailyEnded ? { soon: true } : {});
            if (result.wrote && finished) this.guildNight.did('colosseum');
            return result.wrote;
        } catch {
            this._refusal.set('corrupt');
            return false;
        }
    }
}
