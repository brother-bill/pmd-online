import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { bankFileName } from '../lib/colosseum-bank';
import { colosseumSimVersion } from '../lib/colosseum-fingerprint';
import { openFormation } from '../lib/colosseum-formation';
import {
    COLOSSEUM_ARMY_RUN_KEY,
    COLOSSEUM_DISCARDED_RUN_KEYS,
    readArmyReceipt,
    writeArmyReceipt,
} from '../lib/colosseum-army-receipt';
import { COLOSSEUM_DAILY_KEY, dailyBoutSeed, dailyRunSeed, markDailySent, readDailyRecord, writeDailyRecord, type DailyRecord } from '../lib/colosseum-daily';
import { COLOSSEUM_RENOWN_KEY, readRenown, writeRenown } from '../lib/colosseum-renown';
import { COLOSSEUM_RULES } from '../lib/colosseum-rules';
import { frontColumn } from '../lib/colosseum-sim';
import type { ColosseumSide } from '../lib/colosseum-types';
import { BALANCE } from '../../../shared/config/balance.config';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { PmdProfile, PmdRosterEntry } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { WardrobeOwnershipService } from '../../../core/services/wardrobe/wardrobe-ownership.service';
import { getDefaultMoveset } from '../../dungeon/lib/turn-system/entity-stats-factory';
import { GUILD_NIGHT_REPORT } from '../../multiplayer/services/guild-night-report';
import { ColosseumDailyBoardService } from './colosseum-daily-board.service';
import { ColosseumRenownService } from './colosseum-renown.service';
import { ColosseumRunService } from './colosseum-run.service';

/**
 * The run service over the v2 receipt (doc 64 v2), on the shipped bank:
 * every step is one save transaction and one `markDirty`, a run takes its
 * entry fee in the same save and drops the receipts it replaces, a reload
 * keeps the same starter and team, a sealed bout settles once on the
 * service's own replay of its seed, a placed formation seals unpriced, a
 * cash out pays the purse into carried Poké once, and a card the bank cannot
 * replay is called off with the fee returned (R12). The reducer's every rule is `colosseum-army-receipt.spec.ts`'s;
 * this is the seam around it.
 */
