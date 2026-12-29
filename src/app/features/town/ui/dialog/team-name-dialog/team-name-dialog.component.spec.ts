import { Subject } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import type { InputDevice } from '../../../../../core/services/input/input-device.service';
import { TeamNameService } from '../../../services/team/team-name.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { checkTeamName } from '../../../../../shared/lib/team/team-name';
import { TeamNameDialogComponent, openTeamNameDialog } from './team-name-dialog.component';
import type { TeamNameDialogData } from './team-name-dialog.component';
import { enText } from '../../../../../../testing/en-pack';
import { fakeInputDevice } from '../../../../../../testing/input-device-drive';

/**
 * The team-name dialog, rendered against the REAL en.json: a labelled form
 * whose refusals are tied to the field, one save per accepted name, the
 * one-time prompt answered by ANY way out, and the pad's way in — Team
 * Talk's on-screen keyboard under an input claim.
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
    data: TeamNameDialogData,
    opts: { device?: InputDevice; rename?: (raw: string) => Promise<unknown> } = {},
) {
    const claims: Claim[] = [];
    const close = vi.fn();
    const renames: string[] = [];
    const teamNames = {
        rename: vi.fn(
            opts.rename ??
                (async (raw: string) => {
                    renames.push(raw);
                    return checkTeamName(raw);
                }),
        ),
        keepDefault: vi.fn(async () => undefined),
        askLater: vi.fn(),
    };
    const reported: string[] = [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [TeamNameDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: transStub },
            { provide: TeamNameService, useValue: teamNames },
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
    const fixture = TestBed.createComponent(TeamNameDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const field = () => el.querySelector<HTMLInputElement>('input.field')!;
    const error = () => el.querySelector<HTMLElement>('.error')!;
    const type = (value: string) => {
        field().value = value;
        field().dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };
    const submit = async () => {
        el.querySelector<HTMLButtonElement>('button.save')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { fixture, el, field, error, type, submit, close, renames, teamNames, claims, reported };
}

describe('TeamNameDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('is a labelled form: the field is named, described, capped, and Save submits it', () => {
        const { el, field } = render({ mode: 'rename', current: 'Team Charm' });
        const label = el.querySelector('label')!;
        expect(label.textContent!.trim()).toBe(enText('story.team_name.label'));
        expect(label.getAttribute('for')).toBe(field().id);
        expect(field().value).toBe('Team Charm');
        expect(field().getAttribute('maxlength')).toBe('32');
        const describedBy = field().getAttribute('aria-describedby')!.split(' ');
        expect(describedBy).toContain(el.querySelector('.note')!.id);
        expect(describedBy).toContain(el.querySelector('.error')!.id);
        expect(el.querySelector('form')!.contains(el.querySelector('button.save'))).toBe(true);
        expect(el.querySelector('button.save')!.getAttribute('type')).toBe('submit');
        expect(el.querySelector('h2.title')!.textContent!.trim()).toBe(enText('story.team_name.title_rename'));
    });

    it('saves a new name through the service and closes with it', async () => {
        const { type, submit, close, renames } = render({ mode: 'rename', current: 'Team Charm' });
        type('  Team   Razor ');
        await submit();
        expect(renames).toEqual(['Team Razor']);
        expect(close).toHaveBeenCalledWith('Team Razor');
    });

    it('Enter in the field submits the form', async () => {
        const { el, type, fixture, renames } = render({ mode: 'rename', current: 'Team Charm' });
        type('Team Razor');
        el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
        await fixture.whenStable();
        expect(renames).toEqual(['Team Razor']);
    });

    it('keeps quiet on an untouched field, then says why a name is refused and writes nothing', async () => {
        const { field, error, type, submit, close, renames } = render({ mode: 'first', current: 'Rescue Team' });
        expect(field().value).toBe('');
        expect(error().textContent!.trim()).toBe('');
        expect(field().getAttribute('aria-invalid')).toBeNull();

        await submit();
        expect(error().textContent).toContain(enText('story.team_name.refusal.empty'));
        expect(field().getAttribute('aria-invalid')).toBe('true');
        expect(document.activeElement === field() || !field().isConnected).toBe(true);

        type('Team Fuck');
        expect(error().textContent).toContain(enText('story.team_name.refusal.filtered'));
        await submit();
        expect(renames).toEqual([]);
        expect(close).not.toHaveBeenCalled();

        type('Team Charm');
        expect(error().textContent!.trim()).toBe('');
        expect(field().getAttribute('aria-invalid')).toBeNull();
    });

    it('Save on an unchanged name is a Cancel, not a write', async () => {
        const { submit, close, teamNames } = render({ mode: 'rename', current: 'Team Charm' });
        await submit();
        expect(teamNames.rename).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledWith();
    });

    it('a failed save says so, stays open, and reports it', async () => {
        const { type, submit, close, error, reported } = render(
            { mode: 'rename', current: 'Team Charm' },
            { rename: () => Promise.reject(new Error('disk full')) },
        );
        type('Team Razor');
        await submit();
        expect(error().textContent).toContain(enText('story.team_name.saveFailed'));
        expect(close).not.toHaveBeenCalled();
        expect(reported).toEqual(['TeamNameDialog.rename']);
    });

    describe('the one-time prompt', () => {
        it('offers to keep the default, and any way out answers it', () => {
            const { el, fixture, close, teamNames } = render({ mode: 'first', current: 'Rescue Team' });
            expect(el.querySelector('h2.title')!.textContent!.trim()).toBe(enText('story.team_name.title_first'));
            const keep = el.querySelector<HTMLButtonElement>('button.dismiss')!;
            expect(keep.textContent!.trim()).toBe('Keep "Rescue Team"');
            keep.click();
            expect(close).toHaveBeenCalledWith();
            // ESC, B and a scene handoff never reach a button; the pane just goes.
            fixture.destroy();
            expect(teamNames.keepDefault).toHaveBeenCalledTimes(1);
        });

        it('a saved name is not ALSO recorded as keeping the default', async () => {
            const { fixture, type, submit, teamNames } = render({ mode: 'first', current: 'Rescue Team' });
            type('Team Charm');
            await submit();
            fixture.destroy();
            expect(teamNames.rename).toHaveBeenCalledWith('Team Charm');
            expect(teamNames.keepDefault).not.toHaveBeenCalled();
        });

        it('rename mode records nothing on the way out', () => {
            const { fixture, teamNames } = render({ mode: 'rename', current: 'Team Charm' });
            fixture.destroy();
            expect(teamNames.keepDefault).not.toHaveBeenCalled();
        });
    });

    describe('when other players are not shown the name', () => {
        const unfit = { mode: 'unfit', current: 'Team Example' } as const;

        it('says what they see instead, starts empty, and "Not now" puts the question off without a write', () => {
            const { el, field, fixture, close, teamNames } = render(unfit);
            expect(el.querySelector('h2.title')!.textContent!.trim()).toBe(enText('story.team_name.title_unfit'));
            expect(el.querySelector('.body')!.textContent).toContain('"Team Example"');
            expect(el.querySelector('.body')!.textContent).toContain('"Rescue Team"');
            expect(field().value).toBe('');
            const later = el.querySelector<HTMLButtonElement>('button.dismiss')!;
            expect(later.textContent!.trim()).toBe('Not now');
            later.click();
            expect(close).toHaveBeenCalledWith();
            fixture.destroy();
            expect(teamNames.askLater).toHaveBeenCalledExactlyOnceWith('Team Example');
            expect(teamNames.keepDefault).not.toHaveBeenCalled();
            expect(teamNames.rename).not.toHaveBeenCalled();
        });

        it('refuses the same name again, and saves another', async () => {
            const { fixture, type, submit, error, close, teamNames } = render(unfit);
            type('Team Example');
            await submit();
            expect(error().textContent).toContain(enText('story.team_name.refusal.filtered'));
            expect(teamNames.rename).not.toHaveBeenCalled();
            type('Team Charm');
            await submit();
            expect(close).toHaveBeenCalledWith('Team Charm');
            fixture.destroy();
            expect(teamNames.askLater).not.toHaveBeenCalled();
        });
    });

    it('the pad’s A on the field brings up Team Talk’s keys under a claim; B puts them away', async () => {
        const { el, field, fixture, claims } = render({ mode: 'first', current: 'Rescue Team' }, { device: 'gamepad' });
        field().click();
        fixture.detectChanges();
        await fixture.whenStable();
        const keys = el.querySelector('app-chat-keyboard');
        expect(keys).not.toBeNull();
        expect(field().readOnly).toBe(true);
        expect(claims).toHaveLength(1);
        expect(claims[0].element.contains(keys)).toBe(true);

        keys!.querySelector<HTMLButtonElement>('button')!.click();
        fixture.detectChanges();
        expect(field().value).toBe('a');

        claims[0].cancel();
        fixture.detectChanges();
        expect(el.querySelector('app-chat-keyboard')).toBeNull();
        expect(claims).toHaveLength(0);
    });

    it('opens as a prompt only when nobody asked for it', () => {
        const open = vi.fn();
        const dialogs = { open } as unknown as DialogService;
        openTeamNameDialog(dialogs, { mode: 'first', current: 'Rescue Team' });
        openTeamNameDialog(dialogs, { mode: 'unfit', current: 'Team Example' });
        openTeamNameDialog(dialogs, { mode: 'rename', current: 'Team Charm' });
        expect(open.mock.calls.map(call => call[2])).toEqual([{ prompt: true }, { prompt: true }, { prompt: false }]);
    });
});
