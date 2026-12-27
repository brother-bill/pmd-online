import { signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumHudActions, type ColosseumWatch } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { ColosseumHudComponent } from './colosseum-hud.component';

/**
 * Pausing a bout from the HUD (owner 2026-10-27): the top bar's Pause
 * button (pressed while paused), P on the keyboard, and Escape when it has
 * nothing to close; a PAUSED card with Resume while the bout waits. A bout
 * starting puts focus on the button when nothing else has it. The
 * scene is the actions' far end; here it just records what was asked.
 */

const SIDE = { standing: 3, total: 3, hp: 90, maxHp: 90 };
const WATCH: ColosseumWatch = { title: 'Bout 1', turn: 4, turnLimit: 40, backed: 'red', red: SIDE, blue: SIDE, speed: 1, exhibition: false };

function mount(): { fixture: ComponentFixture<ColosseumHudComponent>; store: ColosseumHudStore; asked: boolean[]; root: HTMLElement } {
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
    const asked: boolean[] = [];
    store.bind({
        setPaused: (paused: boolean) => {
            asked.push(paused);
            store.setPaused(paused);
        },
    } as Partial<ColosseumHudActions> as ColosseumHudActions);
    store.setStage('watching');
    store.setWatch(WATCH);
    const fixture = TestBed.createComponent(ColosseumHudComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    return { fixture, store, asked, root: fixture.nativeElement as HTMLElement };
}

const toggle = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid=colosseum-pause-toggle]');
const card = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid=colosseum-paused]');

function key(k: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    return event;
}

describe('ColosseumHudComponent: focus as a bout starts', () => {
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    /** Between bouts, with focus on nothing, then the bout starts. */
    function start(before: (m: ReturnType<typeof mount>) => void = () => undefined): ReturnType<typeof mount> {
        const m = mount();
        m.store.setStage('placing');
        m.fixture.detectChanges();
        (document.activeElement as HTMLElement | null)?.blur();
        expect(document.activeElement).toBe(document.body);
        before(m);
        m.store.setStage('watching');
        m.fixture.detectChanges();
        return m;
    }

    it('focus on nothing goes to Pause, at every bout', () => {
        const { fixture, store, root } = start();
        expect(toggle(root)).not.toBeNull();
        expect(document.activeElement).toBe(toggle(root));

        store.setStage('settled');
        fixture.detectChanges();
        expect(document.activeElement).toBe(document.body);
        store.setStage('watching');
        fixture.detectChanges();
        expect(document.activeElement).toBe(toggle(root));
    });

    it('a control that has focus keeps it', () => {
        const { root } = start(m => m.root.querySelector<HTMLElement>('[data-testid=colosseum-log-toggle]')!.focus());
        expect(document.activeElement).toBe(root.querySelector('[data-testid=colosseum-log-toggle]'));
    });

    it('focus lost later in the bout is not pulled back to Pause', () => {
        const { fixture, store, root } = start();
        toggle(root)!.blur();
        store.setWatch({ ...WATCH, turn: 5 });
        fixture.detectChanges();
        expect(document.activeElement).toBe(document.body);
    });

    it('the Enter that started the bout, still held, does not press Pause; the next one does', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const { root } = start();
        const press = (type: 'keydown' | 'keyup', repeat = false): boolean => {
            const event = new KeyboardEvent(type, { key: 'Enter', repeat, bubbles: true, cancelable: true });
            toggle(root)!.dispatchEvent(event);
            // `defaultPrevented` is the browser's click on Enter called off.
            return !event.defaultPrevented;
        };
        vi.setSystemTime(Date.now() + 5000);
        expect(press('keydown', true)).toBe(false);
        press('keyup');
        expect(press('keydown')).toBe(true);
    });
});

describe('ColosseumHudComponent — pausing a bout', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('the top bar\'s Pause button pauses, shows PAUSED with Resume focused, and reads pressed', () => {
        const { fixture, asked, root } = mount();
        expect(toggle(root)?.textContent?.trim()).toBe('Pause (P)');
        expect(toggle(root)?.getAttribute('aria-pressed')).toBe('false');
        expect(card(root)).toBeNull();

        toggle(root)!.click();
        fixture.detectChanges();
        expect(asked).toEqual([true]);
        expect(toggle(root)?.textContent?.trim()).toBe('Resume (P)');
        expect(toggle(root)?.getAttribute('aria-pressed')).toBe('true');
        expect(card(root)?.textContent).toContain('PAUSED');
        const resume = root.querySelector<HTMLElement>('[data-testid=colosseum-resume]')!;
        expect(document.activeElement).toBe(resume);

        resume.click();
        fixture.detectChanges();
        expect(asked).toEqual([true, false]);
        expect(card(root)).toBeNull();
        // Resume went with the card: focus is back on the Pause button, not lost.
        expect(document.activeElement).toBe(toggle(root));
    });

    it('P toggles; Escape pauses when it has nothing to close, and resumes after', () => {
        const { fixture, asked } = mount();
        key('p');
        fixture.detectChanges();
        key('p');
        fixture.detectChanges();
        expect(asked).toEqual([true, false]);

        expect(key('Escape').defaultPrevented).toBe(true);
        fixture.detectChanges();
        expect(asked).toEqual([true, false, true]);
        key('Escape');
        fixture.detectChanges();
        expect(asked).toEqual([true, false, true, false]);
    });

    it('while paused the log still opens, and Escape closes it before it resumes', () => {
        const { fixture, store, asked } = mount();
        key('p');
        fixture.detectChanges();
        key('l');
        fixture.detectChanges();
        expect(store.panel()).toBe('log');
        expect(store.paused()).toBe(true);
        key('Escape');
        fixture.detectChanges();
        expect(store.panel()).toBeNull();
        expect(store.paused()).toBe(true);
        key('Escape');
        fixture.detectChanges();
        expect(asked).toEqual([true, false]);
    });

    it('while paused the scoreboard\'s speed buttons still ask for a speed, and the bout stays held', () => {
        // colosseum-solo's e2e holds bout 1 on P before it looks at the
        // scoreboard, so the click on a speed is this spec's.
        const { fixture, store, root } = mount();
        const speeds: number[] = [];
        store.bind({
            setPaused: (paused: boolean) => store.setPaused(paused),
            setSpeed: (speed: 1 | 2 | 3) => {
                speeds.push(speed);
                store.setWatch({ ...WATCH, speed });
            },
        } as Partial<ColosseumHudActions> as ColosseumHudActions);
        key('p');
        fixture.detectChanges();
        const speed = (n: number) => root.querySelector<HTMLButtonElement>(`[data-testid=colosseum-speed-${n}]`)!;
        expect(speed(1).getAttribute('aria-pressed')).toBe('true');
        speed(3).click();
        fixture.detectChanges();
        expect(speeds).toEqual([3]);
        expect(speed(3).getAttribute('aria-pressed')).toBe('true');
        expect(speed(1).getAttribute('aria-pressed')).toBe('false');
        expect(store.paused()).toBe(true);
        expect(card(root)).not.toBeNull();
    });

    it('between bouts there is no Pause, and P asks nothing', () => {
        const { fixture, store, asked, root } = mount();
        // Placing the backed side (the bout has not begun).
        store.setStage('placing');
        fixture.detectChanges();
        expect(toggle(root)).toBeNull();
        key('p');
        expect(asked).toEqual([]);
    });
});
