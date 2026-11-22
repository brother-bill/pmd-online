import { BALANCE } from '../../../../shared/config/balance.config';
import { lampFlame, lampSeed } from '../../../../shared/lib/lighting/lamp-lights';
import type { LightMapRegion } from '../../../../shared/lib/lighting/light-map';
import type { ZoneAmbienceLight, ZoneLavaRegion, ZoneLightFlicker } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';

/*
 * The lights a zone's night lays, from its sidecar: pure, with no Phaser, so a
 * spec can measure a sidecar's night without mocking the engine (a mocked
 * Phaser module is shared by every spec file in a worker). `ZoneNight`
 * (`zone-night.ts`) draws them.
 */

/** One light the zone's night lays on its map, before its level: a sidecar light or a lava region's glow. */
export interface ZoneNightLight {
    readonly id: string;
    readonly source: 'light' | 'lava';
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    /** 0xrrggbb. */
    readonly colour: number;
    readonly strength: number;
    readonly flicker: ZoneLightFlicker;
    /** A pulse's period, seconds (`pulse` only). */
    readonly pulseSeconds?: number;
    /** A pulse's depth, ± of its level (`pulse` only). */
    readonly pulseAmount?: number;
}

const hexColour = (colour: string): number => Number.parseInt(colour.slice(1), 16) & 0xffffff;

/** A sidecar's authored lights, as the night lays them. */
export function zoneSidecarLights(lights: readonly ZoneAmbienceLight[]): ZoneNightLight[] {
    const pulse = BALANCE.zoneNight.lightPulse;
    return lights.map(light => ({
        id: light.id, source: 'light' as const, x: light.x, y: light.y, radius: light.radius,
        colour: hexColour(light.color), strength: light.strength, flicker: light.flicker,
        ...(light.flicker === 'pulse' ? { pulseSeconds: pulse.seconds, pulseAmount: pulse.amount } : {}),
    }));
}

/**
 * Each lava region's light: centred on its outline's bounding box, its
 * radius the box's half diagonal plus a reach beyond it (`reachScale` of the
 * half diagonal and `reachPad` px, that reach capped at `maxReach`), so a
 * wide lake throws a wide glow and a thin runnel a narrow one. Strength is
 * the region's `glow`, else the tuned default. A pool breathes on its
 * `pulse`; a flow or a fall moves like a flame.
 */
export function zoneLavaLights(lava: readonly ZoneLavaRegion[]): ZoneNightLight[] {
    const tuning = BALANCE.zoneNight.lava;
    return lava.map(region => {
        const xs = region.outline.map(p => p.x);
        const ys = region.outline.map(p => p.y);
        const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        const half = Math.hypot(maxX - minX, maxY - minY) / 2;
        const reach = Math.min(tuning.maxReach, half * tuning.reachScale + tuning.reachPad);
        return {
            id: `lava:${region.id}`, source: 'lava' as const,
            x: (minX + maxX) / 2, y: (minY + maxY) / 2, radius: half + reach,
            colour: tuning.colour, strength: region.glow ?? tuning.glow,
            ...(region.kind === 'pool'
                ? { flicker: 'pulse' as const, pulseSeconds: region.pulse ?? tuning.pulseSeconds, pulseAmount: tuning.pulseAmount }
                : { flicker: 'flame' as const }),
        };
    });
}

/** Lava outlines (and their holes) as the map's full-bright regions. */
export function zoneLavaRegions(lava: readonly ZoneLavaRegion[]): LightMapRegion[] {
    return lava.map(region => ({ outline: region.outline, ...(region.holes ? { holes: region.holes } : {}) }));
}

/**
 * A light's level at scene time `timeMs`, around 1: steady is 1, a flame
 * drifts as a street lamp's does (`lampFlame`, seeded by its id), a pulse
 * breathes on its period. Reduced motion holds every one at 1.
 */
export function zoneLightLevel(light: ZoneNightLight, timeMs: number, reducedMotion: boolean): number {
    if (reducedMotion || light.flicker === 'steady') return 1;
    if (light.flicker === 'flame') return lampFlame(timeMs, lampSeed(light.id));
    const period = (light.pulseSeconds ?? BALANCE.zoneNight.lightPulse.seconds) * 1000;
    const amount = light.pulseAmount ?? BALANCE.zoneNight.lightPulse.amount;
    return 1 + amount * Math.sin((timeMs / period) * Math.PI * 2 + (lampSeed(light.id) % 628) / 100);
}
