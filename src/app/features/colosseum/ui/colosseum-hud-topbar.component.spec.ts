import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumHudActions, type ColosseumWatch } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * The top bar on a phone (owner 2026-11-06: "bout x of x, the 3D view
 * toggle, hearts… overflows on smaller screens"). Every item sits in ONE
 * `lib-game-scroll-strip`, which scrolls sideways with paging arrows when
 * the items outgrow the bar and keeps each item its full size, so nothing is
 * cut off or squeezed. The strip's own behaviour (arrows only on overflow,
 * focus scrolls it) is ngx-ui's spec; this pins that the bar uses it, all
 * of it.
 */

const SIDE = { standing: 3, total: 3, hp: 90, maxHp: 90 };
const WATCH: ColosseumWatch = { title: 'Bout 1', turn: 4, turnLimit: 40, backed: 'red', red: SIDE, blue: SIDE, speed: 1, exhibition: false };

/** A bout playing: the bar's fullest stage (pause, control, items on top of the rest). */
function mount(): HTMLElement {
    TestBed.configureTestingModule({
        // ngx-translate for the move preview card the HUD always mounts.
        imports: [ColosseumHudComponent, TranslateModule.forRoot()],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: InputDeviceService, useValue: { device: signal('keyboard').asReadonly() } },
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
    store.bind({ setPaused: (paused: boolean) => store.setPaused(paused) } as Partial<ColosseumHudActions> as ColosseumHudActions);
    store.setStage('watching');
    store.setWatch(WATCH);
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

describe('ColosseumHudComponent — the top bar on a narrow screen', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('holds every item of the bar in one scroll strip', () => {
        const root = mount();
        const bar = root.querySelector<HTMLElement>('header.topbar')!;
        expect(bar.children.length).toBe(1);
        const strip = bar.firstElementChild!;
        expect(strip.tagName.toLowerCase()).toBe('lib-game-scroll-strip');
        const track = strip.querySelector('.lib-game-scroll-strip__track')!;
        // Every control and readout in the bar is a strip item; the only
        // buttons outside the track are the strip's own two arrows.
        const items = bar.querySelectorAll('button:not(.lib-game-scroll-strip__arrow), .venue, .chip, .control, .hearts, .money');
        expect(items.length).toBeGreaterThan(3);
        for (const item of items) expect(track.contains(item), item.textContent ?? '').toBe(true);
        expect(bar.querySelectorAll('.lib-game-scroll-strip__arrow').length).toBe(2);
    });

    it('pushes the right-hand items to the end with the strip’s grow item, not a squeezing spacer', () => {
        const root = mount();
        const track = root.querySelector('header.topbar .lib-game-scroll-strip__track')!;
        const grow = track.querySelector('.lib-game-scroll-strip__grow');
        expect(grow).not.toBeNull();
        expect(grow!.previousElementSibling?.classList).toContain('venue');
        expect(track.querySelector('.spacer')).toBeNull();
    });

    it('names its arrows in the player’s language', () => {
        const root = mount();
        const t = TestBed.inject(TranslationService);
        const prev = root.querySelector<HTMLButtonElement>('[data-lib-scroll-strip-prev]')!;
        const next = root.querySelector<HTMLButtonElement>('[data-lib-scroll-strip-next]')!;
        expect(prev.title).toBe(t.instant('scroll_strip.back'));
        expect(next.title).toBe(t.instant('scroll_strip.on'));
    });
});
