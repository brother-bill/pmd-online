import { DungeonScene } from '../../dungeon/scenes/dungeon.scene';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import Phaser from 'phaser';
import { TranslationService } from '@singularity/ngx-utils';
import { TutorialSkipControlsService, TutorialSkipState, TutorialSkipTerminal, type TutorialSkipRegistration } from './tutorial-skip-controls.service';
import { TutorialSkipService } from './tutorial-skip.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';

function deferred() { let resolve!: (value: boolean) => void; const promise = new Promise<boolean>(r => { resolve = r; }); return { promise, resolve }; }
function setup() {
    const answer = new Subject<boolean>();
    const account = signal(0), session = signal(true), generation = signal(0);
    const auth = { get accountVersion() { return account(); }, isSignedIn: session };
    const ref = { closed: answer.asObservable(), close: vi.fn((value = false) => { answer.next(value); answer.complete(); }) };
    const open = vi.fn((_component: unknown, _config: unknown, _options: unknown) => ref);
    const begin = vi.fn(async (_value: unknown, active: () => boolean, admitted: () => void) => {
        if (!active()) return false; admitted(); return true;
    });
    const core = { begin, recoverPending: vi.fn(async () => true) };
    TestBed.configureTestingModule({ providers: [
        { provide: PmdAuthService, useValue: auth }, { provide: DatabaseService, useValue: { get saveGeneration() { return generation(); } } },
        { provide: DialogService, useValue: { open } }, { provide: TutorialSkipService, useValue: core },
        { provide: TranslationService, useValue: { instant: (key: string) => key } },
    ] });
    const service = TestBed.inject(TutorialSkipControlsService);
    const events = new Phaser.Events.EventEmitter();
    let current = true;
    const owner: TutorialSkipRegistration = {
        scene: { events } as Phaser.Scene, isActive: () => current, eligible: () => true,
        admit: vi.fn(() => true), capture: vi.fn(() => ({ id: crypto.randomUUID(), money: 0, goods: [], members: [] })),
        retire: vi.fn(), restore: vi.fn(), routeHome: vi.fn(async () => {}),
    };
    return { service, owner, ref, open, begin, core, events, account, session, generation, auth, end: () => { current = false; } };
}
afterEach(() => TestBed.resetTestingModule());

describe('owned tutorial skip controls', () => {
    it('gives ordinary menus a state that holds no save/auth/dialog producer', async () => {
        TestBed.configureTestingModule({});
        const state = TestBed.inject(TutorialSkipState);
        expect(state.eligible()).toBe(false); expect(state.busy()).toBe(false);
        // With no tutorial registered, asking is a no-op rather than a lookup.
        await expect(state.request()).resolves.toBeUndefined();
    });
    it('uses the real confirm contract with cancel default and does nothing on cancellation', async () => {
        const h = setup(); h.service.register(h.owner); h.service.openMenu();
        expect(h.service.menuOpen()).toBe(true);
        const request = h.service.request(); expect(h.service.busy()).toBe(true);
        expect(h.open.mock.calls[0][1]).toMatchObject({ role: 'alertdialog', restoreFocus: false, data: { defaultTo: 'cancel' } });
        expect(h.open.mock.calls[0][2]).toEqual({ prompt: true });
        h.ref.close(false); await request;
        expect(h.owner.admit).not.toHaveBeenCalled(); expect(h.begin).not.toHaveBeenCalled(); expect(h.owner.retire).not.toHaveBeenCalled();
        expect(h.service.busy()).toBe(false);
    });
    it('joins repeated confirmation, retires only after durable admission and stays busy until completion', async () => {
        const h = setup(), gate = deferred(); h.service.register(h.owner);
        h.begin.mockImplementation(async (_value, active, admitted) => { expect(active()).toBe(true); admitted(); return gate.promise; });
        const request = h.service.request(); expect(h.service.request()).toBe(request);
        h.ref.close(true); await Promise.resolve(); await Promise.resolve();
        expect(h.owner.retire).toHaveBeenCalledTimes(1); expect(h.service.busy()).toBe(true);
        gate.resolve(true); await request;
        expect(h.owner.routeHome).toHaveBeenCalledTimes(1); expect(h.owner.restore).not.toHaveBeenCalled();
    });
    it('restores only pre-admission failure, while durable failure retries without new capture or warning', async () => {
        const h = setup(); h.service.register(h.owner);
        h.begin.mockImplementation(async (_value, _active, admitted) => { admitted(); return false; });
        const request = h.service.request(); h.ref.close(true); await request;
        expect(h.service.failed()).toBe(true); expect(h.owner.restore).not.toHaveBeenCalled();
        await h.service.request(); expect(h.core.recoverPending).toHaveBeenCalledTimes(1);
        expect(h.open).toHaveBeenCalledTimes(1); expect(h.owner.capture).toHaveBeenCalledTimes(1); expect(h.owner.routeHome).toHaveBeenCalledTimes(1);
    });
    it('retains the captured admission across an uncertain error and retries the same UUID without reopening gameplay', async () => {
        const h = setup(); h.service.register(h.owner);
        h.begin.mockRejectedValueOnce(new Error('admission outcome not readable'));
        const request = h.service.request(); h.ref.close(true); await request;
        expect(h.owner.restore).not.toHaveBeenCalled(); expect(h.service.failed()).toBe(true);
        expect(h.owner.capture).toHaveBeenCalledOnce(); const first = h.begin.mock.calls[0][0];
        await h.service.request();
        expect(h.open).toHaveBeenCalledOnce(); expect(h.owner.capture).toHaveBeenCalledOnce();
        expect(h.begin.mock.calls[1][0]).toBe(first); expect(h.owner.retire).toHaveBeenCalledOnce();
    });
    it.each(['shutdown', 'destroy'])('closes only its owned warning on %s without admitting old work', async event => {
        const h = setup(); h.service.register(h.owner);
        const request = h.service.request(); h.events.emit(event); await request;
        expect(h.ref.close).toHaveBeenCalledWith(false); expect(h.begin).not.toHaveBeenCalled();
        expect(h.service.eligible()).toBe(false);
    });
    it('reacts to background session rejection without an accountVersion change', async () => {
        const h = setup(); h.service.register(h.owner); TestBed.tick();
        const request = h.service.request(); h.session.set(false); TestBed.tick(); await request;
        expect(h.account()).toBe(0); expect(h.ref.close).toHaveBeenCalledWith(false); expect(h.begin).not.toHaveBeenCalled();
    });
    it('old finally cannot clear a replacement registration or route it home', async () => {
        const h = setup(), gate = deferred(); h.service.register(h.owner);
        h.begin.mockImplementation(async (_value, _active, admitted) => { admitted(); return gate.promise; });
        const request = h.service.request(); h.ref.close(true); await Promise.resolve(); await Promise.resolve();
        const next = { ...h.owner, scene: { events: new Phaser.Events.EventEmitter() } as Phaser.Scene, routeHome: vi.fn(async () => {}) };
        h.service.register(next); h.service.openMenu(); gate.resolve(true); await request;
        expect(h.service.eligible()).toBe(true); expect(h.service.menuOpen()).toBe(true);
        expect(h.owner.routeHome).not.toHaveBeenCalled(); expect(next.routeHome).not.toHaveBeenCalled();
    });
});


