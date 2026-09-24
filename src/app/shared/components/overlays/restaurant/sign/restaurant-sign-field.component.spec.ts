import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Subject } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import type { InputDevice } from '../../../../../core/services/input/input-device.service';
import { BALANCE } from '../../../../config/balance.config';
import { RestaurantSignFieldComponent } from './restaurant-sign-field.component';

/**
 * The Sign field (doc 45 R18), rendered against the REAL en.json: what it
 * says, what it refuses and why, what it commits, and the pad's way in —
 * Team Talk's on-screen keyboard, held under an input claim so B closes the
 * keys rather than the dialog around them.
 */

const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        lookup(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

class FakePad {
    readonly registered = new Set<string>();
    registerAction(action: string): void {
        this.registered.add(action);
    }
    unregisterAction(action: string): void {
        this.registered.delete(action);
    }
    buttonEvents() {
        return new Subject<{ type: string; action: string }>().asObservable();
    }
    analog() {
        return new Subject<{ leftStick: { x: number; y: number } }>().asObservable();
    }
}

interface Claim {
    element: HTMLElement;
    cancel: () => void;
}

function render(opts: { name?: string | null; editable?: boolean; device?: InputDevice } = {}) {
    const claims: Claim[] = [];
    const pad = new FakePad();
    const device = signal<InputDevice>(opts.device ?? 'keyboard');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [RestaurantSignFieldComponent],
        providers: [
            { provide: TranslationService, useValue: transStub },
            { provide: LibGamepadService, useValue: pad },
            { provide: InputDeviceService, useValue: { device } },
            {
                provide: DialogService,
                useValue: {
                    claimInput: (claim: Claim) => {
                        claims.push(claim);
                        return () => claims.splice(claims.indexOf(claim), 1);
                    },
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(RestaurantSignFieldComponent);
    fixture.componentRef.setInput('name', opts.name ?? null);
    fixture.componentRef.setInput('editable', opts.editable ?? true);
    const committed: string[] = [];
    fixture.componentInstance.commit.subscribe(name => committed.push(name));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const field = () => el.querySelector<HTMLInputElement>('input.field')!;
    const type = (value: string) => {
        field().value = value;
        field().dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };
    const button = (label: string) =>
        [...el.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent!.trim() === label)!;
    return { fixture, el, field, type, button, committed, claims, pad };
}

describe('RestaurantSignFieldComponent (R18)', () => {
    it('is a labelled field showing the sign that hangs, with Spinda’s name as the placeholder', () => {
        const { el, field } = render({ name: 'Marill’s Diner' });
        const label = el.querySelector('label')!;
        expect(label.textContent!.trim()).toBe(lookup('story.restaurant.sign.label'));
        expect(label.getAttribute('for')).toBe(field().id);
        expect(field().value).toBe('Marill’s Diner');
        expect(field().placeholder).toBe(lookup('story.restaurant.title.name'));
    });

    it('commits a new name trimmed, on the button or Enter — and not the name already up', () => {
        const { type, button, field, committed, fixture } = render({ name: 'Marill’s Diner' });
        const hang = button(lookup('story.restaurant.sign.hang'));
        expect(hang.getAttribute('aria-disabled')).toBe('true');
        hang.click();
        expect(committed).toEqual([]);

        type('  Azurill’s  Kitchen ');
        expect(hang.getAttribute('aria-disabled')).toBeNull();
        hang.click();
        expect(committed).toEqual(['Azurill’s Kitchen']);

        type('');
        field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        fixture.detectChanges();
        expect(committed).toEqual(['Azurill’s Kitchen', '']);
    });

    it('says why a name is refused, tied to the field, and will not commit it', () => {
        const { el, type, field, button, committed } = render();
        type('x'.repeat(BALANCE.restaurant.run.signMaxChars + 1));
        const error = el.querySelector('.error')!;
        expect(error.textContent).toContain('Too long for the sign');
        expect(field().getAttribute('aria-invalid')).toBe('true');
        expect(field().getAttribute('aria-describedby')).toContain(error.id);
        type('Shit Shack');
        expect(error.textContent).toContain('Spinda won');
        button(lookup('story.restaurant.sign.hang')).click();
        expect(committed).toEqual([]);
    });

    it('a guest reads the sign — no field, no button', () => {
        const { el } = render({ name: null, editable: false });
        expect(el.querySelector('input')).toBeNull();
        expect(el.querySelector('.value')!.textContent!.trim()).toBe(lookup('story.restaurant.title.name'));
    });

    it('the pad’s A on the field brings up Team Talk’s keys under a claim; B puts them away', async () => {
        const { el, field, fixture, claims, pad } = render({ device: 'gamepad' });
        field().click();
        fixture.detectChanges();
        await fixture.whenStable();
        const keys = el.querySelector('app-chat-keyboard');
        expect(keys).not.toBeNull();
        expect(field().readOnly).toBe(true);
        // The dialog's bridge drives the grid: the keyboard registers no pad actions of its own.
        expect(pad.registered.size).toBe(0);
        expect(claims).toHaveLength(1);
        expect(claims[0].element.contains(keys)).toBe(true);

        // Typing on the keys writes the draft; the send key hangs the sign.
        keys!.querySelector<HTMLButtonElement>('button')!.click();
        fixture.detectChanges();
        expect(field().value).toBe('a');

        claims[0].cancel();
        fixture.detectChanges();
        expect(el.querySelector('app-chat-keyboard')).toBeNull();
        expect(claims).toHaveLength(0);
    });

    it('a mouse click on the field just types — the keys stay a button away', () => {
        const { el, field, fixture, button } = render({ device: 'keyboard' });
        field().click();
        fixture.detectChanges();
        expect(el.querySelector('app-chat-keyboard')).toBeNull();
        button(lookup('story.restaurant.sign.keyboard')).click();
        fixture.detectChanges();
        expect(el.querySelector('app-chat-keyboard')).not.toBeNull();
    });
});
