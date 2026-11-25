import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FRIEND_PLOT_CONFIG, PutFriendPlotLayoutRequestSchema } from '@singularity/pmd-contracts';
import { FakeHomeSave } from '../../../../testing/home-editor-fakes';
import { startPmdApiServer, type PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { FRIEND_PLOT_LOT } from '../config/friend-plots';
import { EXTERIOR_ID, PERCH_RULES } from '../../../shared/lib/home-layout/placement';
import type { PlotEditTarget } from '../lib/plot-edit-gate';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DailyCycleService } from '../../../core/services/daily-cycle/daily-cycle.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { FriendPlotsService } from './friend-plots.service';
import { FurnitureTransferRecovery } from './furniture-transfer.recovery';
import { HomeEditorStore } from './home-editor.store';
import { HomeService } from './home.service';
import { HomeVisitStore } from './home-visit.store';
import { PlotLoansService } from './plot-loans.service';

/**
 * The decorate flow (doc 22 §6.4): the home editor, opened on the viewer's
 * OWN friend-plot deed, end to end — the real store and the real
 * `FriendPlotsService`, against a small in-memory api-time.
 *
 * What it pins: the gate (only my deed, only with "May decorate", clamped
 * to the lot), that every commit is a layout PUT and never a save write,
 * the loan arithmetic in the palette, the 409 re-read-and-reapply, the
 * freeze on a revoke (with Pack up still working), and the live hint.
 */

/** The home routes' base in a spec: `apiBase()`, the environment's `/api`. */
const base = '/api/pmd';
const ME = 5, HOST = 328, SLOT = 1;
const card = (userId: number) => ({
    userId, teamName: `Team ${userId}`, alias: `Calm Eevee #${userId}`, aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 2,
});
const piece = (furnitureId: string, x: number, y: number, n = x) =>
    ({ instanceId: `${furnitureId}-${n}`, furnitureId, x, y, rot: 0, layer: 'object' });

/** api-time's row for my deed, and its rules for a layout PUT. */
class FakePlotServer {
    placed: Record<string, unknown>[] = [];
    version = 3;
    /**
     * Store a PUT as api-time does: its body through the contract's request
     * schema (the route's DTO), which strips every field the schema does not
     * name. Off by default, where the body is stored as sent.
     */
    asApiTime = false;
    mayDecorate = true;
    owner: number | null = ME;
    readonly puts: { placed: Record<string, unknown>[]; baseVersion: number }[] = [];
    /** Every request that reached it, in order. */
    readonly sent: HttpRequest<unknown>[] = [];

    respond(request: HttpRequest<unknown>): PmdApiAnswer {
        const path = request.urlWithParams.replace(base, '');
        if (request.method === 'PUT' && path === `/homes/${HOST}/plots/${SLOT}/layout`) {
            // As it went over the wire.
            const body = JSON.parse(String(request.serializeBody())) as { placed: Record<string, unknown>[]; baseVersion: number };
            this.puts.push(body);
            if (this.owner !== ME) return { status: 403, body: { message: 'not-plot-owner' } };
            if (!this.mayDecorate && body.placed.length > 0) return { status: 403, body: { message: 'decoration-forbidden' } };
            if (body.baseVersion !== this.version) return { status: 409, body: { message: 'version-conflict' } };
            this.placed = this.asApiTime ? PutFriendPlotLayoutRequestSchema.parse(body).placed : body.placed;
            this.version++;
            return { status: 204 };
        }
        if (request.method === 'GET' && path === `/homes/${HOST}/plots`) {
            return { body: {
                plots: [0, 1, 2].map(slot => slot === SLOT ? this.row() : {
                    slot, owner: null, mayDecorate: false, placed: [], version: 0, updatedAt: '2026-10-16T00:00:00Z',
                }),
                viewer: { isFriend: true, canBuy: false, ownedSlot: this.owner === ME ? SLOT : null },
            } };
        }
        if (request.method === 'GET' && path === '/plots/mine') {
            return { body: {
                deeds: this.owner === ME
                    ? [{ host: card(HOST), slot: SLOT, mayDecorate: this.mayDecorate, placed: this.placed, version: this.version }]
                    : [],
                refunds: [],
            } };
        }
        throw new Error(`unexpected ${request.method} ${path}`);
    }

