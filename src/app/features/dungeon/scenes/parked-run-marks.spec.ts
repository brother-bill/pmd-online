import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { DungeonScene } from './dungeon.scene';
import { FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../services/dungeon-run.service';
import { parkedRunResume } from '../services/parked-resume';
import { SosPostDialogComponent } from '../ui/dialog/sos-post-dialog/sos-post-dialog.component';

/**
 * Every park of a run records the boss that joined and the shinies knocked
 * out (owner 2026-12-23: "need to make sure people can't duplicate").
 *
 * A park replaces the whole row (`DungeonScene.parkedRow`), so a mark one of
 * them left out would be gone, and the resume would offer the boss and stand
 * the shiny up again. Each park is the scene's own, on the real run service;
 * the row goes through the fake collections and the real `parkedRunResume`
 * into a new run, as after a reload.
 */

const DEF = getDungeonById('mt-thunder')!;
const SEED = 7919;
const SHINY_DRAW = 7;

type Call = (name: string, ...args: unknown[]) => Promise<unknown>;

const PARKS: readonly { name: string; signedIn: boolean; status: PmdRunState['status']; park: (call: Call) => Promise<unknown> }[] = [
    { name: 'a Rest', signedIn: false, status: 'active', park: call => call('quicksaveRun') },
    {
        name: 'the entry save',
        signedIn: false,
        status: 'active',
        park: call => call('quicksaveRun', { party: [], turnsOnFloor: 4, storyGuest: null }),
    },
    { name: 'an SOS on the board', signedIn: true, status: 'awaiting-rescue', park: call => call('maybePostRescue', DEF) },
    { name: 'an SOS by code', signedIn: false, status: 'awaiting-rescue', park: call => call('maybePostRescue', DEF) },
];

const newRun = () => TestBed.runInInjectionContext(() => new DungeonRunService());

/** `run` standing on `floor`, on a save of its own. */
function sceneOn(run: DungeonRunService, floor: number, signedIn: boolean) {
    const db = new FakeDatabaseService();
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.resumeRunState(floor, 80, [{ itemKey: 'oran_berry', count: 3 }]);
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run,
        db,
        dungeonTurnStore: store,
        auth: { isSignedIn: () => signedIn, accountVersion: 1 },
        nameText: (key: string) => key,
        trans: { instant: (key: string) => key },
        dialogService: {
            confirm: async () => true,
            open: (component: unknown) => ({
                closed: of(component === SosPostDialogComponent ? { friendsOnly: false } : undefined),
            }),
        },
        rescue: { post: async () => ({ kind: 'posted', job: { id: 42 } }) },
        rescueOffers: { options: async () => [] },
        rescueCodes: { sosCodeFor: () => 'SOSCODE' },
        saveService: { getProfile: async () => ({ teamName: 'Team' }), holdSosWallets: async () => {} },
            crashReports: { reportRejection: () => () => undefined },
        dungeonState: { getLootedTiles: () => [], getTrapUses: () => ({}) },
        turnEngine: { getTurnsOnFloor: () => 0 },
        snapshotPartyVitals: () => [],
    });
    const call: Call = (name, ...args) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].call(scene, ...args);
    const row = async () => (await db.getRunState(DEF.id)) as PmdRunState;
    return { call, row };
}

/** The run a reload makes of `row`, as the town resumes it (`launchFrozenRun`). */
function resumed(row: PmdRunState): DungeonRunService {
    const run = newRun();
    run.startRun(DEF, row.runSeed);
    run.rerollFloorContents();
    run.setResume(parkedRunResume(row, row.floorNumber));
    return run;
}

beforeEach(() => TestBed.configureTestingModule({}));
afterEach(() => vi.restoreAllMocks());

describe.each(PARKS)('$name keeps what the run may not pay twice', ({ signedIn, status, park }) => {
    function onBossFloor() {
        const run = newRun();
        run.startRun(DEF, SEED);
        const floor = run.totalFloors();
        return { run, floor, ...sceneOn(run, floor, signedIn) };
    }

    it('the boss that joined and the shiny knocked out are both known to the resume', async () => {
        const { run, floor, call, row } = onBossFloor();
        run.noteBossTaken(floor);
        run.noteCoatTaken(floor, SHINY_DRAW);
        const salt = run.coatSalt(1);
        await park(call);

        const saved = await row();
        expect(saved).toMatchObject({ status, floorNumber: floor, bossTakenFloor: floor, coatsTaken: [SHINY_DRAW] });
        const back = resumed(saved);
        expect(back.bossTakenOn(floor)).toBe(true);
        expect(back.coatsTakenOn(floor)).toEqual([SHINY_DRAW]);
        expect(back.coatSalt(1)).toBe(salt);
    });

    it('and so is a second park of the resumed run', async () => {
        const first = onBossFloor();
        first.run.noteBossTaken(first.floor);
        first.run.noteCoatTaken(first.floor, SHINY_DRAW);
        await park(first.call);
        const back = resumed(await first.row());

        const second = sceneOn(back, first.floor, signedIn);
        await park(second.call);
        const again = resumed(await second.row());
        expect(again.bossTakenOn(first.floor)).toBe(true);
        expect(again.coatsTakenOn(first.floor)).toEqual([SHINY_DRAW]);
    });

    it('a run that took neither is offered both', async () => {
        const { floor, call, row } = onBossFloor();
        await park(call);
        const back = resumed(await row());
        expect(back.bossTakenOn(floor)).toBe(false);
        expect(back.coatsTakenOn(floor)).toEqual([]);
    });

    it('the floors its shortcuts skipped and the last landing come back, park after park (doc 105 §8)', async () => {
        const run = newRun();
        run.startRun(DEF, SEED);
        // Shorter than a real one, to stay inside this dungeon
        run.noteShortcut(2, 5);
        const first = sceneOn(run, 5, signedIn);
        await park(first.call);
        const saved = await first.row();
        expect(saved).toMatchObject({ floorNumber: 5, shortcuts: { skipped: 2, landing: 5 } });

        const back = resumed(saved);
        const second = sceneOn(back, 6, signedIn);
        await park(second.call);
        const again = resumed(await second.row());
        expect([again.floorsSkipped(), again.shortcutLanding()]).toEqual([2, 5]);
    });

    it('a run that took no shortcut parks no field for it', async () => {
        const { call, row } = onBossFloor();
        await park(call);
        const saved = await row();
        expect(saved.shortcuts).toBeUndefined();
        const back = resumed(saved);
        expect([back.floorsSkipped(), back.shortcutLanding()]).toEqual([0, null]);
    });
});
