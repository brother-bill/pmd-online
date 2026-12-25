import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { TouchDeckYieldService } from '../../../core/services/touch-device/touch-deck-yield.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { ColosseumHudStore, type ColosseumHudActions, type ColosseumStage, type ColosseumWatch } from '../services/colosseum-hud.store';
import { ColosseumDailyBoardService } from '../services/colosseum-daily-board.service';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * The on-screen pad steps aside for the Colosseum on a phone held sideways
 * (doc 64 polish, finding 2): at 844x390 Y and B lay on Pay and Confirm, and
 * START and ! on the scoreboard, and the stick and L on the scoreboard's left
 * end and the "Take control" prompt. The HUD holds all three parts of the deck;
 * what a hold hides is `touch-deck-yield.service.spec.ts`, and what the held
 * stick leaves to the game `touch-controls.component.spec.ts`.
 */

const SIDE = { standing: 3, total: 3, hp: 90, maxHp: 90 };
const WATCH: ColosseumWatch = { title: 'Bout 1', turn: 4, turnLimit: 40, backed: 'red', red: SIDE, blue: SIDE, speed: 1, exhibition: false };

const ALL = [true, true, true];
const NONE = [false, false, false];

function mount(sideways = true) {
    const phoneSideways = signal(sideways);
    TestBed.configureTestingModule({
        // ngx-translate for the move preview card the HUD always mounts.
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
            { provide: TouchDeviceService, useValue: { isPhoneSideways: phoneSideways, isTouchDevice: signal(true), isPortraitTouch: signal(false) } },
            { provide: ColosseumDailyBoardService, useValue: { standing: () => null } },
            {
                provide: ColosseumRunService,
                useValue: {
                    receipt: signal(null), money: signal(500), nextMatchup: () => null, phase: () => null, book: () => 'open', refusal: () => null,
                    gateOpen: () => true, dailyStatus: () => 'open', dailyToday: () => null, dailyLatest: () => null, dailyBest: () => null,
                },
            },
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    const deck = TestBed.inject(TouchDeckYieldService);
    const fixture: ComponentFixture<ColosseumHudComponent> = TestBed.createComponent(ColosseumHudComponent);
    /** [R and the face buttons, START and !, the stick and L] are aside. */
    const aside = (): [boolean, boolean, boolean] => {
        fixture.detectChanges();
        return [deck.endYielded(), deck.startYielded(), deck.stickYielded()];
    };
    const enter = () => store.bind({} as ColosseumHudActions);
    return { fixture, store, deck, aside, enter, phoneSideways };
}

describe('ColosseumHudComponent: the on-screen pad steps aside on a sideways phone', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('holds every part through every step of a run, and lets go on leaving', () => {
        const { store, aside, enter } = mount();
        expect(aside()).toEqual(NONE);
        const leave = enter();
        // Building the arena: nothing is up yet.
        expect(aside()).toEqual(NONE);
        for (const stage of ['ready', 'placing', 'watching', 'settled'] satisfies ColosseumStage[]) {
            store.setStage(stage);
            expect(aside(), stage).toEqual(ALL);
        }
        store.setStage('watching');
        store.setWatch(WATCH);
        expect(aside(), 'the scoreboard').toEqual(ALL);
        leave();
        expect(aside(), 'left').toEqual(NONE);
    });

    it('while the arena loads, the Kit or the Log takes the holds and closing it gives them back', () => {
        const { store, aside, enter } = mount();
        enter();
        for (const panel of ['kit', 'log'] as const) {
            store.togglePanel(panel);
            expect(aside(), panel).toEqual(ALL);
            store.togglePanel(null);
            expect(aside(), `${panel} closed`).toEqual(NONE);
        }
    });

    it('lets go when the HUD itself goes, and leaves another holder\'s hold alone', () => {
        const { fixture, store, deck, aside, enter } = mount();
        deck.holdEnd('home-editor-2d', true);
        enter();
        store.setStage('ready');
        expect(aside()).toEqual(ALL);
        fixture.destroy();
        expect([deck.endYielded(), deck.startYielded(), deck.stickYielded()]).toEqual([true, false, false]);
        deck.holdEnd('home-editor-2d', false);
        expect(deck.endYielded()).toBe(false);
    });

    it('holds nothing on any other screen, and follows the phone as it turns', () => {
        const { store, aside, enter, phoneSideways } = mount(false);
        enter();
        store.setStage('ready');
        expect(aside()).toEqual(NONE);
        phoneSideways.set(true);
        expect(aside()).toEqual(ALL);
        phoneSideways.set(false);
        expect(aside()).toEqual(NONE);
    });
});
