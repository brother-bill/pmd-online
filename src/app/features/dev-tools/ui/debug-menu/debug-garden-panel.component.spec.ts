import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';
import { gameDayStart } from '@singularity/pmd-contracts';

import { GardenService } from '../../../home/services/garden.service';
import type { GardenRollReport } from '../../../home/services/garden.service';
import { HomeEditorStore } from '../../../home/services/home-editor.store';
import { HomeVisitStore } from '../../../home/services/home-visit.store';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HOUR_MS } from '../../../../shared/lib/garden/garden-growth';
import { enInstant } from '../../../../../testing/en-pack';
import type { FlowerState } from '../../../../shared/lib/garden/garden';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { DebugGardenPanelComponent } from './debug-garden-panel.component';

/**
 * The F3 Garden panel (owner request 2026-11-04): every button goes through
 * `GardenService` and the plot's own hooks, and the readout follows the
 * layout signal as writes land.
 */

const DAY = '2026-11-04';
/** Noon on DAY in New York: the server clock the panel reads. */
const NOW = gameDayStart(DAY)!.getTime() + 10 * HOUR_MS;

function bed(id: string, x: number, state: FlowerState): PlacedItem {
    return { instanceId: id, furnitureId: 'flowers_town_3', x, y: 0, rot: 0, layer: 'floor', state };
}

