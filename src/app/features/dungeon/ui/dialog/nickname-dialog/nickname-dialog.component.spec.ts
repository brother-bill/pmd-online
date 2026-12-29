import { Subject } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import type { InputDevice } from '../../../../../core/services/input/input-device.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { checkNickname } from '../../../../../shared/lib/team/pokemon-nickname';
import { NicknameDialogComponent, openNicknameDialog } from './nickname-dialog.component';
import type { NicknameDialogData } from './nickname-dialog.component';
import { enText } from '../../../../../../testing/en-pack';
import { fakeInputDevice } from '../../../../../../testing/input-device-drive';

/**
 * The nickname dialog against the REAL en.json: a labelled form whose
 * refusals are tied to the field, one write per accepted name, an empty
 * field or Clear calling the Pokémon by its species again, and the pad's
 * way in through Team Talk's keys under an input claim.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

interface Claim {
    element: HTMLElement;
    cancel: () => void;
}

function render(
    data: NicknameDialogData,
    opts: { device?: InputDevice; setNickname?: (id: string, raw: string | null) => Promise<unknown> } = {},
) {
    const claims: Claim[] = [];
    const close = vi.fn();
    const writes: [string, string | null][] = [];
    const save = {
        setNickname: vi.fn(
            opts.setNickname ??
                (async (id: string, raw: string | null) => {
                    writes.push([id, raw]);
                    return checkNickname(raw ?? '');
                }),
        ),
    };
    const sync = { markDirty: vi.fn() };
    const reported: string[] = [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [NicknameDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: transStub },
            { provide: SaveService, useValue: save },
            { provide: SyncService, useValue: sync },
            {
                provide: CrashReportService,
                useValue: { reportRejection: (where: string) => () => reported.push(where) },
            },
            { provide: InputDeviceService, useValue: fakeInputDevice(signal<InputDevice>(opts.device ?? 'keyboard')) },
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
    const fixture = TestBed.createComponent(NicknameDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const field = () => el.querySelector<HTMLInputElement>('input.field')!;
    const error = () => el.querySelector<HTMLElement>('.error')!;
    const type = (value: string) => {
        field().value = value;
        field().dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };
    const press = async (selector: string) => {
        el.querySelector<HTMLButtonElement>(selector)!.click();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { fixture, el, field, error, type, press, close, writes, save, sync, claims, reported };
}

describe('NicknameDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('is a labelled form named for the species: capped at 10, described, Save submits it', () => {
        const { el, field } = render({ rosterId: 'a', species: 'Pikachu' });
        expect(el.querySelector('h2.title')!.textContent!.trim()).toBe('Nickname Pikachu');
        const label = el.querySelector('label')!;
        expect(label.textContent!.trim()).toBe(enText('story.nickname.label'));
        expect(label.getAttribute('for')).toBe(field().id);
        expect(field().value).toBe('');
        expect(field().placeholder).toBe('Pikachu');
        expect(field().getAttribute('maxlength')).toBe('10');
        const describedBy = field().getAttribute('aria-describedby')!.split(' ');
        expect(describedBy).toContain(el.querySelector('.note')!.id);
        expect(describedBy).toContain(el.querySelector('.error')!.id);
        expect(el.querySelector('button.save')!.getAttribute('type')).toBe('submit');
        // Nothing to clear yet.
        expect(el.querySelector('button.clear')).toBeNull();
    });

    it('saves a cleaned name, marks the save dirty and closes with it', async () => {
        const { type, press, close, writes, sync } = render({ rosterId: 'a', species: 'Pikachu' });
        type('  Sparky ');
        await press('button.save');
        expect(writes).toEqual([['a', 'Sparky']]);
        expect(sync.markDirty).toHaveBeenCalledTimes(1);
        expect(close).toHaveBeenCalledWith({ nickname: 'Sparky' });
    });

    it('says why a name is refused, keeps focus in the field and writes nothing', async () => {
        const { field, error, type, press, close, writes } = render({ rosterId: 'a', species: 'Pikachu' });
        expect(error().textContent!.trim()).toBe('');
        type('Sparkyyyyyy');
        expect(error().textContent).toContain(enText('story.nickname.refusal.long').replace('{{max}}', '10'));
        expect(field().getAttribute('aria-invalid')).toBe('true');
        type('Fuck');
        expect(error().textContent).toContain(enText('story.nickname.refusal.filtered'));
        await press('button.save');
        expect(writes).toEqual([]);
        expect(close).not.toHaveBeenCalled();
    });

    it('starts on the current nickname; Clear calls it by its species again', async () => {
        const { el, field, press, writes, close } = render({ rosterId: 'a', species: 'Pikachu', current: 'Sparky' });
        expect(field().value).toBe('Sparky');
        await press('button.clear');
        expect(writes).toEqual([['a', null]]);
        expect(close).toHaveBeenCalledWith({ nickname: null });
        expect(el.querySelector('button.clear')!.textContent!.trim()).toBe(enText('story.nickname.clear'));
    });

    it('an emptied field saved is a clear too', async () => {
        const { type, press, writes, close } = render({ rosterId: 'a', species: 'Pikachu', current: 'Sparky' });
        type('');
        await press('button.save');
        expect(writes).toEqual([['a', null]]);
        expect(close).toHaveBeenCalledWith({ nickname: null });
    });

    it('Save on the name it already has is a Cancel, not a write', async () => {
        const { press, close, save } = render({ rosterId: 'a', species: 'Pikachu', current: 'Sparky' });
        await press('button.save');
        expect(save.setNickname).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledWith();
    });

    it('a failed save says so, stays open, and reports it', async () => {
        const { type, press, close, error, reported } = render(
            { rosterId: 'a', species: 'Pikachu' },
            { setNickname: () => Promise.reject(new Error('disk full')) },
        );
        type('Sparky');
        await press('button.save');
        expect(error().textContent).toContain(enText('story.nickname.saveFailed'));
        expect(close).not.toHaveBeenCalled();
        expect(reported).toEqual(['NicknameDialog.setNickname']);
    });

    it('the pad’s A on the field brings up Team Talk’s keys under a claim; B puts them away', async () => {
        const { el, field, fixture, claims } = render({ rosterId: 'a', species: 'Pikachu' }, { device: 'gamepad' });
        field().click();
        fixture.detectChanges();
        await fixture.whenStable();
        const keys = el.querySelector('app-chat-keyboard');
        expect(keys).not.toBeNull();
        expect(field().readOnly).toBe(true);
        expect(claims).toHaveLength(1);
        claims[0].cancel();
        fixture.detectChanges();
        expect(el.querySelector('app-chat-keyboard')).toBeNull();
        expect(claims).toHaveLength(0);
    });
});

it('opened by a question of the game\'s own, it is behind the held-press guard; from the Team desk it is not', () => {
    const open = vi.fn();
    const data = { rosterId: 'r1', species: 'Pikachu' };
    openNicknameDialog({ open } as unknown as DialogService, data, { asked: true });
    openNicknameDialog({ open } as unknown as DialogService, data);
    expect(open.mock.calls).toEqual([[NicknameDialogComponent, { data }, { prompt: true }], [NicknameDialogComponent, { data }]]);
});
