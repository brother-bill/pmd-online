import { TestBed } from '@angular/core/testing';
import { Injector } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { MainMenuScene } from './main-menu.scene';
import { signal } from '@angular/core';
import { AuthService, SessionStore } from '@singularity/ngx-auth';
import type { SessionStatus } from '@singularity/ngx-auth';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BehaviorSubject, Subject } from 'rxjs';
import { Scenes } from '../../../shared/enums/scenes';
import { startPmdAuth } from '../../../core/services/auth/pmd-auth.providers';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/** Play is past its cloud-save wait and inside the recovery (`recoverPending` asked). */
async function recovering(recover: { mock: { calls: unknown[] } }): Promise<void> {
    await vi.waitFor(() => expect(recover.mock.calls.length).toBeGreaterThan(0));
}
function held<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function fixture() {
    const events = new TestEventEmitter();
    const account = signal(1), session = signal(true);
    const auth = { get accountVersion() { return account(); }, set accountVersion(value: number) { account.set(value); },
        get signedIn() { return session(); }, set signedIn(value: boolean) { session.set(value); }, isSignedIn: () => session() };
    const db = { saveGeneration: 1 };
    const gate = vi.fn(async () => 'ready');
    const recover = vi.fn(async () => true);
    const quiz = vi.fn(async () => true);
    const notice = vi.fn(() => {
        const closed = new Subject<void>();
        return { closed, close: vi.fn(() => { closed.next(); closed.complete(); }) };
    });
    const scene = Object.assign(Object.create(MainMenuScene.prototype), {
        recoveryInjector: TestBed.inject(Injector), events, scene: { isActive: () => true }, recoveryDb: db, recoveryAuth: auth,
        menuController: { setBusy: vi.fn() },
        cloudSave: { readyForPlay: gate, playMayWait: () => false },
        skipRecovery: { recoverPending: recover }, saveService: { isQuizCompleted: quiz, onboardingOwed: async () => null },
        storyState: { hasBeat: async () => true, cast: async () => null },
        homeArrival: { coldStartAtHome: async () => true }, trans: { instant: (key: string) => key },
        dialogService: { open: notice }, ensureScene: vi.fn(async (key: string) => key),
        transitionToKey: vi.fn(),
    });
    return { scene, auth, db, events, gate, recover, quiz, notice, play: () => scene['changeScene']() as Promise<void> };
}
describe('Play recovers admitted tutorial skips before routing', () => {
    it('holds quiz and all routing until real recovery succeeds, then routes the granted home', async () => {
        const f = fixture(), pending = held<boolean>(); f.recover.mockReturnValue(pending.promise);
        const work = f.play(); await recovering(f.recover);
        expect(f.quiz).not.toHaveBeenCalled(); expect(f.scene.transitionToKey).not.toHaveBeenCalled();
        pending.resolve(true); await work;
        expect(f.scene.transitionToKey).toHaveBeenCalledWith(Scenes.Plot, {});
    });
    it.each(['false', 'reject'])('keeps failed recovery retryable on the menu (%s)', async mode => {
        const f = fixture();
        if (mode === 'false') f.recover.mockResolvedValueOnce(false); else f.recover.mockRejectedValueOnce(new Error('disk unavailable'));
        await f.play(); expect(f.quiz).not.toHaveBeenCalled(); expect(f.notice).toHaveBeenCalledTimes(1);
        expect(f.scene.transitionToKey).not.toHaveBeenCalled();
        await f.play(); expect(f.scene.transitionToKey).toHaveBeenCalledWith(Scenes.Plot, {});
    });
    it('routes nothing once the menu has shut down', async () => {
        const f = fixture(), pending = held<boolean>(); f.recover.mockReturnValue(pending.promise);
        const work = f.play(); await recovering(f.recover);
        f.events.emit('shutdown');
        pending.resolve(true); await work;
        expect(f.gate).toHaveBeenCalledTimes(1); expect(f.recover).toHaveBeenCalledTimes(1);
        expect(f.quiz).not.toHaveBeenCalled(); expect(f.scene.transitionToKey).not.toHaveBeenCalled();
    });
    it.each(['account', 'session', 'save'])('never routes the reads of a retired pass, only a fresh one (%s)', async cause => {
        const f = fixture(), pending = held<boolean>(), fresh = held<boolean>();
        f.recover.mockReturnValueOnce(pending.promise).mockReturnValueOnce(fresh.promise);
        const work = f.play(); await recovering(f.recover);
        if (cause === 'account') f.auth.accountVersion++;
        if (cause === 'session') f.auth.signedIn = false;
        if (cause === 'save') f.db.saveGeneration++;
        pending.resolve(true);
        await vi.waitFor(() => expect(f.recover).toHaveBeenCalledTimes(2));
        // From the top: the cloud save is waited for again, and nothing came of the first pass.
        expect(f.gate).toHaveBeenCalledTimes(2);
        expect(f.quiz).not.toHaveBeenCalled(); expect(f.scene.transitionToKey).not.toHaveBeenCalled();
        fresh.resolve(true); await work;
        expect(f.quiz).toHaveBeenCalledTimes(1);
        expect(f.scene.transitionToKey).toHaveBeenCalledExactlyOnceWith(Scenes.Plot, {});
    });
    it('does not admit duplicate Play while the first is recovering', async () => {
        const f = fixture(), pending = held<boolean>(); f.recover.mockReturnValue(pending.promise);
        const first = f.play(), duplicate = f.play(); pending.resolve(true); await Promise.all([first, duplicate]);
        expect(f.recover).toHaveBeenCalledTimes(1); expect(f.scene.transitionToKey).toHaveBeenCalledTimes(1);
    });
});


