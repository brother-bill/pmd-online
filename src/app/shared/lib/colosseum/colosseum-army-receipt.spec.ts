import { BALANCE } from '../../config/balance.config';
import { shippedBank } from '../../../../testing/colosseum/shipped-bank';
import { armyBodies, armyMatchup, draftOffers } from './colosseum-army';
import {
    COLOSSEUM_ARMY_RUN_KEY,
    COLOSSEUM_DISCARDED_RUN_KEY,
    armyCard,
    armyDraftOffer,
    armyHopInOffer,
    armyNextOpponent,
    armyPhase,
    armyRecruitOffer,
    armySpoilsOffer,
    armySpoilsPouch,
    armyStallOffer,
    armyStallStacks,
    armyUsePossible,
    buyArmyStallPiece,
    buyArmyStallStack,
    callOffArmyRun,
    cashOutArmyRun,
    closeArmyStall,
    draftArmy,
    grantArmyItems,
    markArmyHopSeen,
    markArmyTurnSeen,
    musterArmy,
    openArmyHopIn,
    readArmyReceipt,
    recordArmyHopOrder,
    recruitArmy,
    sealArmyBout,
    settleArmyBout,
    startArmyRunReceipt,
    takeArmySpoils,
    takeArmySpoilsPouch,
    useArmyConsumable,
    writeArmyReceipt,
    type ArmyReceipt,
    type ArmySeal,
    type ArmyStep,
    type ArmyStepResult,
    type ColosseumDay,
} from './colosseum-army-receipt';
import { cardSpecies, drawOpponents } from './colosseum-opponents';
import { ColosseumSim, spawnTiles } from './colosseum-sim';
import { stackPrice } from './colosseum-consumables';
import type { ColosseumEvent, ColosseumSide, ConsumableUse } from './colosseum-types';

const C = BALANCE.colosseum;
const bank = shippedBank();
const TODAY: ColosseumDay = { dayKey: '2026-10-28', net: 0 };
const RUN_SEED = 1234;

function ok(result: ArmyStepResult): ArmyStep {
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    return result.step;
}

const expectOf = (r: ArmyReceipt) => ({ id: r.id, rev: r.rev });

function started(seed = RUN_SEED, day = TODAY): ArmyReceipt {
    return ok(startArmyRunReceipt(null, day, seed, bank)).receipt;
}

function drafted(seed = RUN_SEED): ArmyReceipt {
    const r = started(seed);
    return ok(draftArmy(r, expectOf(r), [0, 1, 2], bank, TODAY)).receipt;
}

/**
 * Resolve every pick between bouts the plain way (the first recruit offer,
 * the default muster, the first Spoils piece, the stall shut) until the run
 * is at placement or over.
 */
function toPlacement(r: ArmyReceipt): ArmyReceipt {
    for (let guard = 0; guard < 10; guard++) {
        const e = expectOf(r);
        switch (armyPhase(r)) {
            case 'recruit':
                r = ok(recruitArmy(r, e, { kind: 'offer', index: 0 }, bank, TODAY)).receipt;
                break;
            case 'muster':
                r = ok(musterArmy(r, e, undefined, TODAY)).receipt;
                break;
            case 'spoils':
                r = ok(takeArmySpoils(r, e, 0, r.run.kit.length >= C.kitSlots ? 0 : undefined, TODAY)).receipt;
                break;
            case 'stall':
                r = ok(closeArmyStall(r, e, TODAY)).receipt;
                break;
            default:
                return r;
        }
    }
    throw new Error('stuck between bouts');
}

/** Seal the next bout and settle it on `winner`; returns the settle's step. */
function fight(r: ArmyReceipt, winner: ColosseumSide | null, seal: Partial<ArmySeal> = {}, day = TODAY): ArmyStep {
    const seed = seal.seed ?? 1000 + r.run.bout;
    const sealed = ok(sealArmyBout(r, expectOf(r), { ...seal, seed }, bank, day)).receipt;
    return ok(settleArmyBout(sealed, seed, winner, day));
}

