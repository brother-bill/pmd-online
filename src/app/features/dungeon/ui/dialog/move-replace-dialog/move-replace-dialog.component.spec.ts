import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { pressActivationKey } from '@singularity/ngx-ui';
import { vi } from 'vitest';

import { MoveReplaceDialogComponent, type MoveReplaceData } from './move-replace-dialog.component';
import { getPMDMove } from '../../../../../shared/lib/pokemon-data';
import { moveRowAriaLabel, moveRowFacts } from '../../../../../shared/components/move-row/move-row-label';
import { EN_PACK, enInstant } from '../../../../../../testing/en-pack';

/**
 * The keep-4 prompt (doc 03 §5), with each Forget button drawn as
 * `app-move-row` (doc 85 §3, §10), over the REAL English pack: the button's
 * name is what a screen reader hears, and a stub pack would pass with it
 * deleted.
 */

const DATA: MoveReplaceData = {
    speciesName: 'Charmander',
    newMove: 'Flamethrower',
    currentMoves: ['Ember', 'Scratch', 'Growl', 'Smokescreen'],
};

function open(data: MoveReplaceData = DATA) {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [MoveReplaceDialogComponent, TranslateModule.forRoot()],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close } },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
    const fixture = TestBed.createComponent(MoveReplaceDialogComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return {
        close,
        root,
        forgetButtons: () => [...root.querySelectorAll<HTMLButtonElement>('button.forget')],
        skip: () => root.querySelector<HTMLButtonElement>('button.skip')!,
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('MoveReplaceDialogComponent', () => {
    it('gives one Forget button per move the Pokémon knows, in slot order', () => {
        const ui = open();
        const buttons = ui.forgetButtons();
        expect(buttons).toHaveLength(4);
        expect(buttons.map(button => button.querySelector('app-move-row')?.getAttribute('data-move'))).toEqual(
            DATA.currentMoves,
        );
    });

    it('has the waiting party’s line, empty while nobody waits (doc 97 §5.2)', () => {
        expect(open().root.querySelector('app-move-wait-line [role="status"]')?.textContent).toBe('');
    });

    it('draws each move as its row: type, name, category, power and full PP', () => {
        const ui = open();
        const [ember, , growl] = ui.forgetButtons();

        const emberRow = ember.querySelector('app-move-row')!;
        expect(emberRow.getAttribute('data-type')).toBe(moveRowFacts('Ember').type);
        expect(emberRow.querySelector('.name')!.textContent!.trim()).toBe('Ember');
        expect(emberRow.querySelector('app-move-category-icon')!.getAttribute('data-category')).toBe('Special');
        expect(emberRow.querySelector('.power')!.textContent!.trim()).toBe(String(moveRowFacts('Ember').power));
        const emberPp = getPMDMove('Ember').pp;
        expect(emberRow.querySelector('.pp')!.textContent!.trim()).toBe(`${emberPp}/${emberPp}`);

        // A Status move has no power to compare: the column is a dash.
        expect(growl.querySelector('app-move-row .power')!.textContent!.trim()).toBe('—');
    });

    it('keeps the forget line as the button\'s name, then says the row in words', () => {
        const ui = open();
        const ember = ui.forgetButtons()[0];
        const full = getPMDMove('Ember').pp;
        const forget = enInstant('story.moves.replace.forget-aria', { move: 'Ember', newMove: 'Flamethrower' });
        const row = moveRowAriaLabel({ name: 'Ember', ...moveRowFacts('Ember'), pp: { now: full, max: full } }, enInstant);
        expect(ember.getAttribute('aria-label')).toBe(`${forget}, ${row}`);
        expect(ember.getAttribute('aria-label')).toBe(
            `Forget Ember and learn Flamethrower, Ember, Fire, Special, power 40, ${full} of ${full} PP`,
        );
    });

    it('closes with the move a Forget button names', () => {
        const ui = open();
        ui.forgetButtons()[1].click();
        expect(ui.close).toHaveBeenCalledExactlyOnceWith('Scratch');
    });

    it('closes with null on Skip, which stays a plain button', () => {
        const ui = open();
        expect(ui.skip().querySelector('app-move-row')).toBeNull();
        expect(ui.skip().textContent!.trim()).toBe(enInstant('story.moves.replace.skip', { move: 'Flamethrower' }));
        ui.skip().click();
        expect(ui.close).toHaveBeenCalledExactlyOnceWith(null);
    });

    it.each([
        ['Enter', 'Enter'],
        ['Space', ' '],
    ] as const)('presses a Forget row with %s', (_name, key) => {
        const ui = open();
        const growl = ui.forgetButtons()[2];
        growl.focus();
        expect(pressActivationKey(growl, key)).toBe(true);
        expect(ui.close).toHaveBeenCalledExactlyOnceWith('Growl');
    });
});
