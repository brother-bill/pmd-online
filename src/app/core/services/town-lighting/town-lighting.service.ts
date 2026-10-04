import { DestroyRef, Injectable, effect, inject, isDevMode } from '@angular/core';
import { environment } from '../../../../environments/environment';
import type { LightingProfile } from '../../../shared/lib/lighting/lighting.types';
import { UiSettingsService } from '../ui-settings/ui-settings.service';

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
 * Civil clock bridge, sampled anew by the renderer on frame/focus/visibility.
 * Development console: window.__pmdLighting.setHour(19.5); clear() restores
 * the real local clock. Memory only; a production URL parameter cannot enable it.
 */
@Injectable({ providedIn: 'root' })
export class TownLightingService {
    private readonly settings = inject(UiSettingsService);
    private readonly debugAllowed = isDevMode() || environment.debugHooks === true;
    private hour: number | undefined;
    private disposed = false;
    private readonly listeners = new Set<() => void>();
    readonly now = (): Date => {
        const date = new Date();
        if (this.hour !== undefined) date.setHours(0, 0, 0, this.hour * 3_600_000);
        return date;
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
        inject(DestroyRef).onDestroy(() => { this.disposed = true; restore(); this.hour = undefined; this.listeners.clear(); });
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
