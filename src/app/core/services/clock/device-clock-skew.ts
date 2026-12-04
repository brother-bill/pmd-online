import { DAILY } from '../../../shared/config/balance.config';

/** How this device's clock is off, as the clock notice words it. */
export interface DeviceClockSkew {
    /** `slow`: the device reads earlier than the server; `fast`: later. */
    direction: 'slow' | 'fast';
    /** Whole minutes off, rounded. */
    minutes: number;
}

/**
 * Whether a device whose clock is `offsetMs` from the server's
 * (`GameClock.deviceOffsetMs()`: server minus device, positive when slow) is
 * off by enough to tell the player: at least `thresholdMs`
 * (`DAILY.deviceClockSkewNoticeMs`). Null when it is not, or when the server
 * has not answered yet, which says nothing either way.
 */
export function deviceClockSkew(
    offsetMs: number | null,
    thresholdMs: number = DAILY.deviceClockSkewNoticeMs,
): DeviceClockSkew | null {
    if (offsetMs === null || !Number.isFinite(offsetMs) || Math.abs(offsetMs) < thresholdMs) return null;
    return { direction: offsetMs > 0 ? 'slow' : 'fast', minutes: Math.round(Math.abs(offsetMs) / 60_000) };
}
