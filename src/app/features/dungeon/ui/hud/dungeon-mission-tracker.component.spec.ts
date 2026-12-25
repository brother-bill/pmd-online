import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { DungeonMissionTrackerComponent, OBJECTIVE_MARK, requestCounts } from './dungeon-mission-tracker.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';

/**
 * The in-run job tracker says a job is DONE in words, not only with a tick
 * and a strike-through (WCAG 1.3.1 / 1.4.1). The tick is aria-hidden and a
 * line-through is invisible to a screen reader, so before this a finished
 * job read exactly like an open one.
 */

/** The text a screen reader reaches: everything except aria-hidden subtrees. */
function accessibleText(node: Node): string {
    if (node instanceof Element && node.getAttribute('aria-hidden') === 'true') return '';
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    return [...node.childNodes].map(accessibleText).join('');
}

function render(objectives: { label: string; done: boolean }[]) {
    TestBed.configureTestingModule({
        imports: [DungeonMissionTrackerComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { missionObjectives: signal(objectives), dungeonActive: signal(true) } },
            {
                provide: TranslationService,
                useValue: { instant: (key: string, params?: Record<string, string | number>) => logText(key, params) },
            },
        ],
    });
    const fixture = TestBed.createComponent(DungeonMissionTrackerComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const lines = () =>
        [...host.querySelectorAll('li')].map(li => accessibleText(li).replace(/\s+/g, ' ').trim());
    const fold = () => host.querySelector<HTMLButtonElement>('button.fold')!;
    const list = () => host.querySelector<HTMLElement>('#dhud-requests-list')!;
    return { fixture, host, lines, fold, list };
}

afterEach(() => {
    // test:dir shares one realm: a fold left in storage would leak.
    localStorage.removeItem('pmd:ui-settings');
});

