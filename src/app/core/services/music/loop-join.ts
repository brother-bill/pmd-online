import { BALANCE } from '../../../shared/config/balance.config';
import type { LoopPoint } from '../../../shared/config/music-registry';

/** What a `LoopJoin` asks of the service that owns the elements and their levels. */
export interface LoopJoinHost {
    /** A fresh element on the same track, not yet loading. */
    element(): HTMLAudioElement;
    /** Start an element (`AudioGraphService.play`: never on a page held in the background). */
    play(el: HTMLAudioElement): Promise<void>;
    /** Take an element's level to nothing. False when this device will not (iOS off the audio graph). */
    mute(el: HTMLAudioElement): boolean;
    /** The lined-up pass is at the joining point: it plays from here on. */
    joined(next: HTMLAudioElement): void;
    /** Done with an element nobody heard. */
    drop(el: HTMLAudioElement): void;
}

/**
 * One trip round a track that loops inside its file (`loopPoint`).
 *
 * The next pass starts from the top of the file on a second element, muted,
 * `startS` before the playing pass reaches `endS`, so both arrive at the same
 * music together; there they trade places. Two streams rather than a seek,
 * because a seek is heard (the element stops to refill) and because the
 * library's MP3s have no seek table to land one exactly. A start is never
 * exact either, so the muted pass is nudged by its playback rate until the
 * two agree.
 *
 * Every step is optional. If the second element is refused, stalls or comes
 * too late, the playing pass goes on to the end of its file and wraps there,
 * which is what every track did before this.
 */
export class LoopJoin {
    private next: HTMLAudioElement | null = null;
    /** The muted pass is sounding (to nobody). */
    private running = false;
    /** Starts the muted pass, then, once it runs, makes the join. */
    private timer: ReturnType<typeof setTimeout> | null = null;
    /** Ends the correction in progress. */
    private nudge: ReturnType<typeof setTimeout> | null = null;
    private readonly onTime = () => this.near();

    constructor(
        private readonly el: HTMLAudioElement,
        private readonly point: LoopPoint,
        private readonly host: LoopJoinHost,
    ) {
        el.addEventListener('timeupdate', this.onTime);
    }

    /** Stop watching, and let go of a muted pass that has not joined. */
    stop(): void {
        this.el.removeEventListener('timeupdate', this.onTime);
        this.dropNext();
    }

    private dropNext(): void {
        const next = this.release();
        if (next) this.host.drop(next);
    }

    /** Take the muted pass out of this object's hands, its timers and listener off, at rate 1. */
    private release(): HTMLAudioElement | null {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
        this.endNudge();
        this.running = false;
        const next = this.next;
        this.next = null;
        next?.removeEventListener('timeupdate', this.onTime);
        return next;
    }

    /** Milliseconds until the playing pass is left; negative once it is past the point. */
    private msLeft(): number {
        return (this.point.endS - this.el.currentTime) * 1000;
    }

    /** A `timeupdate` on either pass: warm, start, line up and join, each when its time is near. */
    private near(): void {
        if (this.el.paused) return;
        const left = this.msLeft();
        const leadMs = this.point.startS * 1000;
        const { warmMs, armMs } = BALANCE.musicLoop;
        if (this.running) {
            // The playing pass wrapped at its file's end before the join came: start again from there.
            if (left > leadMs + armMs) return this.dropNext();
            this.align(left);
            if (this.timer === null && left <= armMs) this.timer = setTimeout(() => this.join(), Math.max(0, left));
            return;
        }
        if (left <= leadMs) return;
        if (!this.next && left <= leadMs + warmMs) {
            this.next = this.host.element();
            this.next.preload = 'auto';
            this.next.load();
        }
        if (this.next && this.timer === null && left <= leadMs + armMs) {
            this.timer = setTimeout(() => this.lead(), left - leadMs);
        }
    }

    /** Start the muted pass from the top. */
    private lead(): void {
        this.timer = null;
        const next = this.next;
        // Paused meanwhile, or wrapped before a late timer: a later `timeupdate` sets another.
        if (!next || this.el.paused || this.msLeft() > this.point.startS * 1000 + BALANCE.musicLoop.armMs) return;
        next.loop = true;
        if (!this.host.mute(next)) return this.dropNext();
        // A correction resamples rather than stretches: exact, and nobody hears its pitch.
        next.preservesPitch = false;
        next.addEventListener('timeupdate', this.onTime);
        this.host.play(next).then(
            () => {
                if (this.next === next) this.running = true;
            },
            () => {
                if (this.next === next) this.dropNext();
            },
        );
    }

    /** Bring the muted pass to where the playing one is, one loop earlier. */
    private align(left: number): void {
        const next = this.next;
        const { alignMs, alignMaxMs, toleranceMs } = BALANCE.musicLoop.points;
        if (!next || this.nudge !== null || next.paused || next.seeking || left < alignMs) return;
        const target = this.el.currentTime - (this.point.endS - this.point.startS);
        const behindMs = (target - next.currentTime) * 1000;
        if (Math.abs(behindMs) <= toleranceMs) return;
        if (Math.abs(behindMs) > alignMaxMs) {
            next.currentTime = Math.max(0, target);
            return;
        }
        next.playbackRate = 1 + behindMs / alignMs;
        this.nudge = setTimeout(() => this.endNudge(), alignMs);
    }

    private endNudge(): void {
        if (this.nudge === null) return;
        clearTimeout(this.nudge);
        this.nudge = null;
        if (this.next) this.next.playbackRate = 1;
    }

    /** Both passes are at the same music: hand the next one over, if it is really playing. */
    private join(): void {
        this.timer = null;
        const next = this.next;
        if (!next || !this.running || this.el.paused) return;
        // Wrapped before a late timer (`near` lets go of the muted pass), or out of data: the next `timeupdate` tries again.
        if (this.msLeft() > BALANCE.musicLoop.armMs || next.paused || next.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
        this.release();
        this.stop();
        next.preservesPitch = true;
        this.host.joined(next);
    }
}
