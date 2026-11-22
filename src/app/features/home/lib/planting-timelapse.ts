import { BALANCE } from '../../../shared/config/balance.config';
import { FLOWER_SPECIES_ROW } from '../../../shared/config/flower-genetics';
import type { FlowerStage } from '../../../shared/config/flower-genetics';
import { HOUR_MS, growMsFor, thresholdMs } from '../../../shared/lib/garden/garden-growth';
import { flowerEditorThumb, flowerStripFrame, flowerStripHasPetals } from './flower-strip';
import type { FlowerEditorThumb } from './flower-strip';

/**
 * The planting guide's time-lapse (#4607, owner: "when getting a watering
 * can for the first time, maybe showing a preview in the dialog of how
 * flowers works / transitions / time lapse"), as data. A PURE module: the
 * component (`PlantingTimelapseComponent`) draws these frames, and the wiki
 * draws the same ones.
 *
 * Five frames: the four growing rungs a bed climbs on the server clock (the
 * dirt mound, the sprout, the bud, the bloom), then the same bloom watered
 * (dark soil and a sparkle). Every hour is read off the growth rules
 * (`growMsFor`, `thresholdMs`, `BALANCE.gardenGrowth`), never typed here,
 * so a retuned garden retunes the guide.
 */

export const PLANTING_TIMELAPSE_FRAME_IDS = ['seed', 'sprout', 'bud', 'bloom', 'watered'] as const;

/** One frame of the time-lapse, by name (its i18n keys are `story.home.garden.guide.frame.<id>.*`). */
export type PlantingTimelapseFrameId = (typeof PLANTING_TIMELAPSE_FRAME_IDS)[number];

/** The bed the guide shows when it is not told otherwise: the daisy's seed row, the first species on sale. */
export const PLANTING_GUIDE_FURNITURE = FLOWER_SPECIES_ROW.daisy;

export interface PlantingTimelapseFrame {
    readonly id: PlantingTimelapseFrameId;
    /** The growth stage whose strip frame is drawn. */
    readonly stage: FlowerStage;
    /** Its index in the stage strips (`FLOWER_STRIP_FRAMES`). */
    readonly stripIndex: number;
    /** Seed and sprout frames have no petals to draw. */
    readonly petals: boolean;
    /**
     * The hours the caption says: for a growing rung, how long after
     * planting it starts; for the watered frame, how much growth one
     * watering takes off.
     */
    readonly hours: number;
    /** Dark soil and the sparkle under the plant. */
    readonly watered: boolean;
}

/** Hours, rounded to one decimal so a 7-hour species says 2.3, not 2.3333333. */
function hoursOf(ms: number): number {
    return Math.round((ms / HOUR_MS) * 10) / 10;
}

/** The five frames for a flower bed's row (its own `growHours`, if the species has one). */
export function plantingTimelapseFrames(furnitureId: string = PLANTING_GUIDE_FURNITURE): PlantingTimelapseFrame[] {
    const growMs = growMsFor(furnitureId);
    const rung = (id: PlantingTimelapseFrameId & FlowerStage): PlantingTimelapseFrame => ({
        id,
        stage: id,
        stripIndex: flowerStripFrame(id),
        petals: flowerStripHasPetals(id),
        hours: hoursOf(thresholdMs(id, growMs)),
        watered: false,
    });
    return [
        rung('seed'),
        rung('sprout'),
        rung('bud'),
        rung('bloom'),
        {
            id: 'watered',
            stage: 'bloom',
            stripIndex: flowerStripFrame('bloom'),
            petals: flowerStripHasPetals('bloom'),
            hours: BALANCE.gardenGrowth.wateredBoostHours,
            watered: true,
        },
    ];
}

/**
 * The strips the time-lapse draws for a row: the row's own when it is a
 * flower bed with strips, otherwise the guide's daisy. Never null, because
 * the daisy's row always has strips (`planting-timelapse.spec.ts`).
 */
export function plantingTimelapseArt(furnitureId: string = PLANTING_GUIDE_FURNITURE): FlowerEditorThumb {
    return flowerEditorThumb(furnitureId) ?? flowerEditorThumb(PLANTING_GUIDE_FURNITURE)!;
}

/** The numbers the guide's rules quote, from the same tables the garden runs on. */
export function plantingGuideNumbers(): { growHours: number; boostHours: number; wiltDays: number } {
    return {
        growHours: BALANCE.gardenGrowth.growHours,
        boostHours: BALANCE.gardenGrowth.wateredBoostHours,
        wiltDays: BALANCE.flowerWiltDays,
    };
}

/**
 * Where a strip's background sits to show frame `index` of `count` square
 * frames laid side by side, as a CSS `background-position` x percentage.
 */
export function stripFramePosition(index: number, count: number): string {
    if (count <= 1) return '0%';
    return `${(index / (count - 1)) * 100}%`;
}
