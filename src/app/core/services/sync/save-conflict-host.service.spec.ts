import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { DialogService } from '../dialog/dialog.service';
import { SyncService } from './sync.service';
import type { ForeignSaveOffer, SaveConflict } from './sync.service';
import { SaveConflictHostService } from './save-conflict-host.service';

/**
 * The host is what makes the guard reachable by a player. A conflict raised
 * where no dialog is open — boot with a silently restored session, or a 409
 * on a mid-session checkpoint — has to put its question on screen itself.
 */

const CONFLICT = { server: {}, local: {} } as unknown as SaveConflict;
const FOREIGN = { local: {}, kept: true } as unknown as ForeignSaveOffer;

describe('SaveConflictHostService', () => {
    let conflict: ReturnType<typeof signal<SaveConflict | null>>;
    let foreign: ReturnType<typeof signal<ForeignSaveOffer | null>>;
    let closed: Subject<unknown>;
    let opened: number;
    let keptServer: number;
    let keptLocal: number;
    let adopted: number;
    let startedNew: number;
    /** The data each dialog was opened with, in order. */
    let shown: unknown[];
    /** Dialogs the host closed itself, without an answer. */
    let withdrawn: number;

    function make(): SaveConflictHostService {
        conflict = signal<SaveConflict | null>(null);
        foreign = signal<ForeignSaveOffer | null>(null);
        adopted = 0;
        startedNew = 0;
        shown = [];
        withdrawn = 0;
        closed = new Subject<unknown>();
        opened = 0;
        keptServer = 0;
        keptLocal = 0;

        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SyncService,
                    useValue: {
                        conflict,
                        keepServerSave: () => {
                            keptServer += 1;
                            conflict.set(null);
                            return Promise.resolve();
                        },
                        keepLocalSave: () => {
                            keptLocal += 1;
                            conflict.set(null);
                            return Promise.resolve(true);
                        },
                        foreignSave: foreign,
                        adoptForeignSave: () => {
                            adopted += 1;
                            foreign.set(null);
                            return Promise.resolve(true);
                        },
                        startNewSave: () => {
                            startedNew += 1;
                            foreign.set(null);
                            return Promise.resolve(true);
                        },
                    },
                },
                {
                    provide: DialogService,
                    useValue: {
                        open: (_component: unknown, config: { data: unknown }) => {
                            opened += 1;
                            shown.push(config.data);
                            const mine = closed;
                            return {
                                closed: mine,
                                close: (value?: unknown) => {
                                    withdrawn += 1;
                                    mine.next(value);
                                    mine.complete();
                                },
                            };
                        },
                    },
                },
            ],
        });
        return TestBed.inject(SaveConflictHostService);
    }

    it('shows an offer that was already raised before the host was installed', async () => {
        const host = make();
        // Boot order in the real app: SyncService starts reconciling as it is
        // constructed, and can answer before AppComponent finishes wiring.
        conflict.set(CONFLICT);
        TestBed.tick();
        expect(opened).toBe(0);

        host.installHost();
        TestBed.tick();
        expect(opened).toBe(1);
        await Promise.resolve();
    });

    it('routes the player’s pick back to the resolution that acts on it', async () => {
        const host = make();
        host.installHost();
        conflict.set(CONFLICT);
        TestBed.tick();

        closed.next('local');
        await vi.waitFor(() => expect(keptLocal).toBe(1));
        expect(keptServer).toBe(0);
    });

    it('restores the cloud save when that is the pick', async () => {
        const host = make();
        host.installHost();
        conflict.set(CONFLICT);
        TestBed.tick();

        closed.next('server');
        await vi.waitFor(() => expect(keptServer).toBe(1));
    });

    it('asks again when the pick could not be acted on and the question is still open', async () => {
        const host = make();
        host.installHost();
        conflict.set(CONFLICT);
        TestBed.tick();
        vi.spyOn(TestBed.inject(SyncService), 'keepServerSave').mockResolvedValueOnce(undefined);

        const answered = closed;
        closed = new Subject<unknown>();
        answered.next('server');
        await vi.waitFor(() => expect(opened).toBe(2));
        expect(shown).toEqual([CONFLICT, CONFLICT]);

        closed.next('server');
        await vi.waitFor(() => expect(keptServer).toBe(1));
        expect(opened).toBe(2);
    });

    it('never stacks a second prompt on the same unanswered offer', async () => {
        const host = make();
        host.installHost();
        conflict.set(CONFLICT);
        TestBed.tick();
        // A second raise before the first is answered (a 409 landing while
        // the boot offer is still up).
        conflict.set({ ...CONFLICT });
        TestBed.tick();

        expect(opened).toBe(1);
    });

    it('asks about another account\'s save, and routes each answer to its action', async () => {
        const host = make();
        host.installHost();
        foreign.set(FOREIGN);
        TestBed.tick();
        expect(shown).toEqual([FOREIGN]);

        closed.next('adopt');
        await vi.waitFor(() => expect(adopted).toBe(1));
        expect(startedNew).toBe(0);

        closed = new Subject<unknown>();
        foreign.set({ ...FOREIGN });
        TestBed.tick();
        closed.next('new');
        await vi.waitFor(() => expect(startedNew).toBe(1));
    });

    it('closes an offer the service withdrew, unanswered, and asks the one raised after it', async () => {
        const host = make();
        host.installHost();
        conflict.set(CONFLICT);
        TestBed.tick();
        expect(opened).toBe(1);

        // Another tab signed in to a different account: the offer was about
        // the previous account's saves, and the new session's pass raised
        // its own question.
        closed = new Subject<unknown>();
        conflict.set(null);
        foreign.set(FOREIGN);
        TestBed.tick();

        await vi.waitFor(() => expect(opened).toBe(2));
        expect(withdrawn, 'the withdrawn dialog was closed').toBe(1);
        expect(keptServer + keptLocal, 'nothing answered the withdrawn offer').toBe(0);
        expect(shown[1]).toBe(FOREIGN);
    });

    it('asks about the guest’s save the same way, as an alertdialog with no dismiss, and routes each answer', async () => {
        const host = make();
        const open = vi.spyOn(TestBed.inject(DialogService), 'open');
        host.installHost();
        const guest: ForeignSaveOffer = { ...FOREIGN, guest: true };
        foreign.set(guest);
        TestBed.tick();
        expect(shown).toEqual([guest]);
        expect(open.mock.calls[0][1]).toMatchObject({ role: 'alertdialog', disableClose: true, data: guest });

        closed.next('adopt');
        await vi.waitFor(() => expect(adopted).toBe(1));

        closed = new Subject<unknown>();
        foreign.set({ ...guest });
        TestBed.tick();
        closed.next('new');
        await vi.waitFor(() => expect(startedNew).toBe(1));
    });
});
