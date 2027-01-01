import { TestBed } from '@angular/core/testing';
import { Injector, signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { DistrictScene } from './district.scene';
import { DistrictLightingVisit } from '../../../../core/scenes/district-kit/district-lighting';
import { Subject } from 'rxjs';
import { Scenes } from '../../../../shared/enums/scenes';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());
function held<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function fixture(pending = true) {
    const events = new TestEventEmitter(), visit = new DistrictLightingVisit();
    const account = signal(1), session = signal(true);
    const auth = { get accountVersion() { return account(); }, set accountVersion(value: number) { account.set(value); },
        get signedIn() { return session(); }, set signedIn(value: boolean) { session.set(value); }, isSignedIn: () => session() };
    const db = { saveGeneration: 1, getTutorialSkipSettlement: vi.fn(async () => pending ? { id: 'local' } : null) };
    const recover = vi.fn(async () => true), reset = vi.fn(() => { throw new Error('layout-admission'); });
    const scene = Object.assign(Object.create(DistrictScene.prototype), {
        recoveryInjector: TestBed.inject(Injector), lightingVisit: visit, events, interactionDb: db, interactionAuth: auth, skipRecovery: { recoverPending: recover },
        scene: { key: Scenes.Plot, isActive: () => false }, sys: { settings: { status: 4 } },
        clearDistrictAmbience: vi.fn(), resetVisitState: reset, stationPoints: new Map(), stationNpcs: new Map(),
        stationSitters: new Map(), swappableKeepers: new Set(), clearInteractables: vi.fn(),
        save: { getStoryFlag: async () => true, finishBagReturns: async () => false, settleParkedHands: async () => undefined, endFalseFusions: async () => 0 }, rosterRows: { whole: () => true }, transitionToKey: vi.fn(),
        trans: { instant: (key: string) => key }, dialogService: { open: vi.fn(() => ({ closed: new Subject<void>(), close: vi.fn() })) },
    });
    return { scene, db, auth, recover, reset, events, visit, create: () => scene.onCreate() as Promise<void> };
}
describe('district recovery is before any staging admission', () => {
    it('holds resets, layouts and walker admission while recovery is pending, including CREATING', async () => {
        const f = fixture(), pending = held<boolean>(); f.recover.mockReturnValue(pending.promise);
        const work = f.create(); await vi.waitFor(() => expect(f.recover).toHaveBeenCalled());
        expect(f.reset).not.toHaveBeenCalled(); pending.resolve(true);
        await expect(work).rejects.toThrow('layout-admission'); expect(f.reset).toHaveBeenCalledTimes(1);
    });
    it('does not call recovery when there is no local pending intent', async () => {
        const f = fixture(false); await expect(f.create()).rejects.toThrow('layout-admission');
        expect(f.recover).not.toHaveBeenCalled();
    });
    it.each(['false', 'reject'])('never admits failed recovery (%s)', async mode => {
        const f = fixture();
        if (mode === 'false') f.recover.mockResolvedValue(false); else f.recover.mockRejectedValue(new Error('disk unavailable'));
        await f.create(); expect(f.reset).not.toHaveBeenCalled(); expect(f.scene.dialogService.open).toHaveBeenCalled();
    });
    it.each(['visit', 'shutdown', 'account', 'session', 'save'])('rejects late recovery after %s retirement', async cause => {
        const f = fixture(), pending = held<boolean>(); f.recover.mockReturnValue(pending.promise);
        const work = f.create(); await vi.waitFor(() => expect(f.recover).toHaveBeenCalled());
        if (cause === 'visit') f.visit.begin(); if (cause === 'shutdown') f.events.emit('shutdown');
        if (cause === 'account') f.auth.accountVersion++; if (cause === 'session') f.auth.signedIn = false;
        if (cause === 'save') f.db.saveGeneration++;
        pending.resolve(true); await work; expect(f.reset).not.toHaveBeenCalled();
        expect(f.scene.transitionToKey).not.toHaveBeenCalled();
    });
});


it('routes a recovered non-Plot visit to the actual owner Plot before any layout admission', async () => {
    const f = fixture(); f.scene.scene.key = Scenes.HubWorld;
    f.scene.ensureScene = vi.fn(async (key: string) => key);
    await f.create();
    expect(f.scene.ensureScene).toHaveBeenCalledWith(Scenes.Plot);
    expect(f.scene.transitionToKey).toHaveBeenCalledWith(Scenes.Plot, {}); expect(f.reset).not.toHaveBeenCalled();
});
it('keeps a failed intent read blocked and closes its owned notice on shutdown without routing', async () => {
    const f = fixture(); f.db.getTutorialSkipSettlement.mockRejectedValueOnce(new Error('read failed'));
    await f.create(); expect(f.reset).not.toHaveBeenCalled();
    const ref = f.scene.dialogService.open.mock.results[0].value;
    f.events.emit('shutdown'); expect(ref.close).toHaveBeenCalledTimes(1);
    ref.closed.next(); expect(f.scene.transitionToKey).not.toHaveBeenCalled();
});

afterEach(() => TestBed.resetTestingModule());