describe('the dungeon job tracker', () => {
    it('announces a completed job as completed, and an open one without the word', () => {
        const view = render([
            { label: 'Rescue Caterpie', done: true },
            { label: 'Find an Oran Berry', done: false },
        ]);
        expect(view.lines()).toEqual(['Completed: Rescue Caterpie', 'Find an Oran Berry']);
    });

    it('is a named panel headed with done out of taken, in the player’s language (doc 69 §3 [D])', () => {
        const view = render([
            { label: 'Rescue Caterpie', done: true },
            { label: 'Find an Oran Berry', done: false },
        ]);
        const aside = view.host.querySelector('aside')!;
        expect(aside.getAttribute('aria-label')).toBe('Requests');
        expect(aside.querySelector('.title .count')?.textContent?.trim()).toBe('Requests 1/2');
        // The slash is for the eye; the reader hears it in words.
        expect(aside.querySelector('.title .count')?.getAttribute('aria-hidden')).toBe('true');
        expect(aside.querySelector('.title .sr-only')?.textContent?.trim()).toBe('Requests: 1 of 2 done');
        expect(aside.querySelectorAll('ul > li')).toHaveLength(2);
    });

    it('counts objectives taken into this run, never the board’s cap of 8', () => {
        expect(requestCounts([])).toEqual({ done: 0, taken: 0 });
        expect(requestCounts([{ done: true }, { done: false }, { done: true }])).toEqual({ done: 2, taken: 3 });
    });

    it('stays up with none taken, and says where to get some', () => {
        const view = render([]);
        expect(view.host.querySelector('aside')).not.toBeNull();
        expect(view.host.querySelector('.title .count')?.textContent?.trim()).toBe('Requests 0/0');
        expect(view.host.querySelector('ul')).toBeNull();
        expect(view.host.querySelector('.none')?.textContent?.trim()).toBe(
            "No requests taken. The square's board has some.",
        );
    });

    it('folds to its header from the chevron, which says its state and what it controls', () => {
        const view = render([{ label: 'Rescue Caterpie', done: false }]);
        const fold = view.fold();
        expect(fold.getAttribute('type')).toBe('button');
        expect(fold.getAttribute('aria-label')).toBe('Requests');
        expect(fold.getAttribute('aria-controls')).toBe('dhud-requests-list');
        expect(fold.getAttribute('aria-expanded')).toBe('true');
        expect(view.list().hidden).toBe(false);

        fold.click();
        view.fixture.detectChanges();
        expect(fold.getAttribute('aria-expanded')).toBe('false');
        expect(view.list().hidden).toBe(true);
        expect(view.host.querySelector('aside')!.classList).toContain('collapsed');
        // The header (and its count) stays up while folded.
        expect(view.host.querySelector('.title .count')?.textContent?.trim()).toBe('Requests 0/1');

        view.fixture.componentInstance.toggle();
        view.fixture.detectChanges();
        expect(fold.getAttribute('aria-expanded')).toBe('true');
        expect(view.list().hidden).toBe(false);
    });

    it('remembers the fold for the device (DungeonHudPrefs.requests)', () => {
        render([]).fold().click();
        TestBed.resetTestingModule();
        const again = render([]);
        expect(again.fold().getAttribute('aria-expanded')).toBe('false');
    });

    it('shows the fold key on the chevron, from the player’s bindings', () => {
        const view = render([]);
        expect(view.fold().querySelector('.key')?.textContent?.trim()).toBe('J');
        expect(view.fold().querySelector('.key')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('marks a done row and an open one with different glyphs, not only colours', () => {
        const view = render([
            { label: 'Rescue Caterpie', done: true },
            { label: 'Find an Oran Berry', done: false },
        ]);
        const marks = [...view.host.querySelectorAll('li .mark')];
        expect(marks.map(mark => mark.textContent?.trim())).toEqual([OBJECTIVE_MARK.done, OBJECTIVE_MARK.open]);
        expect(OBJECTIVE_MARK.done).not.toBe(OBJECTIVE_MARK.open);
        // Decoration for the eye: the word is what a screen reader hears.
        expect(marks.every(mark => mark.getAttribute('aria-hidden') === 'true')).toBe(true);
        // The strike-through is a third cue, on the done row's label only.
        expect(ruleFor(/\.objective\.done\[[^\]]+\]\s+\.label\[[^\]]+\]/)).toMatch(
            /text-decoration:\s*line-through/,
        );
    });

    it('is a panel of the HUD family with its title on a header strip, never a literal colour', () => {
        render([{ label: 'Rescue Caterpie', done: true }]);
        const panel = ruleFor(/\.tracker\[[^\]]+\]/);
        expect(panel).toMatch(/background:\s*var\(--dhud-panel-bg\)/);
        expect(panel).toMatch(/border:\s*1px solid var\(--dhud-frame-soft\)/);
        expect(panel).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-text\)/);
        const title = ruleFor(/\.title\[[^\]]+\]/);
        expect(title).toMatch(/background:\s*var\(--dhud-header-bg\)/);
        expect(title).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-header-text\)/);
        expect(title).toMatch(/border-radius:\s*11px 11px 0 0/);
        expect(ruleFor(/\.objective\.done\[[^\]]+\]/)).toMatch(/(?:^|[;\s])color:\s*var\(--pmd-ok\)/);
        // A done row is at full strength: the pair measured is the pair drawn.
        expect(ruleFor(/\.objective\.done\[[^\]]+\]/)).not.toMatch(/opacity/);
        for (const rule of [panel, title]) {
            for (const [, property, value] of rule.matchAll(/(?:^|[;\s])(background|color|border):\s*([^;]+)/g)) {
                expect(value, property).toMatch(/var\(--dhud-[a-z-]+\)/);
            }
        }
    });
});

/**
 * Doc 86 §6 row 4: a list longer than its card scrolls inside it, and the
 * player sees that there is more (§2.5) and can reach it by key, pad and
 * pointer (§2.6). jsdom has no layout, so the list's box and each row's
 * place are given here: a 70px box over four 30px rows 10px apart.
 */
