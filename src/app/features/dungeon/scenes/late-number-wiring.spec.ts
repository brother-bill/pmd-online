import { vi } from 'vitest';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PIT_ORDER_DAILY } from '@singularity/pmd-contracts';
import { registerListWorld } from '../../../../testing/register-list-services';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';
import { GAME_CLOCK } from '../../../core/services/clock/game-clock';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../shared/config/pit-config';
import type { shinyRosterId } from '../../../shared/lib/boss-taken/boss-taken';
import type { ReceiptWanted } from '../../../core/services/registry/recruit-receipts.service';
import { parkedRunResume } from '../services/parked-resume';
import { DungeonRunService } from '../services/dungeon-run.service';
import { DungeonScene } from './dungeon.scene';

/**
 * A run that started without its number is given one on its way (doc 28
 * §3.1.4): under which run the scene files what joins on which floor, and what
 * a resume brings back. The real run, save and register client, over a fake
 * server. When it asks and how a party agrees is `late-run-number.spec.ts`.
 */
const DUNGEON = getDungeonById('tiny-woods')!;
const SEED = 4242;
const COAT = 987654321;

type Any = Record<string, (...args: unknown[]) => unknown>;
const call = (scene: object, method: string, ...args: unknown[]) => (DungeonScene.prototype as unknown as Any)[method].apply(scene, args);

let world: ReturnType<typeof registerListWorld>;
useRecruitReceipts(true);
beforeEach(() => { world = registerListWorld(); });
afterEach(() => vi.restoreAllMocks());

/** A page with the run on it: set out without an answer, or back on the row it left. */
async function page({ pit = false, pitDay }: { pit?: boolean; pitDay?: string } = {}) {
    const { save, registry, receipts } = world.page();
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    const id = pit ? PIT_ID : DUNGEON.id;
    const clock = TestBed.inject(GAME_CLOCK);
    if (pit) run.startPitRun(SEED, { pitDay: pitDay ?? clock.gameDay(), pitRule: PIT_ORDER_DAILY });
    else run.startRun(DUNGEON, SEED);
    const row = await world.db.getRunState(id);
    let floor = row?.floorNumber ?? 1;
    if (row) run.setResume(parkedRunResume(row, floor));
    else run.setCoatSalt(null, null, 'no-answer');
    const reported: string[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run, db: world.db, saveService: save, guildRegistry: registry, recruitReceipts: receipts,
        registerList: { readPlaces: async () => undefined }, gameClock: clock, auth: TestBed.inject(PmdAuthService),
        session: { isActive: () => false, supportsLateNumber: () => true, peers: () => [] },
        dungeonTurnStore: { floorNumber: () => floor, inventory: () => [{ itemKey: 'apple', count: floor }], addMessage: vi.fn() },
        crashReports: { reportRejection: (at: string) => (error: unknown) => reported.push(`${at}: ${String(error)}`) },
        stairsVote: null, waitingAtStairs: false, acquisitionRun: null, unnumberedRun: null, acquisitionRefusalsSaid: new Set<string>(),
        inBossArena: () => false,
    });
    const park = () => world.db.saveRunState({
        dungeonId: id, runSeed: SEED, floorNumber: floor, belly: 80, inventory: [], status: 'active', rescueJobId: null, ...run.coatRecord(floor),
    });
    await call(scene, 'settleEntryRecruits');
    call(scene, 'openAcquisitionRun');
    const late = call(scene, 'lateRunNumber') as { entered(floor: number): void; leave(next: number): void; cameDownTo(floor: number): void };
    late.entered(floor);
    await park();
    /** As `advanceFloor` and `initTurnSystem` do. */
    const down = async () => {
        late.leave(floor + 1);
        floor++;
        if (pit) run.pitAdvanceTo(floor);
        call(scene, 'openNumberedRun');
        late.cameDownTo(floor);
        await park();
    };
    const shiny = (on = floor) => call(scene, 'receiptWanted', { species: 'Whismur', shiny: true, coat: { floor: on, draw: 3 } }) as ReceiptWanted | undefined;
    const plain = () => call(scene, 'receiptWanted', { species: 'Whismur' }) as ReceiptWanted | undefined;
    return { scene, run, save, reported, late, down, park, shiny, plain, floor: () => floor };
}
const runs = () => world.register.asked('runs').map(({ key, body }) => ({ key, number: body['numberKey'] ?? null, loadout: body['loadout'] }));

/** Set out with no answer, given the number on floor 2, and down to floor 3. */
async function given(options?: Parameters<typeof page>[0]) {
    const p = await page(options);
    world.register.state.coatNumber = COAT;
    await p.down();
    await vi.waitFor(() => expect(p.run.lateNumber()).not.toBeNull());
    return p;
}