    private row() {
        return {
            slot: SLOT, owner: this.owner === null ? null : card(this.owner), mayDecorate: this.mayDecorate,
            placed: this.placed, version: this.version, updatedAt: '2026-10-16T00:00:00Z',
        };
    }
}

const target = (mayDecorate = true): PlotEditTarget => ({ host: HOST, hostName: 'Team 328', slot: SLOT, mayDecorate });

/** The running stand-in's off switch, for `afterEach`. */
let stopServer: (() => void) | null = null;

function setup(stock: Record<string, number> = { crate: 3 }) {
    const server = new FakePlotServer();
    const save = new FakeHomeSave();
    save.home = { id: 'main', tier: 1, rooms: [{ id: 'main', w: 12, h: 8, placed: [] }] };
    for (const [itemId, qty] of Object.entries(stock)) save.storage.push({ itemId, qty, lockedQty: 0 });
    const updateHome = vi.spyOn(save, 'updateHome');
    const placeHomeItem = vi.spyOn(save, 'placeHomeItem');
    const notifyPlotSaved = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            HomeEditorStore,
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: FurnitureTransferRecovery, useValue: { recover: async () => 0 } },
            { provide: DailyCycleService, useValue: {
                current: () => null, localDay: () => ({ dayKey: '2026-10-16' }), resolve: async () => undefined,
            } },
            { provide: HomeService, useValue: { markDirty: vi.fn() } },
            // On a visit: MP-1 says read-only, and the hint has somewhere to go.
            { provide: HomeVisitStore, useValue: { readOnly: () => true, notifyHomeChanged: vi.fn(), notifyPlotSaved } },
            { provide: PmdAuthService, useValue: {
                user: signal({ id: ME }), isSignedIn: signal(true), accountVersion: 1, renewSession: async () => false,
            } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined, captureException: vi.fn() } },
        ],
    });
    const store = TestBed.inject(HomeEditorStore);
    stopServer = startPmdApiServer(TestBed.inject(HttpTestingController), request => server.respond(request), server.sent).stop;
    return { server, save, store, updateHome, placeHomeItem, notifyPlotSaved, plots: TestBed.inject(FriendPlotsService) };
}

/** Load the home (as the plot scene does), then stand in my deed's lot. */
async function standInMyLot(store: HomeEditorStore, edit = target()): Promise<void> {
    await store.loadForView();
    store.setPlotTarget(edit);
}

const lastLine = (store: HomeEditorStore) => store.announcement()?.key;
const owned = (store: HomeEditorStore, id: string) => store.catalogue().find(row => row.furnitureId === id)?.owned ?? 0;

afterEach(() => {
    stopServer?.();
    stopServer = null;
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
});

describe('the decorate gate (doc 22 §6.4)', () => {
    it('a visit with no deed of mine on screen stays read-only (MP-1)', async () => {
        const { store, server } = setup();
        await store.loadForView();
        expect(await store.openEditor()).toBe(false);
        expect(lastLine(store)).toBe('story.home.visit.read-only');
        expect(server.sent).toEqual([]);
    });

    it('opens on my deed, as the lot: clamped to its footprint, at the plot\'s cap, the home set aside', async () => {
        const { store } = setup();
        await standInMyLot(store);
        const home = store.rooms();
        expect(await store.openEditor()).toBe(true);
        expect(store.plotMode()).toBe(true);
        expect(lastLine(store)).toBe('story.home.plots.editor.opened');
        expect(store.rooms()).toEqual([{ id: EXTERIOR_ID, ...FRIEND_PLOT_LOT, placed: [] }]);
        expect(store.slotsTotal()).toBe(FRIEND_PLOT_CONFIG.maxPlacedPerPlot);
        store.moveCursor(50, 50);
        expect(store.cursor()).toEqual({ x: FRIEND_PLOT_LOT.w - 1, y: FRIEND_PLOT_LOT.h - 1 });
        store.select('crate');
        expect(await store.placeAt({ x: FRIEND_PLOT_LOT.w, y: 0 })).toBe(false);
        expect(lastLine(store)).toBe('story.home.editor.blocked.out-of-bounds');
        // Done gives the home its own rooms back, untouched.
        store.close();
        expect(store.plotMode()).toBe(false);
        expect(store.rooms()).toEqual(home);
    });

    it('re-asks the server: a slot that is not mine there does not open', async () => {
        const { store, server } = setup();
        server.owner = 9;
        await standInMyLot(store);
        expect(await store.openEditor()).toBe(false);
        expect(lastLine(store)).toBe('story.home.plots.editor.not-yours');
        expect(store.open()).toBe(false);
    });

    it('a frozen deed does not open, and says why', async () => {
        const { store, server } = setup();
        server.mayDecorate = false;
        await standInMyLot(store, target(false));
        expect(await store.openEditor()).toBe(false);
        expect(lastLine(store)).toBe('story.home.plots.editor.frozen');
        expect(server.sent).toEqual([]);
        // Granted on the sign since the view was drawn: the server's answer wins both ways.
        server.mayDecorate = false;
        store.setPlotTarget(target(true));
        expect(await store.openEditor()).toBe(false);
        expect(store.plotTarget()?.mayDecorate).toBe(false);
    });

    it('loading the home again drops the target, so my own house never opens as a plot', async () => {
        const { store } = setup();
        await standInMyLot(store);
        await store.loadForView();
        expect(store.plotTarget()).toBeNull();
    });
});