function report(dayKey: string, over: Partial<GardenRollReport> = {}): GardenRollReport {
    return { rolled: true, dayKey, events: [], firstBlooms: [], tickets: 0, completed: [], rained: false, ...over };
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

function mount(options: { onPlot?: boolean } = {}) {
    // A mound planted an hour ago (#4607): a sprout in 7 h, in bloom in 23.
    const rooms = signal<RoomLayout[]>([{ id: 'yard', w: 6, h: 6, placed: [bed('a', 0, { genes: '111', stage: 'seed', birthDay: DAY, plantedAt: NOW - HOUR_MS })] }]);
    let day = DAY;
    const setStage = (stage: FlowerState['stage'], wateredDay?: string) =>
        rooms.set([{ ...rooms()[0], placed: [bed('a', 0, { genes: '111', stage, birthDay: DAY, wateredDay })] }]);
    const garden = {
        debugRain: signal<'seeded' | 'rain' | 'dry'>('seeded'),
        today: vi.fn(async () => day),
        debugWaterAll: vi.fn(async () => {
            setStage((rooms()[0].placed[0].state as FlowerState).stage, day);
            return { watered: 1, refused: {} };
        }),
        // One rung a watered day, as the roll does.
        debugAdvanceDay: vi.fn(async () => {
            const ladder = ['seed', 'sprout', 'bud', 'bloom'] as const;
            const state = rooms()[0].placed[0].state as FlowerState;
            const grew = state.wateredDay === day;
            day = `2026-11-0${Number(day.slice(-1)) + 1}`;
            const stage: FlowerState['stage'] = grew ? ladder[Math.min(3, ladder.indexOf(state.stage as typeof ladder[number]) + 1)] : state.stage;
            setStage(stage);
            return report(day, {
                events: grew ? [{ kind: stage === 'bloom' ? 'bloomed' : 'grew', instanceId: 'a', species: 'tulip', colour: 'yellow', stage }] : [],
                firstBlooms: stage === 'bloom' ? [{ species: 'tulip', colour: 'yellow' }] : [],
            });
        }),
        debugResetGarden: vi.fn(async () => 1),
        // #4607: the beds planted `hours` earlier, then settled.
        debugGrowHours: vi.fn(async (hours: number) => {
            const state = rooms()[0].placed[0].state as FlowerState;
            const grown = NOW - (state.plantedAt! - hours * HOUR_MS);
            const stage: FlowerState['stage'] = grown >= 24 * HOUR_MS ? 'bloom' : grown >= 16 * HOUR_MS ? 'bud' : grown >= 8 * HOUR_MS ? 'sprout' : 'seed';
            rooms.set([{ ...rooms()[0], placed: [bed('a', 0, { ...state, stage, plantedAt: state.plantedAt! - hours * HOUR_MS })] }]);
            return {
                shifted: 1,
                report: report(day, {
                    events: stage !== state.stage ? [{ kind: stage === 'bloom' ? 'bloomed' : 'grew', instanceId: 'a', species: 'tulip', colour: 'yellow', stage }] : [],
                    firstBlooms: stage === 'bloom' ? [{ species: 'tulip', colour: 'yellow' }] : [],
                }),
            };
        }),
    };
    const plot = {
        debugGarden: () => ({ dayKey: day }),
        debugShowGarden: vi.fn(async (_report?: GardenRollReport) => ({ dayKey: day })),
        debugPlantGarden: vi.fn(async (rows: readonly { furnitureId: string; count: number }[]) => ({ planted: rows.length })),
    };
    const save = {
        storeGranted: vi.fn(async () => true),
        addToBag: vi.fn(async () => true),
    };
    TestBed.configureTestingModule({
        imports: [DebugGardenPanelComponent],
        providers: [
            { provide: GardenService, useValue: garden },
            { provide: HomeEditorStore, useValue: { rooms } },
            { provide: HomeVisitStore, useValue: { snapshot: signal(null) } },
            { provide: SaveService, useValue: save },
            { provide: SceneService, useValue: { getCurrentScene: () => (options.onPlot === false ? undefined : plot) } },
            { provide: ServerClock, useValue: { now: () => new Date(NOW) } },
            { provide: TranslationService, useValue: { instant: enInstant } },
        ],
    });
    const fixture = TestBed.createComponent(DebugGardenPanelComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.includes(text))!;
    const press = async (text: string) => {
        button(text).click();
        // Each awaited step of the action, then the render.
        for (let n = 0; n < 40; n++) await Promise.resolve();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    const text = () => el.textContent?.replace(/\s+/g, ' ') ?? '';
    return { fixture, el, garden, plot, save, rooms, button, press, text };
}

describe('DebugGardenPanelComponent', () => {
    it('uses the shared game buttons only', () => {
        const { el } = mount();
        const buttons = [...el.querySelectorAll('button')];
        expect(buttons.length).toBeGreaterThan(8);
        expect(buttons.every(b => b.classList.contains('lib-game-btn'))).toBe(true);
    });

    it('reads out each plant, and follows the layout as it changes', async () => {
        const { text, rooms, fixture } = mount();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(text()).toContain(`Day ${DAY} · 1 plant(s)`);
        expect(text()).toContain('yellow tulip @0,0 · seed · dry 0d · next stage in 7 h · bloom in 23 h');
        rooms.set([{ ...rooms()[0], placed: [bed('a', 0, { genes: '111', stage: 'bud', birthDay: DAY, wateredDay: DAY, plantedAt: NOW - 20 * HOUR_MS })] }]);
        fixture.detectChanges();
        expect(text()).toContain('yellow tulip @0,0 · bud · watered today · next stage in 4 h · bloom in 4 h');
        rooms.set([{ ...rooms()[0], placed: [bed('a', 0, { genes: '111', stage: 'seed', birthDay: DAY })] }]);
        fixture.detectChanges();
        expect(text()).toContain('yellow tulip @0,0 · seed · dry 0d · not planted yet (untrusted clock)');
    });

    it('waters through the service and redraws the plot', async () => {
        const { press, garden, plot, text } = mount();
        await press('Water every flower');
        expect(garden.debugWaterAll).toHaveBeenCalledTimes(1);
        expect(plot.debugShowGarden).toHaveBeenCalledWith(undefined);
        expect(text()).toContain('✔ Watered 1');
    });

    it('grows to bloom on server hours, hands the plot the roll and lists what happened (#4607)', async () => {
        const { press, garden, plot, text } = mount();
        await press('Grow to bloom');
        expect(garden.debugGrowHours).toHaveBeenCalledTimes(1);
        expect(garden.debugGrowHours.mock.calls[0][0]).toBeCloseTo(23, 1);
        expect(garden.debugAdvanceDay).not.toHaveBeenCalled();
        const shown = plot.debugShowGarden.mock.calls.at(-1)![0]!;
        expect(shown.events.map(event => event.stage)).toEqual(['bloom']);
        expect(text()).toContain(`${DAY}: yellow tulip bloomed (NEW color for the Ledger)`);
        expect(text()).toContain('yellow tulip @0,0 · bloom');
    });

    it('grows every growing bed by "Grow +6 h", and to the next stage on its hours', async () => {
        const { press, garden, text } = mount();
        await press(`Grow +${BALANCE.gardenGrowth.debugGrowHours} h`);
        expect(garden.debugGrowHours).toHaveBeenLastCalledWith(BALANCE.gardenGrowth.debugGrowHours);
        expect(text()).toContain(`Grew 1 growing bed(s) by ${BALANCE.gardenGrowth.debugGrowHours} h of server time`);
        // 7 h grown now: one more hour is the sprout.
        await press('Grow to next stage');
        expect(garden.debugGrowHours.mock.calls.at(-1)![0]).toBeCloseTo(1, 1);
        expect(text()).toContain('yellow tulip @0,0 · sprout');
    });

    it('grows the watered days by the day roll, as before', async () => {
        const { press, garden } = mount();
        await press('3 days');
        expect(garden.debugAdvanceDay).toHaveBeenCalledTimes(3);
        expect(garden.debugWaterAll).toHaveBeenCalledTimes(3);
    });

    it('lets a dry day go by unwatered', async () => {
        const { press, garden } = mount();
        await press('Dry day');
        expect(garden.debugWaterAll).not.toHaveBeenCalled();
        expect(garden.debugAdvanceDay).toHaveBeenCalledTimes(1);
    });

    it('plants one of every flower and crop bed through the plot, and says so off the plot', async () => {
        const on = mount();
        await on.press('Plant one of every bed');
        const rows = on.plot.debugPlantGarden.mock.calls[0][0];
        expect(rows.map(row => row.furnitureId)).toContain('crop_bed_reviver');
        expect(rows.map(row => row.furnitureId)).toContain('flowers_tropical_1');
        expect(rows.every(row => row.count === 1)).toBe(true);
        TestBed.resetTestingModule();
        const off = mount({ onPlot: false });
        await off.press('Plant one of every bed');
        expect(off.text()).toContain('Not on the plot');
    });

    it('grants the v2 tools: a Shovel, Compost, and the Copper and Gold cans', async () => {
        const { press, save, text } = mount();
        await press('Grant Shovel, Compost + cans');
        const granted = save.addToBag.mock.calls.map(call => (call as unknown as [string, number])[0]);
        expect(granted).toEqual(['shovel', 'compost', 'watering_can_copper', 'watering_can_gold']);
        expect(text()).toContain('shovel ×1 → bag');
    });

    it('plants a 222 daisy (the Wild row) for the radiant chain, through the plot', async () => {
        const { press, plot, text } = mount();
        await press('Plant a 222 daisy');
        expect(plot.debugPlantGarden).toHaveBeenCalledWith([{ furnitureId: 'flowers_daisy_wild', count: 1 }]);
        expect(text()).toContain('Planted a 222 daisy');
    });

    it('sets the rain, pressed state on the choice', async () => {
        const { press, garden, button } = mount();
        await press('Always');
        expect(garden.debugRain()).toBe('rain');
        expect(button('Always').getAttribute('aria-pressed')).toBe('true');
        expect(button('Seeded').getAttribute('aria-pressed')).toBe('false');
    });

    it('asks twice before a reset', async () => {
        const { press, garden } = mount();
        await press('Reset garden');
        expect(garden.debugResetGarden).not.toHaveBeenCalled();
        await press('Click again');
        expect(garden.debugResetGarden).toHaveBeenCalledTimes(1);
    });
});
