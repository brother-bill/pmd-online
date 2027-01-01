import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { enText } from '../../../../../../testing/en-pack';
import { esInstant } from '../../../../../../testing/es-pack';
import { ReleaseConfirmDialogComponent } from './release-confirm-dialog.component';
import type { ReleaseConfirmMember } from './release-confirm-dialog.component';
import type { DuplicateThanks } from '../../../../../shared/lib/roster/duplicate-thanks';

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

function render(
    members: ReleaseConfirmMember[],
    trans: { instant: typeof esInstant } = transStub,
    oneOfEachStays = false,
    thanks: DuplicateThanks | null = null,
) {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [ReleaseConfirmDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: { members, oneOfEachStays, thanks } },
            { provide: DialogRef, useValue: { close, config: { disableClose: false } } },
            { provide: TranslationService, useValue: trans },
        ],
    });
    const fixture = TestBed.createComponent(ReleaseConfirmDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const text = (selector: string) =>
        [...host.querySelectorAll(selector)].map(el => el.textContent!.replace(/\s+/g, ' ').trim());
    return { close, host, text, fixture };
}

const PIKACHU: ReleaseConfirmMember = {
    species: 'Pikachu',
    level: 12,
    heldItemId: 'oran_berry',
    heldItemName: 'Oran Berry',
    registered: true,
    shiny: false,
};
const EEVEE: ReleaseConfirmMember = { species: 'Eevee', level: 5, heldItemId: null, heldItemName: null, registered: false, shiny: false };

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

    it('says the held item in Spanish, inside the Spanish line', () => {
        const { text } = render([{ ...PIKACHU, heldItemName: 'Baya Aranja' }], { instant: esInstant });
        expect(text('.member .held')).toEqual(['Lleva Baya Aranja, que irá al almacén']);
    });

    it('draws one picture per held item, none for a Pokémon that holds nothing, and none that will not load', () => {
        const { host, text, fixture } = render([PIKACHU, EEVEE]);
        const [pikachu, eevee] = [...host.querySelectorAll<HTMLElement>('.member')];
        expect(pikachu.querySelectorAll('.held app-item-icon')).toHaveLength(1);
        expect(eevee.querySelector('app-item-icon')).toBeNull();
        // Decoration: the words already name the item.
        expect(pikachu.querySelector('app-item-icon img')!.getAttribute('alt')).toBe('');

        pikachu.querySelector('app-item-icon img')!.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(host.querySelector('app-item-icon img')).toBeNull();
        // And no box where it was.
        expect(host.querySelector<HTMLElement>('app-item-icon')!.style.display).toBe('contents');
        expect(text('.member .held')[0]).toBe('Holds Oran Berry, which goes to storage');
    });

    it('keeps the picture inside the line box, so a row is as tall with it as without', () => {
        const { host } = render([PIKACHU]);
        const art = getComputedStyle(host.querySelector('.held-art')!);
        expect(art.height).toBe('1.2em');
        expect(art.marginBlock).toBe('-0.5em');
    });

    it('says nothing about the seal when nobody carries one', () => {
        const { host } = render([EEVEE]);
        expect(host.querySelector('.sealed')).toBeNull();
        expect(host.querySelector('.warning')).toBeNull();
    });

    it('says which ones are shiny, in words beside the ✨', () => {
        const { host, text } = render([PIKACHU, { ...EEVEE, shiny: true }]);
        const [pikachu, eevee] = [...host.querySelectorAll<HTMLElement>('.member')];
        expect(pikachu.querySelector('.shiny')).toBeNull();
        expect(eevee.querySelector('.shiny')!.textContent!.trim()).toBe('✨ Shiny');
        // The words are read out; the glyph is not.
        expect(eevee.querySelector('.shiny [aria-hidden="true"]')!.textContent!.trim()).toBe('✨');
        expect(text('.member .name')).toEqual(['Pikachu · Lv 12', 'Eevee · Lv 5']);
    });

    it('says one of each stays only when every one is a spare', () => {
        expect(render([PIKACHU, EEVEE]).host.querySelector('.one-of-each')).toBeNull();
        TestBed.resetTestingModule();
        const { text } = render([PIKACHU, EEVEE], transStub, true);
        expect(text('.one-of-each')).toEqual(['These are all spare duplicates: one of each stays with you.']);
    });

    const THANKS: DuplicateThanks = {
        points: 10,
        leftover: 0,
        itemId: 'grass_gummi',
        count: 2,
        withheld: 0,
        dayFull: false,
    };
    const thanksText = (thanks: DuplicateThanks | null, trans?: { instant: typeof esInstant }) => {
        TestBed.resetTestingModule();
        return render([EEVEE], trans ?? transStub, false, thanks).text('.thanks');
    };

    it('says what comes back for the spares, what is left over, and what falls short', () => {
        expect(thanksText(null)).toEqual([]);
        expect(thanksText(THANKS)).toEqual(['Chansey will give you Grass Gummi ×2 as thanks for the spares.']);
        const [gives, leftover] = thanksText({ ...THANKS, points: 13, leftover: 3 });
        expect(gives).toContain('Grass Gummi ×2');
        expect(leftover).toBe(
            '5 points give 1 Gummi: a spare is 1 point, a shiny spare 5. Points left over: 3. They do not carry over to your next release.',
        );
        expect(thanksText({ ...THANKS, points: 4, leftover: 4, count: 0 })).toEqual([
            '5 points give 1 Gummi: a spare is 1 point, a shiny spare 5. Points here: 4, so no Gummi comes back. They do not carry over to your next release.',
        ]);
    });

    it('says when the release reaches today’s limit, and when the limit was reached before it', () => {
        expect(thanksText({ ...THANKS, points: 23, leftover: 3, count: 3, withheld: 1 })).toEqual([
            'Chansey will give you Grass Gummi ×3 as thanks for the spares.',
            'That reaches today’s limit of 3 Gummis, so the other spares give nothing.',
        ]);
        expect(thanksText({ ...THANKS, count: 0, withheld: 2, dayFull: true })).toEqual([
            'You already got today’s limit of 3 Gummis for spares, so none come back for these.',
        ]);
    });

    it('names the Gummi in Spanish', () => {
        expect(thanksText(THANKS, { instant: esInstant })).toEqual([
            'Chansey te dará Gominola Planta ×2 para agradecerte los repetidos.',
        ]);
    });

    it('names several hundred, in a scroller of its own with the buttons outside it', () => {
        const { host } = render(Array.from({ length: 400 }, () => EEVEE));
        const scroller = host.querySelector<HTMLElement>('[data-pmd-scroll-region].release')!;
        expect(scroller.querySelectorAll('.member')).toHaveLength(400);
        expect(scroller.querySelector('button')).toBeNull();
        expect(host.querySelector('.frame-foot .actions')).not.toBeNull();
        // The frame gives the list what is left, so on a phone's screen too
        // the footer is not scrolled away under it.
        const frame = host.querySelector('app-pmd-dialog-frame')!;
        expect(frame.classList.contains('scroll-child')).toBe(true);
        expect(frame.classList.contains('fill-body-rest')).toBe(true);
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