/** Play the card from a drafted run, one winner per bout, every pick the plain way. */
function playRun(winners: readonly (ColosseumSide | null)[], betOnFinal = false, day = TODAY): { r: ArmyReceipt; steps: ArmyStep[] } {
    let r = drafted();
    const steps: ArmyStep[] = [];
    for (const w of winners) {
        if (r.run.over) break;
        r = toPlacement(r);
        const step = fight(r, w, { finalBet: betOnFinal && r.run.bout === C.bouts - 1 && r.run.purse > 0 }, day);
        steps.push(step);
        r = step.receipt;
    }
    return { r, steps };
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

describe('starting a v2 run (doc 64 v2 §1.5, §5)', () => {
    it('is free: no Poké moves, the purse is 0, the draft is open, the card is the seed’s', () => {
        const step = ok(startArmyRunReceipt(null, TODAY, RUN_SEED, bank));
        expect(step.moneyDelta).toBe(0);
        expect(step.day).toEqual(TODAY);
        const r = step.receipt;
        expect(r).toMatchObject({ id: 1, rev: 0, runSeed: RUN_SEED, simVersion: bank.simVersion, pick: 'draft', paid: false });
        expect(r.run).toMatchObject({ purse: 0, hearts: C.hearts, bout: 0, army: [] });
        expect(r.card).toEqual(drawOpponents(bank, RUN_SEED));
        expect(armyPhase(r)).toBe('draft');
        expect(COLOSSEUM_ARMY_RUN_KEY).toBe('colosseum.run.v2');
        expect(COLOSSEUM_ARMY_RUN_KEY).not.toBe(COLOSSEUM_DISCARDED_RUN_KEY);
    });

    it('is refused while the last run is unpaid, and numbers the next one', () => {
        const live = started();
        expect(startArmyRunReceipt(live, TODAY, 5, bank)).toEqual({ ok: false, reason: 'liveRun' });
        const paid = ok(cashOutArmyRun(live, expectOf(live), TODAY)).receipt;
        expect(ok(startArmyRunReceipt(paid, TODAY, 5, bank)).receipt.id).toBe(2);
    });

    it('closes at the daily cap, and a run already going still pays in full', () => {
        expect(startArmyRunReceipt(null, { ...TODAY, net: C.dailyNetWinCap }, 1, bank)).toEqual({ ok: false, reason: 'gateClosed' });
        const nearly = { ...TODAY, net: C.dailyNetWinCap - 100 };
        expect(startArmyRunReceipt(null, nearly, 1, bank).ok).toBe(true);
        const { steps } = playRun(W(8), false, nearly);
        const last = steps.at(-1)!;
        expect(last.moneyDelta).toBe(4_200);
        expect(last.day.net).toBe(nearly.net + 4_200);
        expect(startArmyRunReceipt(last.receipt, last.day, 2, bank)).toEqual({ ok: false, reason: 'gateClosed' });
    });

    it('needs a bank that deals a whole card', () => {
        const thin = { ...bank, rows: bank.rows.filter(r => r.matchup.bout !== 8) };
        expect(startArmyRunReceipt(null, TODAY, 1, thin)).toEqual({ ok: false, reason: 'card' });
    });
});

describe('the draft and recruits through the receipt', () => {
    it('offers the same six on every read, and takes three distinct ones', () => {
        const r = started();
        const offers = armyDraftOffer(r, bank);
        expect(offers).toEqual(draftOffers(bank, RUN_SEED, cardSpecies(armyCard(r, bank)!)));
        expect(armyDraftOffer(reload(r)!, bank)).toEqual(offers);
        const e = expectOf(r);
        expect(draftArmy(r, e, [0, 1], bank, TODAY)).toEqual({ ok: false, reason: 'pick' });
        expect(draftArmy(r, e, [0, 0, 1], bank, TODAY)).toEqual({ ok: false, reason: 'pick' });
        expect(draftArmy(r, e, [0, 1, 9], bank, TODAY)).toEqual({ ok: false, reason: 'pick' });
        expect(draftArmy(r, { ...e, rev: e.rev + 1 }, [0, 1, 2], bank, TODAY)).toEqual({ ok: false, reason: 'stale' });
        const d = ok(draftArmy(r, e, [5, 0, 3], bank, TODAY)).receipt;
        expect(d.run.army.map(s => s.species)).toEqual([offers[5]!.species, offers[0]!.species, offers[3]!.species]);
        expect(armyPhase(d)).toBe('place');
        expect(draftArmy(d, expectOf(d), [0, 1, 2], bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('offers the beaten foes after a win, only the three after a loss, and recruits the same offers after a reload', () => {
        const won = fight(drafted(), 'red').receipt;
        expect(armyPhase(won)).toBe('recruit');
        const after = armyRecruitOffer(won, bank);
        expect(after.offers).toHaveLength(C.recruitOffers);
        expect(after.defeated.length).toBeGreaterThan(0);
        expect(armyRecruitOffer(reload(won)!, bank)).toEqual(after);
        const lost = fight(drafted(), 'blue').receipt;
        expect(lost.run.hearts).toBe(C.hearts - 1);
        expect(armyRecruitOffer(lost, bank).defeated).toEqual([]);
        const foe = after.defeated[0]!;
        const took = ok(recruitArmy(won, expectOf(won), { kind: 'defeated', species: foe.species }, bank, TODAY)).receipt;
        expect(took.run.army.at(-1)).toMatchObject({ species: foe.species, from: 'defeated' });
        expect(recruitArmy(lost, expectOf(lost), { kind: 'defeated', species: foe.species }, bank, TODAY)).toEqual({ ok: false, reason: 'pick' });
    });

    it('fills the army cap at every bout: recruit, then muster, then Spoils after a win', () => {
        const won = fight(drafted(), 'red').receipt;
        const recruited = ok(recruitArmy(won, expectOf(won), { kind: 'offer', index: 1 }, bank, TODAY)).receipt;
        expect(armyPhase(recruited)).toBe('muster');
        const mustered = ok(musterArmy(recruited, expectOf(recruited), undefined, TODAY)).receipt;
        expect(armyBodies(mustered.run.army)).toBe(C.armyCap[1]);
        expect(armyPhase(mustered)).toBe('spoils');
        const spoils = armySpoilsOffer(mustered);
        expect(spoils).toHaveLength(C.spoilsPieces);
        expect(new Set(spoils.map(p => p.template + JSON.stringify(p.affixes))).size).toBe(C.spoilsPieces);
        expect(armySpoilsOffer(reload(mustered)!)).toEqual(spoils);
        const taken = ok(takeArmySpoils(mustered, expectOf(mustered), 1, undefined, TODAY)).receipt;
        expect(taken.run.kit).toEqual([spoils[1]]);
        expect(armyPhase(taken)).toBe('place');
        // Skipping the recruit sends every free slot to reinforcements.
        const skipped = ok(recruitArmy(won, expectOf(won), { kind: 'skip' }, bank, TODAY)).receipt;
        expect(armyPhase(skipped)).toBe('muster');
        expect(ok(musterArmy(skipped, expectOf(skipped), undefined, TODAY)).receipt.run.army).toHaveLength(3);
    });

    it('opens the stall before bouts 4 and 7, priced from the purse, each piece once', () => {
        let r = drafted();
        for (let i = 0; i < 3; i++) r = fight(toPlacement(r), 'red').receipt;
        // Recruit, muster, Spoils... then the stall before bout 4.
        while (armyPhase(r) !== 'stall') {
            const e = expectOf(r);
            if (armyPhase(r) === 'spoils') r = ok(takeArmySpoils(r, e, -1, undefined, TODAY)).receipt;
            else r = toPlacementOnce(r);
        }
        expect(r.run.bout).toBe(3);
        expect(r.run.purse).toBe(350);
        const offer = armyStallOffer(r);
        expect(offer).toHaveLength(C.stallPieces);
        expect(armyStallOffer(reload(r)!)).toEqual(offer);
        const price = (i: number) => C.stallPrices[offer[i]!.rarity as 'common' | 'uncommon' | 'rare'];
        const cheap = offer.findIndex(p => p.rarity !== 'legendary' && C.stallPrices[p.rarity as 'common'] <= r.run.purse);
        expect(cheap).toBeGreaterThanOrEqual(0);
        const bought = ok(buyArmyStallPiece(r, expectOf(r), cheap, undefined, TODAY)).receipt;
        expect(bought.run.purse).toBe(350 - price(cheap));
        expect(bought.run.kit.at(-1)).toEqual(offer[cheap]);
        expect(bought.stallBought).toEqual([cheap]);
        expect(reload(bought)).toEqual(bought);
        expect(buyArmyStallPiece(bought, expectOf(bought), cheap, undefined, TODAY)).toEqual({ ok: false, reason: 'piece' });
        // The purse never goes below 0.
        const poor = { ...r, run: { ...r.run, purse: price(cheap) - 1 } };
        expect(buyArmyStallPiece(poor, expectOf(poor), cheap, undefined, TODAY)).toEqual({ ok: false, reason: 'price' });
        const shut = ok(closeArmyStall(r, expectOf(r), TODAY)).receipt;
        expect(armyPhase(shut)).toBe('place');
    });
});

/** One pick of `toPlacement` (the stall spec stops at the stall). */
function toPlacementOnce(r: ArmyReceipt): ArmyReceipt {
    const e = expectOf(r);
    if (armyPhase(r) === 'recruit') return ok(recruitArmy(r, e, { kind: 'offer', index: 0 }, bank, TODAY)).receipt;
    if (armyPhase(r) === 'muster') return ok(musterArmy(r, e, undefined, TODAY)).receipt;
    throw new Error(`unexpected ${armyPhase(r)}`);
}

describe('hearts, cash out and the Final through the receipt', () => {
    it('pays a flawless run 4,200, with the Final bet 6,900, once, with `paid` in the same step', () => {
        for (const [bet, payout] of [[false, 4_200], [true, 6_900]] as const) {
            const { r, steps } = playRun(W(8), bet);
            expect(steps).toHaveLength(8);
            expect(steps.slice(0, 7).every(s => s.moneyDelta === 0)).toBe(true);
            const last = steps.at(-1)!;
            expect(last.moneyDelta).toBe(payout);
            expect(last.day.net).toBe(payout);
            expect(r).toMatchObject({ paid: true, boutRecord: null, pick: null });
            expect(r.run).toMatchObject({ over: true, endReason: 'champion', payout });
            expect(r.last?.bet).toBe(bet ? true : undefined);
            expect(settleArmyBout(r, 1007, 'red', TODAY)).toEqual({ ok: false, reason: 'phase' });
            expect(cashOutArmyRun(r, expectOf(r), TODAY)).toEqual({ ok: false, reason: 'phase' });
        }
    });

    it('ends when the hearts run out, keeping half the purse', () => {
        const { r, steps } = playRun(['red', 'blue', 'red', 'blue', 'blue']);
        expect(steps).toHaveLength(5);
        expect(r.run).toMatchObject({ over: true, endReason: 'hearts', hearts: 0, purse: 250, payout: 125 });
        expect(steps.at(-1)!.moneyDelta).toBe(125);
    });

    it('takes the whole purse on a lost Final bet, whatever the hearts, and pushes it on a draw', () => {
        expect(playRun([...W(7), 'blue'], true).r.run).toMatchObject({ endReason: 'betLost', payout: 0, hearts: 2 });
        expect(playRun([...W(7), null], true).r.run).toMatchObject({ endReason: 'finalDrawn', payout: 2_700 });
        expect(playRun([...W(7), 'blue'], false).r.run).toMatchObject({ endReason: 'finalLost', payout: 2_700 });
    });

    it('cashes out between bouts only, never inside a sealed one', () => {
        const r = toPlacement(playRun(W(3)).r);
        const sealed = ok(sealArmyBout(r, expectOf(r), { seed: 5 }, bank, TODAY)).receipt;
        expect(cashOutArmyRun(sealed, expectOf(sealed), TODAY)).toEqual({ ok: false, reason: 'phase' });
        const out = ok(cashOutArmyRun(r, expectOf(r), TODAY));
        expect(out.moneyDelta).toBe(350);
        expect(out.receipt.run).toMatchObject({ endReason: 'cashOut', payout: 350 });
        expect(cashOutArmyRun(out.receipt, expectOf(out.receipt), TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('offers the bet on the Final only, on a purse above 0', () => {
        const early = toPlacement(drafted());
        expect(sealArmyBout(early, expectOf(early), { seed: 1, finalBet: true }, bank, TODAY)).toEqual({ ok: false, reason: 'bet' });
        const broke = toPlacement(playRun([null, null, null, null, null, null, null]).r);
        expect(broke.run.bout).toBe(C.bouts - 1);
        expect(sealArmyBout(broke, expectOf(broke), { seed: 1, finalBet: true }, bank, TODAY)).toEqual({ ok: false, reason: 'bet' });
        const final = toPlacement(playRun(W(7)).r);
        const sealed = ok(sealArmyBout(final, expectOf(final), { seed: 1, finalBet: true }, bank, TODAY)).receipt;
        expect(sealed.boutRecord?.finalBet).toEqual({ stake: 2_700 });
    });
});

describe('a reload replays the sealed bout (§1.5 R11)', () => {
    it('reads back the seed, the formation and the orders, and the bout plays the same; it settles once', () => {
        const r = toPlacement(drafted());
        const pit = armyMatchup(bank, r.run.army, armyNextOpponent(r, bank)!).pit;
        // A placed formation: the default tiles, back to front (unpriced, kept as placed).
        const formation = spawnTiles(armyBodies(r.run.army), pit, 'red').reverse();
        const seed = 0x5eed;
        const sealed = ok(sealArmyBout(r, expectOf(r), { seed, formation }, bank, TODAY)).receipt;
        const opened = ok(openArmyHopIn(sealed, seed, TODAY, 2)).receipt;
        const ordered = ok(recordArmyHopOrder(opened, seed, { turn: 2, id: 'r0', type: 'wait' }, TODAY)).receipt;
        const back = reload(ordered)!;
        expect(back).toEqual(ordered);
        expect(back.boutRecord).toMatchObject({ seed, formation, bout: 0 });
        // The sealed bout cannot be resealed with another seed or a new placement.
        expect(sealArmyBout(back, expectOf(back), { seed: 1 }, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const first = replay(ordered);
        const again = replay(back);
        expect(again).toEqual(first);
        const settled = ok(settleArmyBout(back, seed, again.winner, TODAY)).receipt;
        expect(settled.last).toMatchObject({ bout: 0, winner: again.winner });
        expect(settleArmyBout(settled, seed, again.winner, TODAY)).toEqual({ ok: false, reason: 'phase' });
        expect(settleArmyBout(back, seed + 1, again.winner, TODAY)).toEqual({ ok: false, reason: 'mismatch' });
    });

    it('keeps the Final bet sealed with the Final: a reload can neither add it nor take it back', () => {
        const final = toPlacement(playRun(W(7)).r);
        const plain = ok(sealArmyBout(final, expectOf(final), { seed: 77 }, bank, TODAY)).receipt;
        const plainBack = reload(plain)!;
        expect(plainBack.boutRecord?.finalBet).toBeUndefined();
        expect(sealArmyBout(plainBack, expectOf(plainBack), { seed: 77, finalBet: true }, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const bet = ok(sealArmyBout(final, expectOf(final), { seed: 77, finalBet: true }, bank, TODAY)).receipt;
        const betBack = reload(bet)!;
        expect(betBack.boutRecord?.finalBet).toEqual({ stake: 2_700 });
        expect(ok(settleArmyBout(betBack, 77, 'blue', TODAY)).moneyDelta).toBe(0);
        expect(ok(settleArmyBout(plainBack, 77, 'blue', TODAY)).moneyDelta).toBe(2_700);
    });

    it('refuses a formation that is not the army’s placement', () => {
        const r = toPlacement(drafted());
        const pit = armyMatchup(bank, r.run.army, armyNextOpponent(r, bank)!).pit;
        const tiles = spawnTiles(armyBodies(r.run.army), pit, 'red');
        expect(sealArmyBout(r, expectOf(r), { seed: 1, formation: tiles.slice(1) }, bank, TODAY)).toEqual({ ok: false, reason: 'formation' });
        expect(sealArmyBout(r, expectOf(r), { seed: 1, formation: spawnTiles(tiles.length, pit, 'blue') }, bank, TODAY)).toEqual({ ok: false, reason: 'formation' });
        expect(sealArmyBout(r, expectOf(r), { seed: 1.5 }, bank, TODAY)).toEqual({ ok: false, reason: 'seed' });
    });
});

describe('a bank that changed mid-run (§1.5 R12)', () => {
    it('calls the card off: the purse paid as a cash out, a sealed Final bet returned unplayed', () => {
        const final = toPlacement(playRun(W(7)).r);
        const bet = ok(sealArmyBout(final, expectOf(final), { seed: 9, finalBet: true }, bank, TODAY)).receipt;
        expect(callOffArmyRun(bet, bank, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const newBank = { ...bank, simVersion: 'f00dfeed' };
        expect(armyCard(bet, newBank)).toBeNull();
        const off = ok(callOffArmyRun(bet, newBank, TODAY));
        expect(off.moneyDelta).toBe(2_700);
        expect(off.receipt).toMatchObject({ paid: true, boutRecord: null });
        expect(off.receipt.run).toMatchObject({ endReason: 'calledOff', payout: 2_700 });
        // An edited card does not resolve either.
        const edited = { ...final, card: final.card.map((e, i) => (i === 7 ? { ...e, side: e.side === 'red' ? 'blue' : 'red' } as const : e)) };
        expect(armyCard(edited, bank)).toBeNull();
        expect(sealArmyBout(edited, expectOf(edited), { seed: 1 }, bank, TODAY)).toEqual({ ok: false, reason: 'card' });
    });
});

describe('hop-in on the v2 bout record', () => {
    it('opens on the army’s bout, takes army fighters only, and spends the run’s hop-ins', () => {
        const r = toPlacement(drafted());
        const sealed = ok(sealArmyBout(r, expectOf(r), { seed: 31 }, bank, TODAY)).receipt;
        // Bout 1 is ladder row 1, whose bell never rings; a test bell still opens it.
        expect(C.hopInChance[0]).toBe(0);
        expect(armyHopInOffer(sealed)).toBeNull();
        expect(openArmyHopIn(sealed, 31, TODAY)).toEqual({ ok: false, reason: 'phase' });
        expect(openArmyHopIn(sealed, 32, TODAY, 2)).toEqual({ ok: false, reason: 'mismatch' });
        const open = ok(openArmyHopIn(sealed, 31, TODAY, 2)).receipt;
        expect(open.boutRecord?.hop).toEqual({ at: 2, id: null, orders: [], seen: 1 });
        expect(openArmyHopIn(open, 31, TODAY, 2)).toEqual({ ok: false, reason: 'stale' });
        expect(recordArmyHopOrder(open, 31, { turn: 2, id: 'b0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const took = ok(recordArmyHopOrder(open, 31, { turn: 2, id: 'r1', type: 'wait' }, TODAY)).receipt;
        expect(took.hopIns).toBe(1);
        const seen = ok(markArmyHopSeen(took, 31, 3, TODAY)).receipt;
        expect(recordArmyHopOrder(seen, 31, { turn: 3, id: 'r1', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'stale' });
        expect(reload(seen)).toEqual(seen);
        // The run's last hop-in spent, a new bout's bell no longer opens.
        const spent = { ...open, hopIns: C.hopInPerRun };
        expect(openArmyHopIn({ ...sealed, hopIns: C.hopInPerRun }, 31, TODAY, 2)).toEqual({ ok: false, reason: 'phase' });
        expect(recordArmyHopOrder(spent, 31, { turn: 2, id: 'r0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('rings the Final’s bell from its ladder row', () => {
        const final = toPlacement(playRun(W(7)).r);
        const sealed = ok(sealArmyBout(final, expectOf(final), { seed: 44 }, bank, TODAY)).receipt;
        expect(armyHopInOffer(sealed)).not.toBeNull();
    });
});

describe('parsing the receipt (fail closed)', () => {
    /** Every receipt a played run passes through, picks and bouts alike. */
    function everyReceipt(): ArmyReceipt[] {
        const out: ArmyReceipt[] = [started(), drafted()];
        let r = drafted();
        for (const w of [...W(3), 'blue', null, ...W(2), 'red'] as const) {
            if (r.run.over) break;
            for (let guard = 0; guard < 8 && armyPhase(r) !== 'place'; guard++) {
                r = toPlacementOnceAny(r);
                out.push(r);
            }
            const seed = 500 + r.run.bout;
            const sealed = ok(sealArmyBout(r, expectOf(r), { seed, finalBet: r.run.bout === C.bouts - 1 }, bank, TODAY)).receipt;
            out.push(sealed);
            r = ok(settleArmyBout(sealed, seed, w, TODAY)).receipt;
            out.push(r);
        }
        return out;
    }

    function toPlacementOnceAny(r: ArmyReceipt): ArmyReceipt {
        const e = expectOf(r);
        switch (armyPhase(r)) {
            case 'recruit':
                return ok(recruitArmy(r, e, { kind: 'offer', index: 0 }, bank, TODAY)).receipt;
            case 'muster':
                return ok(musterArmy(r, e, undefined, TODAY)).receipt;
            case 'spoils':
                return ok(takeArmySpoils(r, e, 0, r.run.kit.length >= C.kitSlots ? 0 : undefined, TODAY)).receipt;
            case 'stall':
                return ok(closeArmyStall(r, e, TODAY)).receipt;
            default:
                throw new Error(`unexpected ${armyPhase(r)}`);
        }
    }

    it('round-trips every receipt a run writes', () => {
        const all = everyReceipt();
        expect(all.at(-1)!.run.over).toBe(true);
        expect(all.some(r => r.run.kit.length > 0)).toBe(true);
        for (const r of all) expect(reload(r)).toEqual(r);
        expect(readArmyReceipt({})).toBeNull();
        expect(readArmyReceipt(undefined)).toBeNull();
    });

    it('throws on a corrupt receipt rather than reading it as no run', () => {
        for (const value of [42, '', 'not json', '{}', '[]', 'null', JSON.stringify({ id: 1 })]) {
            expect(() => readArmyReceipt({ [COLOSSEUM_ARMY_RUN_KEY]: value })).toThrow();
        }
    });

    it('rejects a forged receipt', () => {
        const won = fight(drafted(), 'red').receipt;
        const final = toPlacement(playRun(W(7)).r);
        const sealedFinal = ok(sealArmyBout(final, expectOf(final), { seed: 3, finalBet: true }, bank, TODAY)).receipt;
        const kitted = everyReceipt().find(r => r.run.kit.length > 0)!;
        const placed = toPlacement(drafted());
        const sealed = ok(sealArmyBout(placed, expectOf(placed), { seed: 3 }, bank, TODAY)).receipt;
        const hopped = ok(openArmyHopIn(sealed, 3, TODAY, 2)).receipt;
        const piloted = ok(recordArmyHopOrder(hopped, 3, { turn: 2, id: 'r0', type: 'wait' }, TODAY)).receipt;
        const tiles = spawnTiles(armyBodies(placed.run.army), armyMatchup(bank, placed.run.army, armyNextOpponent(placed, bank)!).pit, 'red');
        const formed = ok(sealArmyBout(placed, expectOf(placed), { seed: 3, formation: tiles }, bank, TODAY)).receipt;
        const over = playRun(W(8)).r;
        // The honest ones read back: forging is what fails.
        expect(reload(piloted)).toEqual(piloted);
        expect(reload(formed)).toEqual(formed);
        const forged: [string, ArmyReceipt][] = [
            ['a purse no prizes could pay', { ...won, run: { ...won.run, purse: 51 } }],
            ['a purse at the Final above every prize', { ...final, run: { ...final.run, purse: 2_701 } }],
            ['a fourth heart', { ...won, run: { ...won.run, hearts: 4 } }],
            ['more hearts lost than bouts played', { ...won, run: { ...won.run, hearts: 1 } }],
            ['a live run with no hearts', { ...won, run: { ...won.run, hearts: 0 } }],
            ['an army past the cap', { ...won, run: { ...won.run, army: [...won.run.army, { species: 'Onix', count: 2, from: 'recruit' }, { species: 'Machop', count: 2, from: 'recruit' }] } }],
            ['a squad past the copies cap', { ...won, run: { ...won.run, army: [{ ...won.run.army[0]!, count: 3 }] } }],
            ['a species twice', { ...won, run: { ...won.run, army: [won.run.army[0]!, won.run.army[0]!] } }],
            ['a species the dex lacks', { ...won, run: { ...won.run, army: [{ species: 'Agumon', count: 1, from: 'draft' }] } }],
            ['a short card', { ...won, card: won.card.slice(1) }],
            ['a pick that does not exist', { ...won, pick: 'shop' as never }],
            ['a draft over an army', { ...won, pick: 'draft' }],
            ['Spoils after a loss', { ...won, pick: 'spoils', last: { ...won.last!, outcome: 'lose' } }],
            ['a bout record for another bout', { ...sealed, boutRecord: { ...sealed.boutRecord!, bout: 3 } }],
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
    /** A drafted run at its first placement, with stacks granted, sealed on `seed`. */
    function sealedWith(stacks: { item: ConsumableUse['item']; count: number }[], seed = 31): ArmyReceipt {
        const r = toPlacement(drafted());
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
        let r = fight(toPlacement(drafted()), 'red').receipt;
        while (armyPhase(r) !== 'spoils') r = toPlacementOnce(r);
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
        let r = drafted();
        for (let i = 0; i < 3; i++) r = fight(toPlacement(r), 'red').receipt;
        while (armyPhase(r) !== 'stall') {
            if (armyPhase(r) === 'spoils') r = ok(takeArmySpoils(r, expectOf(r), -1, undefined, TODAY)).receipt;
            else r = toPlacementOnce(r);
        }
        expect(r.run.purse).toBe(350);
        const stacks = armyStallStacks(r);
        expect(stacks).toHaveLength(C.stallTokens);
        expect(armyStallStacks(reload(r)!)).toEqual(stacks);
        const price = stackPrice(stacks[0]!.item);
        expect(price).toBe(C.stallStackPrices[stacks[0]!.item.endsWith('_orb') ? 'orb' : 'seed']);
        const bought = ok(buyArmyStallStack(r, expectOf(r), 0, undefined, TODAY)).receipt;
        expect(bought.run.purse).toBe(350 - price);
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
        const placed = toPlacement(drafted());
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
        const placed = toPlacement(drafted());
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