describe('a number that came on the way, in the dungeon', () => {
    it('is asked for with the floors\' own seed and the next floor, and is on the row before the floor is left', async () => {
        const p = await given();
        expect(world.register.asked('numbers').map(({ body }) => body)).toEqual([{ protocolVersion: 1, dungeonId: DUNGEON.id, layoutSeed: SEED, fromFloor: 3 }]);
        const number = p.run.lateNumber()!;
        expect(number).toMatchObject({ coatSalt: COAT, fromFloor: 3 });
        await vi.waitFor(async () => expect(await world.db.getRunState(DUNGEON.id)).toMatchObject({ lateNumber: number }));
        expect(p.reported).toEqual([]);
    });

    it('from its first floor on what joins is filed under a run opened with it, and what joined before under the run before', async () => {
        const p = await given();
        // The floor it came on: nothing has changed yet
        expect(p.shiny()).toBeUndefined();
        const before = p.plain()!;
        expect(before.run).not.toHaveProperty('numberKey');
        await p.down();
        const { numberKey } = p.run.lateNumber()!;
        expect(p.shiny()).toMatchObject({ run: { numberKey }, ask: { kind: 'wild', floor: 3, coatDraw: 3 } });
        expect(p.plain()!.run.numberKey).toBe(numberKey);
        // A shiny of an earlier floor that still waits for its answer: never
        expect(p.shiny(2)).toBeUndefined();
        await vi.waitFor(() => expect(runs().map(({ number }) => number)).toEqual([null, numberKey]));
        const [first, second] = runs();
        expect(second.key).not.toBe(first.key);
        // The bag the run was entered with, not the one it has by now
        expect(second.loadout).toEqual(first.loadout);
        // Opened once, not once a floor
        await p.down();
        expect(runs()).toHaveLength(2);
    });

    it('a resume on either side of its first floor keeps it, asks for none and opens its run accordingly', async () => {
        const p = await given();
        const number = p.run.lateNumber()!;
        await p.park();
        const back = await page();
        expect(back.run.lateNumber()).toEqual(number);
        expect(back.shiny()).toBeUndefined();
        await vi.waitFor(() => expect(runs().map(each => each.number)).toEqual([null, null]));
        await back.down();
        expect(back.shiny()).toMatchObject({ run: { numberKey: number.numberKey } });
        const again = await page();
        expect(again.floor()).toBe(3);
        expect(again.shiny()).toMatchObject({ run: { numberKey: number.numberKey } });
        // The run before is not here any more, and its shinies could not be registered under it either
        expect(again.shiny(2)).toBeUndefined();
        await vi.waitFor(() => expect(runs().map(each => each.number)).toEqual([null, null, number.numberKey, number.numberKey]));
        expect(world.register.asked('numbers')).toHaveLength(1);
    });

    it('a run parked while it still had no answer asks on after the resume', async () => {
        const p = await page();
        await p.down();
        const back = await page();
        await back.down();
        await vi.waitFor(() => expect(world.register.asked('numbers').map(({ body }) => body['fromFloor'])).toEqual([3, 4]));
    });

    it('a shiny that joined on either side of its first floor does not come back on a resume', async () => {
        const p = await given();
        const mark = (floor: number) => call(p.scene, 'shinyMet', { floor, draw: 3 }) as Parameters<typeof shinyRosterId>[0];
        await p.save.noteShinyTaken(mark(2));
        await p.save.noteShinyTaken(mark(3));
        expect(mark(2)).toMatchObject({ coatSalt: p.run.coatSalt(1) });
        expect(mark(3)).toMatchObject({ coatSalt: COAT });
        const back = await page();
        expect([2, 3].map(floor => back.run.coatsTakenOn(floor))).toEqual([[3], [3]]);
    });

    it('a run the register opened without the number after all has none for its shinies (a Pit run of another day)', async () => {
        const p = await given({ pit: true });
        world.register.state.dropsNumber = true;
        await p.down();
        const mini = () => call(p.scene, 'miniBossReceiptWanted', { floor: 3 }, { species: 'Dwebble', shiny: true }) as ReceiptWanted | undefined;
        await vi.waitFor(() => expect(mini()).toBeUndefined());
        expect(call(p.scene, 'pitPrizesRegister')).toBe(false);
        expect(runs().at(-1)!.number).toBe(p.run.lateNumber()!.numberKey);
    });

    it('a Pit run of an earlier day does not ask', async () => {
        const p = await page({ pit: true, pitDay: '2020-01-01' });
        await p.down();
        await p.down();
        expect(world.register.asked('numbers')).toEqual([]);
    });
});
