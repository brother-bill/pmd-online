import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import {
    DungeonFloorPillComponent,
    floorPillShownTotal,
    floorPillTotal,
    type FloorPillRun,
} from './dungeon-floor-pill.component';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';

/** The floor and turn pill, top-centre (doc 69 §3 [B], ticket H1). */

function run(over: Partial<Record<keyof FloorPillRun, boolean | number>> = {}): FloorPillRun {
    return {
        isActive: () => (over.isActive ?? true) as boolean,
        isPit: () => (over.isPit ?? false) as boolean,
        isRaid: () => (over.isRaid ?? false) as boolean,
        isDojo: () => (over.isDojo ?? false) as boolean,
        isTutorial: () => (over.isTutorial ?? false) as boolean,
        totalFloors: () => (over.totalFloors ?? 3) as number,
        dungeon: () => ({ id: 'tiny-woods' }),
    };
}

const cleared = { isCleared: () => true };
const uncleared = { isCleared: () => false };

function render(floor: number, turn: number, runOver: Parameters<typeof run>[0] = {}, reads = cleared) {
    TestBed.resetTestingModule();
    const floorNumber = signal(floor);
    const turnNumber = signal(turn);
    TestBed.configureTestingModule({
        imports: [DungeonFloorPillComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { floorNumber, turnNumber } },
            { provide: DungeonRunService, useValue: run(runOver) },
            { provide: ProgressService, useValue: reads },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string | number>) => logText(key, params),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(DungeonFloorPillComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const text = () => host.querySelector('.pill')!.textContent!.replace(/\s+/g, ' ').trim();
    return { fixture, host, text, floorNumber, turnNumber };
}

describe('the floor pill’s total', () => {
    it('counts the boss floor after the regular ones', () => {
        expect(floorPillTotal(run({ totalFloors: 3 }))).toBe(4);
    });

    it('the tutorial’s floors are the whole of it', () => {
        expect(floorPillTotal(run({ isTutorial: true, totalFloors: 2 }))).toBe(2);
    });

    it('has no total in the Pit, a raid, a dojo bout or outside a run', () => {
        for (const over of [{ isPit: true }, { isRaid: true }, { isDojo: true }, { isActive: false }]) {
            expect(floorPillTotal(run(over))).toBeNull();
        }
    });
});

describe('the floor pill hides the depth until the dungeon is cleared (owner 2026-11-03)', () => {
    it('states no total before the first clear, the total after it', () => {
        expect(floorPillShownTotal(run({ totalFloors: 3 }), uncleared)).toBeNull();
        expect(floorPillShownTotal(run({ totalFloors: 3 }), cleared)).toBe(4);
    });

    it('asks about THIS run’s dungeon', () => {
        const asked: string[] = [];
        floorPillShownTotal(run(), { isCleared: id => (asked.push(id), false) });
        expect(asked).toEqual(['tiny-woods']);
    });

    it('the tutorial hides nothing; a run with no depth stays without one', () => {
        expect(floorPillShownTotal(run({ isTutorial: true, totalFloors: 2 }), uncleared)).toBe(2);
        expect(floorPillShownTotal(run({ isPit: true }), cleared)).toBeNull();
    });

    it('reads "Floor 2 · Turn 44" in an uncleared dungeon', () => {
        expect(render(2, 44, {}, uncleared).text()).toBe('Floor 2 · Turn 44');
    });
});

describe('the floor pill', () => {
    it('reads "Floor 2/4 · Turn 44" in a run with a depth', () => {
        expect(render(2, 44).text()).toBe('Floor 2/4 · Turn 44');
    });

    it('reads "Floor 7 · Turn 12" where the run has no total', () => {
        expect(render(7, 12, { isPit: true }).text()).toBe('Floor 7 · Turn 12');
    });

    it('never shows a floor past its total', () => {
        expect(render(6, 1, { totalFloors: 3 }).text()).toBe('Floor 6/6 · Turn 1');
    });

    it('follows the store, and is plain text, not a live region (the turn changes every step)', () => {
        const view = render(1, 1);
        view.turnNumber.set(2);
        view.floorNumber.set(2);
        view.fixture.detectChanges();
        expect(view.text()).toBe('Floor 2/4 · Turn 2');
        expect(view.host.querySelector('[aria-live], [role="status"], [role="log"]')).toBeNull();
        expect(view.host.querySelector('.dot')?.getAttribute('aria-hidden')).toBe('true');
    });
});