describe('the requests card, when it holds more than fits (doc 86 §2.5, §2.6)', () => {
    const FOUR = ['Rescue Caterpie', 'Find an Oran Berry', 'Escort Pidgey', 'Deliver a Gravelerock'].map(label => ({
        label,
        done: false,
    }));

    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    function overflowing() {
        const view = render(FOUR);
        document.body.append(view.host);
        const list = view.list();
        Object.defineProperty(list, 'clientHeight', { configurable: true, value: 70 });
        Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 150 });
        list.getBoundingClientRect = () => ({ top: 0, bottom: 70 }) as DOMRect;
        view.host.querySelectorAll('li').forEach((li, i) => {
            li.getBoundingClientRect = () =>
                ({ top: i * 40 - list.scrollTop, bottom: i * 40 + 30 - list.scrollTop }) as DOMRect;
        });
        const settle = () => {
            list.dispatchEvent(new Event('scroll'));
            view.fixture.detectChanges();
        };
        settle();
        const up = () => view.host.querySelector<HTMLButtonElement>('button.scroll.up');
        const down = () => view.host.querySelector<HTMLButtonElement>('button.scroll.down');
        const key = (k: string) => {
            const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
            view.fold().dispatchEvent(event);
            settle();
            return event.defaultPrevented;
        };
        return { ...view, list, settle, up, down, key };
    }

    it('draws ▲ and ▼ while there is more, each disabled (not hidden) at its end', () => {
        const view = overflowing();
        expect(view.up()).not.toBeNull();
        expect(view.up()!.disabled, 'at the top: nothing above').toBe(true);
        expect(view.down()!.disabled).toBe(false);
        for (const arrow of [view.up()!, view.down()!]) {
            expect(arrow.getAttribute('aria-label')).toMatch(/^Scroll the requests (up|down)$/);
            expect(arrow.getAttribute('aria-controls')).toBe('dhud-requests-list');
            // Pointer controls: the group's one stop stays the fold button.
            expect(arrow.tabIndex).toBe(-1);
            expect(arrow.classList).toContain('lib-game-btn');
        }
        // The fold button says the keys that scroll.
        const hint = view.host.querySelector(`#${view.fold().getAttribute('aria-describedby')}`);
        expect(hint?.textContent?.trim()).toBe('More requests than fit: the arrow keys or the d-pad scroll the list.');

        view.list.scrollTop = 80;
        view.settle();
        expect(view.up()!.disabled).toBe(false);
        expect(view.down()!.disabled, 'at the bottom: nothing below').toBe(true);
    });

    it('from the fold button, Down and Up scroll a row, End and Home to the ends, and an end leaves the key', () => {
        const view = overflowing();
        expect(view.key('ArrowUp'), 'at the top: unanswered').toBe(false);
        expect(view.key('ArrowDown')).toBe(true);
        // The third row (80-110) cut off at 70: its bottom meets the box's.
        expect(view.list.scrollTop).toBe(40);
        expect(view.key('End')).toBe(true);
        expect(view.list.scrollTop).toBe(80);
        expect(view.key('ArrowDown'), 'at the bottom: unanswered').toBe(false);
        expect(view.key('ArrowUp')).toBe(true);
        expect(view.list.scrollTop).toBe(40);
        expect(view.key('Home')).toBe(true);
        expect(view.list.scrollTop).toBe(0);
    });

    it('PageDown and PageUp (and the pad’s LT / RT, the same page owner) scroll a card’s height while focus is in it', () => {
        const view = overflowing();
        view.fold().focus();
        expect(view.key('PageDown')).toBe(true);
        expect(view.list.scrollTop).toBe(70);
        expect(view.key('PageUp')).toBe(true);
        expect(view.list.scrollTop).toBe(0);
    });

    it('a click on ▼ or ▲ scrolls a row and never takes focus', () => {
        const view = overflowing();
        const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        view.down()!.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
        view.down()!.click();
        view.settle();
        expect(view.list.scrollTop).toBe(40);
        view.up()!.click();
        view.settle();
        expect(view.list.scrollTop).toBe(0);
    });

    it('draws no arrows and takes no keys when everything fits', () => {
        const view = render(FOUR.slice(0, 1));
        expect(view.host.querySelector('button.scroll')).toBeNull();
        expect(view.fold().getAttribute('aria-describedby') ?? '').not.toContain('scroll-hint');
        const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
        view.fold().dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
    });

    it('folded, it draws no arrows and takes no keys', () => {
        const full = overflowing();
        full.fold().click();
        full.settle();
        expect(full.host.querySelector('button.scroll')).toBeNull();
        expect(full.key('ArrowDown')).toBe(false);
    });
});

/** The body of the first emitted rule whose selector matches `selector`. */
function ruleFor(selector: RegExp): string {
    const css = Array.from(document.querySelectorAll('style'), style => style.textContent ?? '')
        .filter(text => text.includes('.tracker'))
        .join('\n');
    const body = new RegExp(`(?:^|[}\\s])${selector.source}\\s*\\{([^}]*)\\}`).exec(css)?.[1];
    expect(body, `${selector} was emitted`).toBeDefined();
    return body!;
}
