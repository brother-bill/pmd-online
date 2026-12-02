import { Subject } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import type { InputDevice } from '../../../../../core/services/input/input-device.service';
import { enText } from '../../../../../../testing/en-pack';
import { fakeInputDevice } from '../../../../../../testing/input-device-drive';
import {
    ResetSaveDialogComponent,
    openResetSaveDialog,
    sameTeamName,
    type ResetSaveDialogData,
} from './reset-save-dialog.component';

/**
 * Reset this save's are-you-sure, against the REAL en.json: the slot and
 * team named, the cannot-be-undone line, what stays, focus on Cancel, and
 * the second step (the team's name typed) for keyboard and pad.
 */

const fill = (key: string, params?: Record<string, unknown>) =>
    enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`));

interface Claim {
    element: HTMLElement;
    cancel: () => void;
}

const DATA: ResetSaveDialogData = { slot: 1, otherSlot: 2, teamName: 'Team Ember', rosterCount: 3, accountBackup: false };

function render(data: Partial<ResetSaveDialogData> = {}, device: InputDevice = 'keyboard') {
    const claims: Claim[] = [];
    const close = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [ResetSaveDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { ...DATA, ...data } },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: { instant: fill } },
            { provide: InputDeviceService, useValue: fakeInputDevice(signal<InputDevice>(device)) },
            {
                provide: DialogService,
                useValue: {
                    walkFocus: vi.fn(),
                    drivesInput: () => false,
                    claimInput: (claim: Claim) => {
                        claims.push(claim);
                        return () => claims.splice(claims.indexOf(claim), 1);
                    },
                },
            },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    buttonEvents: () => new Subject(),
                    analog: () => new Subject(),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(ResetSaveDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const field = () => el.querySelector<HTMLInputElement>('input.field')!;
    const error = () => el.querySelector<HTMLElement>('.error')!;
    const type = (value: string) => {
        field().value = value;
        field().dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };
    const erase = async () => {
        el.querySelector<HTMLButtonElement>('button.erase')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { fixture, el, field, error, type, erase, close, claims };
}

describe('sameTeamName', () => {
    it('reads the name as typed loosely (case, outer and doubled spaces), never an empty one', () => {
        expect(sameTeamName('team  ember ', 'Team Ember')).toBe(true);
        expect(sameTeamName('Team Embers', 'Team Ember')).toBe(false);
        expect(sameTeamName('', '')).toBe(false);
        expect(sameTeamName('   ', 'Team Ember')).toBe(false);
    });
});

describe('ResetSaveDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('names the slot and the team, says it cannot be undone, and what it leaves alone', () => {
        const { el } = render();
        expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('Reset Slot 1?');
        const body = el.querySelector('#pmd-reset-save-body')!.textContent!;
        expect(body).toContain(fill('saveSlots.reset.confirm.body', { slot: 1, team: 'Team Ember', count: 3 }));
        expect(body).toContain('This cannot be undone.');
        expect(body).toContain(fill('saveSlots.reset.confirm.kept', { other: 2 }));
        expect(body).not.toContain(enText('saveSlots.reset.confirm.backup'));
        expect(el.querySelector('button.erase')!.textContent!.trim()).toBe('Erase Slot 1');
    });

    it('says the account backup stays, when there was one', () => {
        const { el } = render({ accountBackup: true });
        expect(el.querySelector('#pmd-reset-save-body')!.textContent).toContain(enText('saveSlots.reset.confirm.backup'));
    });

    it('tells a signed-in player the slot goes on their account too, and the other slot stays in both places', () => {
        const { el } = render({ slot: 2, otherSlot: 1, account: true, accountBackup: true });
        const body = el.querySelector('#pmd-reset-save-body')!.textContent!;
        expect(body).toContain(fill('saveSlots.reset.confirm.bodyAccount', { slot: 2, team: 'Team Ember', count: 3 }));
        expect(body).toContain('on this device and on your account');
        expect(body).toContain('This cannot be undone.');
        expect(body).toContain(fill('saveSlots.reset.confirm.keptAccount', { slot: 2, other: 1 }));
        expect(body).toContain('Slot 1 is not changed, on this device or on your account');
        // A guest's lines would promise the opposite.
        expect(body).not.toContain(fill('saveSlots.reset.confirm.kept', { other: 1 }));
        expect(body).not.toContain(enText('saveSlots.reset.confirm.backup'));
    });

    it('opens on Cancel, never on Erase or the field, and Cancel answers no', () => {
        const { el, close } = render();
        const cancel = el.querySelector<HTMLButtonElement>('button.cancel')!;
        expect(cancel.hasAttribute('cdkFocusInitial')).toBe(true);
        expect(el.querySelectorAll('[cdkFocusInitial]')).toHaveLength(1);
        cancel.click();
        expect(close).toHaveBeenCalledWith(false);
    });

    it('is a labelled field tied to its refusal; Erase with the wrong name says why and erases nothing', async () => {
        const { el, field, error, type, erase, close } = render();
        const label = el.querySelector('label')!;
        expect(label.getAttribute('for')).toBe(field().id);
        expect(label.textContent).toContain('Team Ember');
        expect(field().getAttribute('aria-describedby')).toBe(error().id);
        expect(error().textContent!.trim()).toBe('');

        await erase();
        expect(close).not.toHaveBeenCalled();
        expect(field().getAttribute('aria-invalid')).toBe('true');
        expect(error().textContent).toContain(fill('saveSlots.reset.confirm.mismatch', { team: 'Team Ember' }));

        type('Team Embe');
        expect(error().textContent!.trim()).toBe('');
        await erase();
        expect(close).not.toHaveBeenCalled();
    });

    it('closes with yes once the team name is typed, by Erase or by Enter in the field', async () => {
        const first = render();
        first.type('team ember');
        await first.erase();
        expect(first.close).toHaveBeenCalledWith(true);

        const second = render();
        second.type('Team Ember');
        second.el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(second.close).toHaveBeenCalledWith(true);
    });

    it('the pad’s A on the field brings up Team Talk’s keys under a claim; B puts them away', async () => {
        const { el, field, fixture, claims } = render({}, 'gamepad');
        field().click();
        fixture.detectChanges();
        await fixture.whenStable();
        const keys = el.querySelector('app-chat-keyboard');
        expect(keys).not.toBeNull();
        expect(field().readOnly).toBe(true);
        expect(claims).toHaveLength(1);
        expect(claims[0].element.contains(keys)).toBe(true);

        claims[0].cancel();
        fixture.detectChanges();
        expect(el.querySelector('app-chat-keyboard')).toBeNull();
        expect(claims).toHaveLength(0);
    });

    it('opens as a prompt and an alertdialog described by its warning', () => {
        const open = vi.fn();
        openResetSaveDialog({ open } as unknown as DialogService, DATA);
        expect(open).toHaveBeenCalledWith(
            ResetSaveDialogComponent,
            { data: DATA, role: 'alertdialog', ariaDescribedBy: 'pmd-reset-save-body' },
            { prompt: true },
        );
    });
});