describe('ColosseumRunService (doc 64 v2)', () => {
    const CARRIED = 1234;
    const FEE = BALANCE.colosseum.entryFee;
    /** Carried Poké once the fee is paid. */
    const AFTER_FEE = CARRIED - FEE;
    const DAY = '2026-10-29';
    let profile: PmdProfile;
    let writes: number;
    let dirty: number;
    /** What each `markDirty` asked for. */
    let dirtied: unknown[];
    /** The friends ranking has written an answer on the day's record. */
    let answered: (record: DailyRecord) => void;
    /** The game day, and what the CSPRNG draws. */
    const today = signal(DAY);
    let drawn: number;
    /** What guild night heard. */
    const did = vi.fn();
    /** The wardrobe milestones granted, in order. */
    let granted: string[];
    /** The saved roster, and how often it was read. */
    let roster: PmdRosterEntry[];
    let rosterReads: number;

    beforeEach(() => {
        console.debug = () => undefined;
        const bank = readFileSync(join(process.cwd(), 'public/colosseum', bankFileName(colosseumSimVersion())), 'utf8');
        vi.stubGlobal('fetch', () => Promise.resolve(new Response(bank, { status: 200 })));
        // Seeds from the CSPRNG, pinned: the run (and so its card and bouts) is the same every time.
        vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
            if (array instanceof Int32Array) array.fill(drawn);
            return array;
        });
        const discarded = Object.fromEntries(COLOSSEUM_DISCARDED_RUN_KEYS.map(key => [key, '{"id":1}']));
        profile = { money: CARRIED, settings: discarded } as unknown as PmdProfile;
        writes = 0;
        dirty = 0;
        dirtied = [];
        granted = [];
        did.mockClear();
        roster = [];
        rosterReads = 0;
        today.set(DAY);
        drawn = 20261026;
        configure();
    });

    /** The test module over `profile`: a second call after a reset is a reload, the same save read afresh. */
    function configure(): void {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        mutateProfile: (fn: (p: PmdProfile) => { patch: Partial<PmdProfile>; result: unknown }) => {
                            const out = fn(profile);
                            if (Object.keys(out.patch).length > 0) writes++;
                            profile = { ...profile, ...out.patch };
                            return Promise.resolve(out.result);
                        },
                        getRoster: () => {
                            rosterReads++;
                            return Promise.resolve(structuredClone(roster));
                        },
                    },
                },
                { provide: SyncService, useValue: { markDirty: (options?: unknown) => { dirty++; dirtied.push(options); } } },
                { provide: ColosseumDailyBoardService, useValue: { onRecord: (listener: typeof answered) => (answered = listener) } },
                { provide: ServerClock, useValue: { gameDay: today.asReadonly() } },
                { provide: GUILD_NIGHT_REPORT, useValue: { did } },
                {
                    provide: WardrobeOwnershipService,
                    useValue: {
                        grantMilestone: (milestone: string) => {
                            granted.push(milestone);
                            return Promise.resolve([]);
                        },
                    },
                },
            ],
        });
    }

    /** A reload: a new service over the same save. */
    async function reloaded(): Promise<ColosseumRunService> {
        TestBed.resetTestingModule();
        configure();
        return opened();
    }

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    async function opened(): Promise<ColosseumRunService> {
        const service = TestBed.inject(ColosseumRunService);
        await service.enter();
        expect(service.book()).toBe('open');
        return service;
    }

    async function started(): Promise<ColosseumRunService> {
        const service = await opened();
        expect(await service.start()).toBe(true);
        expect(service.phase()).toBe('starter');
        expect(await service.chooseStarter(0)).toBe(true);
        expect(service.phase()).toBe('place');
        return service;
    }

    /** Take every pick between bouts the plain way (the first offer, pass, shut) until the next placement. */
    async function toPlacement(service: ColosseumRunService): Promise<void> {
        for (let guard = 0; guard < 6 && service.phase() !== 'place'; guard++) {
            const phase = service.phase();
            if (phase === 'starter') expect(await service.chooseStarter(0)).toBe(true);
            else if (phase === 'recruit') expect(await service.recruit({ kind: 'offer', index: 0 })).toBe(true);
            else if (phase === 'spoils') expect(await service.spoils(-1)).toBe(true);
            else if (phase === 'stall') expect(await service.leaveStall()).toBe(true);
            else break;
        }
    }

    /** The open bout ends as `winner`'s for this service, whatever its seed says. */
    function forceWinner(service: ColosseumRunService, winner: ColosseumSide | null) {
        const plan = service.openBoutPlan()!;
        return vi.spyOn(service, 'openBoutPlan').mockReturnValue({ ...plan, result: { ...plan.result, winner } });
    }

    /** Seal the next bout and settle it as `winner`'s. */
    async function fightTo(service: ColosseumRunService, winner: ColosseumSide | null): Promise<void> {
        await toPlacement(service);
        expect(await service.startBout()).toBe(true);
        const forced = forceWinner(service, winner);
        expect(await service.settle(service.receipt()!.boutRecord!.seed)).toBe(true);
        forced.mockRestore();
    }

    it('starts a run for its fee in one save, drops the replaced receipts, and offers the starters', async () => {
        const service = await opened();
        expect(service.phase()).toBeNull();
        expect(service.gateOpen()).toBe(true);
        expect(service.starterOffer()).toEqual([]);
        expect(await service.start()).toBe(true);
        expect(service.money()).toBe(AFTER_FEE);
        expect(profile.money).toBe(AFTER_FEE);
        for (const key of COLOSSEUM_DISCARDED_RUN_KEYS) expect(profile.settings?.[key]).toBeUndefined();
        expect(readArmyReceipt(profile.settings)).toEqual(service.receipt());
        expect(JSON.parse(profile.settings!['colosseum.day.v1'] as string)).toEqual({ dayKey: '2026-10-29', net: -FEE });
        expect(service.phase()).toBe('starter');
        expect(service.receipt()!.run.army).toEqual([]);
        expect(service.starterOffer()).toHaveLength(BALANCE.colosseum.starterOffers);
        // The first opponent is scouted beside the offers; there is no matchup without an army.
        expect(service.nextOpponent()?.bout).toBe(0);
        expect(service.nextMatchup()).toBeNull();
        expect(writes).toBe(1);
        expect(dirty).toBe(1);
        // A second start is refused while the run is live, and writes nothing.
        expect(await service.start()).toBe(false);
        expect(service.refusal()).toBe('liveRun');
        expect(writes).toBe(1);
    });

    it('shows the same starters after a reload, and keeps the one picked across the next', async () => {
        const service = await opened();
        expect(await service.start()).toBe(true);
        const offers = service.starterOffer();
        const again = await reloaded();
        expect(again.phase()).toBe('starter');
        expect(again.starterOffer()).toEqual(offers);
        expect(await again.chooseStarter(2)).toBe(true);
        expect(again.phase()).toBe('place');
        expect(again.starterOffer()).toEqual([]);
        expect(again.money()).toBe(AFTER_FEE);
        const third = await reloaded();
        expect(third.receipt()!.run.army).toEqual([{ species: offers[2]!.species, from: 'starter' }]);
        expect(third.nextMatchup()!.red.map(f => f.species)).toEqual([offers[2]!.species]);
        // The pick is made once.
        expect(await third.chooseStarter(0)).toBe(false);
        expect(third.refusal()).toBe('phase');
    });

    it('refuses to start without the fee, and moves no Poké', async () => {
        profile = { ...profile, money: FEE - 1 };
        const service = await opened();
        expect(await service.start()).toBe(false);
        expect(service.refusal()).toBe('fee');
        expect(service.money()).toBe(FEE - 1);
        expect(readArmyReceipt(profile.settings)).toBeNull();
        expect(writes).toBe(0);
    });

    it('keeps the same starter and team across a reload mid-run', async () => {
        const service = await started();
        expect(await service.startBout()).toBe(true);
        expect(await service.settle(service.receipt()!.boutRecord!.seed)).toBe(true);
        expect(service.phase()).toBe('recruit');
        expect(await service.recruit({ kind: 'offer', index: 1 })).toBe(true);
        const army = service.receipt()!.run.army;
        expect(army).toHaveLength(2);
        // A new session: a new service over the same save.
        const again = await reloaded();
        expect(again).not.toBe(service);
        expect(again.receipt()!.run.army).toEqual(army);
        expect(again.nextMatchup()!.red.map(f => f.species)).toEqual(army.map(m => m.species));
    });

    it('fields the starter as Red at the bout\'s level, with its frozen moves', async () => {
        const service = await started();
        const r = service.receipt()!;
        expect(r.run.army).toHaveLength(1);
        const matchup = service.nextMatchup()!;
        expect(matchup.red.map(f => f.species)).toEqual(r.run.army.map(s => s.species));
        expect(matchup.blue).toEqual(service.nextOpponent()!.fighters);
        const fighter = service.armyFighter(r.run.army[0]!.species, 0);
        expect(matchup.red[0]).toEqual(fighter);
        expect(fighter.moves.length).toBeGreaterThan(0);
    });

    it('seals a bout and settles it once, on its own replay of the seed', async () => {
        const service = await started();
        expect(service.finalBet()).toBeNull();
        expect(await service.startBout()).toBe(true);
        expect(service.phase()).toBe('bout');
        const record = service.receipt()!.boutRecord!;
        expect(record).toMatchObject({ bout: 0, seed: 20261026 });
        expect(record.formation).toBeUndefined();
        const plan = service.openBoutPlan()!;
        expect(plan.backed).toBe('red');
        expect(await service.settle(record.seed)).toBe(true);
        const after = service.receipt()!;
        expect(after.last).toMatchObject({ bout: 0, winner: plan.result.winner });
        expect(after.run.bout).toBe(1);
        // Carried Poké never moves mid-run: only the fee and the payout do.
        expect(service.money()).toBe(AFTER_FEE);
        // The second settle finds no open bout.
        expect(await service.settle(record.seed)).toBe(false);
        expect(service.refusal()).toBe('mismatch');
        expect(service.receipt()!.rev).toBe(after.rev);
    });

    it('seals a placed formation as it stands, unpriced (§2.1 C1)', async () => {
        const service = await started();
        const { pit, red } = service.nextMatchup()!;
        const tiles = openFormation('red', red.length, pit).tiles.map(t => ({ ...t }));
        tiles[0] = { x: frontColumn(pit, 'red') - 1, y: tiles[0]!.y };
        expect(await service.startBout({ formation: tiles })).toBe(true);
        expect(service.receipt()!.boutRecord!.formation).toEqual(tiles);
        const plan = service.openBoutPlan()!;
        const first = plan.opening.find(e => plan.sides.get(e.id) === 'red')!;
        expect(first.position).toEqual(tiles[0]);
    });

    it('cashes out between bouts: the purse into carried Poké, once', async () => {
        const service = await started();
        expect(await service.startBout()).toBe(true);
        expect(await service.settle(service.receipt()!.boutRecord!.seed)).toBe(true);
        await toPlacement(service);
        const purse = service.receipt()!.run.purse;
        expect(await service.cashOut()).toBe(true);
        const r = service.receipt()!;
        expect(r.paid).toBe(true);
        expect(r.run).toMatchObject({ over: true, endReason: 'cashOut', payout: purse });
        expect(service.money()).toBe(AFTER_FEE + purse);
        expect(service.phase()).toBe('over');
        expect(await service.cashOut()).toBe(false);
        expect(service.money()).toBe(AFTER_FEE + purse);
    });

    it('calls off a run whose card this bank cannot replay, on entry (R12)', async () => {
        const service = await started();
        const r = service.receipt()!;
        profile = {
            ...profile,
            settings: { ...profile.settings, [COLOSSEUM_ARMY_RUN_KEY]: JSON.stringify({ ...r, simVersion: 'another-build' }) },
        };
        await service.refresh();
        // The purse (none yet) and the fee come back.
        expect(service.receipt()).toMatchObject({ paid: true, run: { over: true, endReason: 'calledOff', payout: FEE } });
        expect(service.money()).toBe(CARRIED);
        expect(service.phase()).toBe('over');
    });

    describe('what guild night hears (doc 107 §2)', () => {
        it('one run, once the Final is won and not before', async () => {
            const service = await started();
            for (let bout = 0; bout < BALANCE.colosseum.bouts; bout++) {
                expect(did).not.toHaveBeenCalled();
                await fightTo(service, 'red');
            }
            expect(service.receipt()).toMatchObject({ paid: true, run: { endReason: 'champion' } });
            expect(did.mock.calls).toEqual([['colosseum']]);
        });

        it('one run lost to its last heart', async () => {
            const service = await started();
            for (let bout = 0; bout < BALANCE.colosseum.bouts && service.phase() !== 'over'; bout++) {
                expect(did).not.toHaveBeenCalled();
                await fightTo(service, 'blue');
            }
            expect(service.receipt()).toMatchObject({ paid: true, run: { endReason: 'hearts' } });
            expect(did.mock.calls).toEqual([['colosseum']]);
        });

        it('one run cashed out, however often it is asked again or read, here or after a reload; the next is another', async () => {
            const service = await started();
            expect(await service.cashOut()).toBe(true);
            expect(did.mock.calls).toEqual([['colosseum']]);
            expect(await service.cashOut()).toBe(false);
            await service.refresh();
            const again = await reloaded();
            expect(await again.cashOut()).toBe(false);
            expect(await again.start()).toBe(true);
            expect(did).toHaveBeenCalledTimes(1);
            expect(await again.chooseStarter(0)).toBe(true);
            expect(await again.cashOut()).toBe(true);
            expect(did).toHaveBeenCalledTimes(2);
        });

        it('one run when two tabs both cash it out', async () => {
            const tab = await started();
            const service = await reloaded();
            expect(await service.cashOut()).toBe(true);
            expect(tab.phase()).toBe('place');
            expect(await tab.cashOut()).toBe(false);
            expect(did).toHaveBeenCalledTimes(1);
        });

        it('nothing of a run Marowak calls off, on entry or by the step', async () => {
            const newBank = () => {
                const receipt = { ...readArmyReceipt(profile.settings)!, simVersion: 'another-build' };
                profile = { ...profile, settings: { ...profile.settings, [COLOSSEUM_ARMY_RUN_KEY]: JSON.stringify(receipt) } };
            };
            const service = await started();
            newBank();
            await service.refresh();
            expect(service.receipt()!.run.endReason).toBe('calledOff');
            expect(await service.start()).toBe(true);
            newBank();
            expect(await service.callOff()).toBe(true);
            expect(service.receipt()!.run.endReason).toBe('calledOff');
            expect(did).not.toHaveBeenCalled();
        });
    });

    it('saves a use before its turn; a reload replays it identically and cannot reach back (§4.3 S6)', async () => {
        const service = await started();
        expect(await service.grantTestItems([{ item: 'blast_seed', count: 2 }])).toBe(true);
        expect(service.pouch()).toEqual([{ item: 'blast_seed', count: 2 }]);
        expect(await service.startBout()).toBe(true);
        // Mid-bout the pouch cannot fill: the turns watched with none are never marked.
        expect(await service.grantTestItems([{ item: 'blast_seed', count: 1 }])).toBe(false);
        const seed = service.receipt()!.boutRecord!.seed;
        const without = service.openBoutPlan()!;
        expect(service.usePossible()).toBe(true);
        const foe = without.opening.find(e => without.sides.get(e.id) === 'blue')!.id;
        const writesBefore = writes;
        expect(await service.useItem(seed, { turn: 0, item: 'blast_seed', target: foe })).toBe(true);
        // One save: the use and the token leaving the pouch together.
        expect(writes).toBe(writesBefore + 1);
        expect(service.pouch()).toEqual([{ item: 'blast_seed', count: 1 }]);
        const plan = service.openBoutPlan()!;
        expect(plan.turns[0]!.some(e => e.k === 'item' && e.targets[0] === foe)).toBe(true);
        expect(plan.turns).not.toEqual(without.turns);
        // Watched turns 1 and 2, then the page went away.
        expect(await service.markTurnSeen(seed, 1)).toBe(true);
        expect(await service.markTurnSeen(seed, 2)).toBe(true);

        const again = await reloaded();
        expect(again.receipt()).toEqual(service.receipt());
        const replayed = again.openBoutPlan()!;
        expect(replayed.turns).toEqual(plan.turns);
        expect(replayed.result).toEqual(plan.result);
        // The live bout reads the same uses, turn by turn.
        const live = again.openLiveBout()!;
        const turns: (typeof plan.turns)[number][] = [];
        while (!live.sim.result) turns.push(live.step());
        expect(turns).toEqual(plan.turns);
        // A turn already watched cannot take a use; the next one can.
        expect(await again.useItem(seed, { turn: 2, item: 'blast_seed', target: foe })).toBe(false);
        expect(again.refusal()).toBe('stale');
        expect(await again.useItem(seed, { turn: 3, item: 'blast_seed', target: foe })).toBe(true);
        expect(again.usePossible()).toBe(false);
        // The settle is the service's own replay, uses and all.
        const settledPlan = again.openBoutPlan()!;
        expect(await again.settle(seed)).toBe(true);
        expect(again.receipt()!.last?.winner).toBe(settledPlan.result.winner);
        // Both tokens are spent, and an emptied stack leaves the pouch.
        expect(again.pouch()).toEqual([]);
    });

    it('plays a seed at the bell and an order on turn 1 of bout 1; a reload replays both (doc 64 §2.2)', async () => {
        const service = await started();
        expect(await service.grantTestItems([{ item: 'blast_seed', count: 1 }])).toBe(true);
        expect(await service.startBout()).toBe(true);
        const seed = service.receipt()!.boutRecord!.seed;
        const untouched = service.openBoutPlan()!;
        expect(service.hopInBellTurn()).toBe(1);
        const foe = untouched.opening.find(e => untouched.sides.get(e.id) === 'blue')!.id;
        expect(await service.useItem(seed, { turn: 0, item: 'blast_seed', target: foe })).toBe(true);
        const used = service.openBoutPlan()!;
        expect(await service.openHopIn(seed)).toBe(true);
        // Opening control moves nothing in the bout; the order does.
        expect(service.openBoutPlan()!.turns).toEqual(used.turns);
        expect(await service.saveHopOrder(seed, { turn: 1, id: 'r0', type: 'wait' })).toBe(true);
        const plan = service.openBoutPlan()!;
        expect(plan.turns[0]!.some(e => e.k === 'item' && e.targets[0] === foe)).toBe(true);
        expect(plan.turns[0]!.some(e => e.k === 'step' && e.id === 'r0')).toBe(false);
        expect(plan.turns).not.toEqual(used.turns);

        const again = await reloaded();
        expect(again.receipt()).toEqual(service.receipt());
        const live = again.openLiveBout()!;
        const turns: (typeof plan.turns)[number][] = [];
        while (!live.sim.result) turns.push(live.step());
        expect(turns).toEqual(plan.turns);
        // Turn 1 cannot be ordered twice, and the next turn still can.
        expect(await again.saveHopOrder(seed, { turn: 1, id: 'r0', type: 'wait' })).toBe(false);
        expect(await again.saveHopOrder(seed, { turn: 2, id: 'r0', type: 'wait' })).toBe(true);
        const settled = again.openBoutPlan()!;
        expect(await again.settle(seed)).toBe(true);
        expect(again.receipt()!.last?.winner).toBe(settled.result.winner);
    });

    describe('the Daily Card (doc 64 §16.3)', () => {
        const NEXT_DAY = '2026-10-30';

        async function dailyStarted(): Promise<ColosseumRunService> {
            const service = await opened();
            expect(await service.startDaily()).toBe(true);
            expect(await service.chooseStarter(0)).toBe(true);
            return service;
        }

        async function fight(service: ColosseumRunService): Promise<void> {
            await toPlacement(service);
            expect(await service.startBout()).toBe(true);
            expect(await service.settle(service.receipt()!.boutRecord!.seed)).toBe(true);
        }

        /** Put the open run on a bank this build does not ship. */
        function shipNewBank(): void {
            const receipt = { ...readArmyReceipt(profile.settings)!, simVersion: 'another-build' };
            profile = { ...profile, settings: { ...profile.settings, [COLOSSEUM_ARMY_RUN_KEY]: JSON.stringify(receipt) } };
        }

        it('is taken once a day: a second start is refused and moves no Poké, and the next day is open', async () => {
            const service = await opened();
            expect(service.dailyStatus()).toBe('open');
            expect(service.dailyToday()).toBeNull();
            expect(await service.startDaily()).toBe(true);
            // The fee, the receipt and the attempt in one save.
            expect(writes).toBe(1);
            expect(dirty).toBe(1);
            expect(profile.money).toBe(AFTER_FEE);
            expect(service.receipt()!.daily).toEqual({ dayKey: DAY, outcomes: [] });
            expect(readDailyRecord(profile.settings).day).toMatchObject({ dayKey: DAY, outcomes: [] });
            expect(service.dailyStatus()).toBe('playing');
            expect(service.dailyToday()).toBeNull();

            expect(await service.cashOut()).toBe(true);
            expect(service.dailyStatus()).toBe('done');
            expect(service.dailyToday()).toMatchObject({ dayKey: DAY, outcomes: [], end: 'cashOut', paid: 0 });
            // A normal run in between changes nothing about the day.
            expect(await service.start()).toBe(true);
            expect(service.receipt()!.daily).toBeUndefined();
            expect(await service.cashOut()).toBe(true);
            const again = await reloaded();
            expect(again.dailyStatus()).toBe('done');
            const [money, before] = [profile.money, writes];
            expect(await again.startDaily()).toBe(false);
            expect(again.refusal()).toBe('dailySpent');
            expect(profile.money).toBe(money);
            expect(writes).toBe(before);

            today.set(NEXT_DAY);
            expect(again.dailyStatus()).toBe('open');
            expect(again.dailyToday()).toBeNull();
            expect(await again.startDaily()).toBe(true);
            expect(again.receipt()!.runSeed).toBe(dailyRunSeed(NEXT_DAY));
        });

        it('gives two players who pick the same the same card, offers, bout seeds and winners', async () => {
            /** The whole run by one fixed plan, and everything the day dealt it. */
            async function playDay(): Promise<unknown[]> {
                const service = await opened();
                expect(await service.startDaily()).toBe(true);
                const seen: unknown[] = [service.receipt()!.card];
                for (let guard = 0; guard < 40 && service.phase() !== 'over'; guard++) {
                    seen.push([
                        service.starterOffer(), service.recruitOffer(), service.spoilsOffer(), service.spoilsPouch(),
                        service.stallOffer(), service.stallStacks(),
                    ]);
                    const phase = service.phase();
                    if (phase === 'place') {
                        expect(await service.startBout()).toBe(true);
                        const { seed } = service.receipt()!.boutRecord!;
                        expect(await service.settle(seed)).toBe(true);
                        seen.push([seed, service.receipt()!.last]);
                    } else if (phase === 'spoils') {
                        const full = service.receipt()!.run.kit.length >= BALANCE.colosseum.kitSlots;
                        expect(await service.spoils(0, full ? 0 : undefined)).toBe(true);
                    } else if (phase === 'recruit') {
                        expect(await service.recruit({ kind: 'offer', index: 0 })).toBe(true);
                    } else {
                        await toPlacement(service);
                    }
                }
                expect(service.phase()).toBe('over');
                seen.push(service.receipt()!.run, service.dailyToday());
                return seen;
            }
            const first = await playDay();
            // Another player: a save of their own, and other draws from their CSPRNG.
            profile = { money: 9_000, settings: {} } as unknown as PmdProfile;
            drawn = 4242;
            TestBed.resetTestingModule();
            configure();
            expect(await playDay()).toEqual(first);
            // Two whole runs simulated: a gate runner under load gets a minute.
        }, 60_000);

        it('replays the open bout after a reload, on the day\'s seed, and settles it once', async () => {
            const service = await dailyStarted();
            expect(await service.startBout()).toBe(true);
            const { seed } = service.receipt()!.boutRecord!;
            expect(seed).toBe(dailyBoutSeed(dailyRunSeed(DAY), 0));
            const plan = service.openBoutPlan()!;
            const again = await reloaded();
            expect(again.phase()).toBe('bout');
            expect(again.dailyStatus()).toBe('playing');
            expect(again.openBoutPlan()!.turns).toEqual(plan.turns);
            expect(await again.settle(seed)).toBe(true);
            const settled = again.receipt()!;
            const letter = plan.result.winner === null ? 'D' : plan.result.winner === 'red' ? 'W' : 'L';
            expect(settled.daily!.outcomes).toEqual([letter]);
            expect(readDailyRecord(profile.settings).day!.outcomes).toEqual([letter]);
            expect(await again.settle(seed)).toBe(false);
            expect(again.receipt()).toEqual(settled);
            expect(readDailyRecord(profile.settings).day!.outcomes).toEqual([letter]);
        });

        it('sends the save up soon once the day has a result, for the friends ranking, and not before or after', async () => {
            const service = await dailyStarted();
            await fight(service);
            await toPlacement(service);
            expect(dirtied.every(options => !(options as { soon?: boolean }).soon)).toBe(true);
            expect(await service.cashOut()).toBe(true);
            expect(dirtied.at(-1)).toEqual({ soon: true });
            expect(await service.start()).toBe(true);
            expect(dirtied.at(-1)).toEqual({});
        });

        it('hears what the friends ranking answered, and keeps it through a normal run and a reload', async () => {
            const service = await dailyStarted();
            expect(service.dailyLatest()).toBeNull();
            expect(await service.cashOut()).toBe(true);
            const day = service.dailyLatest()!;
            expect(day.sent).toBeUndefined();
            const record = markDailySent(readDailyRecord(profile.settings), day, 'counted')!;
            profile = { ...profile, settings: { ...profile.settings, [COLOSSEUM_DAILY_KEY]: writeDailyRecord(record) } };
            answered(record);
            expect(service.dailyToday()).toEqual({ ...day, sent: 'counted' });
            expect(await service.start()).toBe(true);
            expect(await service.cashOut()).toBe(true);
            const again = await reloaded();
            expect(again.dailyLatest()).toEqual({ ...day, sent: 'counted' });
            today.set(NEXT_DAY);
            // Yesterday's, until the next card is started.
            expect(again.dailyToday()).toBeNull();
            expect(again.dailyLatest()!.dayKey).toBe(DAY);
            expect(await again.startDaily()).toBe(true);
            expect(again.dailyLatest()).toBeNull();
        });

        it('records a run open over the rollover under its own day', async () => {
            const service = await dailyStarted();
            await fight(service);
            today.set(NEXT_DAY);
            expect(service.dailyStatus()).toBe('open');
            // One run at a time: yesterday's is still open.
            expect(await service.startDaily()).toBe(false);
            expect(service.refusal()).toBe('liveRun');
            await toPlacement(service);
            expect(await service.cashOut()).toBe(true);
            const { payout } = service.receipt()!.run;
            const { day, best } = readDailyRecord(profile.settings);
            expect(day).toMatchObject({ dayKey: DAY, end: 'cashOut', paid: payout });
            expect(best).toEqual(day);
            expect(service.dailyBest()).toEqual(day);
            // Its payout counts in the net of the day it ended on.
            expect(service.day()).toEqual({ dayKey: NEXT_DAY, net: payout });
            expect(service.dailyStatus()).toBe('open');
            expect(service.dailyToday()).toBeNull();
            expect(await service.startDaily()).toBe(true);
            expect(service.dailyStatus()).toBe('playing');
            expect(service.dailyBest()).toEqual(day);
        });

        it('returns the fee and the attempt when the card is called off', async () => {
            const service = await dailyStarted();
            shipNewBank();
            await service.refresh();
            expect(service.receipt()).toMatchObject({ paid: true, run: { endReason: 'calledOff' } });
            expect(profile.money).toBe(CARRIED);
            expect(service.dailyStatus()).toBe('open');
            expect(readDailyRecord(profile.settings)).toEqual({ day: null, best: null });
            expect(await service.startDaily()).toBe(true);
            // The same through the call-off step, with a bout sealed and unplayed.
            expect(await service.chooseStarter(0)).toBe(true);
            expect(await service.startBout()).toBe(true);
            shipNewBank();
            expect(await service.callOff()).toBe(true);
            expect(profile.money).toBe(CARRIED);
            expect(service.dailyStatus()).toBe('open');
        });

        it('is refused at the daily cap, and the refusal does not spend the attempt', async () => {
            const net = BALANCE.colosseum.dailyNetWinCap;
            profile = { ...profile, settings: { 'colosseum.day.v1': JSON.stringify({ dayKey: DAY, net }) } };
            const service = await opened();
            expect(await service.startDaily()).toBe(false);
            expect(service.refusal()).toBe('gateClosed');
            expect(service.dailyStatus()).toBe('open');
            expect(profile.settings![COLOSSEUM_DAILY_KEY]).toBeUndefined();

            // The cap and the card turn at the same moment, with nothing read again.
            expect(service.gateOpen()).toBe(false);
            today.set(NEXT_DAY);
            expect(service.gateOpen()).toBe(true);
            expect(await service.startDaily()).toBe(true);
        });

        it('leaves the record alone on a normal run, and reads a broken one as none', async () => {
            profile = { ...profile, settings: { [COLOSSEUM_DAILY_KEY]: 'not json' } };
            const service = await started();
            await fight(service);
            await toPlacement(service);
            expect(await service.cashOut()).toBe(true);
            expect(profile.settings![COLOSSEUM_DAILY_KEY]).toBe('not json');
            expect(service.dailyStatus()).toBe('open');
            expect(service.dailyBest()).toBeNull();
            expect(await service.startDaily()).toBe(true);
            expect(service.dailyStatus()).toBe('playing');
        });
    });

    describe('Renown (doc 64 §17.3)', () => {
        const switchable = BALANCE.colosseum as { renownOpen: boolean };
        const shipped = switchable.renownOpen;

        beforeEach(() => {
            switchable.renownOpen = true;
        });
        afterEach(() => {
            switchable.renownOpen = shipped;
        });

        const points = (): number | undefined => readRenown(profile.settings)?.points;

        function withRenown(value: string): void {
            profile = { ...profile, settings: { ...profile.settings, [COLOSSEUM_RENOWN_KEY]: value } };
        }

        it('earns each bout won its own number, the Final\'s with the payout in one save', async () => {
            const service = await started();
            const renown = TestBed.inject(ColosseumRenownService);
            const { bouts, renownPerBout } = BALANCE.colosseum;
            let total = 0;
            for (let bout = 0; bout < bouts; bout++) {
                await toPlacement(service);
                const [writesBefore, dirtyBefore] = [writes, dirty];
                await fightTo(service, 'red');
                total += renownPerBout[bout]!;
                // The seal, and the settle with its Renown.
                expect(writes).toBe(writesBefore + 2);
                expect(dirty).toBe(dirtyBefore + 2);
                expect(points()).toBe(total);
                expect(renown.points()).toBe(total);
                expect(renown.gain()).toEqual({ points: renownPerBout[bout], opened: total - renownPerBout[bout]! < 10 && total >= 10 ? 'flags' : null });
            }
            expect(total).toBe(25);
            const r = service.receipt()!;
            expect(r).toMatchObject({ paid: true, run: { endReason: 'champion' } });
            expect(r.run.payout).toBeGreaterThan(0);
            expect(profile.money).toBe(AFTER_FEE + r.run.payout!);
        });

        it('takes nothing away for a loss, a draw or a cash out', async () => {
            const service = await started();
            const renown = TestBed.inject(ColosseumRenownService);
            await fightTo(service, 'red');
            expect(points()).toBe(1);
            await fightTo(service, 'blue');
            expect(points()).toBe(1);
            expect(renown.gain()).toBeNull();
            await fightTo(service, null);
            expect(points()).toBe(1);
            await toPlacement(service);
            expect(await service.cashOut()).toBe(true);
            expect(points()).toBe(1);
        });

        it('keeps what a card called off had earned', async () => {
            const service = await started();
            await fightTo(service, 'red');
            const receipt = { ...service.receipt()!, simVersion: 'another-build' };
            profile = { ...profile, settings: { ...profile.settings, [COLOSSEUM_ARMY_RUN_KEY]: JSON.stringify(receipt) } };
            await service.refresh();
            expect(service.receipt()).toMatchObject({ paid: true, run: { endReason: 'calledOff' } });
            expect(points()).toBe(1);
        });

        it('earns a bout once: a double click, a later settle and another tab add nothing', async () => {
            const tab = await started();
            expect(await tab.startBout()).toBe(true);
            const { seed } = tab.receipt()!.boutRecord!;
            const service = await reloaded();
            forceWinner(tab, 'red');
            forceWinner(service, 'red');
            // Both clicks leave before either is saved.
            expect(await Promise.all([service.settle(seed), service.settle(seed)])).toEqual([true, false]);
            expect(points()).toBe(1);
            expect(await service.settle(seed)).toBe(false);
            // The other tab still shows the bout as open.
            expect(tab.receipt()!.boutRecord?.seed).toBe(seed);
            expect(await tab.settle(seed)).toBe(false);
            expect(points()).toBe(1);
        });

        it('settles and pays over an unreadable record, and leaves it as it is', async () => {
            withRenown('not json');
            const service = await started();
            const renown = TestBed.inject(ColosseumRenownService);
            await fightTo(service, 'red');
            expect(service.receipt()!.last).toMatchObject({ bout: 0, outcome: 'win' });
            await toPlacement(service);
            const { purse } = service.receipt()!.run;
            expect(purse).toBeGreaterThan(0);
            expect(await service.cashOut()).toBe(true);
            expect(profile.money).toBe(AFTER_FEE + purse);
            expect(profile.settings![COLOSSEUM_RENOWN_KEY]).toBe('not json');
            expect(renown.unreadable()).toBe(true);
            expect(renown.gain()).toBeNull();
        });

        it('grants a worn look the moment a gain opens it, and again on the next entry', async () => {
            withRenown(writeRenown({ points: 39, flags: 'teal', fans: false }));
            const service = await started();
            expect(granted).toEqual([]);
            await fightTo(service, 'red');
            expect(TestBed.inject(ColosseumRenownService).gain()).toEqual({ points: 1, opened: 'medal' });
            expect(readRenown(profile.settings)).toEqual({ points: 40, flags: 'teal', fans: false });
            expect(granted).toEqual(['colosseum-medal']);
            await reloaded();
            expect(granted).toEqual(['colosseum-medal', 'colosseum-medal']);
        });

        it('earns, grants and writes nothing with the switch off', async () => {
            switchable.renownOpen = false;
            const service = await started();
            await fightTo(service, 'red');
            expect(service.receipt()!.last?.outcome).toBe('win');
            expect(profile.settings).not.toHaveProperty([COLOSSEUM_RENOWN_KEY]);
            expect(TestBed.inject(ColosseumRenownService).points()).toBe(0);

            const record = writeRenown({ points: 249, flags: 'gold', fans: true });
            withRenown(record);
            await service.enter();
            await fightTo(service, 'red');
            expect(profile.settings![COLOSSEUM_RENOWN_KEY]).toBe(record);
            expect(granted).toEqual([]);
        });
    });

    describe('one of the player\'s own Pokémon (doc 64 §15)', () => {
        const entry = (id: string, species: string, patch: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
            id,
            species,
            dexNo: 1,
            level: 50,
            xp: 0,
            moves: ['Tackle', 'Tail Whip'],
            partySlot: -1,
            isBossRecruit: false,
            recruitedAt: DAY,
            ...patch,
        });

        beforeEach(() => {
            roster = [
                entry('c', 'Mewtwo'),
                entry('b', 'Lechonk', { nickname: 'Truffle' }),
                entry('d', 'Fidough'),
                entry('a', 'Garchomp', { partySlot: 0 }),
            ];
        });

        const switchable = BALANCE.colosseum as { ownPokemonOpen: boolean };
        const shipped = switchable.ownPokemonOpen;
        afterEach(() => {
            switchable.ownPokemonOpen = shipped;
        });

        /** A run waiting on its starter, the switch as shipped. */
        async function open(): Promise<ColosseumRunService> {
            const service = await opened();
            expect(await service.start()).toBe(true);
            return service;
        }

        it('ships open, and a test can close it for its session', async () => {
            const service = await opened();
            expect(service.ownOpen()).toBe(true);
            service.useTestOwn(false);
            expect(service.ownOpen()).toBe(false);
            service.useTestOwn(null);
            expect(service.ownOpen()).toBe(true);
        });

        it('with the switch off: nothing listed, nothing taken, and the roster never read', async () => {
            switchable.ownPokemonOpen = false;
            const service = await opened();
            expect(await service.start()).toBe(true);
            expect(service.ownOpen()).toBe(false);
            expect(await service.ownChoices()).toEqual([]);
            expect(await service.chooseOwn('b')).toBe(false);
            expect(service.refusal()).toBe('pick');
            expect(service.phase()).toBe('starter');
            expect(rosterReads).toBe(0);
        });

        it('lists the roster in the picker\'s order, each with why it cannot come, read when asked', async () => {
            const service = await open();
            expect(rosterReads).toBe(0);
            const list = async () => (await service.ownChoices()).map(c => [c.entry.id, c.refusal]);
            expect(await list()).toEqual([['a', 'size'], ['d', null], ['b', null], ['c', 'legend']]);
            roster = roster.filter(e => e.id !== 'd');
            expect(await list()).toEqual([['a', 'size'], ['b', null], ['c', 'legend']]);
            expect(await service.chooseStarter(0)).toBe(true);
            // Not at a pick: nothing to list.
            expect(await list()).toEqual([]);
        });

        it('takes the one chosen as the roster holds it now, in one save, and writes nothing to the roster', async () => {
            const service = await open();
            const listed = await service.ownChoices();
            expect(listed.find(c => c.entry.id === 'b')!.entry.moves).toEqual(['Tackle', 'Tail Whip']);
            roster.find(e => e.id === 'b')!.moves = ['Body Slam'];
            const before = structuredClone(roster);
            const saves = writes;
            expect(await service.chooseOwn('b')).toBe(true);
            expect(service.phase()).toBe('place');
            expect(service.receipt()!.run.army).toEqual([
                { species: 'Lechonk', from: 'own', own: { id: 'b', moves: ['Body Slam'], nickname: 'Truffle' } },
            ]);
            expect(service.nextMatchup()!.red).toEqual([{ species: 'Lechonk', level: BALANCE.colosseum.armyLevel[0], moves: ['Body Slam'], looks: { id: 'b' } }]);
            expect(writes).toBe(saves + 1);
            expect(service.money()).toBe(AFTER_FEE);
            expect(roster).toEqual(before);
            // The next pick is not another of them.
            expect(await service.startBout()).toBe(true);
            expect(await service.settle(service.receipt()!.boutRecord!.seed)).toBe(true);
            expect(service.phase()).toBe('recruit');
            expect((await service.ownChoices()).map(c => c.refusal)).toEqual(['spent', 'spent', 'spent', 'spent']);
            expect(await service.chooseOwn('d')).toBe(false);
            expect(service.refusal()).toBe('pick');
        });

        it('one saved with no moves yet, never on a floor, brings its species\' default moves at its own level', async () => {
            roster = [entry('n', 'Charmander', { level: 5, moves: [] })];
            const service = await open();
            const [listed] = await service.ownChoices();
            expect(listed!.refusal).toBeNull();
            const moves = await getDefaultMoveset('Charmander', 5);
            expect(moves).toContain('Scratch');
            expect(listed!.entry.moves).toEqual(moves);
            expect(await service.chooseOwn('n')).toBe(true);
            expect(service.receipt()!.run.army[0]!.own!.moves).toEqual(moves);
            // The roster keeps what it held.
            expect(roster[0]!.moves).toEqual([]);
        });

        it('refuses one that cannot come, one no longer there, and a second press', async () => {
            const service = await open();
            for (const id of ['a', 'c', 'gone']) {
                expect(await service.chooseOwn(id)).toBe(false);
                expect(service.refusal()).toBe('pick');
            }
            expect(service.receipt()!.run.army).toEqual([]);
            // Two presses before the first is saved: the second is for a pick already made.
            expect(await Promise.all([service.chooseOwn('b'), service.chooseOwn('d')])).toEqual([true, false]);
            expect(service.receipt()!.run.army.map(m => m.species)).toEqual(['Lechonk']);
        });

        it('replays the same bout after a reload, its roster entry changed or set free', async () => {
            const service = await open();
            expect(await service.chooseOwn('b')).toBe(true);
            expect(await service.startBout()).toBe(true);
            const plan = service.openBoutPlan()!;
            roster = [entry('b', 'Oinkologne', { moves: ['Hyper Voice'] })];
            // The switch turned off since: a run that took one plays on.
            switchable.ownPokemonOpen = false;
            const again = await reloaded();
            expect(again.ownOpen()).toBe(false);
            expect(again.phase()).toBe('bout');
            expect(again.openBoutPlan()!.turns).toEqual(plan.turns);
            roster = [];
            const third = await reloaded();
            expect(third.openBoutPlan()!.turns).toEqual(plan.turns);
            expect(await third.settle(third.receipt()!.boutRecord!.seed)).toBe(true);
            expect(third.receipt()!.last!.winner).toBe(plan.result.winner);
        });

        /**
         * Owner 2026-12-31: only new bouts take the new two-turn rules (doc 64
         * §11.7). On this seed the opponent puts a charging Oddish to sleep,
         * and the two rules end the bout for different sides.
         */
        it('replays and settles a bout sealed before the update by the rules it was sealed under, and the next by today\'s', async () => {
            drawn = 4;
            roster = [entry('o', 'Oddish', { moves: ['Solar Beam'] })];
            const service = await open();
            expect(await service.chooseOwn('o')).toBe(true);
            expect(await service.startBout()).toBe(true);
            expect(service.receipt()!.boutRecord!.rules).toBe(COLOSSEUM_RULES);
            expect(service.openBoutPlan()!.result.winner).toBe('blue');

            // The same bout as the build before the update wrote it: no number.
            const receipt = readArmyReceipt(profile.settings)!;
            const { rules: _numbered, ...boutRecord } = receipt.boutRecord!;
            profile = { ...profile, settings: { ...profile.settings, [COLOSSEUM_ARMY_RUN_KEY]: writeArmyReceipt({ ...receipt, boutRecord }) } };
            const money = profile.money;
            const again = await reloaded();
            // Not called off, and nothing taken: it is still the open bout.
            expect(again.phase()).toBe('bout');
            expect(profile.money).toBe(money);
            const plan = again.openBoutPlan()!;
            expect(plan.result.winner).toBe('red');
            // The bout stepped live (hop-in) is the same one.
            const live = again.openLiveBout()!;
            const turns = [];
            while (!live.sim.result) turns.push(live.step());
            expect(turns).toEqual(plan.turns);
            expect(await again.settle(boutRecord.seed)).toBe(true);
            expect(again.receipt()!.last!.winner).toBe('red');

            await toPlacement(again);
            expect(await again.startBout()).toBe(true);
            expect(again.receipt()!.boutRecord!.rules).toBe(COLOSSEUM_RULES);
        });

        it('says whether the pick has a seat for one, without reading the roster', async () => {
            const service = await opened();
            expect(service.ownSeat()).toBe(false);
            expect(await service.start()).toBe(true);
            expect(service.ownSeat()).toBe(true);
            service.useTestOwn(false);
            expect(service.ownSeat()).toBe(false);
            service.useTestOwn(null);
            expect(rosterReads).toBe(0);
            expect(await service.chooseOwn('b')).toBe(true);
            // Not at a pick, then at one with the seat spent.
            expect(service.ownSeat()).toBe(false);
            expect(await service.startBout()).toBe(true);
            expect(await service.settle(service.receipt()!.boutRecord!.seed)).toBe(true);
            expect(service.phase()).toBe('recruit');
            expect(service.ownSeat()).toBe(false);
        });

        it('has no seat on the Daily Card', async () => {
            const service = await opened();
            expect(await service.startDaily()).toBe(true);
            expect(service.phase()).toBe('starter');
            expect(service.ownSeat()).toBe(false);
            expect(await service.ownChoices()).toEqual([]);
            expect(await service.chooseOwn('b')).toBe(false);
            expect(service.refusal()).toBe('pick');
        });
    });
});
