import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { enText } from '../../../../../../testing/en-pack';
import { ReleaseConfirmDialogComponent } from './release-confirm-dialog.component';
import type { ReleaseConfirmMember } from './release-confirm-dialog.component';

/**
 * Set free's confirmation, against the REAL en.json: it names every Pokémon,
 * what it holds and where that goes, and the seal it loses (owner
 * 2026-12-06). The old prompt said only a count.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        ),
};

function render(members: ReleaseConfirmMember[]) {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [ReleaseConfirmDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { members } },
            { provide: DialogRef, useValue: { close, config: { disableClose: false } } },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    const fixture = TestBed.createComponent(ReleaseConfirmDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const text = (selector: string) =>
        [...host.querySelectorAll(selector)].map(el => el.textContent!.replace(/\s+/g, ' ').trim());
    return { close, host, text };
}

const PIKACHU: ReleaseConfirmMember = {
    species: 'Pikachu',
    level: 12,
    heldItemName: 'Oran Berry',
    registered: true,
};
const EEVEE: ReleaseConfirmMember = { species: 'Eevee', level: 5, heldItemName: null, registered: false };

afterEach(() => TestBed.resetTestingModule());

describe('ReleaseConfirmDialogComponent', () => {
    it('names the one Pokémon in the title, and says its item goes to storage', () => {
        const { text } = render([PIKACHU]);
        expect(text('.title')).toEqual(['Set Pikachu free?']);
        expect(text('.member .name')).toEqual(['Pikachu · Lv 12']);
        expect(text('.member .held')).toEqual(['Holds Oran Berry, which goes to storage']);
        expect(text('.member .sealed')).toEqual(['Carries the guild seal']);
        expect(text('.warning')[0]).toContain('loses its guild seal for good');
    });

    it('lists every Pokémon of a batch, each with what it holds, in a named list', () => {
        const { host, text } = render([PIKACHU, EEVEE]);
        expect(text('.title')).toEqual(['Set 2 Pokémon free?']);
        const list = host.querySelector('ul.members')!;
        expect(list.getAttribute('aria-label')).toBe('Pokémon to set free');
        expect(text('.member .name')).toEqual(['Pikachu · Lv 12', 'Eevee · Lv 5']);
        expect(text('.member .held')).toEqual(['Holds Oran Berry, which goes to storage', 'Holds nothing']);
    });

    it('says nothing about the seal when nobody carries one', () => {
        const { host } = render([EEVEE]);
        expect(host.querySelector('.sealed')).toBeNull();
        expect(host.querySelector('.warning')).toBeNull();
    });

    it('opens on Keep, and only Set free answers yes', () => {
        const { host, close } = render([EEVEE]);
        const buttons = [...host.querySelectorAll<HTMLButtonElement>('.actions button')];
        expect(buttons.map(b => b.textContent!.trim())).toEqual(['Set free', 'Keep']);
        // Real game buttons, so the game focus ring and the pad walk reach them.
        expect(buttons.every(b => b.hasAttribute('libgamebtn'))).toBe(true);
        expect(buttons[1].hasAttribute('cdkFocusInitial')).toBe(true);
        expect(buttons[0].hasAttribute('cdkFocusInitial')).toBe(false);
        buttons[1].click();
        expect(close).toHaveBeenLastCalledWith(false);
        buttons[0].click();
        expect(close).toHaveBeenLastCalledWith(true);
    });
});
