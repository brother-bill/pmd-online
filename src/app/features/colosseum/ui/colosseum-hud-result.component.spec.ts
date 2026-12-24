import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumHudActions } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import type { ArmySettled } from '../lib/colosseum-army-receipt';
import { FINAL_BOUT } from '../lib/colosseum-opponents';
import { ColosseumHudComponent } from './colosseum-hud.component';
import type { TopDamage } from './colosseum-top-damage';

/**
 * The result box names the Pokémon that did the most damage (doc 64 polish,
 * finding 3): after bouts 1 to 5, however they went, and never when nobody
 * did any. The sum itself is `colosseum-top-damage.spec.ts`'s.
 */

const TOP: TopDamage = { label: 'Machop', amount: 1234 };
const LINE = 'Machop did the most damage: 1,234.';

function mount() {
    TestBed.configureTestingModule({
        // ngx-translate for the move preview card the HUD always mounts.
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            {
                provide: ColosseumRunService,
                useValue: { receipt: signal(null), money: signal(500), nextMatchup: () => null, phase: () => null, book: () => 'open', refusal: () => null },
            },
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    store.bind({} as ColosseumHudActions);
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    const root = fixture.nativeElement as HTMLElement;
    /** Settle a bout as the scene does; the box's top damage line, or null. */
    const settle = (outcome: ArmySettled['outcome'], bout: number, top: TopDamage | null): string | null => {
        const winner = outcome === 'win' ? 'red' : outcome === 'lose' ? 'blue' : null;
        store.setSettled({ bout, matchupId: 'spec', winner, outcome, prize: outcome === 'win' ? 50 : 0 }, top);
        store.setStage('settled');
        fixture.detectChanges();
        expect(root.querySelector('[data-testid=colosseum-result]')).not.toBeNull();
        return root.querySelector('[data-testid=colosseum-result-top-damage]')?.textContent ?? null;
    };
    return { store, settle };
}

describe('ColosseumHudComponent: who did the most damage', () => {
    afterEach(() => TestBed.resetTestingModule());

    it.each(['win', 'lose', 'draw'] as const)('is on the result box after a %s', outcome => {
        const { settle } = mount();
        expect(settle(outcome, 0, TOP)).toBe(LINE);
    });

    it('is there up to bout 5, and not after the Final', () => {
        const { settle } = mount();
        expect(settle('win', FINAL_BOUT - 1, TOP)).toBe(LINE);
        expect(settle('win', FINAL_BOUT, TOP)).toBeNull();
        expect(settle('lose', FINAL_BOUT, TOP)).toBeNull();
    });

    it('is left out when nobody did damage', () => {
        const { settle } = mount();
        expect(settle('lose', 0, null)).toBeNull();
    });

    it('does not outlive its bout', () => {
        const { store, settle } = mount();
        settle('win', 0, TOP);
        store.setSettled(null);
        expect(store.topDamage()).toBeNull();
    });
});