describe('decorating my deed (doc 22 §6.4)', () => {
    it('placing is one layout PUT: no save write, no item moved, and the live host is told', async () => {
        const { store, server, save, updateHome, placeHomeItem, notifyPlotSaved } = setup();
        await standInMyLot(store);
        const homeBefore = structuredClone(save.home);
        updateHome.mockClear();
        await store.openEditor();
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(true);
        expect(server.puts).toEqual([{ placed: [expect.objectContaining({ furnitureId: 'crate', x: 2, y: 2 })], baseVersion: 3 }]);
        expect(store.rooms()[0].placed).toMatchObject([{ furnitureId: 'crate', x: 2, y: 2 }]);
        expect(updateHome).not.toHaveBeenCalled();
        expect(placeHomeItem).not.toHaveBeenCalled();
        expect(save.home).toEqual(homeBefore);
        expect(save.storage).toEqual([{ itemId: 'crate', qty: 3, lockedQty: 0 }]);
        expect(notifyPlotSaved).toHaveBeenCalledExactlyOnceWith(SLOT, 4);
        expect(lastLine(store)).toBe('story.home.editor.placed');

        // Move it, put it away, undo the put-away — each one PUT, each a new version.
        expect(store.lift()).toBe(true);
        store.setCursor({ x: 4, y: 4 });
        expect(await store.place()).toBe(true);
        expect(server.placed).toMatchObject([{ x: 4, y: 4 }]);
        expect(await store.putAway()).toBe(true);
        expect(server.placed).toEqual([]);
        expect(await store.undo()).toBe(true);
        expect(server.placed).toMatchObject([{ furnitureId: 'crate', x: 4, y: 4 }]);
        expect(server.version).toBe(7);
        expect(updateHome).not.toHaveBeenCalled();
        expect(store.plotView()?.room.placed).toMatchObject([{ x: 4, y: 4 }]);
    });

    it('turning a piece where it stands is one layout PUT, undone by another', async () => {
        const { store, server, updateHome } = setup();
        await standInMyLot(store);
        await store.openEditor();
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(true);
        store.cancelHeld(); // two crates left: the hand still holds one
        updateHome.mockClear();
        const puts = server.puts.length;

        store.setCursor({ x: 2, y: 2 });
        expect(await store.rotatePlaced()).toBe(true);
        expect(server.puts).toHaveLength(puts + 1);
        expect(server.placed).toMatchObject([{ furnitureId: 'crate', x: 2, y: 2, rot: 1 }]);
        expect(store.rooms()[0].placed).toMatchObject([{ x: 2, y: 2, rot: 1 }]);
        expect(lastLine(store)).toBe('story.home.editor.rotated');

        expect(await store.undo()).toBe(true);
        expect(server.puts).toHaveLength(puts + 2);
        expect(server.placed).toMatchObject([{ furnitureId: 'crate', x: 2, y: 2, rot: 0 }]);
        expect(updateHome).not.toHaveBeenCalled();
    });

    it('a turn of a piece another tab moved meanwhile is refused, and the newer copy shown', async () => {
        const { store, server } = setup();
        await standInMyLot(store);
        await store.openEditor();
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(true);
        store.cancelHeld();
        const placed = server.placed[0];
        server.placed = [{ ...placed, x: 4, y: 4 }];
        server.version++;

        store.setCursor({ x: 2, y: 2 });
        expect(await store.rotatePlaced()).toBe(false);
        expect(lastLine(store)).toBe('story.home.plots.editor.conflict');
        expect(store.rooms()[0].placed).toMatchObject([{ x: 4, y: 4, rot: 0 }]);
    });

    it('the palette is owned − placed at home − pieces on deeds', async () => {
        const { store } = setup({ crate: 3, sign: 1 });
        // Another deed, on another road, already has a crate and the sign.
        TestBed.inject(PlotLoansService).record(ME, [
            { host: card(9), slot: 0, mayDecorate: true, placed: [piece('crate', 0, 0), piece('sign', 1, 0)], version: 1 },
        ]);
        await standInMyLot(store);
        await store.openEditor();
        expect(owned(store, 'crate')).toBe(2);
        expect(owned(store, 'sign')).toBe(0);
        store.select('crate');
        store.setCursor({ x: 1, y: 1 });
        await store.place();
        store.select('crate');
        store.setCursor({ x: 3, y: 1 });
        await store.place();
        // Both of mine are out; the third is on the other road.
        expect(owned(store, 'crate')).toBe(0);
        store.select('crate');
        expect(lastLine(store)).toBe('story.home.editor.none-left');
    });

    it('the home editor does not offer a piece standing on a deed twice', async () => {
        const { store } = setup({ crate: 2 });
        TestBed.inject(PlotLoansService).record(ME, [
            { host: card(HOST), slot: SLOT, mayDecorate: true, placed: [piece('crate', 0, 0)], version: 3 },
        ]);
        await store.loadForView();
        expect(owned(store, 'crate')).toBe(1);
        // Packed up: the count comes back by itself.
        TestBed.inject(PlotLoansService).record(ME, [
            { host: card(HOST), slot: SLOT, mayDecorate: true, placed: [], version: 4 },
        ]);
        await store.refreshCatalogue();
        expect(owned(store, 'crate')).toBe(2);
    });

    it('a 409 is re-read and the same change reapplied on the newer copy', async () => {
        const { store, server } = setup();
        await standInMyLot(store);
        await store.openEditor();
        // Another tab saved a sign meanwhile.
        server.placed = [piece('sign', 6, 6)];
        server.version = 9;
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(true);
        expect(server.puts.map(put => put.baseVersion)).toEqual([3, 9]);
        expect(store.rooms()[0].placed.map(item => item.furnitureId).sort()).toEqual(['crate', 'sign']);
        expect(lastLine(store)).toBe('story.home.plots.editor.reapplied');
    });

    it('a change that no longer fits the newer copy is refused, and the newer copy shown', async () => {
        const { store, server } = setup();
        await standInMyLot(store);
        await store.openEditor();
        server.placed = [piece('sign', 2, 2)];
        server.version = 9;
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(false);
        expect(server.puts).toHaveLength(1);
        expect(lastLine(store)).toBe('story.home.plots.editor.conflict');
        expect(store.rooms()[0].placed).toMatchObject([{ furnitureId: 'sign', x: 2, y: 2 }]);
        // …and the next change goes against the version it now shows.
        store.select('crate');
        store.setCursor({ x: 4, y: 4 });
        expect(await store.place()).toBe(true);
        expect(server.puts.at(-1)!.baseVersion).toBe(9);
    });
});

