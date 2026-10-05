import { signal } from '@angular/core';
import type { Provider } from '@angular/core';
import { gameDayKey } from '@singularity/pmd-contracts';
import { ServerClock } from '../app/core/services/clock/server-clock.service';

/**
 * A `ServerClock` standing at an instant the spec chooses, and moved only by
 * `set`. The real clock reads the device's clock until a sync, so a spec that
 * asserts on a game day boundary (a cap rolling over at 02:00 New York, a
 * stamp healed onto today) pins the instant here instead of racing `Date`.
 *
 * Only what the cap services read is here: `now()` and `gameDay()`.
 */
export class FakeServerClock {
    private instant: Date;
    private readonly day = signal('');
    readonly gameDay = this.day.asReadonly();

    constructor(at: Date | string) {
        this.instant = new Date(at);
        this.day.set(gameDayKey(this.instant));
    }

    now(): Date {
        return new Date(this.instant.getTime());
    }

    set(at: Date | string): void {
        this.instant = new Date(at);
        this.day.set(gameDayKey(this.instant));
    }

    /** `{ provide: ServerClock, useValue: this }`, for `configureTestingModule`. */
    provider(): Provider {
        return { provide: ServerClock, useValue: this };
    }
}
