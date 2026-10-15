import { TestBed } from '@angular/core/testing';
import { Injector } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { MainMenuScene } from './main-menu.scene';
import { signal, computed } from '@angular/core';
import { PmdAuthService } from '../../services/auth/pmd-auth.service';
import { Subject } from 'rxjs';
import { Scenes } from '../../../shared/enums/scenes';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

function held<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function fixture() {
    const events = new TestEventEmitter();
    const account = signal(1), session = signal(true);
    const auth = { get accountVersion() { return account(); }, set accountVersion(value: number) { account.set(value); },
        get signedIn() { return session(); }, set signedIn(value: boolean) { session.set(value); }, isSignedIn: () => session() };
    const db = { saveGeneration: 1 };
    const recover = vi.fn(async () => true);
    const quiz = vi.fn(async () => true);
    const notice = vi.fn(() => {
        const closed = new Subject<void>();
        return { closed, close: vi.fn(() => { closed.next(); closed.complete(); }) };
    });
    const scene = Object.assign(Object.create(MainMenuScene.prototype), {
        recoveryInjector: TestBed.inject(Injector), events, scene: { isActive: () => true }, recoveryDb: db, recoveryAuth: auth,
        skipRecovery: { recoverPending: recover }, saveService: { isQuizCompleted: quiz },
        userService: { hasPokemon: () => false }, storyState: { hasBeat: async () => true, cast: async () => null },
        homeArrival: { coldStartAtHome: async () => true }, trans: { instant: (key: string) => key },
        dialogService: { open: notice }, addInjectableSceneIfNotExists: vi.fn(async (key: string) => key),
        transitionToKey: vi.fn(),
    });
    return { scene, auth, db, events, recover, quiz, notice, play: () => scene['changeScene']() as Promise<void> };
}
describe('Play recovers admitted tutorial skips before routing', () => {
    it('holds quiz and all routing until real recovery succeeds, then routes the granted home', async () => {
        const f = fixture(), pending = held<boolean>(); f.recover.mockReturnValue(pending.promise);
        const work = f.play(); await Promise.resolve();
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
    it.each(['shutdown', 'account', 'session', 'save'])('never routes a retired Play (%s)', async cause => {
        const f = fixture(), pending = held<boolean>(); f.recover.mockReturnValue(pending.promise);
        const work = f.play(); await Promise.resolve();
        if (cause === 'shutdown') f.events.emit('shutdown');
        if (cause === 'account') f.auth.accountVersion++;
        if (cause === 'session') f.auth.signedIn = false;
        if (cause === 'save') f.db.saveGeneration++;
        pending.resolve(true); await work;
        expect(f.quiz).not.toHaveBeenCalled(); expect(f.scene.transitionToKey).not.toHaveBeenCalled();
    });
    it('does not admit duplicate Play while the first is recovering', async () => {
        const f = fixture(), pending = held<boolean>(); f.recover.mockReturnValue(pending.promise);
        const first = f.play(), duplicate = f.play(); pending.resolve(true); await Promise.all([first, duplicate]);
        expect(f.recover).toHaveBeenCalledTimes(1); expect(f.scene.transitionToKey).toHaveBeenCalledTimes(1);
    });
});


it('retires Play on actual PmdAuth background current-user401 without a version change', async () => {
    const f = fixture(), pending = held<boolean>(); f.recover.mockReturnValue(pending.promise);
    const session = signal(true), user = signal<{ id: number } | null>({ id: 1 });
    const auth = Object.assign(Object.create(PmdAuthService.prototype), {
        authIntent: 0, authIntentEpoch: signal(0), accountSession: signal(0), tokenVersion: 1,
        tokens: { accessToken: 'test-access', refreshToken: 'test-refresh' },
        _session: session, _user: user, _twitchLink: signal(null), _identities: signal(null),
        isSignedIn: computed(() => session() || user() !== null),
        getValidAccessToken: async () => 'test-access', apiUrl: (path: string) => path,
    });
    f.scene.recoveryAuth = auth;
    const work = f.play(); await Promise.resolve();
    const version = auth.accountVersion;
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }));
    try { await Reflect.get(PmdAuthService.prototype, 'fetchCurrentUser').call(auth); } finally { fetch.mockRestore(); }
    expect(auth.accountVersion).toBe(version); expect(auth.isSignedIn()).toBe(false);
    pending.resolve(true); await work;
    expect(f.quiz).not.toHaveBeenCalled(); expect(f.scene.transitionToKey).not.toHaveBeenCalled();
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
