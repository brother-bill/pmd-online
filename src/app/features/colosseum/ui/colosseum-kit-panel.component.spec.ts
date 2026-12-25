import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumRunService } from '../services/colosseum-run.service';
import type { ColosseumFighterSpec, ColosseumMatchup, KitPiece } from '../lib/colosseum-types';
import { ColosseumKitPanelComponent } from './colosseum-kit-panel.component';

/**
 * The kit panel's words for the side the kit is on (doc 64 polish, finding
 * 12): your army, in each piece's "reaches" line and over the total, and
 * no side at all once there is no bout to fight.
 */

const fighter = (species: string): ColosseumFighterSpec => ({ species, level: 12, moves: ['Tackle'] }) as unknown as ColosseumFighterSpec;
const MATCHUP = { id: 'm', bout: 0, red: [fighter('Machop'), fighter('Onix')], blue: [fighter('Pidgey')], pit: { w: 12, h: 8 } } as unknown as ColosseumMatchup;
/** Pieces from before the item kit, which say whom they reach. */
const KIT: KitPiece[] = [
    { id: 'a', rarity: 'common', affixes: [{ kind: 'atkPct', value: 5 }] },
    { id: 'b', rarity: 'common', affixes: [{ kind: 'typePct', value: 5, type: 'Water' }] },
];

function mount(matchup: ColosseumMatchup | null) {
    TestBed.configureTestingModule({
        imports: [ColosseumKitPanelComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: ColosseumRunService, useValue: { receipt: signal({ run: { kit: KIT } }) } },
        ],
    });
    const fixture = TestBed.createComponent(ColosseumKitPanelComponent);
    fixture.componentRef.setInput('matchup', matchup);
    fixture.componentRef.setInput('side', matchup ? 'red' : null);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return {
        text: root.textContent!,
        reach: [...root.querySelectorAll('.reach')].map(e => e.textContent),
        total: root.querySelector('.total-title')!.textContent!.trim(),
    };
}

describe('ColosseumKitPanelComponent: the kit is on your army', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('says so on each piece and over the total', () => {
        const { reach, total } = mount(MATCHUP);
        expect(reach).toEqual(['On your army: 2 of 2 fighters (Machop, Onix).', 'On your army: no effect this bout.']);
        expect(total).toBe('Total on your army');
    });

    it('names no side, and asks for none, once there is no bout ahead', () => {
        const { reach, total, text } = mount(null);
        expect(reach).toEqual([]);
        expect(total).toBe('Total');
        expect(text).not.toMatch(/pick a side/i);
    });
});