describe('tutorial terminal admission', () => {
    it('holds ordinary return until admission fails, then preserves its continuation', async () => {
        const terminal = new TutorialSkipTerminal(); expect(terminal.claimSkip()).toBe(true);
        let paid = false;
        const normal = (async () => { await terminal.wait(); if (terminal.claimNormal()) paid = true; })();
        await Promise.resolve(); expect(paid).toBe(false);
        terminal.restore(); await normal; expect(paid).toBe(true); expect(terminal.claimSkip()).toBe(false);
    });
    it('a committed skip excludes normal credits, and a normal winner excludes skip capture', async () => {
        const terminal = new TutorialSkipTerminal(); terminal.claimSkip();
        const normal = (async () => { await terminal.wait(); return terminal.claimNormal(); })();
        terminal.commitSkip(); expect(await normal).toBe(false); expect(terminal.skipped).toBe(true);
        const returned = new TutorialSkipTerminal(); expect(returned.claimNormal()).toBe(true); expect(returned.claimSkip()).toBe(false);
    });
});


describe('Dungeon preparation retirement through the actual coordinator', () => {
    function dungeon(h: ReturnType<typeof setup>) {
        let party = false;
        const player = { turnLocked: false };
        const adapter = { promptOpen: false, holdPrompt: vi.fn() };
        const engine = {};
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            tutorialSkip: h.service, events: h.events, player, playerAdapter: adapter, turnEngine: engine, _cutsceneActive: false,
            db: { saveGeneration: 0 }, auth: h.auth, scene: { isActive: () => true },
            session: { isActive: () => party, hasCompany: () => party },
            run: { isTutorial: () => true, isActive: () => true, runInstanceId: () => 'owned-run' },
            dungeonTurnStore: { phase: () => 'enemy', setCutsceneActive: vi.fn() },
        });
        DungeonScene.prototype['registerTutorialSkip'].call(scene);
        return { scene, player, join: () => { party = true; } };
    }
    it('party joining cancels a preparing skip and restores the same captured player before any admission', async () => {
        const h = setup(), d = dungeon(h);
        const request = h.service.request(); h.ref.close(true);
        await vi.waitFor(() => expect(d.player.turnLocked).toBe(true));
        d.join(); h.events.emit('update'); await request;
        expect(d.player.turnLocked).toBe(false); expect(d.scene['cutsceneActive']).toBe(false);
        expect(h.begin).not.toHaveBeenCalled(); expect(h.service.eligible()).toBe(false);
    });
    it('retiring the preparing player cannot unlock a replacement player or leave a local terminal wait orphaned', async () => {
        const h = setup(), d = dungeon(h);
        const request = h.service.request(); h.ref.close(true);
        await vi.waitFor(() => expect(d.player.turnLocked).toBe(true));
        const replacement = { turnLocked: true }; d.scene.player = replacement;
        h.events.emit('update'); await request;
        expect(replacement.turnLocked).toBe(true); expect(h.begin).not.toHaveBeenCalled();
        expect(d.scene.tutorialTerminal.available).toBe(true);
    });
});
