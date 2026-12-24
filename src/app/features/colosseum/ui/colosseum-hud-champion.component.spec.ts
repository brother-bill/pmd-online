import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { makeElementsVisible } from '../../../../testing/fakes/offset-parent';
import { enTranslation } from '../../../../testing/fakes/translation';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { SpeciesArtCache } from '../../../shared/components/species-art-note/species-art-cache';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import type { ArmyMember } from '../lib/colosseum-army';
import { settleArmyRun, startArmyRun, type BoutOutcome } from '../lib/colosseum-army-run';
import { FINAL_BOUT } from '../lib/colosseum-opponents';
import { ColosseumHudStore, type ColosseumHudActions } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * The Champion screen in the HUD (doc 64 polish, finding 3): a won Final
 * shows it in place of the result box, in design space and in the band under
 * an upright phone, with Continue focused and pressed by every input. A lost
 * or drawn Final keeps the result box.
 */

const ARMY: ArmyMember[] = [
    { species: 'Machop', from: 'starter' },
    { species: 'Gyarados', from: 'defeated', shiny: true },
    { species: 'Pikachu', from: 'recruit' },
    { species: 'Geodude', from: 'recruit' },
    { species: 'Abra', from: 'recruit' },
    { species: 'Vulpix', from: 'recruit' },
];

function mount({ outcome = 'win', bet = false, upright = false, army = ARMY }: { outcome?: BoutOutcome; bet?: boolean; upright?: boolean; army?: ArmyMember[] } = {}) {
    const run = settleArmyRun({ ...startArmyRun(ARMY[0]!), army, bout: FINAL_BOUT, purse: 1900 }, outcome, bet);
    const pad = new Subject<{ type: 'down' | 'up'; action: string }>();
    const isPortraitTouch = signal(upright);
    TestBed.configureTestingModule({
        // ngx-translate for the move preview card the HUD always mounts.
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null, preloadTraits: async () => undefined, buildImageUrl: () => '' } },
            { provide: TouchDeviceService, useValue: { isPortraitTouch, isPhoneSideways: signal(false), isTouchDevice: signal(upright) } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: () => undefined, unregisterAction: () => undefined, buttonEvents: () => pad.asObservable() },
            },
            {
                provide: ColosseumRunService,
                useValue: {
                    receipt: signal({ run, paid: true }), money: signal(500), nextMatchup: () => null, phase: () => 'over', book: () => 'open', refusal: () => null,
                    pouch: () => [],
                },
            },
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    const continued = vi.fn(() => {
        store.setSettled(null);
        store.setStage('loading');
    });
    store.bind({ continueAfterSettle: continued } as Partial<ColosseumHudActions> as ColosseumHudActions);
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    const hud = fixture.nativeElement as HTMLElement;
    document.body.appendChild(hud);
    fixture.detectChanges();
    store.setSettled({
        bout: FINAL_BOUT, matchupId: 'spec', winner: outcome === 'win' ? 'red' : outcome === 'lose' ? 'blue' : null, outcome, prize: 0,
        ...(bet ? { bet: true as const } : {}),
    });
    store.setStage('settled');
    const render = () => {
        fixture.detectChanges();
        TestBed.tick();
    };
    render();
    const at = (id: string) => document.querySelector<HTMLElement>(`[data-testid=${id}]`);
    /** The payout as it reads: "words amount" a line. */
    const lines = () => [...document.querySelectorAll('[data-testid=colosseum-champion] .line')]
        .map(l => `${l.querySelector('dt')!.textContent} ${l.querySelector('dd')!.textContent}`);
    return { store, hud, pad, continued, isPortraitTouch, render, at, lines };
}

