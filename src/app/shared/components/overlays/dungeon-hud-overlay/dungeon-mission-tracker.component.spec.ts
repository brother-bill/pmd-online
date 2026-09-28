import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { DungeonMissionTrackerComponent } from './dungeon-mission-tracker.component';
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
});
