import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumControl, type ColosseumHudActions, type ColosseumWatch } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * A new bout opens clean (doc 64 polish, finding 10). The Final's fighters
 * walked in under "Bout 5, Turn 7/40, 0 of 5 standing" and "No hop-ins
 * left": the last bout's scoreboard, and the new bout's control status read
 * against that scoreboard's turn.
 */

const SIDE = { standing: 5, total: 5, hp: 90, maxHp: 90 };
const LAST: ColosseumWatch = { title: 'Bout 5', turn: 7, turnLimit: 40, backed: 'red', red: SIDE, blue: { ...SIDE, standing: 0, hp: 0 }, speed: 1, exhibition: false };
const SPENT: ColosseumControl = { bell: 4, open: false, pilot: null, pending: null };

/** The HUD as a finished bout leaves it, with the next one about to be staged. */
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
    store.setStage('watching');
    store.setWatch(LAST);
    store.setControl(SPENT);
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const at = (id: string) => root.querySelector<HTMLElement>(`[data-testid=${id}]`);
    return { fixture, store, scoreboard: () => at('colosseum-scoreboard'), status: () => at('colosseum-control-status') };
}

describe('ColosseumHudComponent: a new bout opens clean', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('startBout() leaves no old scoreboard or control status', () => {
        const { fixture, store, scoreboard, status } = mount();
        expect(scoreboard()).not.toBeNull();
        expect(status()?.textContent).toBe('No hop-ins left');

        store.startBout();
        fixture.detectChanges();
        expect(store.watch()).toBeNull();
        expect(store.control()).toBeNull();
        expect(scoreboard()).toBeNull();
        expect(status()).toBeNull();
    });

    it('a control status set before the new scoreboard names the bell, not a spent hop-in', () => {
        const { fixture, store, status } = mount();
        store.startBout();
        // The control key, pressed twice while the fighters walk in.
        store.setControl({ bell: 4, open: false, pilot: null, pending: null });
        fixture.detectChanges();
        expect(status()?.textContent).toBe('Hop-in at turn 4');
    });
});
