import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';

import { BulletinBoardDialogComponent } from './bulletin-board-dialog.component';
import { fakeStoryDirector } from '../../../../../../testing/fake-story-director';

// The component module reaches the EventBus, which extends Phaser's emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The board is a story moment (`station` / `board`, doc 35 §2.1): A1-8's
 * posting and its cancellation play when the director hands them out, behind
 * the board's own dungeon-6 gate, and the note is the same one on the same
 * visits as before.
 *
 * The director is the real scheduling function over the shipped campaigns
 * (`fakeStoryDirector`); `initWrongness` is driven through the prototype over
 * a stand-in with the actual scene/account/save ownership producers. The
 * optional response cases use TestBed for their retained Angular effect.
 */

/** Every required Act 1 beat: the campaign reads as complete. */
const ACT1_DONE = [
    'act1.awakening',
    'act1.bidoof',
    'act1.alakazam-sighting',
    'act1.guild-induction',
    'act1.first-graypatch',
    'act1.vignette-bell',
    'act1.mewtwo',
    'act1.lugia',
];

function makeBoard(options: { held?: string[]; unlocked?: number } = {}) {
    const director = fakeStoryDirector(options);
    const marked: string[] = [];
    const owner = boardOwner();
    const board = Object.assign(Object.create(BulletinBoardDialogComponent.prototype), owner.fields, {
        wrongnessCancellationReady: signal(false),
        progress: { highestUnlockedIndex: () => options.unlocked ?? 6 },
        storyDirector: director,
        storyState: {
            hasBeat: async (beat: string) => director.beats.has(beat),
            markBeat: vi.fn(async (beat: string) => {
                marked.push(beat);
                director.beats.add(beat);
            }),
        },
        trans: { instant: (key: string) => key },
        wrongnessNote: signal<string | null>(null),
    }) as BulletinBoardDialogComponent;
    const open = async () => {
        (board as unknown as { wrongnessNote: ReturnType<typeof signal> }).wrongnessNote.set(null);
        (board as unknown as { wrongnessCancellationReady: ReturnType<typeof signal> }).wrongnessCancellationReady.set(false);
        await (
            BulletinBoardDialogComponent.prototype as unknown as {
                initWrongness(): Promise<void>;
            }
        ).initWrongness.call(board);
        return (board as unknown as { wrongnessNote: () => string | null }).wrongnessNote();
    };
    return { open, director, marked, owner, board };
}

describe('BulletinBoardDialogComponent station moment — A1-8 wrongness', () => {
    it('raises station/board and posts, then cancels, through the director', async () => {
        const { open, director, marked } = makeBoard({ held: ['act1.vignette-bell'] });

        const notes = [await open(), await open(), await open()];

        expect(director.moments[0]).toEqual({ kind: 'station', where: 'board' });
        expect(director.moment).toHaveBeenCalledWith({ kind: 'station', where: 'board' }, expect.any(Function));
        expect(notes).toEqual([
            'story.act1.wrongness1.post',
            'story.act1.wrongness1.cancel',
            null,
        ]);
        expect(director.playedIds()).toEqual(['act1.wrongness-posted', 'act1.wrongness-1']);
        expect(marked).toEqual([]);
    });

    it('raises nothing before dungeon 6 is open', async () => {
        const { open, director, marked } = makeBoard({
            held: ['act1.vignette-bell'],
            unlocked: 5,
        });

        expect(await open()).toBeNull();
        expect(director.moments).toEqual([]);
        expect(marked).toEqual([]);
    });

    it('still posts behind its own gate where the registry stand-in has not played', async () => {
        // The registry gates the posting on the bell, the nearest thing it
        // can write to "dungeon 6 is open"; the board's gate still rules.
        const { open, director, marked } = makeBoard();

        expect(await open()).toBe('story.act1.wrongness1.post');
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual(['act1.wrongness-posted']);

        // …and the cancellation, whose registry gate is only the posting,
        // comes back through the director.
        expect(await open()).toBe('story.act1.wrongness1.cancel');
        expect(director.playedIds()).toEqual(['act1.wrongness-1']);
    });

    it('still posts after Act 1 is complete, when the director offers nothing', async () => {
        const { open, director, marked } = makeBoard({ held: ACT1_DONE });

        expect(await open()).toBe('story.act1.wrongness1.post');
        expect(await open()).toBe('story.act1.wrongness1.cancel');
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual(['act1.wrongness-posted', 'act1.wrongness-1']);
    });
});

import { EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { BaseScene } from '../../../../../core/scenes/base/base.scene';
import { SceneService } from '../../../../../core/services/scene/scene.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { HttpErrorResponse } from '@angular/common/http';
import { LAST_USER_HINT_KEY, PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../../../testing/fake-auth-session';
import type { DatabaseService } from '../../../../../core/services/database/database.service';
import { makeDb } from '../../../../../../testing/fake-save-db';
import { TestEventEmitter } from '../../../../../../testing/phaser.mock';
import type { StoryTextData } from '../../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { startPmdAuth } from '../../../../../core/services/auth/pmd-auth.providers';

function boardOwner(realAuth?: PmdAuthService) {
    const { service: rawDb, collections } = makeDb();
    const db: DatabaseService = rawDb;
    const accountSession = signal(0);
    const auth: PmdAuthService = realAuth ?? Object.assign(Object.create(PmdAuthService.prototype),
        { accountSession, authIntent: 0, authIntentEpoch: signal(0), isSignedIn: signal(false) });
    const events = new TestEventEmitter();
    const native: BaseScene = Object.assign(Object.create(BaseScene.prototype),
        { debugVisit: 1, events, scene: { isActive: () => true } });
    const sceneService = new SceneService(); sceneService.setCurrentScene(native);
    const closed = signal(false);
    let destroyed = false;
    const callbacks = new Set<() => void>();
    const destroyRef = { get destroyed() { return destroyed; }, onDestroy: (callback: () => void) => {
        callbacks.add(callback); return () => { callbacks.delete(callback); };
    } };
    const destroy = () => { destroyed = true; closed.set(true); for (const callback of [...callbacks]) callback(); };
    return { fields: { db, auth, sceneService, closed, destroyRef }, db, collections, native, events,
        destroy, changeAccount: () => accountSession.update(value => value + 1) };
}

class ReadBoardProbe extends BulletinBoardDialogComponent {
    readCancellation(): Promise<void> { return this.readWrongness(); }
}

async function readBoard(options: { noPartner?: boolean; hero?: boolean; ready?: boolean; delayedClose?: boolean; realAuth?: PmdAuthService } = {}) {
    const owner = boardOwner(options.realAuth);
    await owner.collections.pmdProfile.insert({ id: 'main', partnerRosterId: options.noPartner ? undefined : 'buddy',
        heroRosterId: options.hero ? 'me' : undefined });
    await owner.collections.pmdRoster.insert({ id: 'buddy', species: 'Raichu', dexNo: 26,
        partySlot: -1, recruitedAt: '2026-10-14T00:00:00Z' });
    if (options.hero) {
        await owner.collections.pmdRoster.insert({ id: 'me', species: 'Riolu', dexNo: 447,
            partySlot: 0, recruitedAt: '2026-10-13T00:00:00Z' });
    }
    const save: SaveService = Object.assign(Object.create(SaveService.prototype), { db: owner.db, profileWrites: Promise.resolve() });
    const boardClosed = new Subject<void>();
    const responseClosed = new Subject<void>();
    const uiOpen = signal(true);
    const response = { closed: responseClosed, close: vi.fn(() => {
        uiOpen.set(false); responseClosed.next(); responseClosed.complete();
    }) };
    const dialogRef = { closed: boardClosed, close: vi.fn(() => {
        if (!options.delayedClose) finishBoardClose();
    }) };
    const finishBoardClose = () => {
        // Genuine CDK close disposes/destroys the component BEFORE closed emits.
        owner.destroy(); uiOpen.set(false); boardClosed.next(); boardClosed.complete();
    };
    const data: StoryTextData[] = [];
    const open = vi.fn((_component: unknown, config: { data: StoryTextData }) => {
        expect(uiOpen(), 'a second dialog must not overlap the board').toBe(false);
        data.push(config.data); uiOpen.set(true); return response;
    });
    const cast = vi.fn(); const mark = vi.fn(); const report = vi.fn();
    const board: ReadBoardProbe = Object.assign(Object.create(ReadBoardProbe.prototype), owner.fields, {
        save, dialogRef, dialogService: { hasOpenDialogs: uiOpen, open },
        environmentInjector: TestBed.inject(EnvironmentInjector),
        wrongnessCancellationReady: signal(options.ready ?? true), wrongnessReadRequested: signal(false),
        trans: { instant: (key: string) => key },
        storyState: { speciesName: (species: string) => `i18n:${species}`, cast, markBeat: mark },
        crashReports: { reportRejection: () => report },
    });
    return { ...owner, board, save, open, data, response, dialogRef, finishBoardClose, uiOpen, cast, mark, report };
}

describe('an explicitly read canceled-road Partner reaction', () => {
    it('reads the real benched/evolved anchored partner and survives intended destroy-before-closed', async () => {
        const h = await readBoard();
        const reading = h.board.readCancellation();
        await vi.waitFor(() => expect(h.open).toHaveBeenCalledTimes(1));
        expect(h.dialogRef.close).toHaveBeenCalledTimes(1);
        expect(h.data[0].lines).toEqual([
            { text: 'story.act1.wrongness1.partner.1', speaker: { dexNo: 26, name: 'i18n:Raichu', emotion: 'Surprised' } },
            { text: 'story.act1.wrongness1.partner.2', speaker: { dexNo: 26, name: 'i18n:Raichu', emotion: 'Worried' } },
            { text: 'story.act1.wrongness1.partner.3', speaker: { dexNo: 26, name: 'i18n:Raichu', emotion: 'Worried' } },
            { text: 'story.act1.wrongness1.partner.4', speaker: { dexNo: 26, name: 'i18n:Raichu', emotion: 'Determined' } },
        ]);
        expect(h.cast).not.toHaveBeenCalled(); expect(h.mark).not.toHaveBeenCalled();
        h.response.close(); await reading;
        expect(h.response.close).toHaveBeenCalledTimes(1);
    });

    it('gives the recorded hero their one line, second, in their own voice (#5072 R42)', async () => {
        const h = await readBoard({ hero: true });
        const reading = h.board.readCancellation();
        await vi.waitFor(() => expect(h.open).toHaveBeenCalledTimes(1));
        expect(h.data[0].lines.map(line => typeof line === 'string' ? line : line.text)).toEqual([
            'story.act1.wrongness1.partner.1',
            'story.act1.wrongness1.hero.1',
            'story.act1.wrongness1.partner.2',
            'story.act1.wrongness1.partner.3',
            'story.act1.wrongness1.partner.4',
        ]);
        const heroLine = h.data[0].lines[1];
        expect(typeof heroLine === 'string' ? null : heroLine.speaker).toEqual({ dexNo: 447, name: 'i18n:Riolu', emotion: 'Worried' });
        h.response.close(); await reading;
    });

    it('does not auto-react to an unrelated posting or invent a missing partner', async () => {
        const post = await readBoard({ ready: false });
        await post.board.readCancellation(); expect(post.open).not.toHaveBeenCalled();
        const missing = await readBoard({ noPartner: true });
        await missing.board.readCancellation(); expect(missing.open).not.toHaveBeenCalled();
        expect(missing.dialogRef.close).not.toHaveBeenCalled();
        expect(missing.cast).not.toHaveBeenCalled();
    });

    it('latches a repeated click and abandons a held profile read after ordinary board destruction', async () => {
        const h = await readBoard();
        let finish!: () => void;
        const held = new Promise<void>(resolve => { finish = resolve; });
        const collections = h.db.collections.bind(h.db);
        const read = vi.spyOn(h.db, 'collections').mockImplementation(async () => { await held; return collections(); });
        const reading = h.board.readCancellation(); const duplicate = h.board.readCancellation();
        await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
        h.destroy(); finish(); await reading; await duplicate;
        expect(h.open).not.toHaveBeenCalled(); expect(h.dialogRef.close).not.toHaveBeenCalled();
    });

    it.each(['account', 'save', 'scene'] as const)('abandons a held roster read when %s ownership changes', async kind => {
        const h = await readBoard();
        let finish!: () => void; const held = new Promise<void>(resolve => { finish = resolve; });
        const original = h.save.getRoster.bind(h.save);
        const read = vi.spyOn(h.save, 'getRoster').mockImplementation(async () => { await held; return original(); });
        const reading = h.board.readCancellation();
        await vi.waitFor(() => expect(read).toHaveBeenCalled());
        if (kind === 'account') h.changeAccount();
        if (kind === 'save') await h.db.replaceSave(async () => undefined);
        if (kind === 'scene') { h.events.emit('shutdown'); Reflect.set(h.native, 'debugVisit', 2); }
        finish(); await reading;
        expect(h.open).not.toHaveBeenCalled();
    });

    it('does not stack on a replacement dialog during the intended close handoff', async () => {
        const h = await readBoard({ delayedClose: true });
        const reading = h.board.readCancellation();
        await vi.waitFor(() => expect(h.dialogRef.close).toHaveBeenCalled());
        h.finishBoardClose(); h.uiOpen.set(true); await reading;
        expect(h.open).not.toHaveBeenCalled();
    });

    it.each(['account', 'save', 'scene'] as const)('retires only its owned response when %s changes', async kind => {
        const h = await readBoard(); const reading = h.board.readCancellation();
        await vi.waitFor(() => expect(h.open).toHaveBeenCalled());
        if (kind === 'account') h.changeAccount();
        if (kind === 'save') await h.db.replaceSave(async () => undefined);
        if (kind === 'scene') { h.events.emit('shutdown'); Reflect.set(h.native, 'debugVisit', 2); }
        TestBed.tick(); await reading;
        expect(h.response.close).toHaveBeenCalledTimes(1);
        expect(h.open).toHaveBeenCalledTimes(1);
        expect(h.report).not.toHaveBeenCalled();
    });
});

it('retires an old init while the actual director moment is held', async () => {
    const h = makeBoard({ held: ['act1.vignette-bell'] });
    let release!: () => void; let started!: () => void;
    const entered = new Promise<void>(resolve => { started = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const moment = h.director.moment.getMockImplementation()!;
    vi.spyOn(h.director, 'moment').mockImplementation(async (...args) => { started(); await held; return moment(...args); });
    const pending = h.open(); await entered;
    h.owner.destroy(); release();
    expect(await pending).toBeNull();
    expect(h.director.playedIds()).toEqual([]); expect(h.marked).toEqual([]);
});

it('passes the captured live predicate to the existing cancellation write before enabling Talk', async () => {
    const h = makeBoard({ held: ['act1.vignette-bell', 'act1.wrongness-posted'] });
    let release!: () => void; let started!: () => void;
    const entered = new Promise<void>(resolve => { started = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const original = h.director.played.bind(h.director);
    const played = vi.fn(async (due: Parameters<typeof original>[0], owned?: () => boolean) => {
        started(); await held; if (owned?.() === false) return; await original(due);
    });
    Reflect.set(h.director, 'played', played);
    const pending = h.open(); await entered;
    expect(Reflect.get(h.board, 'wrongnessCancellationReady')()).toBe(false);
    expect(played).toHaveBeenCalledWith(expect.objectContaining({ beat: expect.objectContaining({ id: 'act1.wrongness-1' }) }), expect.any(Function));
    h.owner.destroy(); release(); await pending;
    expect(h.director.playedIds()).toEqual(['act1.wrongness-1']);
    expect(h.director.beats.has('act1.wrongness-1')).toBe(false);
    expect(Reflect.get(h.board, 'wrongnessCancellationReady')()).toBe(false);
});

it('detaches the captured original emitter and preserves a same-object replacement emitter', async () => {
    const h = await readBoard(); const reading = h.board.readCancellation();
    await vi.waitFor(() => expect(h.open).toHaveBeenCalled());
    const replacement = new TestEventEmitter(); const listener = vi.fn(); replacement.on('shutdown', listener);
    Reflect.set(h.native, 'events', replacement); Reflect.set(h.native, 'debugVisit', 2);
    h.fields.sceneService.setCurrentScene(h.native); await reading;
    expect(h.events.listenerCount('shutdown')).toBe(0); expect(h.events.listenerCount('destroy')).toBe(0);
    expect(replacement.listenerCount('shutdown')).toBe(1);
    replacement.emit('shutdown'); expect(listener).toHaveBeenCalledTimes(1);
    expect(h.response.close).toHaveBeenCalledTimes(1);
});

it('does not create a profile or anchor when no recorded profile exists', async () => {
    const h = await readBoard(); h.collections.pmdProfile.rows.clear();
    const profile = vi.spyOn(h.save, 'getProfile');
    await h.board.readCancellation();
    expect(h.collections.pmdProfile.rows.size).toBe(0);
    expect(profile).not.toHaveBeenCalled(); expect(h.cast).not.toHaveBeenCalled();
    expect(h.open).not.toHaveBeenCalled(); expect(h.report).not.toHaveBeenCalled();
});

it('cleans a response allocated during synchronous scene retirement without leaking it', async () => {
    const h = await readBoard(); const open = h.open.getMockImplementation()!;
    h.open.mockImplementation((...args) => { const ref = open(...args); h.events.emit('shutdown'); return ref; });
    await h.board.readCancellation();
    expect(h.response.close).toHaveBeenCalledTimes(1);
    expect(h.events.listenerCount('shutdown')).toBe(0); expect(h.events.listenerCount('destroy')).toBe(0);
    expect(h.report).not.toHaveBeenCalled();
});

it('releases epoch observers after normal response completion and leaves a later dialog alone', async () => {
    const h = await readBoard(); const reading = h.board.readCancellation();
    await vi.waitFor(() => expect(h.open).toHaveBeenCalled());
    h.response.close(); await reading;
    h.uiOpen.set(true); h.changeAccount(); await h.db.replaceSave(async () => undefined);
    TestBed.tick();
    expect(h.response.close).toHaveBeenCalledTimes(1);
    expect(h.uiOpen()).toBe(true);
    expect(h.events.listenerCount('shutdown')).toBe(0); expect(h.events.listenerCount('destroy')).toBe(0);
});


it.each(['signOut', 'pending-GIS', 'server-revocation', 'same-account-validation'] as const)
('observes actual PmdAuth %s while its partner response is mounted', async kind => {
    TestBed.resetTestingModule();
    localStorage.clear();
    // The real cookie session over api-time stand-ins. A returning player
    // (the last-user hint) whose restore is still waiting on current-user.
    const answer = new Subject<{ id: number; email: string }>();
    if (kind !== 'signOut' && kind !== 'pending-GIS') localStorage.setItem(LAST_USER_HINT_KEY, JSON.stringify({ id: 7 }));
    const server: FakeAuthServer = {
        user: kind === 'signOut' ? { id: 7, email: 'fixture@example.com' } : null, refreshStatus: 401,
        currentUser: kind === 'signOut' || kind === 'pending-GIS' ? undefined : () => answer,
    };
    TestBed.configureTestingModule({ providers: [...provideFakeAuthSession(server)] });
    const auth = TestBed.inject(PmdAuthService);
    TestBed.runInInjectionContext(startPmdAuth);
    const h = await readBoard({ realAuth: auth });
    const reading = h.board.readCancellation();
    try {
        await vi.waitFor(() => expect(h.open).toHaveBeenCalledOnce());
        if (kind === 'signOut') auth.signOut();
        else if (kind === 'pending-GIS') {
            let credentialCallback!: (response: { credential: string }) => void;
            vi.spyOn(auth, 'signInAvailable', 'get').mockReturnValue(true);
            vi.spyOn(auth as unknown as { loadGsi(): Promise<boolean> }, 'loadGsi').mockResolvedValue(true);
            vi.stubGlobal('google', { accounts: { id: {
                initialize: (options: { callback: typeof credentialCallback }) => { credentialCallback = options.callback; },
                renderButton: vi.fn(),
            } } });
            expect(await auth.renderSignInButton(document.createElement('div'))).toBe(true);
            credentialCallback({ credential: 'native-gis-credential' });
        } else {
            if (kind === 'server-revocation') answer.error(new HttpErrorResponse({ status: 401 }));
            else { answer.next({ id: 7, email: 'fixture@example.com' }); answer.complete(); }
            await auth.sessionReady;
        }
        TestBed.tick();
        if (kind === 'same-account-validation') {
            expect(h.response.close).not.toHaveBeenCalled();
            h.response.close();
        }
        await reading;
        expect(h.response.close).toHaveBeenCalledOnce();
        expect(h.open).toHaveBeenCalledOnce();
        expect(h.report).not.toHaveBeenCalled();
        if (kind === 'pending-GIS') auth.signOut();
    } finally {
        if (h.uiOpen()) h.response.close();
        vi.unstubAllGlobals(); localStorage.clear(); TestBed.resetTestingModule();
    }
});
