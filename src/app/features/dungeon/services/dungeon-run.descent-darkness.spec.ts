import { TestBed } from '@angular/core/testing';
import { DungeonRunService } from './dungeon-run.service';
import { darknessForFloor, getDungeonById, type DarknessLevel } from '../../../shared/config/dungeon-registry';
import { PLAYED_BEATS, type PlayedBeats } from '../../../core/services/story/played-beats';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';

/**
 * The Chasm descent's B30F to B39F are dark unless the team holds the
 * Stellar Lamp (doc 71 §8), which is the `act4.terapagos` beat having
 * played (doc 71 §21 item 6). `applyStoryDescent` reads it from this
 * client's own save through `PLAYED_BEATS`, and the scene's floor build
 * reads the band off `run.dungeon()` with `darknessForFloor`.
 */
const CHASM = getDungeonById('silent-chasm')!;
const PECHARUNT = 'act4.pecharunt';
const LAMP = 'act4.terapagos';

function serviceWith(played: PlayedBeats): DungeonRunService {
    TestBed.configureTestingModule({ providers: [{ provide: PLAYED_BEATS, useValue: played }] });
    return TestBed.inject(DungeonRunService);
}

function savePlayed(...beats: string[]): PlayedBeats {
    return { hasBeat: beat => Promise.resolve(beats.includes(beat)) };
}

/** Every floor's darkness as the floor build would read it, B1F to the Keeper's. */
function levels(run: DungeonRunService): DarknessLevel[] {
    return Array.from({ length: run.totalFloors() + 1 }, (_, i) => darknessForFloor(run.dungeon(), i + 1));
}

function darkFloors(run: DungeonRunService): number[] {
    return levels(run).flatMap((level, i) => (level === 'dark' ? [i + 1] : []));
}

const B30_TO_B39 = Array.from({ length: 10 }, (_, i) => 30 + i);

describe('the Chasm descent in the dark (doc 71 §8)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('without the Lamp, B30F to B39F are dark and nothing else is', async () => {
        const run = serviceWith(savePlayed());
        run.startRun(CHASM, 1);
        await run.applyStoryDescent(PECHARUNT);
        expect(run.totalFloors()).toBe(39);
        expect(darkFloors(run)).toEqual(B30_TO_B39);
        expect(darknessForFloor(run.dungeon(), 30)).toBe('dark');
        expect(darknessForFloor(run.dungeon(), 29)).toBe('none');
        expect(darknessForFloor(run.dungeon(), 40)).toBe('none');
    });

    it('with the Lamp, no floor is dark and the descent is as long', async () => {
        const run = serviceWith(savePlayed(LAMP));
        run.startRun(CHASM, 1);
        await run.applyStoryDescent(PECHARUNT);
        expect(run.totalFloors()).toBe(39);
        expect(darkFloors(run)).toEqual([]);
    });

    it('asks the save for the Lamp\'s beat, and only on the descent', async () => {
        const hasBeat = vi.fn(async (_beat: string) => true);
        const run = serviceWith({ hasBeat });
        run.startRun(CHASM, 1);
        await run.applyStoryDescent(null);
        expect(hasBeat).not.toHaveBeenCalled();
        await run.applyStoryDescent(PECHARUNT);
        expect(hasBeat).toHaveBeenCalledOnce();
        expect(hasBeat).toHaveBeenCalledWith(LAMP);
    });

    it('sets the descent and its length before the save answers', () => {
        const run = serviceWith({ hasBeat: () => new Promise<boolean>(() => {}) });
        run.startRun(CHASM, 1);
        void run.applyStoryDescent(PECHARUNT);
        expect(run.descent()?.beat).toBe(PECHARUNT);
        expect(run.totalFloors()).toBe(39);
    });

    it('off the descent (free play, full depth) the Chasm is lit, Lamp or not', async () => {
        for (const played of [savePlayed(), savePlayed(LAMP)]) {
            const run = serviceWith(played);
            run.startRun(CHASM, 1);
            await run.applyStoryDescent(null);
            expect(run.descent()).toBeNull();
            expect(run.totalFloors()).toBe(CHASM.floors);
            expect(darkFloors(run)).toEqual([]);
            TestBed.resetTestingModule();
        }
    });

    it('no other descent goes dark without the Lamp', async () => {
        const run = serviceWith(savePlayed());
        run.startRun(getDungeonById('crystal-cave-depths')!, 1);
        await run.applyStoryDescent(LAMP);
        expect(run.descent()?.beat).toBe(LAMP);
        expect(darkFloors(run)).toEqual([]);
    });

    it('a follower reads its OWN save, whatever the starter holds (party word)', async () => {
        const run = serviceWith(savePlayed());
        run.startRun(CHASM, 1);
        await run.setPartyStory({ beat: PECHARUNT, starter: false });
        expect(run.totalFloors()).toBe(39);
        expect(darkFloors(run)).toEqual(B30_TO_B39);
    });

    it('a run that moved on before the save answered keeps what it moved to', async () => {
        let answer: (lit: boolean) => void = () => {};
        const run = serviceWith({ hasBeat: () => new Promise<boolean>(resolve => (answer = resolve)) });
        run.startRun(CHASM, 1);
        const settled = run.applyStoryDescent(PECHARUNT);
        // Full depth now: a late "lit" must not put the descent back.
        run.startRun(CHASM, 2);
        answer(true);
        await settled;
        expect(run.descent()).toBeNull();
        expect(run.totalFloors()).toBe(CHASM.floors);
    });

    it('an unreadable save plays the band dark, and says so to the crash report', async () => {
        const reported = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: PLAYED_BEATS, useValue: { hasBeat: () => Promise.reject(new Error('closed')) } },
                { provide: CrashReportService, useValue: { reportRejection: () => reported } },
            ],
        });
        const run = TestBed.inject(DungeonRunService);
        run.startRun(CHASM, 1);
        await run.applyStoryDescent(PECHARUNT);
        expect(darkFloors(run)).toEqual(B30_TO_B39);
        expect(reported).toHaveBeenCalledOnce();
    });

    it('with no save behind it (the token\'s default), the band is dark', async () => {
        TestBed.configureTestingModule({});
        const run = TestBed.inject(DungeonRunService);
        run.startRun(CHASM, 1);
        await run.applyStoryDescent(PECHARUNT);
        expect(darkFloors(run)).toEqual(B30_TO_B39);
    });
});
