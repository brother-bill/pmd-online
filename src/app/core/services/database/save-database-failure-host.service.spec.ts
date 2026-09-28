import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DialogService } from '../dialog/dialog.service';
import { DatabaseService } from './database.service';
import { SaveDatabaseOpenError } from './open-save-database';
import { SaveDatabaseFailureHostService } from './save-database-failure-host.service';

/**
 * A failed open used to be one `logger.error` — silent in production — and a
 * Play button waiting on `ready` forever. The host is what makes it visible.
 */
describe('SaveDatabaseFailureHostService', () => {
    function make() {
        const openFailure = signal<SaveDatabaseOpenError | null>(null);
        const open = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: { openFailure } },
                { provide: DialogService, useValue: { open } },
            ],
        });
        const host = TestBed.inject(SaveDatabaseFailureHostService);
        return { host, openFailure, open };
    }

    afterEach(() => TestBed.resetTestingModule());

    it('opens the recovery dialog as an undismissable alertdialog when the save fails to open', () => {
        const { host, openFailure, open } = make();
        host.installHost();
        TestBed.tick();
        expect(open).not.toHaveBeenCalled();

        const failure = new SaveDatabaseOpenError('DM4', 'pmdTownRecords', 'x');
        openFailure.set(failure);
        TestBed.tick();
        expect(open).toHaveBeenCalledTimes(1);
        expect(open.mock.calls[0][1]).toMatchObject({
            role: 'alertdialog',
            disableClose: true,
            data: failure,
        });
    });

    it('shows a failure raised BEFORE the host was installed', () => {
        const { host, openFailure, open } = make();
        openFailure.set(new SaveDatabaseOpenError('DB6', 'pmdRoster', 'x'));
        host.installHost();
        TestBed.tick();
        expect(open).toHaveBeenCalledTimes(1);
    });

    it('never stacks a second dialog: the open one reports a later failure itself', () => {
        const { host, openFailure, open } = make();
        host.installHost();
        openFailure.set(new SaveDatabaseOpenError('DM4', 'pmdTownRecords', 'x'));
        TestBed.tick();
        openFailure.set(new SaveDatabaseOpenError('DB6', 'pmdRoster', 'y'));
        TestBed.tick();
        expect(open).toHaveBeenCalledTimes(1);
    });
});
