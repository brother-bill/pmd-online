import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { DialogService } from '../dialog/dialog.service';
import { SyncService } from './sync.service';
import type { SaveConflict } from './sync.service';
import { SaveConflictHostService } from './save-conflict-host.service';

/**
 * The host is what makes the guard reachable by a player. A conflict raised
 * where no dialog is open — boot with a silently restored session, or a 409
 * on a mid-session checkpoint — has to put its question on screen itself.
 */

const CONFLICT = { server: {}, local: {} } as unknown as SaveConflict;

describe('SaveConflictHostService', () => {
    let conflict: ReturnType<typeof signal<SaveConflict | null>>;
    let closed: Subject<unknown>;
    let opened: number;
    let keptServer: number;
    let keptLocal: number;

    function make(): SaveConflictHostService {
        conflict = signal<SaveConflict | null>(null);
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
                    },
                },
                {
                    provide: DialogService,
                    useValue: {
                        open: () => {
                            opened += 1;
                            return { closed };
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
        await Promise.resolve();
        expect(keptLocal).toBe(1);
        expect(keptServer).toBe(0);
    });

    it('restores the cloud save when that is the pick', async () => {
        const host = make();
        host.installHost();
        conflict.set(CONFLICT);
        TestBed.tick();

        closed.next('server');
        await Promise.resolve();
        expect(keptServer).toBe(1);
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
});
