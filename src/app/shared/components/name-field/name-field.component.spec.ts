import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import type { InputDevice } from '../../../core/services/input/input-device.service';
import { enText } from '../../../../testing/en-pack';
import { fakeInputDevice } from '../../../../testing/input-device-drive';
import { PmdNameFieldComponent } from './name-field.component';

@Component({
    imports: [PmdNameFieldComponent],
    template: `
        <form (submit)="$event.preventDefault()">
            <app-pmd-name-field focusFirst fieldId="pmd-test" label="Name" sendLabel="Save" [max]="10"
                [hint]="hint()" [error]="error()" [(text)]="text" (send)="sent.set(sent() + 1)" />
        </form>
    `,
})
class HostComponent {
    readonly text = signal('Mu');
    readonly hint = signal('2 of 10');
    readonly error = signal('');
    readonly sent = signal(0);
    readonly field = viewChild.required(PmdNameFieldComponent);
}

/** The four naming dialogs' own specs hold what each does with it; this is the field alone. */
describe('PmdNameFieldComponent', () => {
    async function render(device: InputDevice = 'keyboard') {
        const claims: { element: HTMLElement; cancel: () => void }[] = [];
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => enText(key) } },
                { provide: InputDeviceService, useValue: fakeInputDevice(signal<InputDevice>(device)) },
                {
                    provide: DialogService,
                    useValue: {
                        claimInput: (claim: (typeof claims)[number]) => {
                            claims.push(claim);
                            return () => claims.splice(claims.indexOf(claim), 1);
                        },
                    },
                },
                {
                    provide: LibGamepadService,
                    useValue: { buttonEvents: () => new Subject(), analog: () => new Subject(), registerAction: vi.fn(), unregisterAction: vi.fn() },
                },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            ],
        });
        const fixture = TestBed.createComponent(HostComponent);
        const root = fixture.nativeElement as HTMLElement;
        document.body.append(root);
        await fixture.whenStable();
        const input = root.querySelector('input')!;
        return { fixture, host: fixture.componentInstance, root, input, claims, keys: () => root.querySelector('app-chat-keyboard') };
    }

    afterEach(() => document.body.replaceChildren());

    it('labels the field and ties its hint and its refusal to it', async () => {
        const { fixture, host, root, input } = await render();
        expect(root.querySelector<HTMLLabelElement>('label')!.control).toBe(input);
        expect(input.getAttribute('aria-describedby')).toBe('pmd-test-hint pmd-test-error');
        expect(input.getAttribute('aria-invalid')).toBeNull();
        expect(input.hasAttribute('cdkFocusInitial')).toBe(true);

        host.error.set('Too short');
        host.hint.set('');
        await fixture.whenStable();
        expect(input.getAttribute('aria-describedby')).toBe('pmd-test-error');
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(root.querySelector('#pmd-test-error')!.textContent!.trim()).toBe('✖ Too short');
    });

    it('hands over what is typed', async () => {
        const { host, input } = await render();
        input.value = 'Muk';
        input.dispatchEvent(new Event('input'));
        expect(host.text()).toBe('Muk');
    });

    it('opens the keys for the pad alone, claims them, and gives focus back when B puts them away', async () => {
        const mouse = await render();
        mouse.input.click();
        await mouse.fixture.whenStable();
        expect(mouse.keys()).toBeNull();
        TestBed.resetTestingModule();

        const { fixture, input, claims, keys } = await render('gamepad');
        input.click();
        await fixture.whenStable();
        expect(claims).toHaveLength(1);
        expect(claims[0].element.contains(keys())).toBe(true);
        expect(input.readOnly).toBe(true);

        claims[0].cancel();
        await fixture.whenStable();
        expect(keys()).toBeNull();
        expect(claims).toHaveLength(0);
        expect(document.activeElement).toBe(input);
    });
});
