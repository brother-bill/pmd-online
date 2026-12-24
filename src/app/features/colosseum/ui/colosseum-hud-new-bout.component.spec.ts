import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumControl, type ColosseumHudActions, type ColosseumWatch } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * A new bout opens clean (doc 64 polish, finding 10). The Final's fighters
 * walked in under "Bout 5, Turn 7/40, 0 of 5 standing" and the last bout's
 * control status. And it opens with control on offer (finding 4): turn 1
 * follows the walk-in at once, so the button has to be there during it.
 */

const SIDE = { standing: 5, total: 5, hp: 90, maxHp: 90 };
const LAST: ColosseumWatch = { title: 'Bout 5', turn: 7, turnLimit: 40, backed: 'red', red: SIDE, blue: { ...SIDE, standing: 0, hp: 0 }, speed: 1, exhibition: false };
const PILOTED: ColosseumControl = { open: true, pilot: { id: 'r0', species: 'Machop', label: 'Machop', hp: 5, maxHp: 30 }, pending: null };

/** The HUD as a finished bout leaves it, with the next one about to be staged. */
function mount() {
    const pad = new Subject<{ type: string; action: string }>();
    TestBed.configureTestingModule({
        // ngx-translate for the move preview card the HUD always mounts.
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: () => undefined, unregisterAction: () => undefined, buttonEvents: () => pad.asObservable() },
            },
            {
                provide: ColosseumRunService,
                useValue: { receipt: signal(null), money: signal(500), nextMatchup: () => null, phase: () => null, book: () => 'open', refusal: () => null },
            },
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    let toggles = 0;
    store.bind({ hopToggle: () => toggles++ } as Partial<ColosseumHudActions> as ColosseumHudActions);
    store.setStage('watching');
    store.setWatch(LAST);
    store.setControl(PILOTED);
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const at = (id: string) => root.querySelector<HTMLElement>(`[data-testid=${id}]`);
    return {
        fixture,
        store,
        pad,
        toggles: () => toggles,
        scoreboard: () => at('colosseum-scoreboard'),
        status: () => at('colosseum-control-status'),
        button: () => at('colosseum-control-toggle') as HTMLButtonElement | null,
    };
}

describe('ColosseumHudComponent: a new bout opens clean', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('startBout() leaves no old scoreboard or control status', () => {
        const { fixture, store, scoreboard, status } = mount();
        expect(scoreboard()).not.toBeNull();
        expect(status()?.textContent).toBe('Controlling Machop');

        store.startBout();
        fixture.detectChanges();
        expect(store.watch()).toBeNull();
        expect(store.control()).toBeNull();
        expect(scoreboard()).toBeNull();
        expect(status()).toBeNull();
    });

    it('offers control while the fighters walk in, before there is a scoreboard: by click or tap, H, and the pad’s RB', () => {
        const { fixture, store, toggles, button, scoreboard, status, pad } = mount();
        store.startBout();
        store.setControl({ open: true, pilot: null, pending: null });
        fixture.detectChanges();
        expect(scoreboard()).toBeNull();
        expect(button()?.textContent?.trim()).toBe('Take control (H)');
        expect(button()?.disabled).toBe(false);
        // The button says it all: no status beside it, no bell, no count.
        expect(status()).toBeNull();

        // A tap on a touch screen is this same click.
        button()!.click();
        expect(toggles()).toBe(1);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true }));
        expect(toggles()).toBe(2);
        pad.next({ type: 'down', action: INPUT_ACTIONS.COLOSSEUM_CONTROL });
        expect(toggles()).toBe(3);

        store.setControl({ open: true, pilot: null, pending: 'take' });
        fixture.detectChanges();
        expect(status()?.textContent).toBe('Taking control next turn');
    });

    it('offers no button when control cannot be taken, and claims nothing about it', () => {
        const { fixture, store, button, status } = mount();
        store.setControl({ open: false, pilot: null, pending: null });
        fixture.detectChanges();
        expect(button()).toBeNull();
        expect(status()).toBeNull();
    });
});
