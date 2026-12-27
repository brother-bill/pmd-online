import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import * as JournalDialogModule from '../../ui/dialog/journal-dialog/journal-dialog.component';
import { fragmentSectionId } from '../../damage-calculator/calculator-link';
import { moveAnchor } from '../../lib/move-facts';
import { linkedMove, MOVES_SECTION_ID } from '../../move-list/move-link';
import { JOURNAL_DIALOG_LOADER, JournalService } from './journal.service';

/**
 * Drains every continuation of an already-settled loader. The open used to wait
 * on the REAL chunk import through a timed `vi.waitFor`, and under the full
 * suite that import outran the 1s budget (#1086, #1087 verifies, 2026-10-20).
 */
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('Journal visit ownership', () => {
    // The chunk is already in hand, so no visit waits on a real import.
    function harness(loader: () => Promise<typeof JournalDialogModule> = () => Promise.resolve(JournalDialogModule)) {
        const handlers = new Map<string, Set<() => void>>();
        const events = {
            on: (name: string, callback: () => void) => {
                const set = handlers.get(name) ?? new Set<() => void>(); set.add(callback); handlers.set(name, set);
            },
            off: (name: string, callback: () => void) => { handlers.get(name)?.delete(callback); },
            emit: (name: string) => { for (const callback of [...(handlers.get(name) ?? [])]) callback(); },
        };
        const owner = { scene: { key: 'HubWorld' }, events };
        const scenes = signal(owner);
        // Counts every re-read: a live scene observer re-reads on a change,
        // a released one never does, so `observed()` is the subscription check.
        let reads = 0;
        const currentScene = computed(() => { reads++; return scenes(); });
        const observed = (): boolean => {
            const before = reads, was = scenes();
            scenes.set({ ...owner, scene: { key: 'Probe' } }); TestBed.tick();
            const seen = reads > before;
            scenes.set(was); TestBed.tick();
            return seen;
        };
        const closed = new Subject<void>();
        const close = vi.fn(() => closed.next());
        const config = { restoreFocus: true };
        const open = vi.fn((_component: unknown, _config: unknown) => ({ closed, close, config }));
        TestBed.configureTestingModule({ providers: [
            { provide: JOURNAL_DIALOG_LOADER, useValue: loader },
            { provide: SceneService, useValue: { getCurrentScene: () => scenes(), currentScene } },
            { provide: DialogService, useValue: { open } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ] });
        return { journal: TestBed.inject(JournalService), scenes, observed, owner, close, closed, open, config, handlers };
    }

    it('defaults its loader to the journal dialog chunk', async () => {
        const { JournalDialogComponent } = await TestBed.inject(JOURNAL_DIALOG_LOADER)();
        expect(JournalDialogComponent).toBe(JournalDialogModule.JournalDialogComponent);
    });

    it('keeps one modal/promise and passes the requested chapter without changing scene', async () => {
        const h = harness();
        const opening = h.journal.openJournal('multiplayer');
        expect(h.journal.openJournal('battle')).toBe(opening);
        await settle(); expect(h.open).toHaveBeenCalledTimes(1);
        expect(h.open.mock.calls[0][1]).toMatchObject({ data: { section: 'multiplayer' }, autoFocus: '[data-pmd-frame-close]' });
        expect(h.scenes()).toBe(h.owner);
        h.closed.next(); await opening;
        const second = h.journal.openJournal('recruitment');
        await settle(); expect(h.open).toHaveBeenCalledTimes(2);
        expect(h.open.mock.calls[1][1]).toMatchObject({ data: { section: 'recruitment' } });
        h.closed.next(); await second;
    });

    // Doc 101 §8, ticket 13: the screens that name a move open the wiki on it.
    it('opens on a move, at an address the reader and its list read back to that move', async () => {
        for (const [name, id] of [['Flamethrower', 'flamethrower'], ["Forest's Curse", 'forestscurse'], ['10,000,000 Volt Thunderbolt', '10000000voltthunderbolt']]) {
            const h = harness();
            const opening = h.journal.openMove(name);
            await settle();
            const { section } = (h.open.mock.calls[0][1] as { data: { section: string } }).data;
            expect(fragmentSectionId(section)).toBe(MOVES_SECTION_ID);
            expect(moveAnchor(linkedMove(section)!)).toBe(id);
            h.closed.next();
            await opening;
            TestBed.resetTestingModule();
        }
    });

    it('retires an import pending during handoff rather than opening on the next scene', async () => {
        const h = harness();
        const pending = h.journal.openJournal('battle');
        h.scenes.set({ ...h.owner, scene: { key: 'HomeRoom' } });
        await pending;
        expect(h.open).not.toHaveBeenCalled();
        expect(h.observed()).toBe(false);
    });

    it('closes an owned modal once on handoff, settling and releasing its subscription', async () => {
        const h = harness(); const pending = h.journal.openJournal();
        await settle(); expect(h.open).toHaveBeenCalledTimes(1);
        h.scenes.set({ ...h.owner, scene: { key: 'HomeRoom' } }); TestBed.tick();
        h.scenes.set({ ...h.owner, scene: { key: 'Plot' } }); TestBed.tick();
        await pending;
        expect(h.close).toHaveBeenCalledTimes(1);
        expect(h.observed()).toBe(false);
    });


    it('rejects a late chunk after shutdown/restart of the SAME Phaser object and admits a fresh request', async () => {
        let resolveOld!: (value: typeof JournalDialogModule) => void;
        const old = new Promise<typeof JournalDialogModule>(resolve => { resolveOld = resolve; });
        const loader = vi.fn().mockReturnValueOnce(old).mockResolvedValue(JournalDialogModule);
        const h = harness(loader);
        const retired = h.journal.openJournal('battle');
        h.owner.events.emit('shutdown');
        h.scenes.set(h.owner);
        const fresh = h.journal.openJournal('multiplayer');
        expect(fresh).not.toBe(retired);
        await settle(); expect(h.open).toHaveBeenCalledTimes(1);
        resolveOld(JournalDialogModule); await retired;
        expect(h.open).toHaveBeenCalledTimes(1);
        expect(h.open.mock.calls[0][1]).toMatchObject({ data: { section: 'multiplayer' } });
        h.closed.next(); await fresh;
        expect(h.observed()).toBe(false);
        expect([...h.handlers.values()].every(set => set.size === 0)).toBe(true);
    });

    it.each(['shutdown', 'destroy'])('closes on same-object %s without restoring obsolete scene focus', async event => {
        const h = harness(); const pending = h.journal.openJournal();
        await settle(); expect(h.open).toHaveBeenCalledTimes(1);
        h.owner.events.emit(event); await pending;
        expect(h.close).toHaveBeenCalledTimes(1);
        expect(h.config.restoreFocus).toBe(false);
        expect(h.observed()).toBe(false);
    });

    it('preserves a primary chunk rejection, releases ownership and admits a later valid request', async () => {
        const original = new Error('chunk unavailable');
        const h = harness(vi.fn().mockRejectedValueOnce(original).mockResolvedValue(JournalDialogModule));
        await expect(h.journal.openJournal()).rejects.toBe(original);
        expect(h.open).not.toHaveBeenCalled();
        expect(h.observed()).toBe(false);
        const retry = h.journal.openJournal('battle');
        await settle(); expect(h.open).toHaveBeenCalledTimes(1);
        h.closed.next(); await retry;
    });

    it('settles an externally closed modal such as reset-game closeAll without reopening', async () => {
        const h = harness(); const pending = h.journal.openJournal();
        await settle(); expect(h.open).toHaveBeenCalledTimes(1);
        h.close(); await pending;
        expect(h.observed()).toBe(false);
        expect(h.open).toHaveBeenCalledTimes(1);
    });
});
