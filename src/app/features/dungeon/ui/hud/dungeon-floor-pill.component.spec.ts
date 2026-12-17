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
    floorPillMeal,
    floorPillShownTotal,
    floorPillTotal,
    type FloorPillRun,
} from './dungeon-floor-pill.component';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../../services/dungeon-run.service';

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

function render(
    floor: number,
    turn: number,
    runOver: Parameters<typeof run>[0] = {},
    reads = cleared,
    extra: Partial<FloorPillRun> = {},
) {
    TestBed.resetTestingModule();
    const floorNumber = signal(floor);
    const turnNumber = signal(turn);
    TestBed.configureTestingModule({
        imports: [DungeonFloorPillComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { floorNumber, turnNumber } },
            { provide: DungeonRunService, useValue: { ...run(runOver), ...extra } },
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

describe('the floor pill’s café meal chip (doc 75 §4.3)', () => {
    /** A steak (hearty) taken on floor 1: three floors of buff, floors 1 to 3. */
    const steak: Partial<FloorPillRun> = {
        cafeMealOn: floor => ({ dish: 'steak', floorsLeft: Math.max(0, 4 - floor) }),
    };

    it('says the buff and the floors it has left, counting this one', () => {
        expect(render(1, 3, {}, cleared, steak).text()).toBe('Floor 1/4 · Turn 3 · Hearty meal, floors left: 3');
        expect(floorPillMeal({ ...run(), ...steak }, 3)).toEqual({ key: 'dungeon.hud.pill.meal.hearty', floors: 1 });
    });

    it('goes once the buff is spent, and is never there without a meal', () => {
        expect(render(4, 3, {}, cleared, steak).text()).toBe('Floor 4/4 · Turn 3');
        expect(floorPillMeal({ ...run(), ...steak }, 4)).toBeNull();
        expect(floorPillMeal(run(), 1)).toBeNull();
        expect(floorPillMeal({ ...run(), cafeMealOn: () => null }, 1)).toBeNull();
    });

    it('follows the floor as the run goes down', () => {
        const view = render(1, 1, {}, cleared, steak);
        view.floorNumber.set(2);
        view.fixture.detectChanges();
        expect(view.text()).toBe('Floor 2/4 · Turn 1 · Hearty meal, floors left: 2');
    });
});

describe('the floor pill in a seeded run (doc 87 §4.1, #6962)', () => {
    const seeded = { isSeeded: () => true };

    it('counts the daily\'s 50 floors and the weekly\'s 99, with no boss floor after them', () => {
        expect(floorPillTotal({ ...run({ totalFloors: 50 }), ...seeded })).toBe(50);
        expect(floorPillTotal({ ...run({ totalFloors: 99 }), ...seeded })).toBe(99);
    });

    it('states the total from the first floor, cleared or not: the run\'s length is public', () => {
        expect(floorPillShownTotal({ ...run({ totalFloors: 50 }), ...seeded }, uncleared)).toBe(50);
    });

    it('reads "Floor 1/50" on a daily\'s first floor and "Floor 50/50" on its last', () => {
        const view = render(1, 0, { totalFloors: 50 }, uncleared, seeded);
        expect(view.text()).toBe('Floor 1/50 · Turn 0');
        view.floorNumber.set(50);
        view.turnNumber.set(1834);
        view.fixture.detectChanges();
        expect(view.text()).toBe('Floor 50/50 · Turn 1834');
    });

    it('keeps the weekly at "Floor 99/99" on its last floor', () => {
        expect(render(99, 4100, { totalFloors: 99 }, uncleared, seeded).text()).toBe('Floor 99/99 · Turn 4100');
    });
});
