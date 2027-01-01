import { BALANCE } from '../../../shared/config/balance.config';
import { shippedBank } from '../../../../testing/colosseum/shipped-bank';
import { armyMatchup, starterOffers } from './colosseum-army';
import {
    COLOSSEUM_ARMY_RUN_KEY,
    COLOSSEUM_DISCARDED_RUN_KEYS,
    armyCard,
    armyHopInOffer,
    armyNextOpponent,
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
    armyOwnPick,
    chooseArmyOwn,
    chooseArmyStarter,
    closeArmyStall,
    grantArmyItems,
    markArmyHopSeen,
    markArmyTurnSeen,
    openArmyHopIn,
    readArmyReceipt,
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
    type ArmyReceipt,
    type ArmyRecruitChoice,
    type ArmySeal,
    type ArmyStep,
    type ArmyStepResult,
    type ColosseumDay,
} from './colosseum-army-receipt';
import { FINAL_BOUT, cardSpecies, drawOpponents } from './colosseum-opponents';
import type { OwnEntry } from './colosseum-own';
import { COLOSSEUM_RULES, rulesOf } from './colosseum-rules';
import { ColosseumSim, spawnTiles } from './colosseum-sim';
import { EMPTY_DAILY_RECORD, dailyBoutSeed, dailyRunSeed, finishDaily, type DailyRecord } from './colosseum-daily';
import { armyStallOpen, stallPrice } from './colosseum-army-run';
import { CONSUMABLE_IDS, stackPrice } from './colosseum-consumables';
import { inputFrontier } from './colosseum-hop-in';
import { makePiece } from './colosseum-kit';
import type { ColosseumEvent, ColosseumSide, ConsumableUse } from './colosseum-types';

const C = BALANCE.colosseum;
const bank = shippedBank();
const TODAY: ColosseumDay = { dayKey: '2026-10-29', net: 0 };
const RUN_SEED = 1234;
/** Carried Poké for a run: enough for the fee. */
const MONEY = 10_000;

function ok(result: ArmyStepResult): ArmyStep {
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    return result.step;
}

const expectOf = (r: ArmyReceipt) => ({ id: r.id, rev: r.rev });

/** A run just entered: the fee paid, waiting on the starter pick. */
function entered(seed = RUN_SEED, day = TODAY): ArmyReceipt {
    return ok(startArmyRunReceipt(null, day, seed, bank, MONEY)).receipt;
}

/** A run at bout 1's screen: entered, and the first starter offer taken. */
function started(seed = RUN_SEED, day = TODAY): ArmyReceipt {
    const r = entered(seed, day);
    return ok(chooseArmyStarter(r, expectOf(r), 0, bank, day)).receipt;
}

/** How the plain player recruits: the first foe just beaten after a win, else the first offer. */
function plainRecruit(r: ArmyReceipt): ArmyRecruitChoice {
    const { defeated } = armyRecruitOffer(r, bank);
    return defeated[0] ? { kind: 'defeated', species: defeated[0].species } : { kind: 'offer', index: 0 };
}

/** One pick between bouts, the plain way (the first Spoils piece, the stall shut). */
function pickOnce(r: ArmyReceipt, recruit: (r: ArmyReceipt) => ArmyRecruitChoice = plainRecruit): ArmyReceipt {
    const e = expectOf(r);
    switch (armyPhase(r)) {
        case 'starter':
            return ok(chooseArmyStarter(r, e, 0, bank, TODAY)).receipt;
        case 'recruit':
            return ok(recruitArmy(r, e, recruit(r), bank, TODAY)).receipt;
        case 'spoils':
            return ok(takeArmySpoils(r, e, 0, r.run.kit.length >= C.kitSlots ? 0 : undefined, TODAY)).receipt;
        case 'stall':
            return ok(closeArmyStall(r, e, TODAY)).receipt;
        default:
            throw new Error(`unexpected ${armyPhase(r)}`);
    }
}

/** Resolve every pick between bouts until the run is at placement or over. */
function toPlacement(r: ArmyReceipt, recruit?: (r: ArmyReceipt) => ArmyRecruitChoice): ArmyReceipt {
    for (let guard = 0; guard < 10; guard++) {
        const phase = armyPhase(r);
        if (phase === 'place' || phase === 'over' || phase === 'bout') return r;
        r = pickOnce(r, recruit);
    }
    throw new Error('stuck between bouts');
}

/** Seal the next bout and settle it on `winner`; returns the settle's step. */
function fight(r: ArmyReceipt, winner: ColosseumSide | null, seal: Partial<ArmySeal> = {}, day = TODAY): ArmyStep {
    const seed = seal.seed ?? 1000 + r.run.bout;
    const sealed = ok(sealArmyBout(r, expectOf(r), { ...seal, seed }, bank, day)).receipt;
    return ok(settleArmyBout(sealed, seed, winner, bank, day));
}

/** Play the card from a new run, one winner per bout, every pick the plain way. */
function playRun(
    winners: readonly (ColosseumSide | null)[],
    betOnFinal = false,
    day = TODAY,
    seed = RUN_SEED,
): { r: ArmyReceipt; steps: ArmyStep[]; sizes: number[] } {
    const start = ok(startArmyRunReceipt(null, day, seed, bank, MONEY));
    let r = start.receipt;
    // The day as the save holds it after each step, the fee taken at the start.
    let today = start.day;
    const steps: ArmyStep[] = [];
    const sizes: number[] = [];
    for (const w of winners) {
        if (r.run.over) break;
        r = toPlacement(r);
        sizes.push(r.run.army.length);
        const step = fight(r, w, { finalBet: betOnFinal && r.run.bout === FINAL_BOUT && r.run.purse > 0 }, today);
        steps.push(step);
        r = step.receipt;
        today = step.day;
    }
    return { r, steps, sizes };
}

/** Write and read back, as a reload does. */
const reload = (r: ArmyReceipt): ArmyReceipt | null => readArmyReceipt({ [COLOSSEUM_ARMY_RUN_KEY]: writeArmyReceipt(r) });

/** Run a sealed bout's sim to the end, as the scene and the settle both do. */
function replay(r: ArmyReceipt): { winner: ColosseumSide | null; events: ColosseumEvent[] } {
    const record = r.boutRecord!;
    const matchup = armyMatchup(bank, r.run.army, armyNextOpponent(r, bank)!);
    expect(matchup.id).toBe(record.matchupId);
    const sim = new ColosseumSim(matchup, {
        seed: record.seed,
        record: true,
        kits: { red: r.run.kit },
        ...(record.formation ? { formation: { red: record.formation } } : {}),
    });
    const events: ColosseumEvent[] = [];
    while (!sim.result) events.push(...sim.step());
    return { winner: sim.result.winner, events };
}

