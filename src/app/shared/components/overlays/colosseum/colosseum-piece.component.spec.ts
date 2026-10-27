import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../testing/fakes/translation';
import { makePiece } from '../../../lib/colosseum/colosseum-kit';
import type { KitPiece } from '../../../lib/colosseum/colosseum-types';
import { ColosseumPieceComponent } from './colosseum-piece.component';

/**
 * A kit piece reads as its item and one plain sentence (owner 2026-10-27:
 * the Spoils are held items and game changers now), in English as the
 * player sees it. A piece saved before the redesign still reads as its
 * affix lines.
 */
function render(piece: KitPiece): string {
    TestBed.configureTestingModule({
        imports: [ColosseumPieceComponent],
        providers: [{ provide: TranslationService, useValue: enTranslation() }],
    });
    const fixture = TestBed.createComponent(ColosseumPieceComponent);
    fixture.componentRef.setInput('piece', piece);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ').trim() ?? '';
    TestBed.resetTestingModule();
    return text;
}

describe('ColosseumPieceComponent', () => {
    it('names an effect piece and says what it does', () => {
        const text = render(makePiece('p', 'focusSash', 'uncommon')!);
        expect(text).toContain('Uncommon');
        expect(text).toContain('Focus Sash');
        expect(text).toMatch(/survives the first hit/);
        expect(text).not.toContain('story.colosseum');
    });

    it('fills a piece’s numbers and names: a TM, a type item, a legendary', () => {
        expect(render(makePiece('p', 'tm', 'uncommon', { param: 'Crunch' })!)).toContain('TM Crunch');
        const charcoal = render(makePiece('p', 'typeBoost', 'rare', { value: 50, param: 'Fire' })!);
        expect(charcoal).toContain('Charcoal');
        expect(charcoal).toMatch(/Fire-type.*\+50%/);
        expect(render(makePiece('p', 'sacredAsh', 'legendary')!)).toContain('Legendary');
    });

    it('reads an old affix piece (no template) by its affix lines', () => {
        const text = render({ id: 'old', rarity: 'common', affixes: [{ kind: 'atkPct', value: 0.36 }] });
        expect(text).toContain('0.36');
        expect(text).not.toContain('story.colosseum');
    });
});
