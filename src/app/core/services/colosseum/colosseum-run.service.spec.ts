import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { bankFileName } from '../../../shared/lib/colosseum/colosseum-bank';
import { colosseumSimVersion } from '../../../shared/lib/colosseum/colosseum-fingerprint';
import { openFormation } from '../../../shared/lib/colosseum/colosseum-formation';
import {
    COLOSSEUM_ARMY_RUN_KEY,
    COLOSSEUM_DISCARDED_RUN_KEY,
    readArmyReceipt,
} from '../../../shared/lib/colosseum/colosseum-army-receipt';
import { frontColumn } from '../../../shared/lib/colosseum/colosseum-sim';
import { ServerClock } from '../clock/server-clock.service';
import type { PmdProfile } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { ColosseumRunService } from './colosseum-run.service';

/**
 * The run service over the v2 receipt (doc 64 v2), on the shipped bank:
 * every step is one save transaction and one `markDirty`, a run starts free
 * and drops v1's receipt, a sealed bout settles once on the service's own
 * replay of its seed, a placed formation seals unpriced, a cash out pays the
 * purse into carried Poké once, and a card the bank cannot replay is called
 * off (R12). The reducer's every rule is `colosseum-army-receipt.spec.ts`'s;
 * this is the seam around it.
 */
describe('ColosseumRunService (doc 64 v2)', () => {
    const CARRIED = 1234;
    let profile: PmdProfile;
    let writes: number;
    let dirty: number;

    beforeEach(() => {
        console.debug = () => undefined;
        const bank = readFileSync(join(process.cwd(), 'public/colosseum', bankFileName(colosseumSimVersion())), 'utf8');
        vi.stubGlobal('fetch', () => Promise.resolve(new Response(bank, { status: 200 })));
        // Seeds from the CSPRNG, pinned: the run (and so its card and bouts) is the same every time.
        vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
            if (array instanceof Int32Array) array.fill(20261026);
            return array;
        });
        profile = { money: CARRIED, settings: { [COLOSSEUM_DISCARDED_RUN_KEY]: '{"id":1}' } } as unknown as PmdProfile;
        writes = 0;
        dirty = 0;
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
                    },
                },
                { provide: SyncService, useValue: { markDirty: () => dirty++ } },
                { provide: ServerClock, useValue: { gameDay: () => '2026-10-29' } },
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

    async function drafted(): Promise<ColosseumRunService> {
        const service = await opened();
        expect(await service.start()).toBe(true);
        expect(await service.draft([0, 1, 2])).toBe(true);
        expect(service.phase()).toBe('place');
        return service;
    }

    /** Take every pick between bouts the plain way (skip, the even spread, pass, shut) until the next placement. */
    async function toPlacement(service: ColosseumRunService): Promise<void> {
        for (let guard = 0; guard < 6 && service.phase() !== 'place'; guard++) {
            const phase = service.phase();
            if (phase === 'recruit') expect(await service.recruit({ kind: 'skip' })).toBe(true);
            else if (phase === 'muster') expect(await service.muster()).toBe(true);
            else if (phase === 'spoils') expect(await service.spoils(-1)).toBe(true);
            else if (phase === 'stall') expect(await service.leaveStall()).toBe(true);
            else break;
        }
    }

    it('starts a run free, drops the v1 receipt, and deals the draft beside bout 1', async () => {
        const service = await opened();
        expect(service.phase()).toBeNull();
        expect(service.gateOpen()).toBe(true);
        expect(await service.start()).toBe(true);
        expect(service.money()).toBe(CARRIED);
        expect(profile.settings?.[COLOSSEUM_DISCARDED_RUN_KEY]).toBeUndefined();
        expect(readArmyReceipt(profile.settings)).toEqual(service.receipt());
        expect(service.phase()).toBe('draft');
        expect(service.draftOffer()).toHaveLength(6);
        expect(service.nextOpponent()?.bout).toBe(0);
        // No army yet, so no matchup to stage.
        expect(service.nextMatchup()).toBeNull();
        expect(writes).toBe(1);
        expect(dirty).toBe(1);
        // A second start is refused while the run is live, and writes nothing.
        expect(await service.start()).toBe(false);
        expect(service.refusal()).toBe('liveRun');
        expect(writes).toBe(1);
    });

    it('drafts an army that fights as Red at the bout\'s level, with its frozen moves', async () => {
        const service = await drafted();
        const r = service.receipt()!;
        expect(r.run.army.map(s => s.count)).toEqual([1, 1, 1]);
        const matchup = service.nextMatchup()!;
        expect(matchup.red.map(f => f.species)).toEqual(r.run.army.map(s => s.species));
        expect(matchup.blue).toEqual(service.nextOpponent()!.fighters);
        const fighter = service.armyFighter(r.run.army[0]!.species, 0);
        expect(matchup.red[0]).toEqual(fighter);
        expect(fighter.moves.length).toBeGreaterThan(0);
    });

    it('seals a bout and settles it once, on its own replay of the seed', async () => {
        const service = await drafted();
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
        // Carried Poké never moves mid-run: only the payout does.
        expect(service.money()).toBe(CARRIED);
        // The second settle finds no open bout.
        expect(await service.settle(record.seed)).toBe(false);
        expect(service.refusal()).toBe('mismatch');
        expect(service.receipt()!.rev).toBe(after.rev);
    });

    it('seals a placed formation as it stands, unpriced (§2.1 C1)', async () => {
        const service = await drafted();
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
        const service = await drafted();
        expect(await service.startBout()).toBe(true);
        expect(await service.settle(service.receipt()!.boutRecord!.seed)).toBe(true);
        await toPlacement(service);
        const purse = service.receipt()!.run.purse;
        expect(await service.cashOut()).toBe(true);
        const r = service.receipt()!;
        expect(r.paid).toBe(true);
        expect(r.run).toMatchObject({ over: true, endReason: 'cashOut', payout: purse });
        expect(service.money()).toBe(CARRIED + purse);
        expect(service.phase()).toBe('over');
        expect(await service.cashOut()).toBe(false);
        expect(service.money()).toBe(CARRIED + purse);
    });

    it('calls off a run whose card this bank cannot replay, on entry (R12)', async () => {
        const service = await drafted();
        const r = service.receipt()!;
        profile = {
            ...profile,
            settings: { ...profile.settings, [COLOSSEUM_ARMY_RUN_KEY]: JSON.stringify({ ...r, simVersion: 'another-build' }) },
        };
        await service.refresh();
        expect(service.receipt()).toMatchObject({ paid: true, run: { over: true, endReason: 'calledOff', payout: 0 } });
        expect(service.money()).toBe(CARRIED);
        expect(service.phase()).toBe('over');
    });

    it('saves a use before its turn; a reload replays it identically and cannot reach back (§4.3 S6)', async () => {
        const service = await drafted();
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
});