describe('revoked (doc 22 §6.4)', () => {
    it('a refused save closes the editor and freezes the pieces; Pack up still works', async () => {
        const { store, server, plots } = setup();
        await standInMyLot(store);
        await store.openEditor();
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        await store.place();
        server.mayDecorate = false;
        store.select('crate');
        store.setCursor({ x: 3, y: 3 });
        expect(await store.place()).toBe(false);
        expect(store.open()).toBe(false);
        expect(store.plotMode()).toBe(false);
        expect(store.insideHouse()).toBe(false);
        expect(store.plotTarget()?.mayDecorate).toBe(false);
        expect(lastLine(store)).toBe('story.home.plots.editor.frozen');
        // Frozen, not gone: the lot still shows what stands on it.
        expect(store.plotView()?.room.placed).toMatchObject([{ x: 2, y: 2 }]);
        expect(await store.openEditor()).toBe(false);
        expect((await plots.packUp(HOST, SLOT, server.version)).code).toBe('success');
        expect(server.placed).toEqual([]);
    });

    it('a live host\'s re-sent "May decorate: off" closes an open editor at once', async () => {
        const { store } = setup();
        await standInMyLot(store);
        await store.openEditor();
        store.setPlotTarget(target(false));
        expect(store.open()).toBe(false);
        expect(lastLine(store)).toBe('story.home.plots.editor.frozen');
        // Said once: the same frozen copy again is not news.
        const seq = store.announcement()!.seq;
        store.setPlotTarget(target(false));
        expect(store.announcement()!.seq).toBe(seq);
    });

    it('an eviction seen on save puts the editor away: nothing here is mine any more', async () => {
        const { store, server } = setup();
        await standInMyLot(store);
        await store.openEditor();
        server.owner = 9;
        store.select('crate');
        store.setCursor({ x: 2, y: 2 });
        expect(await store.place()).toBe(false);
        expect(store.open()).toBe(false);
        expect(lastLine(store)).toBe('story.home.plots.outcome.not-plot-owner');
    });
});