it('starts Play over on actual PmdAuth background current-user401 without a version change', async () => {
    // The real service over a stand-in for ngx-auth's SessionStore: a
    // returning player (the last-user hint) whose restore has not answered.
    localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: 1 }));
    const status = signal<SessionStatus>('restoring');
    const store = { status, currentUser$: new BehaviorSubject(null), sessionEnded$: new Subject(), init: vi.fn() };
    TestBed.configureTestingModule({ providers: [
        { provide: SessionStore, useValue: store },
        { provide: AuthService, useValue: { accountChanged$: new Subject() } },
    ] });
    const f = fixture(), pending = held<boolean>(), fresh = held<boolean>();
    f.recover.mockReturnValueOnce(pending.promise).mockReturnValueOnce(fresh.promise);
    const auth = TestBed.inject(PmdAuthService);
    TestBed.runInInjectionContext(startPmdAuth);
    expect(auth.isSignedIn()).toBe(true);
    f.scene.recoveryAuth = auth;
    const work = f.play(); await recovering(f.recover);
    const version = auth.accountVersion;
    // The server answers the restore: nobody is signed in (a 401).
    status.set('signed-out');
    expect(auth.accountVersion).toBe(version); expect(auth.isSignedIn()).toBe(false);
    pending.resolve(true);
    await vi.waitFor(() => expect(f.recover).toHaveBeenCalledTimes(2));
    localStorage.removeItem(LAST_USER_HINT_KEY);
    expect(f.gate).toHaveBeenCalledTimes(2);
    expect(f.quiz).not.toHaveBeenCalled(); expect(f.scene.transitionToKey).not.toHaveBeenCalled();
    fresh.resolve(true); await work;
    expect(f.scene.transitionToKey).toHaveBeenCalledExactlyOnceWith(Scenes.Plot, {});
});

afterEach(() => TestBed.resetTestingModule());


it('retries Play without stacking notices or restoring focus into a new story', async () => {
    const f = fixture(); f.recover.mockResolvedValueOnce(false);
    await f.play(); const ref = f.notice.mock.results[0].value;
    expect(f.notice).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ restoreFocus: false }));
    await f.play(); expect(ref.close).toHaveBeenCalledTimes(1);
    expect(f.notice).toHaveBeenCalledTimes(1); expect(f.scene.transitionToKey).toHaveBeenCalledWith(Scenes.Plot, {});
});
it.each(['account', 'session'])('retires only the retained failure notice on reactive %s loss', async cause => {
    const f = fixture(); f.recover.mockResolvedValueOnce(false);
    await f.play(); const ref = f.notice.mock.results[0].value;
    TestBed.tick(); expect(ref.close).not.toHaveBeenCalled();
    if (cause === 'account') f.auth.accountVersion++; else f.auth.signedIn = false;
    TestBed.tick(); expect(ref.close).toHaveBeenCalledTimes(1);
    expect(f.events.listenerCount('shutdown')).toBe(0); expect(f.events.listenerCount('destroy')).toBe(0);
});
