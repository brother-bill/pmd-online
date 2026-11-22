import { BALANCE } from '../../../shared/config/balance.config';
import { FLOWER_STRIP_FRAMES } from '../../../shared/config/flower-species.config';
import { flowerEditorThumb } from './flower-strip';
import {
    PLANTING_GUIDE_FURNITURE,
    PLANTING_TIMELAPSE_FRAME_IDS,
    plantingGuideNumbers,
    plantingTimelapseArt,
    plantingTimelapseFrames,
    stripFramePosition,
} from './planting-timelapse';

describe('the planting guide time-lapse frames', () => {
    it('climbs mound, sprout, bud, bloom, then waters the bloom, in the order the ids list', () => {
        const frames = plantingTimelapseFrames();
        expect(frames.map(frame => frame.id)).toEqual([...PLANTING_TIMELAPSE_FRAME_IDS]);
        expect(frames.map(frame => frame.stage)).toEqual(['seed', 'sprout', 'bud', 'bloom', 'bloom']);
        expect(frames.map(frame => frame.stripIndex)).toEqual(
            ['seed', 'sprout', 'bud', 'bloom', 'bloom'].map(stage => FLOWER_STRIP_FRAMES.indexOf(stage as never)),
        );
        expect(frames.map(frame => frame.watered)).toEqual([false, false, false, false, true]);
        // Seed and sprout frames have empty petals (the art order's §2).
        expect(frames.map(frame => frame.petals)).toEqual([false, false, true, true, true]);
    });

    it('takes every hour from the growth rules, never a typed number', () => {
        const { growHours, stageAt, wateredBoostHours } = BALANCE.gardenGrowth;
        const hours = plantingTimelapseFrames().map(frame => frame.hours);
        expect(hours).toEqual([
            0,
            Math.round(stageAt.sprout * growHours * 10) / 10,
            Math.round(stageAt.bud * growHours * 10) / 10,
            stageAt.bloom * growHours,
            wateredBoostHours,
        ]);
        // Today's numbers, so a reader of this spec sees what the guide says.
        expect(hours).toEqual([0, 8, 16, 24, 6]);
    });

    it('quotes the rules from the same tables', () => {
        expect(plantingGuideNumbers()).toEqual({
            growHours: BALANCE.gardenGrowth.growHours,
            boostHours: BALANCE.gardenGrowth.wateredBoostHours,
            wiltDays: BALANCE.flowerWiltDays,
        });
    });

    it("draws the daisy's strips by default, and falls back to them for a row that is not a flower bed", () => {
        expect(flowerEditorThumb(PLANTING_GUIDE_FURNITURE)).not.toBeNull();
        expect(plantingTimelapseArt()).toEqual(flowerEditorThumb(PLANTING_GUIDE_FURNITURE));
        expect(plantingTimelapseArt('chest')).toEqual(flowerEditorThumb(PLANTING_GUIDE_FURNITURE));
        expect(plantingTimelapseArt('flowers_rose_2')).toEqual(flowerEditorThumb('flowers_rose_2'));
    });

    it('positions a strip background on each of its square frames', () => {
        expect([0, 1, 2, 3, 4].map(index => stripFramePosition(index, 5))).toEqual(['0%', '25%', '50%', '75%', '100%']);
        expect(stripFramePosition(0, 1)).toBe('0%');
    });
});
