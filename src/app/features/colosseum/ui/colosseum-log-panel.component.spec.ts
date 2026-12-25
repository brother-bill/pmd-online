import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ColosseumHudStore, type ColosseumWatch } from '../services/colosseum-hud.store';
import { BALANCE } from '../../../shared/config/balance.config';
import { ColosseumLogPanelComponent } from './colosseum-log-panel.component';
import { LogWriter, logRoster } from './colosseum-log.model';

/**
 * The battle log as lines arrive (owner 2026-10-27, "should be animating
 * in"): a line that lands while the panel is open slides in and the newest
 * is marked; scrolled up, the list stays put and offers a jump to the new
 * lines; a screen reader hears them, throttled.
 */

const roster = logRoster(
    [
        { id: 'r0', speciesName: 'Machop' },
        { id: 'b0', speciesName: 'Onix' },
    ],
    new Map([
        ['r0', 'red' as const],
        ['b0', 'blue' as const],
    ]),
);

const SIDE = { standing: 1, total: 1, hp: 20, maxHp: 20 };
const WATCH: ColosseumWatch = { title: 'Bout 1', turn: 1, turnLimit: 40, backed: 'red', red: SIDE, blue: SIDE, speed: 1, exhibition: false };

function mount(watch = WATCH) {
    const announce = vi.fn(() => Promise.resolve());
    TestBed.configureTestingModule({
        imports: [ColosseumLogPanelComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: LiveAnnouncer, useValue: { announce } },
        ],
    });
    const store = TestBed.inject(ColosseumHudStore);
    const writer = new LogWriter(roster);
    store.startBout();
    store.setWatch(watch);
    store.appendLog([writer.line(1, 'turn', { n: 1 }), writer.line(1, 'hit', { who: 'Machop', move: 'Karate Chop', target: 'Onix', dmg: 9 }, 'red')]);
    const fixture: ComponentFixture<ColosseumLogPanelComponent> = TestBed.createComponent(ColosseumLogPanelComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const hit = (dmg: number) => writer.line(2, 'hit', { who: 'Onix', move: 'Rock Throw', target: 'Machop', dmg }, 'blue', ['crit']);
    return { fixture, store, writer, root, announce, hit };
}

const rows = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('li.line')];

/** Make the log's scroll box report `scrollTop` against a tall list, and scroll it. */
function scrollBody(root: HTMLElement, top: number): HTMLElement {
    const body = root.querySelector<HTMLElement>('[data-testid=colosseum-log]')!;
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 400 });
    body.scrollTop = top;
    body.dispatchEvent(new Event('scroll'));
    return body;
}

