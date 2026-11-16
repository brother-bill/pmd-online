import { DestroyRef, Injectable, effect, inject, isDevMode, signal } from '@angular/core';
import { gameCivilMinutes } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import type { LightingProfile } from '../../../shared/lib/lighting/lighting.types';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';

export interface TownLightingDebug {
    setHour(hour: number): void;
    clear(): void;
}

/** Restore an existing console hook, and never remove a newer owner's hook. */
export function installLightingDebug(
    host: { __pmdLighting?: TownLightingDebug }, enabled: boolean, hook: TownLightingDebug,
): () => void {
    if (!enabled) return () => {};
    const previous = host.__pmdLighting;
    host.__pmdLighting = hook;
    return () => {
        if (host.__pmdLighting !== hook) return;
        if (previous) host.__pmdLighting = previous;
        else delete host.__pmdLighting;
    };
}

/**
 * The instant on `instant`'s New York civil day whose civil time is `hour`
 * (fractional). Two passes: a shift across a clock change lands an hour off,
 * and the second puts it right.
 */
export function atGameCivilHour(instant: Date, hour: number): Date {
    let at = instant.getTime();
    for (let pass = 0; pass < 2; pass++) {
        at -= Math.round((gameCivilMinutes(new Date(at)) - hour * 60) * 60_000);
    }
    return new Date(at);
}

/**
 * Civil clock bridge, sampled anew by the renderer on frame/focus/visibility.
 * The instant is `ServerClock.now()`, and lighting reads it in New York civil
 * time (#1453), so every player sees the same sky; a re-sync that moves the
 * clock repaints. Development console: window.__pmdLighting.setHour(19.5)
 * pins a New York civil hour; clear() restores the server clock. Memory only;
 * a production URL parameter cannot enable it.
 */
@Injectable({ providedIn: 'root' })
export class TownLightingService {
    private readonly settings = inject(UiSettingsService);
    private readonly clock = inject(ServerClock);
    private readonly debugAllowed = isDevMode() || environment.debugHooks === true;
    private readonly pinned = signal<number | undefined>(undefined);
    /** The pinned New York civil hour, or undefined on the server clock. */
    readonly pinnedHour = this.pinned.asReadonly();
    private get hour(): number | undefined { return this.pinned(); }
    private set hour(value: number | undefined) { this.pinned.set(value); }
    private disposed = false;
    private readonly listeners = new Set<() => void>();
    readonly now = (): Date => {
        const instant = this.clock.now();
        return this.hour === undefined ? instant : atGameCivilHour(instant, this.hour);
    };

    constructor() {
        const hook: TownLightingDebug = {
            setHour: hour => {
                if (this.disposed || !this.debugAllowed || !Number.isFinite(hour) || hour < 0 || hour >= 24) return;
                this.hour = hour;
                this.refresh();
            },
            clear: () => { this.hour = undefined; this.refresh(); },
        };
        const restore = installLightingDebug(window as Window & { __pmdLighting?: TownLightingDebug }, this.debugAllowed, hook);
        effect(() => {
            this.settings.reduceMotion();
            this.settings.alwaysDaytime();
            this.refresh();
        });
        const unsync = this.clock.onSync(() => this.refresh());
        inject(DestroyRef).onDestroy(() => {
            this.disposed = true; restore(); unsync(); this.hour = undefined; this.listeners.clear();
        });
    }

    /**
     * Dev tools → Time and previews → "Time of day" (owner 2026-10-22, square v4: test
     * the lamps at dusk on prod). The caller is the gate: that row exists only
     * behind `DebugToolsService.canUseDevTools` (`?dev` and an admin), so
     * unlike the console hook this works in a production build. Memory only;
     * `undefined` returns to the server clock.
     */
    setDevHour(hour: number | undefined): void {
        if (this.disposed) return;
        if (hour !== undefined && (!Number.isFinite(hour) || hour < 0 || hour >= 24)) return;
        this.hour = hour;
        this.refresh();
    }

    profile(authored: LightingProfile): LightingProfile {
        const settings = this.settings;
        return { ...authored,
            // A live profile overrides even a debug clock without discarding it.
            get alwaysDaytime() { return settings.alwaysDaytime() || authored.alwaysDaytime === true; },
            get reducedMotion() { return settings.reduceMotion() || authored.reducedMotion === true; } };
    }

    subscribe(refresh: () => void): () => void {
        this.listeners.add(refresh);
        return () => this.listeners.delete(refresh);
    }

    private refresh(): void { for (const listener of this.listeners) listener(); }
}
