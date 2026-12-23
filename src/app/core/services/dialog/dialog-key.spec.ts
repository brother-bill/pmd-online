import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { dialogKey, injectDialogData, injectDialogRef, provideDialog, registerDialog } from './dialog-key';
import { DialogService } from './dialog.service';

interface GreetingData {
    readonly name: string;
}

const GREETING = dialogKey<GreetingData, 'yes' | 'no'>('greeting');
const NOTICE = dialogKey<GreetingData | undefined>('notice');
const NOBODY = dialogKey('nobody');
const OVERRIDDEN = dialogKey('overridden');

@Component({ standalone: true, template: `<button type="button" class="yes" (click)="ref.close('yes')">{{ data.name }}</button>` })
class GreetingDialogComponent {
    static readonly dialogKey = GREETING;
    protected readonly data = injectDialogData(GREETING);
    protected readonly ref = injectDialogRef(GREETING);
}

@Component({ standalone: true, template: `<p class="who">{{ data?.name ?? 'nobody' }}</p>` })
class NoticeDialogComponent {
    static readonly dialogKey = NOTICE;
    protected readonly data = injectDialogData(NOTICE);
}

@Component({ standalone: true, template: `<p class="stand-in">stand-in</p>` })
class StandInDialogComponent {
    static readonly dialogKey = OVERRIDDEN;
}

/**
 * A dialog opened by key (`dialog-key.ts`): the caller never names the
 * component, and the data and the result are the key's.
 */
describe('DialogService.openDialog', () => {
    let dialogs: DialogService;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [provideDialog(GreetingDialogComponent), provideDialog(NoticeDialogComponent, { ariaLabel: 'Notice' }), provideDialog(StandInDialogComponent)],
        });
        dialogs = TestBed.inject(DialogService);
    });

    afterEach(() => dialogs.closeAll());

    it('opens the component registered for the key, with the data it was handed', () => {
        dialogs.openDialog(GREETING, { data: { name: 'Chimecho' } });
        TestBed.tick();
        expect(document.querySelector('.yes')?.textContent).toBe('Chimecho');
    });

    it('closes with the result the key names', async () => {
        const ref = dialogs.openDialog(GREETING, { data: { name: 'Chimecho' } });
        TestBed.tick();
        const closed = firstValueFrom(ref.closed);
        document.querySelector<HTMLButtonElement>('.yes')?.click();
        const result: 'yes' | 'no' | undefined = await closed;
        expect(result).toBe('yes');
    });

    it('opens without data when the key allows it, and the dialog reads null', () => {
        dialogs.openDialog(NOTICE);
        TestBed.tick();
        expect(document.querySelector('.who')?.textContent).toBe('nobody');
    });

    it("opens with the registration's defaults under what the caller passes", () => {
        const defaulted = dialogs.openDialog(NOTICE);
        expect(defaulted.config.ariaLabel).toBe('Notice');
        const overridden = dialogs.openDialog(NOTICE, { ariaLabel: 'Mine' });
        expect(overridden.config.ariaLabel).toBe('Mine');
    });

    it('counts as an open dialog like any other', () => {
        dialogs.openDialog(NOTICE);
        expect(dialogs.hasOpenDialogs()).toBe(true);
    });

    it('throws, by name, for a key nobody registered', () => {
        expect(() => dialogs.openDialog(NOBODY)).toThrowError(/No dialog is registered for 'nobody'/);
    });

    it('opens one a lazy chunk registered after the service was built', () => {
        const LATE = dialogKey('late');
        @Component({ standalone: true, template: `<p class="late">late</p>` })
        class LateDialogComponent {
            static readonly dialogKey = LATE;
        }
        expect(() => dialogs.openDialog(LATE)).toThrowError(/No dialog is registered for 'late'/);
        registerDialog(LateDialogComponent, { ariaLabel: 'Late' });
        const ref = dialogs.openDialog(LATE);
        TestBed.tick();
        expect(document.querySelector('.late')?.textContent).toBe('late');
        expect(ref.config.ariaLabel).toBe('Late');
    });

    it("an injector's own registration wins over a loaded chunk's", () => {
        @Component({ standalone: true, template: `<p class="who">chunk</p>` })
        class LoadedNoticeComponent {
            static readonly dialogKey = OVERRIDDEN;
        }
        registerDialog(LoadedNoticeComponent);
        dialogs.openDialog(OVERRIDDEN);
        TestBed.tick();
        expect(document.querySelector('.stand-in')).not.toBeNull();
        expect(document.querySelector('.who')).toBeNull();
    });

    it('checks the data against the key at compile time', () => {
        const refuse = (): void => {
            // @ts-expect-error GREETING requires data.
            dialogs.openDialog(GREETING);
            // @ts-expect-error `name` is a string.
            dialogs.openDialog(GREETING, { data: { name: 3 } });
            // @ts-expect-error NOBODY takes no data.
            dialogs.openDialog(NOBODY, { data: { name: 'x' } });
            // @ts-expect-error GREETING closes with 'yes' | 'no', not a number.
            const wrong: Promise<number | undefined> = firstValueFrom(dialogs.openDialog(GREETING, { data: { name: 'x' } }).closed);
            void wrong;
        };
        expect(refuse).toBeTypeOf('function');
    });
});
