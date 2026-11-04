import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { DungeonMissionTrackerComponent, OBJECTIVE_MARK, requestCounts } from './dungeon-mission-tracker.component';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';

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
            { provide: DungeonTurnStore, useValue: { missionObjectives: signal(objectives) } },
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

/** The body of the first emitted rule whose selector matches `selector`. */
function ruleFor(selector: RegExp): string {
    const css = Array.from(document.querySelectorAll('style'), style => style.textContent ?? '')
        .filter(text => text.includes('.tracker'))
        .join('\n');
    const body = new RegExp(`(?:^|[}\\s])${selector.source}\\s*\\{([^}]*)\\}`).exec(css)?.[1];
    expect(body, `${selector} was emitted`).toBeDefined();
    return body!;
}
