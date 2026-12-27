import { BALANCE } from '../../../shared/config/balance.config';
import { stubMediaElementPlayback } from '../../../../testing/fake-audio-context';
import { LoopJoin } from './loop-join';

/**
 * The join at a loop point (Discord feedback 2026-12-24: gaps and jumps where
 * a track loops). The player's timing against real audio was measured in a
 * browser; these pin the order of things and every way it can fall back to
 * the file's own wrap.
 */
describe('LoopJoin', () => {
    const POINT = { startS: 5, endS: 65 };
    const { warmMs, armMs, points } = BALANCE.musicLoop;
    /** Seconds into the playing pass at which the muted one has to start. */
    const LEAD_AT = POINT.endS - POINT.startS;

    let restoreMedia: () => void;
    let playing: HTMLAudioElement;
    let made: HTMLAudioElement[];
    let joined: HTMLAudioElement[];
    let dropped: HTMLAudioElement[];
    let mutes: boolean;
    let join: LoopJoin;

    beforeEach(() => {
        restoreMedia = stubMediaElementPlayback();
        vi.useFakeTimers();
        made = [];
        joined = [];
        dropped = [];
        mutes = true;
        playing = pass(0);
        join = new LoopJoin(playing, POINT, {
            element: () => {
                const el = pass(0);
                made.push(el);
                return el;
            },
            play: el => el.play(),
            mute: () => mutes,
            joined: next => joined.push(next),
            drop: el => dropped.push(el),
        });
    });

    afterEach(() => {
        join.stop();
        restoreMedia();
        vi.useRealTimers();
    });

    /** An element that is playing, buffered, `at` seconds in. */
    function pass(at: number): HTMLAudioElement {
        const el = new Audio();
        for (const [key, value] of Object.entries({ currentTime: at, paused: false, readyState: 4, playbackRate: 1 })) {
            Object.defineProperty(el, key, { value, writable: true, configurable: true });
        }
        return el;
    }

    function at(el: HTMLAudioElement, seconds: number): void {
        el.currentTime = seconds;
        el.dispatchEvent(new Event('timeupdate'));
    }

    /** Up to the muted pass running, `lateMs` behind where it should be. */
    async function lead(lateMs = 0): Promise<HTMLAudioElement> {
        at(playing, LEAD_AT - 0.5);
        await vi.advanceTimersByTimeAsync(500);
        playing.currentTime = LEAD_AT + 1;
        at(made[0], 1 - lateMs / 1000);
        return made[0];
    }

    it('warms the next pass ahead of its start, and not before', () => {
        at(playing, LEAD_AT - warmMs / 1000 - 1);
        expect(made).toHaveLength(0);
        at(playing, LEAD_AT - warmMs / 1000 + 0.1);
        at(playing, LEAD_AT - warmMs / 1000 + 0.3);
        expect(made).toHaveLength(1);
    });

    it('starts it from the top of the file, muted, exactly one lead-in before the seam', async () => {
        at(playing, LEAD_AT - armMs / 1000);
        const play = vi.spyOn(made[0], 'play');
        await vi.advanceTimersByTimeAsync(armMs - 10);
        expect(play).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(10);
        expect(play).toHaveBeenCalledTimes(1);
        expect(made[0].currentTime).toBe(0);
        expect(joined).toHaveLength(0);
    });

    it('hands it over at the leaving point, and lets go of everything', async () => {
        const next = await lead();
        at(playing, POINT.endS - 0.4);
        await vi.advanceTimersByTimeAsync(390);
        expect(joined).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(10);
        expect(joined).toEqual([next]);
        expect(dropped).toHaveLength(0);
        expect(next.preservesPitch).toBe(true);

        at(playing, POINT.endS + 1);
        await vi.advanceTimersByTimeAsync(5_000);
        expect(joined).toHaveLength(1);
        expect(made).toHaveLength(1);
    });

    it('leaves a pass alone that is as close as `currentTime` can tell', async () => {
        const next = await lead(points.toleranceMs - 1);
        expect(next.playbackRate).toBe(1);
    });

    it.each([80, -80])('runs a pass that is %i ms behind faster or slower for one correction, then at 1', async late => {
        const next = await lead(late);
        expect(next.playbackRate).toBeCloseTo(1 + late / points.alignMs, 5);
        await vi.advanceTimersByTimeAsync(points.alignMs);
        expect(next.playbackRate).toBe(1);
    });

    it('seeks a pass that is too far off to nudge', async () => {
        const next = await lead(points.alignMaxMs + 200);
        expect(next.playbackRate).toBe(1);
        expect(next.currentTime).toBeCloseTo(1, 5);
    });

    it('never joins at a corrected rate', async () => {
        const next = await lead(80);
        at(playing, POINT.endS);
        await vi.advanceTimersByTimeAsync(0);
        expect(joined).toEqual([next]);
        expect(next.playbackRate).toBe(1);
    });

    it('waits past the point for a pass that has run dry: the music is the same there', async () => {
        const next = await lead();
        Object.defineProperty(next, 'readyState', { value: 2, writable: true, configurable: true });
        at(playing, POINT.endS - 0.1);
        await vi.advanceTimersByTimeAsync(200);
        expect(joined).toHaveLength(0);

        Object.defineProperty(next, 'readyState', { value: 4, configurable: true });
        next.currentTime = POINT.startS + 0.3;
        at(playing, POINT.endS + 0.3);
        await vi.advanceTimersByTimeAsync(0);
        expect(joined).toEqual([next]);
    });

    it('leaves the wrap to the file when the browser refuses the second element, and tries again next time round', async () => {
        at(playing, LEAD_AT - 0.5);
        made[0].play = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
        await vi.advanceTimersByTimeAsync(600);
        expect(dropped).toEqual([made[0]]);
        at(playing, POINT.endS);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(joined).toHaveLength(0);

        at(playing, 0.2);
        at(playing, LEAD_AT - 0.5);
        expect(made).toHaveLength(2);
    });

    it('never plays a second pass aloud on a device that will not mute it', async () => {
        mutes = false;
        at(playing, LEAD_AT - 0.5);
        const play = vi.spyOn(made[0], 'play');
        await vi.advanceTimersByTimeAsync(600);
        expect(play).not.toHaveBeenCalled();
        expect(dropped).toEqual([made[0]]);
    });

    it('lets the muted pass go when the file wrapped before the join (a throttled tab)', async () => {
        const next = await lead();
        at(playing, 0.3);
        expect(dropped).toEqual([next]);
        await vi.advanceTimersByTimeAsync(2_000);
        expect(joined).toHaveLength(0);
    });

    it('does nothing while the playing pass is paused', async () => {
        await lead();
        Object.defineProperty(playing, 'paused', { value: true, configurable: true });
        at(playing, POINT.endS - 0.1);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(joined).toHaveLength(0);
    });

    it('drops a muted pass when it is stopped, and listens no more', async () => {
        const next = await lead(80);
        join.stop();
        expect(dropped).toEqual([next]);
        expect(next.playbackRate).toBe(1);
        at(playing, POINT.endS - 0.1);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(joined).toHaveLength(0);
        expect(made).toHaveLength(1);
    });
});