describe('ColosseumHudComponent: the Champion screen', () => {
    let restoreLayout = () => {};
    beforeEach(() => {
        restoreLayout = makeElementsVisible();
        vi.useFakeTimers({ toFake: ['Date'] });
    });
    afterEach(() => {
        TestBed.resetTestingModule();
        restoreLayout();
        vi.useRealTimers();
        document.body.innerHTML = '';
    });

    it('takes the result box\'s place, with the six Pokémon and the payout line by line', () => {
        const { at, hud, lines } = mount();
        expect(at('colosseum-champion')).not.toBeNull();
        expect(at('colosseum-result')).toBeNull();
        expect(hud.querySelector('#colosseum-column')).toBeNull();
        const team = [...document.querySelectorAll('[data-testid=colosseum-champion-member]')];
        expect(team.map(m => m.querySelector('.name')!.textContent)).toEqual(ARMY.map(m => m.species));
        expect(team.map(m => m.querySelector('.shiny') !== null)).toEqual(ARMY.map(m => !!m.shiny));
        expect(lines()).toEqual(['Your purse 1,900 P', "The Final's prize +1,500 P", 'Paid out 3,400 P']);
    });

    it('adds the bet\'s line when it was taken', () => {
        const { lines } = mount({ bet: true });
        expect(lines()).toEqual(['Your purse 1,900 P', 'Double or nothing +1,900 P', "The Final's prize +1,500 P", 'Paid out 5,300 P']);
    });

    it('tells a screen reader who won and what it paid', () => {
        const { hud } = mount({ bet: true });
        expect(hud.querySelector('[aria-live=polite]')!.textContent).toBe('Champion! 5,300 P paid out.');
    });

    for (const [outcome, bet, words] of [
        ['lose', false, 'The Final was lost: 1,900 P paid out.'],
        ['lose', true, 'The Final was lost, and the bet took the purse.'],
        ['draw', false, 'The Final was a draw: 1,900 P paid out.'],
        ['draw', true, 'The Final was a draw: 1,900 P paid out.'],
    ] as const) {
        it(`a Final that ends in a ${outcome}${bet ? ', with the bet on,' : ''} keeps the result box`, () => {
            const { at } = mount({ outcome, bet });
            expect(at('colosseum-champion')).toBeNull();
            expect(at('colosseum-result')).not.toBeNull();
            expect(at('colosseum-result-purse')!.textContent).toBe(words);
            expect(document.activeElement).toBe(at('colosseum-continue'));
        });
    }

    for (const upright of [false, true]) {
        describe(upright ? 'in the band of an upright phone' : 'over the arena', () => {
            it('is where it should be, and Continue has the focus', () => {
                const { at, hud } = mount({ upright });
                expect(hud.contains(at('colosseum-champion'))).toBe(!upright);
                expect(at('colosseum-champion')!.classList.contains('sheet')).toBe(upright);
                expect(document.activeElement).toBe(at('colosseum-continue'));
            });

            it('Continue goes on by click', () => {
                const { at, continued, render } = mount({ upright });
                at('colosseum-continue')!.click();
                render();
                expect(continued).toHaveBeenCalledTimes(1);
                expect(at('colosseum-champion')).toBeNull();
            });

            it('the pad\'s A presses it, once the press that ended the bout is let go', () => {
                const { pad, continued } = mount({ upright });
                pad.next({ type: 'down', action: 'pmdDialogConfirm' });
                expect(continued).not.toHaveBeenCalled();
                pad.next({ type: 'up', action: 'pmdDialogConfirm' });
                vi.setSystemTime(Date.now() + BALANCE.confirmGraceMs + 1);
                pad.next({ type: 'down', action: 'pmdDialogConfirm' });
                expect(continued).toHaveBeenCalledTimes(1);
            });

            it('the Kit opened over it hands the focus back to Continue', () => {
                const { store, at, render } = mount({ upright });
                document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', bubbles: true, cancelable: true }));
                render();
                expect(store.panel()).toBe('kit');
                expect(document.activeElement).toBe(at('colosseum-kit-close'));
                // One at a time: the Kit is in the same place on an upright phone.
                expect(at('colosseum-champion')!.classList.contains('away')).toBe(true);
                document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', bubbles: true, cancelable: true }));
                render();
                expect(store.panel()).toBeNull();
                expect(at('colosseum-champion')!.classList.contains('away')).toBe(false);
                expect(document.activeElement).toBe(at('colosseum-continue'));
            });
        });
    }

    it('turning the phone moves it, and Continue keeps the focus', () => {
        const { at, hud, isPortraitTouch, render } = mount({ upright: true });
        isPortraitTouch.set(false);
        render();
        expect(hud.contains(at('colosseum-champion'))).toBe(true);
        expect(document.activeElement).toBe(at('colosseum-continue'));
    });

    it('turning the phone under an open Kit leaves the focus in the Kit', () => {
        const { store, at, isPortraitTouch, render } = mount({ upright: true });
        store.togglePanel('kit');
        render();
        isPortraitTouch.set(false);
        render();
        expect(document.activeElement).toBe(at('colosseum-kit-close'));
    });

    it('asks for each face in its own coat, and the player\'s own Pokémon in the look its copy kept', () => {
        const own: ArmyMember = { species: 'Unown', from: 'own', shiny: true, own: { id: 'r1', moves: ['Hidden Power'], look: 2, arrivedAs: { id: 'unownb', name: 'Unown-B' } } };
        const load = vi.spyOn(SpeciesArtCache.prototype, 'load').mockResolvedValue();
        mount({ army: [ARMY[0]!, ARMY[1]!, own] });
        expect(load.mock.calls[0]![0]).toMatchObject([
            { species: 'Machop', shiny: false, arrivedAs: null },
            { species: 'Gyarados', shiny: true, arrivedAs: null },
            { species: 'Unown', shiny: true, arrivedAs: own.own!.arrivedAs },
        ]);
        load.mockRestore();
    });
});