describe('ColosseumLogPanelComponent — lines as they land', () => {
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    /** Each line's chip and words, once both sides have moved and each has won. */
    const named = ({ fixture, store, writer, root, hit }: ReturnType<typeof mount>) => {
        store.appendLog([hit(3), writer.line(3, 'endWin', {}, 'red'), writer.line(3, 'endWin', {}, 'blue')]);
        // The scoreboard goes when the bout does; the log keeps its names.
        store.setWatch(null);
        fixture.detectChanges();
        const read = (row: HTMLElement, part: string) => row.querySelector(part)?.textContent?.trim();
        return rows(root).filter(r => r.querySelector('.chip')).map(r => [read(r, '.chip'), read(r, '.text')]);
    };

    it('calls the sides Your army and Opponent, and says who won in a whole sentence', () => {
        expect(named(mount())).toEqual([
            ['Your army', 'Machop used Karate Chop on Onix: 9 damage.'],
            ['Opponent', 'Onix used Rock Throw on Machop: 3 damage.'],
            ['Your army', 'Your army wins the bout.'],
            ['Opponent', 'The opponent wins the bout.'],
        ]);
    });

    it('calls them Red and Blue in an exhibition', () => {
        expect(named(mount({ ...WATCH, backed: null, exhibition: true }))).toEqual([
            ['Red', 'Machop used Karate Chop on Onix: 9 damage.'],
            ['Blue', 'Onix used Rock Throw on Machop: 3 damage.'],
            ['Red', 'Red wins the bout.'],
            ['Blue', 'Blue wins the bout.'],
        ]);
    });

    it('names a seed or an orb in the reader\'s language', () => {
        const { fixture, store, writer, root } = mount();
        store.appendLog([
            writer.line(2, 'item', { item: 'blast_seed' }, 'red'),
            writer.line(2, 'itemHit', { who: 'Onix', dmg: 9 }, 'blue'),
        ]);
        fixture.detectChanges();
        expect(rows(root).slice(-2).map(r => r.textContent)).toEqual([
            expect.stringContaining('Your army used the Blast Seed.'),
            expect.stringContaining('Onix took 9 damage.'),
        ]);
    });

    it('slides in only lines that arrive while it is open, and marks the newest', () => {
        const { fixture, store, root, hit } = mount();
        expect(rows(root).map(r => r.classList.contains('enter'))).toEqual([false, false]);
        expect(rows(root).at(-1)!.classList.contains('newest')).toBe(true);
        store.appendLog([hit(7)]);
        fixture.detectChanges();
        expect(rows(root).map(r => r.classList.contains('enter'))).toEqual([false, false, true]);
        expect(rows(root).map(r => r.classList.contains('newest'))).toEqual([false, false, true]);
    });

    it('scrolled up, it counts the lines below and jumps to them on request', () => {
        const { fixture, store, root, hit } = mount();
        const body = scrollBody(root, 200);
        store.appendLog([hit(4), hit(5)]);
        fixture.detectChanges();
        expect(body.scrollTop).toBe(200);
        const jump = root.querySelector<HTMLButtonElement>('[data-testid=colosseum-log-jump]')!;
        expect(jump.textContent?.trim()).toBe('2 new below: jump to the newest');
        jump.click();
        fixture.detectChanges();
        expect(body.scrollTop).toBe(2000);
        expect(root.querySelector('[data-testid=colosseum-log-jump]')).toBeNull();
        // Following again: the next line keeps the list at the bottom.
        store.appendLog([hit(6)]);
        fixture.detectChanges();
        expect(root.querySelector('[data-testid=colosseum-log-jump]')).toBeNull();
    });

    it('scrolling back down to the bottom clears the count', () => {
        const { fixture, store, root, hit } = mount();
        scrollBody(root, 0);
        store.appendLog([hit(4)]);
        fixture.detectChanges();
        expect(root.querySelector('[data-testid=colosseum-log-jump]')).not.toBeNull();
        scrollBody(root, 1600);
        fixture.detectChanges();
        expect(root.querySelector('[data-testid=colosseum-log-jump]')).toBeNull();
    });

    it('reads new lines out politely, a busy burst in one breath, never the scrollback', () => {
        vi.useFakeTimers();
        const { fixture, store, announce, hit } = mount();
        vi.advanceTimersByTime(BALANCE.colosseumPresenter.logAnnounceMs);
        expect(announce).not.toHaveBeenCalled();
        store.appendLog([hit(1), hit(2), hit(3), hit(4), hit(5)]);
        fixture.detectChanges();
        vi.advanceTimersByTime(0);
        expect(announce).toHaveBeenCalledOnce();
        expect(announce).toHaveBeenCalledWith(
            'Also 2 more in the log. Onix used Rock Throw on Machop: 3 damage. Critical! Onix used Rock Throw on Machop: 4 damage. Critical! Onix used Rock Throw on Machop: 5 damage. Critical!',
            'polite',
        );
        store.appendLog([hit(6)]);
        fixture.detectChanges();
        vi.advanceTimersByTime(BALANCE.colosseumPresenter.logAnnounceMs - 1);
        expect(announce).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(1);
        expect(announce).toHaveBeenCalledTimes(2);
    });
});