const W = (n: number): ColosseumSide[] => Array.from({ length: n }, () => 'red');

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('starting a v2.1 run (doc 64 v2 §1.2, §1.5, §5)', () => {
    it('takes the entry fee, deals the seed\'s card and its starter offers, and waits on the starter pick', () => {
        const step = ok(startArmyRunReceipt(null, TODAY, RUN_SEED, bank, MONEY));
        expect(step.moneyDelta).toBe(-C.entryFee);
        expect(step.day).toEqual({ ...TODAY, net: -C.entryFee });
        const r = step.receipt;
        expect(r).toMatchObject({ id: 1, rev: 0, runSeed: RUN_SEED, simVersion: bank.simVersion, pick: 'starter', paid: false });
        expect(r.card).toEqual(drawOpponents(bank, RUN_SEED));
        expect(r.run).toMatchObject({ purse: 0, fee: C.entryFee, hearts: C.hearts, bout: 0, army: [] });
        expect(armyPhase(r)).toBe('starter');
        expect(armyStarterOffer(r, bank)).toEqual(starterOffers(bank, RUN_SEED, cardSpecies(armyCard(r, bank)!)));
        expect(armyStarterOffer(r, bank)).toHaveLength(C.starterOffers);
        expect(COLOSSEUM_ARMY_RUN_KEY).toBe('colosseum.run.v3');
        expect(COLOSSEUM_DISCARDED_RUN_KEYS).toEqual(['colosseum.run.v1', 'colosseum.run.v2']);
    });

    it('takes the starter picked, by index, and goes on to bout 1', () => {
        const r = entered();
        const offers = armyStarterOffer(r, bank);
        for (let i = 0; i < offers.length; i++) {
            const step = ok(chooseArmyStarter(r, expectOf(r), i, bank, TODAY));
            expect(step.moneyDelta).toBe(0);
            expect(step.receipt).toMatchObject({ rev: 1, pick: null, run: { bout: 0, army: [{ species: offers[i]!.species, from: 'starter' }] } });
            expect(armyPhase(step.receipt)).toBe('place');
            expect(reload(step.receipt)).toEqual(step.receipt);
        }
    });

    it('refuses a starter that is not on offer, a stale pick, a second pick, and a bout before the pick', () => {
        const r = entered();
        for (const bad of [-1, C.starterOffers, 0.5, Number.NaN]) {
            expect(chooseArmyStarter(r, expectOf(r), bad, bank, TODAY)).toEqual({ ok: false, reason: 'pick' });
        }
        expect(chooseArmyStarter(r, { id: r.id, rev: r.rev + 1 }, 0, bank, TODAY)).toEqual({ ok: false, reason: 'stale' });
        const picked = ok(chooseArmyStarter(r, expectOf(r), 1, bank, TODAY)).receipt;
        expect(chooseArmyStarter(picked, expectOf(picked), 0, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        expect(sealArmyBout(r, expectOf(r), { seed: 1 }, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        expect(recruitArmy(r, expectOf(r), { kind: 'offer', index: 0 }, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('shows the same starter offers on a reload and on the same seed, and other offers on other seeds', () => {
        const r = entered();
        const back = reload(r)!;
        expect(back).toEqual(r);
        expect(armyStarterOffer(back, bank)).toEqual(armyStarterOffer(r, bank));
        expect(armyStarterOffer(entered(), bank)).toEqual(armyStarterOffer(r, bank));
        const firsts = new Set(Array.from({ length: 40 }, (_, s) => armyStarterOffer(entered(s), bank)[0]!.species));
        expect(firsts.size).toBeGreaterThan(10);
    });

    it('may be walked out of during the starter pick: the purse (nothing) paid, the fee kept', () => {
        const r = entered();
        const step = ok(cashOutArmyRun(r, expectOf(r), TODAY));
        expect(step.moneyDelta).toBe(0);
        expect(step.receipt).toMatchObject({ paid: true, pick: null, run: { over: true, endReason: 'cashOut', payout: 0, army: [] } });
        expect(reload(step.receipt)).toEqual(step.receipt);
    });

    it('is refused when carried Poké cannot cover the fee', () => {
        expect(startArmyRunReceipt(null, TODAY, 1, bank, C.entryFee - 1)).toEqual({ ok: false, reason: 'fee' });
        expect(startArmyRunReceipt(null, TODAY, 1, bank, Number.NaN)).toEqual({ ok: false, reason: 'fee' });
        expect(ok(startArmyRunReceipt(null, TODAY, 1, bank, C.entryFee)).moneyDelta).toBe(-C.entryFee);
    });

    it('is refused while the last run is unpaid, and numbers the next one', () => {
        const live = started();
        expect(startArmyRunReceipt(live, TODAY, 5, bank, MONEY)).toEqual({ ok: false, reason: 'liveRun' });
        const paid = ok(cashOutArmyRun(live, expectOf(live), TODAY)).receipt;
        expect(ok(startArmyRunReceipt(paid, TODAY, 5, bank, MONEY)).receipt.id).toBe(2);
    });

    it('closes at the daily cap on net winnings, fees counted, and a run already going still pays in full', () => {
        expect(startArmyRunReceipt(null, { ...TODAY, net: C.dailyNetWinCap }, 1, bank, MONEY)).toEqual({ ok: false, reason: 'gateClosed' });
        const nearly = { ...TODAY, net: C.dailyNetWinCap - 100 };
        const { steps } = playRun(W(6), false, nearly);
        const last = steps.at(-1)!;
        expect(last.moneyDelta).toBe(3_450);
        expect(last.day.net).toBe(nearly.net - C.entryFee + 3_450);
        expect(startArmyRunReceipt(last.receipt, last.day, 2, bank, MONEY)).toEqual({ ok: false, reason: 'gateClosed' });
    });

    it('needs a bank that deals a whole card', () => {
        const thin = { ...bank, rows: bank.rows.filter(r => r.matchup.bout !== 8) };
        expect(startArmyRunReceipt(null, TODAY, 1, thin, MONEY)).toEqual({ ok: false, reason: 'card' });
    });
});

describe('the army grows by one a bout (§1.3)', () => {
    it('fields 1, 2, 3, 4, 5 and 6 Pokémon over the six bouts, win or lose', () => {
        expect(playRun(W(6)).sizes).toEqual([1, 2, 3, 4, 5, 6]);
        const mixed = playRun(['red', 'blue', null, 'red', 'red', 'red']);
        expect(mixed.sizes).toEqual([1, 2, 3, 4, 5, 6]);
        expect(mixed.r.run.army).toHaveLength(C.teamCap);
        expect(new Set(mixed.r.run.army.map(m => m.species)).size).toBe(C.teamCap);
    });

    it('offers the beaten foes beside the three after a win, the three alone after a loss or a draw', () => {
        const won = fight(started(), 'red').receipt;
        expect(armyPhase(won)).toBe('recruit');
        const after = armyRecruitOffer(won, bank);
        expect(after.offers).toHaveLength(C.recruitOffers);
        expect(after.defeated.length).toBeGreaterThan(0);
        expect(armyRecruitOffer(reload(won)!, bank)).toEqual(after);
        for (const winner of ['blue', null] as const) {
            const r = fight(started(), winner).receipt;
            expect(armyPhase(r)).toBe('recruit');
            const offer = armyRecruitOffer(r, bank);
            expect(offer.offers).toHaveLength(C.recruitOffers);
            expect(offer.defeated).toEqual([]);
        }
        const lost = fight(started(), 'blue').receipt;
        expect(lost.run.hearts).toBe(C.hearts - 1);
        const foe = after.defeated[0]!;
        const took = ok(recruitArmy(won, expectOf(won), { kind: 'defeated', species: foe.species }, bank, TODAY)).receipt;
        expect(took.run.army).toHaveLength(2);
        expect(took.run.army.at(-1)).toEqual({ species: foe.species, from: 'defeated', ...(foe.shiny ? { shiny: true } : {}) });
        expect(recruitArmy(lost, expectOf(lost), { kind: 'defeated', species: foe.species }, bank, TODAY)).toEqual({ ok: false, reason: 'pick' });
        const fromLoss = ok(recruitArmy(lost, expectOf(lost), { kind: 'offer', index: 2 }, bank, TODAY)).receipt;
        expect(fromLoss.run.army.at(-1)).toEqual({ ...armyRecruitOffer(lost, bank).offers[2]! });
    });

    it('cannot be skipped: the bout waits on the pick, and only an offer on the screen is taken', () => {
        const won = fight(started(), 'red').receipt;
        const e = expectOf(won);
        expect(sealArmyBout(won, e, { seed: 1 }, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        expect(recruitArmy(won, e, { kind: 'skip' } as never, bank, TODAY)).toEqual({ ok: false, reason: 'pick' });
        expect(recruitArmy(won, e, { kind: 'offer', index: C.recruitOffers }, bank, TODAY)).toEqual({ ok: false, reason: 'pick' });
        expect(recruitArmy(won, e, { kind: 'defeated', species: 'Mew' }, bank, TODAY)).toEqual({ ok: false, reason: 'pick' });
        expect(recruitArmy(won, { ...e, rev: e.rev + 1 }, { kind: 'offer', index: 0 }, bank, TODAY)).toEqual({ ok: false, reason: 'stale' });
        const took = ok(recruitArmy(won, e, { kind: 'offer', index: 0 }, bank, TODAY)).receipt;
        expect(recruitArmy(took, expectOf(took), { kind: 'offer', index: 0 }, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    /**
     * Owner, 2026-10-29: "you can never be matched against your own team's
     * species in a bout". Every run below recruits a foe it just beat
     * whenever one is offered, the path most likely to put a species on
     * both sides of the next bout.
     */
    it('never puts a species on both sides of a bout, recruiting the defeated: 150 runs', () => {
        for (let seed = 0; seed < 150; seed++) {
            let r = started(seed);
            while (!r.run.over) {
                r = toPlacement(r);
                if (r.run.over) break;
                const m = armyMatchup(bank, r.run.army, armyNextOpponent(r, bank)!);
                const mine = new Set(m.red.map(f => f.species));
                const clash = m.blue.filter(f => mine.has(f.species)).map(f => f.species);
                expect(clash, `seed ${seed}, bout ${r.run.bout}`).toEqual([]);
                expect(m.red.length).toBeLessThanOrEqual(C.teamCap);
                expect(m.blue.length).toBeLessThanOrEqual(C.teamCap);
                r = fight(r, 'red').receipt;
            }
        }
        // 150 whole runs: over 20 s on a loaded gate runner
        // (bump 50440538412 timed out here), so it gets a minute.
    }, 60_000);

    it('takes the Spoils after a win, then the next bout', () => {
        const won = fight(started(), 'red').receipt;
        const recruited = ok(recruitArmy(won, expectOf(won), { kind: 'offer', index: 1 }, bank, TODAY)).receipt;
        expect(armyPhase(recruited)).toBe('spoils');
        const spoils = armySpoilsOffer(recruited);
        expect(spoils).toHaveLength(C.spoilsPieces);
        expect(new Set(spoils.map(p => p.template + JSON.stringify(p.affixes))).size).toBe(C.spoilsPieces);
        expect(armySpoilsOffer(reload(recruited)!)).toEqual(spoils);
        const taken = ok(takeArmySpoils(recruited, expectOf(recruited), 1, undefined, TODAY)).receipt;
        expect(taken.run.kit).toEqual([spoils[1]]);
        expect(armyPhase(taken)).toBe('place');
        // A loss goes from the recruit straight to the next bout.
        const lost = fight(started(), 'blue').receipt;
        expect(armyPhase(ok(recruitArmy(lost, expectOf(lost), { kind: 'offer', index: 0 }, bank, TODAY)).receipt)).toBe('place');
    });

    it('opens the stall before bouts 3 and 5, priced from the purse, each piece once', () => {
        let r = started();
        for (let i = 0; i < 2; i++) r = fight(toPlacement(r), 'red').receipt;
        while (armyPhase(r) !== 'stall') r = pickOnce(r);
        expect(r.run.bout).toBe(2);
        expect(r.run.purse).toBe(250);
        const offer = armyStallOffer(r);
        expect(offer).toHaveLength(C.stallPieces);
        expect(armyStallOffer(reload(r)!)).toEqual(offer);
        const price = (i: number) => C.stallPrices[offer[i]!.rarity as 'common' | 'uncommon' | 'rare'];
        const cheap = offer.findIndex(p => p.rarity !== 'legendary' && C.stallPrices[p.rarity as 'common'] <= r.run.purse);
        expect(cheap).toBeGreaterThanOrEqual(0);
        const room = r.run.kit.length >= C.kitSlots ? 0 : undefined;
        const bought = ok(buyArmyStallPiece(r, expectOf(r), cheap, room, TODAY)).receipt;
        expect(bought.run.purse).toBe(250 - price(cheap));
        expect(bought.run.kit).toContainEqual(offer[cheap]);
        expect(bought.stallBought).toEqual([cheap]);
        expect(reload(bought)).toEqual(bought);
        expect(buyArmyStallPiece(bought, expectOf(bought), cheap, room, TODAY)).toEqual({ ok: false, reason: 'piece' });
        // The purse never goes below 0.
        const poor = { ...r, run: { ...r.run, purse: price(cheap) - 1 } };
        expect(buyArmyStallPiece(poor, expectOf(poor), cheap, room, TODAY)).toEqual({ ok: false, reason: 'price' });
        const shut = ok(closeArmyStall(r, expectOf(r), TODAY)).receipt;
        expect(armyPhase(shut)).toBe('place');
    });

    describe('a stall the purse cannot shop at (owner 2026-12-22)', () => {
        /** Bout 1 won, bout 2 lost, the recruit still to take: the pick right before the stall. */
        const beforeStall = (seed: number, purse?: number): ArmyReceipt => {
            const r = fight(toPlacement(fight(toPlacement(started(seed)), 'red').receipt), 'blue').receipt;
            expect(armyPhase(r)).toBe('recruit');
            return purse === undefined ? r : { ...r, run: { ...r.run, purse } };
        };
        const cheapest = (r: ArmyReceipt) =>
            Math.min(...armyStallOffer(r).map(p => stallPrice(p.rarity)!), ...armyStallStacks(r).map(s => stackPrice(s.item)));
        /** The first run seed whose stall before bout 3 starts at `price`. */
        const seedFrom = (price: number): number => {
            for (let seed = 1; seed < 400; seed++) if (cheapest(beforeStall(seed)) === price) return seed;
            throw new Error(`no stall starts at ${price} P`);
        };
        const { seed: SEED_PRICE, orb: ORB_PRICE } = C.stallStackPrices;

        it('is skipped at 50 P, where every item costs more', () => {
            const r = beforeStall(RUN_SEED);
            expect(r.run.purse).toBe(50);
            expect(armyStallOpen(r.run)).toBe(true);
            expect(cheapest(r)).toBeGreaterThan(50);
            const next = pickOnce(r);
            expect(armyPhase(next)).toBe('place');
            expect(next.stallBought).toEqual([]);
            expect(reload(next)).toEqual(next);
        });

        it('opens at 80 P when a seed is on offer, not at 79 P, and not at 80 P with only dearer things', () => {
            const withSeed = seedFrom(SEED_PRICE);
            expect(armyPhase(pickOnce(beforeStall(withSeed, SEED_PRICE)))).toBe('stall');
            expect(armyPhase(pickOnce(beforeStall(withSeed, SEED_PRICE - 1)))).toBe('place');
            const orbsOnly = seedFrom(ORB_PRICE);
            expect(armyPhase(pickOnce(beforeStall(orbsOnly, SEED_PRICE)))).toBe('place');
            expect(armyPhase(pickOnce(beforeStall(orbsOnly, ORB_PRICE)))).toBe('stall');
        });

        it('is skipped after the Spoils too, a piece, the pouch or a pass', () => {
            const won = fight(toPlacement(fight(toPlacement(started()), 'red').receipt), 'red').receipt;
            const at = pickOnce({ ...won, run: { ...won.run, purse: 50 } });
            expect(armyPhase(at)).toBe('spoils');
            const e = expectOf(at);
            for (const step of [takeArmySpoils(at, e, 0, undefined, TODAY), takeArmySpoils(at, e, -1, undefined, TODAY), takeArmySpoilsPouch(at, e, undefined, TODAY)]) {
                expect(armyPhase(ok(step).receipt)).toBe('place');
            }
        });

        it('still opens when the run was saved at it, sells nothing, and says the purse is why', () => {
            const saved = reload({ ...pickOnce(beforeStall(RUN_SEED)), pick: 'stall' })!;
            expect(armyPhase(saved)).toBe('stall');
            // A full kit and a full pouch are not the reason either.
            const kit = [
                makePiece('a', 'muscleBand', 'common', { value: 8 })!,
                makePiece('b', 'muscleBand', 'common', { value: 8 })!,
                makePiece('c', 'muscleBand', 'common', { value: 8 })!,
            ];
            expect(kit).toHaveLength(C.kitSlots);
            const items = CONSUMABLE_IDS.filter(id => !armyStallStacks(saved).some(s => s.item === id))
                .slice(0, C.pouchSlots)
                .map(item => ({ item, count: 1 }));
            for (const r of [saved, { ...saved, run: { ...saved.run, kit, items } }]) {
                expect(buyArmyStallPiece(r, expectOf(r), 0, undefined, TODAY)).toEqual({ ok: false, reason: 'price' });
                expect(buyArmyStallStack(r, expectOf(r), 0, undefined, TODAY)).toEqual({ ok: false, reason: 'price' });
            }
            expect(armyPhase(ok(closeArmyStall(saved, expectOf(saved), TODAY)).receipt)).toBe('place');
        });
    });
});

describe('hearts, cash out and the Final through the receipt', () => {
    it('pays a flawless run 3,450, with the Final bet 5,400, once, with `paid` in the same step', () => {
        for (const [bet, payout] of [[false, 3_450], [true, 5_400]] as const) {
            const { r, steps } = playRun(W(6), bet);
            expect(steps).toHaveLength(6);
            expect(steps.slice(0, 5).every(s => s.moneyDelta === 0)).toBe(true);
            const last = steps.at(-1)!;
            expect(last.moneyDelta).toBe(payout);
            expect(last.day.net).toBe(payout - C.entryFee);
            expect(r).toMatchObject({ paid: true, boutRecord: null, pick: null });
            expect(r.run).toMatchObject({ over: true, endReason: 'champion', payout });
            expect(r.last?.bet).toBe(bet ? true : undefined);
            expect(settleArmyBout(r, 1005, 'red', bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
            expect(cashOutArmyRun(r, expectOf(r), TODAY)).toEqual({ ok: false, reason: 'phase' });
        }
    });

    it('ends when the hearts run out, keeping half the purse', () => {
        const { r, steps } = playRun(['red', 'blue', 'red', 'blue']);
        expect(steps).toHaveLength(C.hearts + 2);
        expect(r.run).toMatchObject({ over: true, endReason: 'hearts', hearts: 0, purse: 400, payout: 200 });
        expect(steps.at(-1)!.moneyDelta).toBe(200);
    });

    it('takes the whole purse on a lost Final bet, whatever the hearts, and pushes it on a draw', () => {
        expect(playRun([...W(5), 'blue'], true).r.run).toMatchObject({ endReason: 'betLost', payout: 0, hearts: C.hearts - 1 });
        expect(playRun([...W(5), null], true).r.run).toMatchObject({ endReason: 'finalDrawn', payout: 1_950 });
        expect(playRun([...W(5), 'blue'], false).r.run).toMatchObject({ endReason: 'finalLost', payout: 1_950 });
    });

    it('cashes out between bouts only, never inside a sealed one', () => {
        const r = toPlacement(playRun(W(3)).r);
        const sealed = ok(sealArmyBout(r, expectOf(r), { seed: 5 }, bank, TODAY)).receipt;
        expect(cashOutArmyRun(sealed, expectOf(sealed), TODAY)).toEqual({ ok: false, reason: 'phase' });
        const out = ok(cashOutArmyRun(r, expectOf(r), TODAY));
        expect(out.moneyDelta).toBe(600);
        expect(out.receipt.run).toMatchObject({ endReason: 'cashOut', payout: 600 });
        expect(cashOutArmyRun(out.receipt, expectOf(out.receipt), TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('offers the one bet on the Final only, on a purse above 0', () => {
        let r = started();
        for (let bout = 0; bout < FINAL_BOUT; bout++) {
            r = toPlacement(r);
            expect(sealArmyBout(r, expectOf(r), { seed: 1, finalBet: true }, bank, TODAY), `bout ${bout + 1}`).toEqual({ ok: false, reason: 'bet' });
            r = fight(r, 'red').receipt;
        }
        const broke = toPlacement(playRun([null, null, null, null, null]).r);
        expect(broke.run.bout).toBe(FINAL_BOUT);
        expect(sealArmyBout(broke, expectOf(broke), { seed: 1, finalBet: true }, bank, TODAY)).toEqual({ ok: false, reason: 'bet' });
        const final = toPlacement(r);
        const sealed = ok(sealArmyBout(final, expectOf(final), { seed: 1, finalBet: true }, bank, TODAY)).receipt;
        expect(sealed.boutRecord?.finalBet).toEqual({ stake: 1_950 });
    });
});

describe('a reload replays the sealed bout (§1.5 R11)', () => {
    it('keeps the same team mid-run: a reload between bouts and mid-bout reads back the same army and offers', () => {
        const won = fight(toPlacement(playRun(W(2)).r), 'red').receipt;
        expect(armyPhase(won)).toBe('recruit');
        const back = reload(won)!;
        expect(back.run.army).toEqual(won.run.army);
        expect(armyRecruitOffer(back, bank)).toEqual(armyRecruitOffer(won, bank));
        const placed = toPlacement(back);
        const sealed = ok(sealArmyBout(placed, expectOf(placed), { seed: 0xabc }, bank, TODAY)).receipt;
        const sealedBack = reload(sealed)!;
        expect(sealedBack.run.army).toEqual(placed.run.army);
        expect(sealedBack.run.army).toHaveLength(4);
        expect(replay(sealedBack)).toEqual(replay(sealed));
    });

    it('reads back the seed, the formation and the orders, and the bout plays the same; it settles once', () => {
        const r = toPlacement(playRun(W(2)).r);
        const pit = armyMatchup(bank, r.run.army, armyNextOpponent(r, bank)!).pit;
        // A placed formation: the default tiles, back to front (unpriced, kept as placed).
        const formation = spawnTiles(r.run.army.length, pit, 'red').reverse();
        const seed = 0x5eed;
        const sealed = ok(sealArmyBout(r, expectOf(r), { seed, formation }, bank, TODAY)).receipt;
        const opened = ok(openArmyHopIn(sealed, seed, TODAY, 2)).receipt;
        const ordered = ok(recordArmyHopOrder(opened, seed, { turn: 2, id: 'r0', type: 'wait' }, TODAY)).receipt;
        const back = reload(ordered)!;
        expect(back).toEqual(ordered);
        expect(back.boutRecord).toMatchObject({ seed, formation, bout: 2 });
        // The sealed bout cannot be resealed with another seed or a new placement.
        expect(sealArmyBout(back, expectOf(back), { seed: 1 }, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const first = replay(ordered);
        const again = replay(back);
        expect(again).toEqual(first);
        const settled = ok(settleArmyBout(back, seed, again.winner, bank, TODAY)).receipt;
        expect(settled.last).toMatchObject({ bout: 2, winner: again.winner });
        expect(settleArmyBout(settled, seed, again.winner, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        expect(settleArmyBout(back, seed + 1, again.winner, bank, TODAY)).toEqual({ ok: false, reason: 'mismatch' });
    });

    it('keeps the Final bet sealed with the Final: a reload can neither add it nor take it back', () => {
        const final = toPlacement(playRun(W(5)).r);
        const plain = ok(sealArmyBout(final, expectOf(final), { seed: 77 }, bank, TODAY)).receipt;
        const plainBack = reload(plain)!;
        expect(plainBack.boutRecord?.finalBet).toBeUndefined();
        expect(sealArmyBout(plainBack, expectOf(plainBack), { seed: 77, finalBet: true }, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const bet = ok(sealArmyBout(final, expectOf(final), { seed: 77, finalBet: true }, bank, TODAY)).receipt;
        const betBack = reload(bet)!;
        expect(betBack.boutRecord?.finalBet).toEqual({ stake: 1_950 });
        expect(ok(settleArmyBout(betBack, 77, 'blue', bank, TODAY)).moneyDelta).toBe(0);
        expect(ok(settleArmyBout(plainBack, 77, 'blue', bank, TODAY)).moneyDelta).toBe(1_950);
    });

    it('refuses a formation that is not the army’s placement', () => {
        const r = toPlacement(playRun(W(2)).r);
        const pit = armyMatchup(bank, r.run.army, armyNextOpponent(r, bank)!).pit;
        const tiles = spawnTiles(r.run.army.length, pit, 'red');
        expect(sealArmyBout(r, expectOf(r), { seed: 1, formation: tiles.slice(1) }, bank, TODAY)).toEqual({ ok: false, reason: 'formation' });
        expect(sealArmyBout(r, expectOf(r), { seed: 1, formation: spawnTiles(tiles.length, pit, 'blue') }, bank, TODAY)).toEqual({ ok: false, reason: 'formation' });
        expect(sealArmyBout(r, expectOf(r), { seed: 1.5 }, bank, TODAY)).toEqual({ ok: false, reason: 'seed' });
    });
});

describe('a bank that changed mid-run (§1.5 R12)', () => {
    it('calls the card off: the purse and the fee paid back, a sealed Final bet returned unplayed', () => {
        const final = toPlacement(playRun(W(5)).r);
        const bet = ok(sealArmyBout(final, expectOf(final), { seed: 9, finalBet: true }, bank, TODAY)).receipt;
        expect(callOffArmyRun(bet, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const newBank = { ...bank, simVersion: 'f00dfeed' };
        expect(armyCard(bet, newBank)).toBeNull();
        const off = ok(callOffArmyRun(bet, newBank, TODAY));
        expect(off.moneyDelta).toBe(1_950 + C.entryFee);
        expect(off.receipt).toMatchObject({ paid: true, boutRecord: null });
        expect(off.receipt.run).toMatchObject({ endReason: 'calledOff', payout: 1_950 + C.entryFee });
        expect(reload(off.receipt)).toEqual(off.receipt);
        // An edited card does not resolve either.
        const edited = { ...final, card: final.card.map((e, i) => (i === FINAL_BOUT ? { ...e, side: e.side === 'red' ? 'blue' : 'red' } as const : e)) };
        expect(armyCard(edited, bank)).toBeNull();
        expect(sealArmyBout(edited, expectOf(edited), { seed: 1 }, bank, TODAY)).toEqual({ ok: false, reason: 'card' });
    });
});

describe('hop-in on the v2 bout record', () => {
    it('opens on the army’s bout, takes army fighters only, and spends the run’s hop-ins', () => {
        const r = started();
        const sealed = ok(sealArmyBout(r, expectOf(r), { seed: 31 }, bank, TODAY)).receipt;
        // Control opens before turn 1, in bout 1 as in every other; a test bell moves it.
        expect(armyHopInOffer(sealed)).toBe(1);
        expect(ok(openArmyHopIn(sealed, 31, TODAY)).receipt.boutRecord?.hop).toEqual({ at: 1, id: null, orders: [], seen: 0 });
        expect(openArmyHopIn(sealed, 32, TODAY, 2)).toEqual({ ok: false, reason: 'mismatch' });
        const open = ok(openArmyHopIn(sealed, 31, TODAY, 2)).receipt;
        expect(open.boutRecord?.hop).toEqual({ at: 2, id: null, orders: [], seen: 1 });
        expect(openArmyHopIn(open, 31, TODAY, 2)).toEqual({ ok: false, reason: 'stale' });
        expect(recordArmyHopOrder(open, 31, { turn: 2, id: 'b0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const took = ok(recordArmyHopOrder(open, 31, { turn: 2, id: 'r0', type: 'wait' }, TODAY)).receipt;
        expect(took.hopIns).toBe(1);
        const seen = ok(markArmyHopSeen(took, 31, 3, TODAY)).receipt;
        expect(recordArmyHopOrder(seen, 31, { turn: 3, id: 'r0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'stale' });
        expect(reload(seen)).toEqual(seen);
        // A bout with no control in it, now that every bell rings: the run's
        // hop-ins all spent (which six bouts cannot do in play).
        expect(armyHopInOffer({ ...sealed, hopIns: C.hopInPerRun })).toBeNull();
        const spent = { ...open, hopIns: C.hopInPerRun };
        expect(openArmyHopIn({ ...sealed, hopIns: C.hopInPerRun }, 31, TODAY, 2)).toEqual({ ok: false, reason: 'phase' });
        expect(recordArmyHopOrder(spent, 31, { turn: 2, id: 'r0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('opens on turn 1 of every bout to the Final, and never runs out of hop-ins', () => {
        let r = started();
        for (let bout = 0; bout <= FINAL_BOUT; bout++) {
            r = toPlacement(r);
            const seed = 40 + bout;
            const sealed = ok(sealArmyBout(r, expectOf(r), { seed }, bank, TODAY)).receipt;
            expect(armyHopInOffer(sealed)).toBe(1);
            const open = ok(openArmyHopIn(sealed, seed, TODAY)).receipt;
            const took = ok(recordArmyHopOrder(open, seed, { turn: 1, id: 'r0', type: 'wait' }, TODAY)).receipt;
            expect(took.hopIns).toBe(bout + 1);
            expect(reload(took)).toEqual(took);
            r = ok(settleArmyBout(took, seed, 'red', bank, TODAY)).receipt;
        }
        expect(r.run.endReason).toBe('champion');
    });

    it('takes a seed at the bell and an order for turn 1 together, in that order, and neither again after a reload', () => {
        const placed = ok(grantArmyItems(started(), [{ item: 'blast_seed', count: 2 }], TODAY)).receipt;
        const sealed = ok(sealArmyBout(placed, expectOf(placed), { seed: 33 }, bank, TODAY)).receipt;
        const throwAt = (r: ArmyReceipt, turn: number) => useArmyConsumable(r, 33, { turn, item: 'blast_seed', target: 'b0' }, bank, TODAY);
        const wait = (r: ArmyReceipt, turn: number) => recordArmyHopOrder(r, 33, { turn, id: 'r0', type: 'wait' }, TODAY);
        // The scene's order at the first boundary: the use (turn 0), control opens, the order (turn 1).
        const used = ok(throwAt(sealed, 0)).receipt;
        const open = ok(openArmyHopIn(used, 33, TODAY)).receipt;
        expect(inputFrontier(open.boutRecord!)).toBe(0);
        // Reloaded here, turn 1 has not been shown: it can still be ordered.
        const took = ok(wait(reload(open)!, 1)).receipt;
        const back = reload(took)!;
        expect(back.boutRecord).toMatchObject({ uses: [{ turn: 0 }], hop: { at: 1, id: 'r0', orders: [{ turn: 1, id: 'r0', type: 'wait' }] } });
        // Turn 1 is settled: no second order, no late seed, and nothing to mark watched.
        expect(inputFrontier(back.boutRecord!)).toBe(1);
        expect(wait(back, 1)).toEqual({ ok: false, reason: 'stale' });
        expect(throwAt(back, 0)).toEqual({ ok: false, reason: 'stale' });
        expect(throwAt(back, 1)).toEqual({ ok: false, reason: 'stale' });
        expect(markArmyTurnSeen(back, 33, 1, TODAY)).toEqual({ ok: false, reason: 'stale' });
        expect(throwAt(back, 2).ok).toBe(true);
        // Left to the AI instead, turn 1 is marked watched past the seed, and closes the same way.
        const watched = ok(markArmyTurnSeen(open, 33, 1, TODAY)).receipt;
        expect(watched.boutRecord).toMatchObject({ seen: 1, hop: { seen: 1 } });
        expect(wait(reload(watched)!, 1)).toEqual({ ok: false, reason: 'stale' });
        expect(throwAt(reload(watched)!, 1)).toEqual({ ok: false, reason: 'stale' });
    });
});

describe('parsing the receipt (fail closed)', () => {
    /** Every receipt a played run passes through, picks and bouts alike. */
    function everyReceipt(): ArmyReceipt[] {
        const out: ArmyReceipt[] = [started()];
        let r = started();
        for (const w of [...W(2), 'blue', null, 'red', 'red'] as const) {
            if (r.run.over) break;
            for (let guard = 0; guard < 8 && armyPhase(r) !== 'place'; guard++) {
                r = pickOnce(r);
                out.push(r);
            }
            const seed = 500 + r.run.bout;
            const sealed = ok(sealArmyBout(r, expectOf(r), { seed, finalBet: r.run.bout === FINAL_BOUT }, bank, TODAY)).receipt;
            out.push(sealed);
            r = ok(settleArmyBout(sealed, seed, w, bank, TODAY)).receipt;
            out.push(r);
        }
        return out;
    }

    it('round-trips every receipt a run writes', () => {
        const all = everyReceipt();
        expect(all.at(-1)!.run.over).toBe(true);
        expect(all.some(r => r.run.kit.length > 0)).toBe(true);
        for (const r of all) expect(reload(r)).toEqual(r);
        expect(readArmyReceipt({})).toBeNull();
        expect(readArmyReceipt(undefined)).toBeNull();
    });

    it('reads a bout sealed before the rules had a number, and seals every new one with today\'s', () => {
        const sealed = ok(sealArmyBout(started(), expectOf(started()), { seed: 3 }, bank, TODAY)).receipt;
        expect(sealed.boutRecord?.rules).toBe(COLOSSEUM_RULES);
        const { rules: _numbered, ...before } = sealed.boutRecord!;
        const old = { ...sealed, boutRecord: before };
        expect(reload(old)).toEqual(old);
        expect(rulesOf(reload(old)!.boutRecord!)).toBe(1);
    });

    it('throws on a corrupt receipt rather than reading it as no run', () => {
        for (const value of [42, '', 'not json', '{}', '[]', 'null', JSON.stringify({ id: 1 })]) {
            expect(() => readArmyReceipt({ [COLOSSEUM_ARMY_RUN_KEY]: value })).toThrow();
        }
    });

    it('rejects a forged receipt', () => {
        const fresh = started();
        const won = fight(started(), 'red').receipt;
        const final = toPlacement(playRun(W(5)).r);
        const sealedFinal = ok(sealArmyBout(final, expectOf(final), { seed: 3, finalBet: true }, bank, TODAY)).receipt;
        const kitted = everyReceipt().find(r => r.run.kit.length > 0)!;
        const placed = toPlacement(playRun(W(2)).r);
        const sealed = ok(sealArmyBout(placed, expectOf(placed), { seed: 3 }, bank, TODAY)).receipt;
        const hopped = ok(openArmyHopIn(sealed, 3, TODAY, 2)).receipt;
        const piloted = ok(recordArmyHopOrder(hopped, 3, { turn: 2, id: 'r0', type: 'wait' }, TODAY)).receipt;
        const tiles = spawnTiles(placed.run.army.length, armyMatchup(bank, placed.run.army, armyNextOpponent(placed, bank)!).pit, 'red');
        const formed = ok(sealArmyBout(placed, expectOf(placed), { seed: 3, formation: tiles }, bank, TODAY)).receipt;
        const over = playRun(W(6)).r;
        const calledOff = ok(callOffArmyRun(final, { ...bank, simVersion: 'f00dfeed' }, TODAY)).receipt;
        // The honest ones read back: forging is what fails.
        expect(reload(piloted)).toEqual(piloted);
        expect(reload(formed)).toEqual(formed);
        expect(reload(calledOff)).toEqual(calledOff);
        const forged: [string, ArmyReceipt][] = [
            ['a purse no prizes could pay', { ...won, run: { ...won.run, purse: 101 } }],
            ['a purse at the Final above every prize', { ...final, run: { ...final.run, purse: 2_001 } }],
            ['a heart past the start', { ...won, run: { ...won.run, hearts: C.hearts + 1 } }],
            ['more hearts lost than bouts played', { ...fresh, run: { ...fresh.run, hearts: C.hearts - 1 } }],
            ['a live run with no hearts', { ...won, run: { ...won.run, hearts: 0 } }],
            ['no army at all', { ...fresh, run: { ...fresh.run, army: [] } }],
            ['no army after bout 1', { ...won, run: { ...won.run, army: [] } }],
            ['a starter pick with an army', { ...fresh, pick: 'starter' }],
            ['a starter pick after a bout', { ...won, pick: 'starter', run: { ...won.run, army: [] } }],
            ['a starter pick with a settled bout', { ...entered(), last: won.last }],
            ['a second Pokémon before any bout', { ...fresh, run: { ...fresh.run, army: [...fresh.run.army, { species: 'Onix', from: 'recruit' }] } }],
            ['an army past the cap', { ...won, run: { ...won.run, army: [...won.run.army, { species: 'Onix', from: 'recruit' }, { species: 'Machop', from: 'recruit' }] } }],
            ['a member with copies', { ...won, run: { ...won.run, army: [{ ...won.run.army[0]!, count: 2 } as never] } }],
            ['a species twice', { ...placed, run: { ...placed.run, army: [placed.run.army[0]!, placed.run.army[0]!] } }],
            ['a species the dex lacks', { ...won, run: { ...won.run, army: [{ species: 'Agumon', from: 'starter' }] } }],
            ['a source that does not exist', { ...won, run: { ...won.run, army: [{ species: 'Machop', from: 'draft' as never }] } }],
            ['no fee on the run', { ...won, run: { ...won.run, fee: undefined as never } }],
            ['a negative fee', { ...won, run: { ...won.run, fee: -1 } }],
            ['a short card', { ...won, card: won.card.slice(1) }],
            ['a pick that does not exist', { ...won, pick: 'muster' as never }],
            ['a recruit before any bout', { ...fresh, pick: 'recruit' }],
            ['Spoils after a loss', { ...won, pick: 'spoils', last: { ...won.last!, outcome: 'lose' } }],
            ['a bout record for another bout', { ...sealed, boutRecord: { ...sealed.boutRecord!, bout: 3 } }],
            ['a bout sealed under rules this build does not know', { ...sealed, boutRecord: { ...sealed.boutRecord!, rules: 4 as never } }],
            ['a bout record beside a pick', { ...sealed, pick: 'recruit' }],
            ['a Final bet before the Final', { ...sealed, boutRecord: { ...sealed.boutRecord!, finalBet: { stake: 0 } } }],
            ['a Final bet staking more than the purse', { ...sealedFinal, boutRecord: { ...sealedFinal.boutRecord!, finalBet: { stake: 5_000 } } }],
            ['an order for the opponent', { ...hopped, boutRecord: { ...hopped.boutRecord!, hop: { at: 2, id: 'b0', orders: [{ turn: 2, id: 'b0', type: 'wait' }], seen: 1 } } }],
            ['a pilot with no hop-in spent', { ...piloted, hopIns: 0 }],
            ['a pilot with no hop-in count at all', { ...piloted, hopIns: undefined }],
            ['a formation a tile short of the army', { ...formed, boutRecord: { ...formed.boutRecord!, formation: tiles.slice(1) } }],
            ['a formation a tile past the army', { ...formed, boutRecord: { ...formed.boutRecord!, formation: [...tiles, { x: 0, y: 0 }] } }],
            ['paid while the run goes on', { ...won, paid: true }],
            ['a champion paid past the ceiling', { ...over, paid: false, run: { ...over.run, payout: 9_999 } }],
            ['a payout its end does not pay', { ...over, run: { ...over.run, endReason: 'cashOut' } }],
            ['a called-off card that kept the fee', { ...calledOff, run: { ...calledOff.run, payout: calledOff.run.purse } }],
            ['a kit piece its template cannot roll', { ...kitted, run: { ...kitted.run, kit: [{ ...kitted.run.kit[0]!, template: 'excalibur' }] } }],
            ['a kit piece with a forged number', { ...kitted, run: { ...kitted.run, kit: [{ ...kitted.run.kit[0]!, affixes: [{ kind: 'atkPct', value: 900 }] }] } }],
            ['hop-ins past the run’s', { ...won, hopIns: C.hopInPerRun + 1 }],
            ['a stall purchase with the stall shut', { ...won, stallBought: [0] }],
        ];
        for (const [what, r] of forged) {
            expect(() => reload(r), what).toThrow();
        }
    });
});

describe('seeds and orbs through the receipt (doc 64 §4.3 S5, S6, S8)', () => {
    /** A run at bout 3's placement (three a side, so `b0`–`b2` stand), with stacks granted, sealed on `seed`. */
    function sealedWith(stacks: { item: ConsumableUse['item']; count: number }[], seed = 31): ArmyReceipt {
        const r = toPlacement(playRun(W(2)).r);
        const stocked = ok(grantArmyItems(r, stacks, TODAY)).receipt;
        return ok(sealArmyBout(stocked, expectOf(stocked), { seed }, bank, TODAY)).receipt;
    }

    /** Run the sealed bout's sim with its saved uses, each fed before the step that resolves it (as `openBout` does). */
    function replayUses(r: ArmyReceipt): ColosseumEvent[] {
        const record = r.boutRecord!;
        const matchup = armyMatchup(bank, r.run.army, armyNextOpponent(r, bank)!);
        const sim = new ColosseumSim(matchup, { seed: record.seed, record: true, kits: { red: r.run.kit } });
        const events: ColosseumEvent[] = [];
        let fed = 0;
        const uses = record.uses ?? [];
        while (!sim.result) {
            const turn = sim.turns + 1;
            for (; fed < uses.length && uses[fed]!.turn <= turn; fed++) {
                expect(sim.useConsumable(uses[fed]!.turn, uses[fed]!.item, uses[fed]!.target, 'red')).toBeNull();
            }
            events.push(...sim.step());
        }
        return events;
    }

    it('offers a pouch as the third Spoils choice, the same on every read, into the pouch', () => {
        let r = fight(toPlacement(started()), 'red').receipt;
        while (armyPhase(r) !== 'spoils') r = pickOnce(r);
        const pouch = armySpoilsPouch(r);
        expect(pouch.count).toBe(C.pouchCount);
        expect(armySpoilsPouch(reload(r)!)).toEqual(pouch);
        const pieces = armySpoilsOffer(r);
        const taken = ok(takeArmySpoilsPouch(r, expectOf(r), undefined, TODAY)).receipt;
        expect(taken.run.items).toEqual([pouch]);
        expect(taken.run.kit).toEqual(r.run.kit);
        expect(armyPhase(taken)).not.toBe('spoils');
        expect(reload(taken)).toEqual(taken);
        // The pouch is the third choice: the pieces deal as they did.
        expect(armySpoilsOffer(taken)).toEqual(pieces);
        expect(takeArmySpoilsPouch(taken, expectOf(taken), undefined, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('sells stacks at Kecleon’s stall: the purse pays, each once, never below 0, and a full pouch swaps one', () => {
        // The stall opens before bout 3 (v2.1), after two wins.
        let r = started();
        for (let i = 0; i < 2; i++) r = fight(toPlacement(r), 'red').receipt;
        while (armyPhase(r) !== 'stall') {
            if (armyPhase(r) === 'spoils') r = ok(takeArmySpoils(r, expectOf(r), -1, undefined, TODAY)).receipt;
            else r = pickOnce(r);
        }
        expect(r.run.bout).toBe(2);
        expect(r.run.purse).toBe(250);
        const stacks = armyStallStacks(r);
        expect(stacks).toHaveLength(C.stallTokens);
        expect(armyStallStacks(reload(r)!)).toEqual(stacks);
        const price = stackPrice(stacks[0]!.item);
        expect(price).toBe(C.stallStackPrices[stacks[0]!.item.endsWith('_orb') ? 'orb' : 'seed']);
        const bought = ok(buyArmyStallStack(r, expectOf(r), 0, undefined, TODAY)).receipt;
        expect(bought.run.purse).toBe(250 - price);
        expect(bought.run.stallSpent).toBe(price);
        expect(bought.run.items).toEqual([stacks[0]]);
        expect(bought.stallBought).toEqual([C.stallPieces]);
        expect(reload(bought)).toEqual(bought);
        expect(buyArmyStallStack(bought, expectOf(bought), 0, undefined, TODAY)).toEqual({ ok: false, reason: 'item' });
        expect(buyArmyStallStack(bought, expectOf(bought), C.stallTokens, undefined, TODAY)).toEqual({ ok: false, reason: 'item' });
        // The purse never goes below 0.
        const poor = { ...r, run: { ...r.run, purse: price - 1 } };
        expect(buyArmyStallStack(poor, expectOf(poor), 0, undefined, TODAY)).toEqual({ ok: false, reason: 'price' });
        // A full pouch takes a fifth kind only in place of a stack.
        const others = (['blast_seed', 'sleep_seed', 'stun_seed', 'heal_seed', 'violent_seed', 'reviver_seed'] as const)
            .filter(item => item !== stacks[1]!.item)
            .slice(0, C.pouchSlots)
            .map(item => ({ item, count: 1 }));
        const full = { ...r, run: { ...r.run, items: others } };
        expect(buyArmyStallStack(full, expectOf(full), 1, undefined, TODAY)).toEqual({ ok: false, reason: 'item' });
        const swapped = ok(buyArmyStallStack(full, expectOf(full), 1, 0, TODAY)).receipt;
        expect(swapped.run.items?.[0]).toEqual(stacks[1]);
        expect(swapped.run.items).toHaveLength(C.pouchSlots);
    });

    it('saves a use before its turn, takes its token from the pouch, and caps the bout', () => {
        const sealed = sealedWith([{ item: 'blast_seed', count: 3 }, { item: 'slumber_orb', count: 1 }]);
        expect(armyUsePossible(sealed)).toBe(true);
        const bell = ok(useArmyConsumable(sealed, 31, { turn: 0, item: 'blast_seed', target: 'b0' }, bank, TODAY)).receipt;
        expect(bell.boutRecord?.uses).toEqual([{ turn: 0, item: 'blast_seed', target: 'b0' }]);
        expect(bell.run.items).toEqual([{ item: 'blast_seed', count: 2 }, { item: 'slumber_orb', count: 1 }]);
        expect(reload(bell)).toEqual(bell);
        // One a turn, and turns only forward.
        expect(useArmyConsumable(bell, 31, { turn: 0, item: 'blast_seed', target: 'b0' }, bank, TODAY)).toEqual({ ok: false, reason: 'stale' });
        const orb = ok(useArmyConsumable(bell, 31, { turn: 4, item: 'slumber_orb', target: { x: 12, y: 4 } }, bank, TODAY)).receipt;
        // The orb's stack is spent and leaves the pouch.
        expect(orb.run.items).toEqual([{ item: 'blast_seed', count: 2 }]);
        // `itemsPerBout` a bout: the third is refused, whatever is left in the pouch.
        expect(C.itemsPerBout).toBe(2);
        expect(armyUsePossible(orb)).toBe(false);
        expect(useArmyConsumable(orb, 31, { turn: 6, item: 'blast_seed', target: 'b0' }, bank, TODAY)).toEqual({ ok: false, reason: 'cap' });
        // Aimed where it cannot go, not in the pouch, or on another bout.
        expect(useArmyConsumable(bell, 31, { turn: 2, item: 'blast_seed', target: 'r0' }, bank, TODAY)).toEqual({ ok: false, reason: 'item' });
        expect(useArmyConsumable(bell, 31, { turn: 2, item: 'slumber_orb', target: 'b0' }, bank, TODAY)).toEqual({ ok: false, reason: 'item' });
        expect(useArmyConsumable(bell, 31, { turn: 2, item: 'slumber_orb', target: { x: 99, y: 0 } }, bank, TODAY)).toEqual({ ok: false, reason: 'item' });
        expect(useArmyConsumable(bell, 31, { turn: 2, item: 'sleep_seed', target: 'b0' }, bank, TODAY)).toEqual({ ok: false, reason: 'item' });
        expect(useArmyConsumable(bell, 32, { turn: 2, item: 'blast_seed', target: 'b0' }, bank, TODAY)).toEqual({ ok: false, reason: 'mismatch' });
        // No open bout, no use.
        const placed = toPlacement(started());
        expect(useArmyConsumable(placed, 31, { turn: 0, item: 'blast_seed', target: 'b0' }, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('cannot reach back: a use only ever goes past every turn watched, ordered or used', () => {
        const sealed = sealedWith([{ item: 'blast_seed', count: 4 }], 47);
        let r = ok(markArmyTurnSeen(sealed, 47, 1, TODAY)).receipt;
        r = ok(markArmyTurnSeen(r, 47, 2, TODAY)).receipt;
        expect(r.boutRecord?.seen).toBe(2);
        expect(reload(r)).toEqual(r);
        // Turn 2 is on screen: neither the bell nor turn 2 can take a use now.
        expect(useArmyConsumable(r, 47, { turn: 0, item: 'blast_seed', target: 'b0' }, bank, TODAY)).toEqual({ ok: false, reason: 'stale' });
        expect(useArmyConsumable(r, 47, { turn: 2, item: 'blast_seed', target: 'b0' }, bank, TODAY)).toEqual({ ok: false, reason: 'stale' });
        expect(markArmyTurnSeen(r, 47, 2, TODAY)).toEqual({ ok: false, reason: 'stale' });
        r = ok(useArmyConsumable(r, 47, { turn: 3, item: 'blast_seed', target: 'b0' }, bank, TODAY)).receipt;
        // The hop-in's bell rings before turn 4: one watermark moves both.
        r = ok(openArmyHopIn(r, 47, TODAY, 4)).receipt;
        r = ok(markArmyTurnSeen(r, 47, 4, TODAY)).receipt;
        expect(r.boutRecord?.seen).toBe(4);
        expect(r.boutRecord?.hop?.seen).toBe(4);
        expect(recordArmyHopOrder(r, 47, { turn: 4, id: 'r0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'stale' });
        // At one boundary the use is saved first, then the order; never the other way.
        const used = ok(useArmyConsumable(r, 47, { turn: 6, item: 'blast_seed', target: 'b0' }, bank, TODAY));
        expect(used.receipt.boutRecord?.uses?.map(u => u.turn)).toEqual([3, 6]);
        expect(ok(recordArmyHopOrder(used.receipt, 47, { turn: 6, id: 'r0', type: 'wait' }, TODAY)).receipt.boutRecord?.hop?.orders).toHaveLength(1);
        expect(recordArmyHopOrder(used.receipt, 47, { turn: 5, id: 'r0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'stale' });
        const ordered = ok(recordArmyHopOrder(r, 47, { turn: 5, id: 'r0', type: 'wait' }, TODAY)).receipt;
        expect(useArmyConsumable(ordered, 47, { turn: 5, item: 'blast_seed', target: 'b0' }, bank, TODAY)).toEqual({ ok: false, reason: 'stale' });
    });

    it('replays a use identically after a reload, and a bout with none plays as it did', () => {
        const sealed = sealedWith([{ item: 'blast_seed', count: 2 }], 52);
        const plain = replayUses(sealed);
        expect(plain).toEqual(replay(sealed).events);
        const used = ok(useArmyConsumable(sealed, 52, { turn: 0, item: 'blast_seed', target: 'b0' }, bank, TODAY)).receipt;
        const events = replayUses(used);
        const item = events.find(e => e.k === 'item');
        expect(item).toMatchObject({ k: 'item', item: 'blast_seed', side: 'red', targets: ['b0'] });
        expect(events).not.toEqual(plain);
        const back = reload(used)!;
        expect(back.boutRecord?.uses).toEqual(used.boutRecord?.uses);
        expect(replayUses(back)).toEqual(events);
    });

    it('keeps the pouch out of the bout: no grant mid-bout, and a full pouch is refused', () => {
        const sealed = sealedWith([{ item: 'heal_seed', count: 1 }]);
        expect(grantArmyItems(sealed, [{ item: 'blast_seed', count: 1 }], TODAY)).toEqual({ ok: false, reason: 'phase' });
        const placed = toPlacement(started());
        const four = (['blast_seed', 'sleep_seed', 'stun_seed', 'heal_seed'] as const).map(item => ({ item, count: 1 }));
        const full = ok(grantArmyItems(placed, four, TODAY)).receipt;
        expect(grantArmyItems(full, [{ item: 'totter_orb', count: 1 }], TODAY)).toEqual({ ok: false, reason: 'item' });
        expect(ok(grantArmyItems(full, [{ item: 'blast_seed', count: 2 }], TODAY)).receipt.run.items?.[0]).toEqual({ item: 'blast_seed', count: 3 });
    });

    it('rejects a forged pouch or use', () => {
        const sealed = sealedWith([{ item: 'blast_seed', count: 2 }, { item: 'slumber_orb', count: 1 }], 61);
        const used = ok(useArmyConsumable(sealed, 61, { turn: 1, item: 'blast_seed', target: 'b1' }, bank, TODAY)).receipt;
        expect(reload(used)).toEqual(used);
        const record = used.boutRecord!;
        const forged: [string, ArmyReceipt][] = [
            ['a token the pit does not offer', { ...used, run: { ...used.run, items: [{ item: 'warp_orb' as never, count: 1 }] } }],
            ['an empty stack', { ...used, run: { ...used.run, items: [{ item: 'blast_seed', count: 0 }] } }],
            ['one token in two stacks', { ...used, run: { ...used.run, items: [{ item: 'blast_seed', count: 1 }, { item: 'blast_seed', count: 1 }] } }],
            ['a pouch past its slots', { ...used, run: { ...used.run, items: (['blast_seed', 'sleep_seed', 'stun_seed', 'heal_seed', 'totter_orb'] as const).map(item => ({ item, count: 1 })) } }],
            ['a use of an unknown token', { ...used, boutRecord: { ...record, uses: [{ turn: 1, item: 'warp_orb' as never, target: 'b1' }] } }],
            ['a foe’s seed on the army', { ...used, boutRecord: { ...record, uses: [{ turn: 1, item: 'blast_seed', target: 'r0' }] } }],
            ['a seed aimed at a tile', { ...used, boutRecord: { ...record, uses: [{ turn: 1, item: 'blast_seed', target: { x: 1, y: 1 } }] } }],
            ['an orb outside the pit', { ...used, boutRecord: { ...record, uses: [{ turn: 1, item: 'slumber_orb', target: { x: 16, y: 1 } }] } }],
            ['two uses on one turn', { ...used, boutRecord: { ...record, uses: [record.uses![0]!, record.uses![0]!] } }],
            ['uses going back', { ...used, boutRecord: { ...record, uses: [{ ...record.uses![0]!, turn: 5 }, record.uses![0]!] } }],
            ['uses past the cap', { ...used, boutRecord: { ...record, uses: [0, 1, 2].map(turn => ({ ...record.uses![0]!, turn })) } }],
            ['a watermark that is not a turn', { ...used, boutRecord: { ...record, seen: -2 } }],
            ['a stack bought past the stall’s offers', { ...used, boutRecord: null, pick: 'stall', stallBought: [C.stallPieces + C.stallTokens] }],
        ];
        for (const [what, r] of forged) {
            expect(() => reload(r), what).toThrow();
        }
    });
});

describe('the Daily Card through the receipt (doc 64 §16.3)', () => {
    const DAY = TODAY.dayKey;
    const NEW_BANK = { ...bank, simVersion: 'f00dfeed' };

    /** The day's run at bout 1's screen, and the record its start wrote. */
    function dailyStarted(record: DailyRecord = EMPTY_DAILY_RECORD): { r: ArmyReceipt; record: DailyRecord } {
        const step = ok(startDailyRunReceipt(null, TODAY, record, bank, MONEY));
        return { r: toPlacement(step.receipt), record: step.daily! };
    }

    /** Play a daily run on `winners`, one per bout, the seal always given a seed of the caller's. */
    function playDaily(winners: readonly (ColosseumSide | null)[]): { r: ArmyReceipt; record: DailyRecord; sealed: ArmyReceipt[] } {
        let { r, record } = dailyStarted();
        const sealed: ArmyReceipt[] = [];
        for (const w of winners) {
            r = toPlacement(r);
            const open = ok(sealArmyBout(r, expectOf(r), { seed: 77 }, bank, TODAY)).receipt;
            sealed.push(open);
            const step = ok(settleArmyBout(open, open.boutRecord!.seed, w, bank, TODAY, record));
            r = step.receipt;
            record = step.daily!;
        }
        return { r, record, sealed };
    }

    it('starts on the day\'s seed for the usual fee, and spends the attempt in the same step', () => {
        const step = ok(startDailyRunReceipt(null, TODAY, EMPTY_DAILY_RECORD, bank, MONEY));
        expect(step.moneyDelta).toBe(-C.entryFee);
        expect(step.day.net).toBe(-C.entryFee);
        expect(step.receipt).toEqual({ ...entered(dailyRunSeed(DAY)), daily: { dayKey: DAY, outcomes: [] } });
        expect(step.daily).toEqual({ day: { dayKey: DAY, code: bank.simVersion.slice(0, 4).toUpperCase(), outcomes: [] }, best: null });
        expect(reload(step.receipt)).toEqual(step.receipt);
    });

    it('is taken once a day, and a refused start says why', () => {
        const { r, record } = dailyStarted();
        expect(startDailyRunReceipt(r, TODAY, record, bank, MONEY)).toEqual({ ok: false, reason: 'liveRun' });
        expect(startDailyRunReceipt(started(), TODAY, EMPTY_DAILY_RECORD, bank, MONEY)).toEqual({ ok: false, reason: 'liveRun' });
        const over = ok(cashOutArmyRun(r, expectOf(r), TODAY, record));
        expect(startDailyRunReceipt(over.receipt, TODAY, over.daily!, bank, MONEY)).toEqual({ ok: false, reason: 'dailySpent' });
        // A normal run in between overwrites the receipt, not the record.
        const normal = ok(startArmyRunReceipt(over.receipt, TODAY, 5, bank, MONEY)).receipt;
        expect(normal.daily).toBeUndefined();
        const after = ok(cashOutArmyRun(normal, expectOf(normal), TODAY));
        expect(after.daily).toBeUndefined();
        expect(startDailyRunReceipt(after.receipt, TODAY, over.daily!, bank, MONEY)).toEqual({ ok: false, reason: 'dailySpent' });
        const tomorrow = { dayKey: '2026-10-30', net: 0 };
        expect(ok(startDailyRunReceipt(after.receipt, tomorrow, over.daily!, bank, MONEY)).receipt.runSeed).toBe(dailyRunSeed('2026-10-30'));
        // The checks it shares with a normal run.
        expect(startDailyRunReceipt(null, { ...TODAY, net: C.dailyNetWinCap }, EMPTY_DAILY_RECORD, bank, MONEY)).toEqual({ ok: false, reason: 'gateClosed' });
        expect(startDailyRunReceipt(null, TODAY, EMPTY_DAILY_RECORD, bank, C.entryFee - 1)).toEqual({ ok: false, reason: 'fee' });
        expect(startDailyRunReceipt(null, TODAY, EMPTY_DAILY_RECORD, { ...bank, rows: [] }, MONEY)).toEqual({ ok: false, reason: 'card' });
    });

    it('seals the day\'s own bout seeds, whatever seed the caller brings, and records every outcome', () => {
        const { r, record, sealed } = playDaily(['red', null, 'red', 'blue', 'red', 'red']);
        expect(sealed.map(s => s.boutRecord!.seed)).toEqual(sealed.map((_, b) => dailyBoutSeed(dailyRunSeed(DAY), b)));
        for (const s of sealed) expect(reload(s)).toEqual(s);
        expect(reload(r)).toEqual(r);
        expect(r.daily!.outcomes).toEqual(['W', 'D', 'W', 'L', 'W', 'W']);
        expect(record.day).toMatchObject({ dayKey: DAY, outcomes: ['W', 'D', 'W', 'L', 'W', 'W'], end: 'champion', paid: r.run.payout });
        expect(record.best).toEqual(record.day);
        const first = dailyStarted().r;
        expect(sealArmyBout(first, expectOf(first), { seed: Number.NaN }, bank, TODAY).ok).toBe(true);
    });

    it('shows the attempt in play after each bout', () => {
        const { record } = playDaily(['blue', 'red']);
        expect(record.day).toMatchObject({ outcomes: ['L', 'W'] });
        expect(record.day!.end).toBeUndefined();
        expect(record.best).toBeNull();
    });

    it('gives the attempt back with the fee when the card is called off, the best day kept', () => {
        const best = { dayKey: '2026-10-01', code: 'AAAA', outcomes: ['W' as const], end: 'cashOut' as const, paid: 50 };
        const before = finishDaily(EMPTY_DAILY_RECORD, best);
        const { r, record } = dailyStarted(before);
        const off = ok(callOffArmyRun(r, NEW_BANK, TODAY, record));
        expect(off.moneyDelta).toBe(C.entryFee);
        expect(off.daily).toEqual({ day: null, best });
        expect(reload(off.receipt)).toEqual(off.receipt);
        expect(startDailyRunReceipt(off.receipt, off.day, off.daily!, NEW_BANK, MONEY).ok).toBe(true);
    });

    it('never settles or ends without the save\'s record: the best day would be lost', () => {
        const { r } = dailyStarted();
        expect(() => cashOutArmyRun(r, expectOf(r), TODAY)).toThrow();
        expect(() => callOffArmyRun(r, NEW_BANK, TODAY)).toThrow();
    });

    it('rejects a forged marker or seed', () => {
        const { r: won } = playDaily(['red']);
        const { r: lost, sealed } = playDaily(['red', 'blue']);
        const open = sealed[1]!;
        const daily = (outcomes: unknown, dayKey: unknown = DAY) => ({ dayKey, outcomes }) as never;
        const forged: [string, ArmyReceipt][] = [
            ['another day\'s marker', { ...won, daily: daily(['W'], '2026-10-30') }],
            ['a day that is not one', { ...won, daily: daily(['W'], 'today') }],
            ['a run seed of the player\'s choosing', { ...won, runSeed: RUN_SEED }],
            ['a normal run dressed as the day\'s', { ...started(), daily: daily([]) }],
            ['a bout seed of the player\'s choosing', { ...open, boutRecord: { ...open.boutRecord!, seed: 77 } }],
            ['a bout seed of another bout', { ...open, boutRecord: { ...open.boutRecord!, seed: dailyBoutSeed(open.runSeed, 0) } }],
            ['fewer outcomes than bouts', { ...won, daily: daily([]) }],
            ['more outcomes than bouts', { ...won, daily: daily(['W', 'W']) }],
            ['a loss with every heart left', { ...won, daily: daily(['L']) }],
            ['a loss written as a win', { ...lost, daily: daily(['W', 'W']) }],
            ['a loss moved to another bout', { ...lost, daily: daily(['L', 'W']) }],
            ['a draw written as a win', { ...won, last: { ...won.last!, outcome: 'draw', winner: null } }],
            ['outcomes with no last bout', { ...won, pick: null, last: null }],
            ['an outcome that does not exist', { ...won, daily: daily(['X']) }],
            ['outcomes that are no list', { ...won, daily: daily('W') }],
            ['a marker with more on it', { ...won, daily: { ...won.daily!, paid: 1 } as never }],
            ['no marker where one is claimed', { ...won, daily: null as never }],
        ];
        for (const honest of [won, lost, open]) expect(reload(honest)).toEqual(honest);
        for (const [what, r] of forged) expect(() => reload(r), what).toThrow();
    });

    it('leaves a normal run\'s steps without a marker or a record', () => {
        const { r, steps } = playRun(W(6));
        expect(r.daily).toBeUndefined();
        for (const step of steps) expect(Object.keys(step).sort()).toEqual(['day', 'moneyDelta', 'receipt']);
        expect(writeArmyReceipt(r)).not.toContain('daily');
    });

    it('stages the recruit before the Final as a legal receipt, and only from between bouts of a normal run', () => {
        const sizes = new Set<number>();
        for (const seed of [1, 2, 3, 4, 5, 20261224]) {
            const r = ok(stageLastRecruit(started(seed), bank, TODAY)).receipt;
            expect(armyPhase(r)).toBe('recruit');
            expect(r.run.bout).toBe(FINAL_BOUT);
            expect(r.run.army).toHaveLength(FINAL_BOUT);
            // What a reload would check.
            expect(readArmyReceipt({ [COLOSSEUM_ARMY_RUN_KEY]: writeArmyReceipt(r) })).toEqual(r);
            const { offers, defeated } = armyRecruitOffer(r, bank);
            sizes.add(offers.length + defeated.length);
        }
        // The longest pick the picker has to hold.
        expect(Math.max(...sizes)).toBe(8);
        // An earlier stop: the recruit before bout 5, two picks from the stall.
        const early = ok(stageLastRecruit(started(), bank, TODAY, 4)).receipt;
        expect([armyPhase(early), early.run.bout, armyStallOpen(early.run)]).toEqual(['recruit', 4, true]);
        const sealed = ok(sealArmyBout(started(), expectOf(started()), { seed: 7 }, bank, TODAY)).receipt;
        expect(stageLastRecruit(sealed, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        expect(stageLastRecruit(entered(), bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });
});

describe('one of the player\'s own Pokémon takes a pick (§15)', () => {
    /** Small, never in the bank, so never on a card and with no moves but its own. */
    const lechonk = (patch: Partial<OwnEntry> = {}): OwnEntry => ({
        id: 'roster-7',
        species: 'Lechonk',
        moves: ['Tackle', 'Tail Whip', 'Disarming Voice', 'Echoed Voice'],
        nickname: 'Truffle',
        ...patch,
    });
    const bring = (r: ArmyReceipt, entry = lechonk()) => chooseArmyOwn(r, expectOf(r), entry, bank, TODAY);
    const member = { species: 'Lechonk', from: 'own', own: { id: 'roster-7', moves: lechonk().moves, nickname: 'Truffle' } };

    /** The receipt as saved, with its one own member edited by hand. */
    const forged = (r: ArmyReceipt, edit: (m: Record<string, unknown>, own: Record<string, unknown>) => void): string => {
        const copy = JSON.parse(writeArmyReceipt(r)) as { run: { army: Record<string, unknown>[] } };
        const m = copy.run.army.find(a => a['from'] === 'own')!;
        edit(m, m['own'] as Record<string, unknown>);
        return JSON.stringify(copy);
    };
    const read = (value: string) => readArmyReceipt({ [COLOSSEUM_ARMY_RUN_KEY]: value });

    it('as the starter: the army\'s first, no Poké moved, and on to bout 1', () => {
        const r = entered();
        const step = ok(bring(r));
        expect(step.moneyDelta).toBe(0);
        expect(step.receipt).toMatchObject({ rev: r.rev + 1, pick: null, run: { bout: 0, army: [member] } });
        expect(armyPhase(step.receipt)).toBe('place');
        expect(reload(step.receipt)).toEqual(step.receipt);
        // The seal's "every member has moves" check passes for a species outside the bank.
        const settled = fight(step.receipt, 'red').receipt;
        expect(armyPhase(settled)).toBe('recruit');
    });

    it('as a recruit: beside the starter, then the Spoils after a win and straight on after a loss', () => {
        for (const winner of ['red', 'blue'] as const) {
            const r = fight(started(), winner).receipt;
            const plain = ok(recruitArmy(r, expectOf(r), { kind: 'offer', index: 0 }, bank, TODAY)).receipt;
            const after = ok(bring(r)).receipt;
            expect(after.run.army).toEqual([r.run.army[0], member]);
            expect(armyPhase(after)).toBe(armyPhase(plain));
            expect(reload(after)).toEqual(after);
        }
    });

    it('once a run: a second is refused, and Marowak\'s offers go on', () => {
        const r = fight(ok(bring(entered())).receipt, 'red').receipt;
        expect(bring(r, lechonk({ id: 'roster-8', species: 'Fidough' }))).toEqual({ ok: false, reason: 'pick' });
        expect(ok(recruitArmy(r, expectOf(r), plainRecruit(r), bank, TODAY)).receipt.run.army).toHaveLength(2);
    });

    it('is refused stale, out of phase, for any rule it breaks, and on a Daily Card', () => {
        const r = entered();
        expect(chooseArmyOwn(r, { id: r.id, rev: r.rev + 1 }, lechonk(), bank, TODAY)).toEqual({ ok: false, reason: 'stale' });
        const placed = started();
        expect(bring(placed)).toEqual({ ok: false, reason: 'phase' });
        expect(armyOwnPick(placed, bank)).toBeNull();
        expect(bring(r, lechonk({ species: 'Garchomp' }))).toEqual({ ok: false, reason: 'pick' });
        expect(bring(r, lechonk({ species: 'Mewtwo' }))).toEqual({ ok: false, reason: 'pick' });
        expect(bring(r, lechonk({ moves: ['Tail Whip'] }))).toEqual({ ok: false, reason: 'pick' });
        // The rules are asked of this run's own army and card.
        expect(armyOwnPick(r, bank)).toEqual({ bout: 0, army: [], card: cardSpecies(armyCard(r, bank)!) });
        const daily = ok(startDailyRunReceipt(null, TODAY, EMPTY_DAILY_RECORD, bank, MONEY)).receipt;
        expect(armyOwnPick(daily, bank)).toBeNull();
        expect(bring(daily)).toEqual({ ok: false, reason: 'pick' });
    });

    it('leaves its species out of every later offer', () => {
        const recruit = fight(started(), null).receipt;
        // What the plain run is offered after bout 2: brought after bout 1 instead.
        const offered = armyRecruitOffer(fight(toPlacement(recruit), null).receipt, bank).offers.map(o => o.species);
        for (const species of offered) {
            const brought = ok(bring(recruit, lechonk({ species }))).receipt;
            const { offers } = armyRecruitOffer(fight(toPlacement(brought), null).receipt, bank);
            expect(offers.map(o => o.species)).not.toContain(species);
        }
        expect(offered).toHaveLength(C.recruitOffers);
    });

    it('replays the sealed bout from the copy, after the roster entry changed', () => {
        const entry = lechonk({ arrivedAs: { id: 'lechonk', name: 'Lechonk' }, look: 1 });
        const placed = ok(bring(entered(), entry)).receipt;
        const sealed = ok(sealArmyBout(placed, expectOf(placed), { seed: 4242 }, bank, TODAY)).receipt;
        const first = replay(sealed);
        const saved = writeArmyReceipt(sealed);
        entry.species = 'Oinkologne';
        entry.moves.splice(0, 4, 'Body Slam');
        entry.arrivedAs!.name = 'Changed';
        expect(writeArmyReceipt(sealed)).toBe(saved);
        expect(replay(read(saved)!)).toEqual(first);
    });

    it('still reads after the rules were tuned under a run in progress', () => {
        const tuned = C as { ownPerRun: number; ownSizeBelow: { small: number; mid: number } };
        const shipped = { ownPerRun: tuned.ownPerRun, ownSizeBelow: tuned.ownSizeBelow };
        const r = ok(bring(entered())).receipt;
        try {
            Object.assign(tuned, { ownPerRun: 0, ownSizeBelow: { small: 1, mid: 1 } });
            expect(reload(r)).toEqual(r);
            expect(bring(entered())).toEqual({ ok: false, reason: 'pick' });
        } finally {
            Object.assign(tuned, shipped);
        }
    });

    it('reads a receipt from before the field, byte for byte as it was', () => {
        const old = writeArmyReceipt(fight(started(), 'red').receipt);
        expect(old).not.toContain('own');
        expect(writeArmyReceipt(read(old)!)).toBe(old);
    });

    it('refuses a forged copy', () => {
        const r = ok(bring(entered(), lechonk({ look: 1, arrivedAs: { id: 'a', name: 'A' } }))).receipt;
        expect(read(forged(r, () => undefined))).toEqual(r);
        const forgeries: Record<string, (m: Record<string, unknown>, own: Record<string, unknown>) => void> = {
            'no copy': m => delete m['own'],
            'a copy on a starter': m => (m['from'] = 'starter'),
            'a copy that is no object': m => (m['own'] = ['Tackle']),
            'no moves': (_, own) => (own['moves'] = []),
            'five moves': (_, own) => (own['moves'] = ['Tackle', 'Growl', 'Tail Whip', 'Ember', 'Cut']),
            'one move twice': (_, own) => (own['moves'] = ['Tackle', 'Tackle']),
            'one move twice, spelled another way': (_, own) => (own['moves'] = ['Tackle', 'tackle']),
            'an unknown move': (_, own) => (own['moves'] = ['Tackle', 'Win The Run']),
            'a move that is no string': (_, own) => (own['moves'] = [7]),
            'no id': (_, own) => delete own['id'],
            'a name too long': (_, own) => (own['nickname'] = 'x'.repeat(101)),
            'a name that is no string': (_, own) => (own['nickname'] = { a: 1 }),
            'an unbounded form': (_, own) => (own['arrivedAs'] = { id: 'a', name: 'x'.repeat(101) }),
            'a form with more on it': (_, own) => (own['arrivedAs'] = { id: 'a', name: 'A', level: 100 }),
            'a look out of range': (_, own) => (own['look'] = 10),
            'spots out of range': (_, own) => (own['spotSeed'] = 0),
            'a level of its own': (_, own) => (own['level'] = 100),
            'a held item on the member': m => (m['heldItem'] = 'choice_band'),
        };
        for (const [name, edit] of Object.entries(forgeries)) expect(() => read(forged(r, edit)), name).toThrow();
    });
});
