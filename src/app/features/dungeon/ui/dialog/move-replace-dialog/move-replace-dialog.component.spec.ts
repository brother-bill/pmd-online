import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { pressActivationKey } from '@singularity/ngx-ui';
import { vi } from 'vitest';

import { MoveReplaceDialogComponent, type MoveReplaceData } from './move-replace-dialog.component';
import { moveDetails, moveRangeShortKey } from '../../../../../shared/lib/pokemon-data';
import { EN_PACK, enInstant } from '../../../../../../testing/en-pack';
import { FORME_MOVES } from '../../../../../../testing/forme-move-cases';

/**
 * The keep-4 prompt (doc 03 §5): the new move and the four known ones, each
 * as the menus' move box, over the REAL English pack: the buttons' names and
 * the boxes' words are what a player reads and hears, and a stub pack would
 * pass with them deleted.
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
    /** One move's box as a player reads it, field by field. */
    const box = (name: string) => {
        const host = root.querySelector<HTMLElement>(`app-move-box[data-move="${name}"]`)!;
        const text = (selector: string) => host.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
        const stat = (id: string) => text(`[data-stat="${id}"] .value`);
        return {
            host,
            name: text('.name'),
            type: text('app-type-chip'),
            category: text('.category'),
            power: stat('power'),
            accuracy: stat('accuracy'),
            range: stat('range'),
            pp: stat('pp'),
            effect: text('.desc'),
        };
    };
    return {
        close,
        root,
        box,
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
        expect(buttons.map(button => button.querySelector('app-move-box')?.getAttribute('data-move'))).toEqual(
            DATA.currentMoves,
        );
    });

    it.each(FORME_MOVES)('$move offered to or known by $forme is $type', ({ species, forme, move, type, plain }) => {
        const user = { species, formeSpecies: forme };
        const known = { speciesName: species, newMove: 'Growl', currentMoves: [move, 'Ember', 'Scratch', 'Tackle'] };
        expect(open({ ...known, user }).box(move).type).toBe(type);
        TestBed.resetTestingModule();
        expect(open({ ...known, newMove: move, currentMoves: ['Ember', 'Scratch', 'Growl', 'Tackle'], user }).box(move).type).toBe(type);
        TestBed.resetTestingModule();
        expect(open(known).box(move).type).toBe(plain);
    });

    it('has the waiting party’s line, empty while nobody waits (doc 97 §5.2)', () => {
        expect(open().root.querySelector('app-move-wait-line [role="status"]')?.textContent).toBe('');
    });

    it.each([DATA.newMove, ...DATA.currentMoves])(
        'shows the type, power, accuracy, range, PP and effect of %s without a pick',
        name => {
            const { host: _host, ...shown } = open().box(name);
            const m = moveDetails(name);
            expect(shown).toEqual({
                name,
                type: m.type,
                category: enInstant(`story.moveDetails.category.${m.category}`),
                power: m.category === 'Status' ? enInstant('story.moveDetails.power.none') : String(m.basePower),
                accuracy:
                    m.accuracy === 0
                        ? enInstant('story.moveDetails.accuracy.sure')
                        : enInstant('story.moveDetails.accuracy.value', { value: String(m.accuracy) }),
                range: enInstant(moveRangeShortKey(m.range)),
                pp: String(m.maxPp),
                effect: m.description,
            });
            expect(shown.effect).toBeTruthy();
        },
    );

    it('heads the new move and the known ones, and only the known ones are buttons', () => {
        const ui = open();
        expect([...ui.root.querySelectorAll('h3')].map(heading => heading.textContent!.trim())).toEqual([
            'New move',
            'Moves it knows',
        ]);
        expect(ui.box('Flamethrower').host.closest('button')).toBeNull();
    });

    it('names each button by what it does, and describes it with its own box', () => {
        const ui = open();
        ui.forgetButtons().forEach((button, slot) => {
            const move = DATA.currentMoves[slot];
            expect(button.getAttribute('aria-label')).toBe(`Forget ${move} and learn Flamethrower`);
            expect(ui.root.querySelector(`#${button.getAttribute('aria-describedby')}`)).toBe(ui.box(move).host);
        });
    });

    it('describes the known moves’ group with the new move, so it is heard before the first Forget', () => {
        const ui = open();
        const group = ui.root.querySelector('[role="group"]')!;
        expect(ui.root.querySelector(`#${group.getAttribute('aria-describedby')}`)).toBe(ui.box('Flamethrower').host);
        expect(ui.root.querySelector(`#${group.getAttribute('aria-labelledby')}`)!.textContent!.trim()).toBe('Moves it knows');
    });

    it('closes with the move a Forget button names', () => {
        const ui = open();
        ui.forgetButtons()[1].click();
        expect(ui.close).toHaveBeenCalledExactlyOnceWith('Scratch');
    });

    it('closes with null on Skip, which stays a plain button', () => {
        const ui = open();
        expect(ui.skip().querySelector('app-move-box')).toBeNull();
        expect(ui.skip().textContent!.trim()).toBe(enInstant('story.moves.replace.skip', { move: 'Flamethrower' }));
        ui.skip().click();
        expect(ui.close).toHaveBeenCalledExactlyOnceWith(null);
    });

    it.each([
        ['Enter', 'Enter'],
        ['Space', ' '],
    ] as const)('presses a Forget button with %s', (_name, key) => {
        const ui = open();
        const growl = ui.forgetButtons()[2];
        growl.focus();
        expect(pressActivationKey(growl, key)).toBe(true);
        expect(ui.close).toHaveBeenCalledExactlyOnceWith('Growl');
    });
});
