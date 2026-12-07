import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { GAME_CLOCK, type GameClock } from '../../../core/services/clock/game-clock';
import { DAILY } from '../../config/balance.config';
import { enInstant } from '../../../../testing/en-pack';
import { DeviceClockNoticeComponent } from './device-clock-notice.component';

/**
 * The clock notice (doc 52 §8) says how far off this device's clock is, that
 * the save conflict's times are on the game's clock, and how to fix it, in
 * the shipped English, only when the server has said the clock is off by at
 * least `DAILY.deviceClockSkewNoticeMs`, and follows the clock as it
 * re-syncs.
 */
describe('DeviceClockNoticeComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    /** `syncedOffsetMs`: what the server answers when the notice asks it (null: it does not). */
    function render(offsetMs: number | null, syncedOffsetMs: number | null = null) {
        const offset = signal<number | null>(offsetMs);
        const ensureSynced = vi.fn(() => {
            if (offset() === null) offset.set(syncedOffsetMs);
            return Promise.resolve(offset() !== null);
        });
        const clock: Partial<GameClock> = { deviceOffsetMs: offset, ensureSynced };
        TestBed.configureTestingModule({
            imports: [DeviceClockNoticeComponent],
            providers: [
                { provide: GAME_CLOCK, useValue: clock },
                { provide: TranslationService, useValue: { instant: enInstant } },
            ],
        });
        const fixture = TestBed.createComponent(DeviceClockNoticeComponent);
        fixture.detectChanges();
        const text = () => {
            fixture.detectChanges();
            return (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ').trim() ?? '';
        };
        return { fixture, offset, text, ensureSynced };
    }

    it('renders nothing before the server has answered, or for a clock that is right', () => {
        const { offset, text, fixture } = render(null);
        expect(text()).toBe('');
        offset.set(DAILY.deviceClockSkewNoticeMs - 1_000);
        expect(text()).toBe('');
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="note"]')).toBeNull();
    });

    it('says a slow clock is behind, by how much, what it changes and how to fix it (the 2026-12-04 report)', () => {
        const { text, fixture } = render(47 * 60_000);
        expect(text()).toBe(
            [
                enInstant('device_clock.slow', { minutes: 47 }),
                enInstant('device_clock.conflict'),
                enInstant('device_clock.fix'),
            ].join(' '),
        );
        expect(text()).toContain('47 min behind');
        // Parties no longer depend on it (#2247): the notice must not say they do.
        expect(text()).not.toMatch(/part(y|ies)/i);
        expect((fixture.nativeElement as HTMLElement).querySelector('p[role="note"]')).not.toBeNull();
    });

    it('asks the server when nothing has yet, and shows its answer', async () => {
        const { text, ensureSynced, fixture } = render(null, 47 * 60_000);
        expect(ensureSynced).toHaveBeenCalledTimes(1);
        await fixture.whenStable();
        expect(text()).toContain(enInstant('device_clock.slow', { minutes: 47 }));
    });

    it('says a fast clock is ahead', () => {
        expect(render(-47 * 60_000).text()).toContain(enInstant('device_clock.fast', { minutes: 47 }));
    });

    it('goes away once the clock is put right and the server is asked again', () => {
        const { offset, text } = render(47 * 60_000);
        expect(text()).not.toBe('');
        offset.set(200);
        expect(text()).toBe('');
    });
});
