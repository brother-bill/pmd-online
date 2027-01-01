import { Component, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it } from 'vitest';
import { EN_PACK, enInstant } from '../../../../testing/en-pack';
import { FORME_MOVES } from '../../../../testing/forme-move-cases';
import { MoveBoxComponent } from '../move-box/move-box.component';
import { MoveDetailsComponent } from '../move-details/move-details.component';
import { MoveInfoTipComponent } from '../move-details/move-info-tip.component';
import { MovePreviewComponent } from '../move-details/move-preview.component';
import { MovePreviewDirective } from '../move-details/move-preview.directive';
import { moveRowAriaLabel, moveRowFacts } from './move-row-label';

/**
 * The shared move displays, told whose move it is (doc 109 §11): each shows
 * the type the user's form gives the move, and the move's own without a user.
 */
function render<T>(type: Type<T>, inputs: Record<string, unknown> = {}) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [type, TranslateModule.forRoot()],
        providers: [{ provide: TranslationService, useValue: { instant: enInstant } }],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
    const fixture = TestBed.createComponent(type);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement };
}

@Component({
    standalone: true,
    imports: [MovePreviewComponent, MovePreviewDirective],
    template: `
        <ul data-move-list><li><button type="button" [appMovePreview]="move" [movePreviewUser]="user">{{ move }}</button></li></ul>
        <app-move-preview />
    `,
})
class PreviewHostComponent {
    readonly move = FORME_MOVES[0].move;
    readonly user = { species: FORME_MOVES[0].species, formeSpecies: FORME_MOVES[0].forme };
}

/** The chip's type, in its colors (`data-type`) and in the word a screen reader reads. */
const chip = (host: HTMLElement) => {
    const found = host.querySelector('app-type-chip')!;
    return [found.getAttribute('data-type'), found.textContent!.trim()];
};

describe.each(FORME_MOVES)('$move used by $forme', ({ species, forme, move, type, plain }) => {
    const user = { species, formeSpecies: forme };

    it('a row’s facts, and its accessible name', () => {
        expect(moveRowFacts(move, user)).toEqual({ ...moveRowFacts(move), type });
        expect(moveRowFacts(move).type).toBe(plain);
        expect(moveRowAriaLabel({ name: move, ...moveRowFacts(move, user), pp: null }, enInstant)).toMatch(
            new RegExp(`^${move}, ${type}, Physical`),
        );
    });

    it.each(['compact', 'full'])('the %s move box', size => {
        expect(chip(render(MoveBoxComponent, { move, user, size }).host)).toEqual([type, type]);
        expect(chip(render(MoveBoxComponent, { move, size }).host)).toEqual([plain, plain]);
    });

    it('the details panel', () => {
        expect(chip(render(MoveDetailsComponent, { id: 'd', move, user }).host)).toEqual([type, type]);
        expect(chip(render(MoveDetailsComponent, { id: 'd', move }).host)).toEqual([plain, plain]);
    });

    it('the "i" beside a row, which a screen reader reads as its description', () => {
        const typeOf = (host: HTMLElement) => host.querySelector('[role="tooltip"] [data-field="type"] dd')!.textContent!.trim();
        expect(typeOf(render(MoveInfoTipComponent, { move, user }).host)).toBe(type);
        expect(typeOf(render(MoveInfoTipComponent, { move }).host)).toBe(plain);
    });
});

it('the preview card shows the type of whoever’s move is pointed at', () => {
    const { fixture, host } = render(PreviewHostComponent);
    document.body.appendChild(host);
    host.querySelector('button')!.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    fixture.detectChanges();
    expect(chip(host)).toEqual([FORME_MOVES[0].type, FORME_MOVES[0].type]);
    host.remove();
});
