import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { DungeonMissionTrackerComponent, OBJECTIVE_MARK } from './dungeon-mission-tracker.component';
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
            { provide: TranslationService, useValue: { instant: (key: string) => logText(key) } },
        ],
    });
    const fixture = TestBed.createComponent(DungeonMissionTrackerComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const lines = () =>
        [...host.querySelectorAll('li')].map(li => accessibleText(li).replace(/\s+/g, ' ').trim());
    return { host, lines };
}

describe('the dungeon job tracker', () => {
    it('announces a completed job as completed, and an open one without the word', () => {
        const view = render([
            { label: 'Rescue Caterpie', done: true },
            { label: 'Find an Oran Berry', done: false },
        ]);
        expect(view.lines()).toEqual(['Completed: Rescue Caterpie', 'Find an Oran Berry']);
    });

    it('is a named list, in the player’s language', () => {
        const view = render([{ label: 'Rescue Caterpie', done: false }]);
        const aside = view.host.querySelector('aside')!;
        expect(aside.getAttribute('aria-label')).toBe('Accepted jobs in this dungeon');
        expect(aside.querySelector('.title')?.textContent?.trim()).toBe('Jobs');
        expect(aside.querySelectorAll('ul > li')).toHaveLength(1);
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
        expect(panel).toMatch(/border:\s*2px solid var\(--dhud-frame\)/);
        expect(panel).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-text\)/);
        const title = ruleFor(/\.title\[[^\]]+\]/);
        expect(title).toMatch(/background:\s*var\(--dhud-header-bg\)/);
        expect(title).toMatch(/(?:^|[;\s])color:\s*var\(--dhud-header-text\)/);
        expect(title).toMatch(/border-radius:\s*4px 4px 0 0/);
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