describe('a piece on a table\'s top in my lot (#4876)', () => {
    const table = { ...piece('plank_table', 1, 2), instanceId: 'plank_table-1' };
    /** A vase on the plank table's top, as the editor writes it. */
    const vase = { instanceId: 'clay_vase-1', furnitureId: 'clay_vase', x: 1, y: 2, rot: 0, layer: 'surface', rules: PERCH_RULES };
    const lot = (store: HomeEditorStore) => store.rooms()[0].placed;

    it('set on the top, it survives the layout PUT, api-time\'s copy and the read back, stamp and all', async () => {
        const { store, server } = setup({ plank_table: 1, clay_vase: 1, crate: 1 });
        server.asApiTime = true;
        server.placed = [table];
        await standInMyLot(store);
        expect(await store.openEditor()).toBe(true);
        store.select('clay_vase');
        store.setCursor({ x: 1, y: 2 });
        expect(store.heldOnTop()).toBe(true);
        expect(await store.place()).toBe(true);
        // As sent, as api-time stored it, and as the lot reads it back.
        expect(server.puts.at(-1)!.placed).toContainEqual(expect.objectContaining({ ...vase, instanceId: expect.any(String) }));
        const stored = server.placed.find(row => row['furnitureId'] === 'clay_vase');
        expect(stored).toMatchObject({ layer: 'surface', rules: PERCH_RULES });
        expect(lot(store).find(item => item.furnitureId === 'clay_vase')).toMatchObject({ x: 1, y: 2, layer: 'surface', rules: PERCH_RULES });

        // The next save carries it again, untouched, and it stays on the top.
        store.select('crate');
        store.setCursor({ x: 5, y: 5 });
        expect(await store.place()).toBe(true);
        expect(server.placed.find(row => row['furnitureId'] === 'clay_vase')).toEqual(stored);
        expect(lot(store).find(item => item.furnitureId === 'clay_vase')).toMatchObject({ layer: 'surface', rules: PERCH_RULES });
    });

    it('a vase stored on the top before the stamp rode the wire is read on the top, and the next save stamps it', async () => {
        const { store, server } = setup({ plank_table: 1, clay_vase: 1, crate: 1 });
        server.asApiTime = true;
        const { rules: _dropped, ...legacy } = vase;
        server.placed = [table, legacy];
        await standInMyLot(store);
        expect(await store.openEditor()).toBe(true);
        expect(lot(store)).toContainEqual(vase);
        store.select('crate');
        store.setCursor({ x: 5, y: 5 });
        expect(await store.place()).toBe(true);
        expect(server.placed).toContainEqual(vase);
    });
});
