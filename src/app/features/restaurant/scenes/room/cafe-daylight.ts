import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { lightingAtMinute, lightingPhaseAtMinute, mixTint } from '../../../../shared/lib/lighting/lighting-clock';
import type { LightingPhase } from '../../../../shared/lib/lighting/lighting-clock';
import { lightMapAmbient, presentLights } from '../../../../shared/lib/lighting/light-map';
import type { LightSource } from '../../../../shared/lib/lighting/light-map';
import { LightMapLayer } from '../../../../shared/lib/lighting/light-map-layer';
import type { LightMapReport } from '../../../../shared/lib/lighting/light-map-layer';
import { LampSchedule } from '../../../../shared/lib/lighting/lamp-lights';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';

/**
 * Spinda's café lit by its own service day (owner 2026-11-26: "animate the
 * lighting in the store as the day goes by so it goes from morning -> day ->
 * evening -> night like our camps and 3D lighting works / the 2D hub world
 * lamps").
 *
 * Nothing here is a new palette. The service clock's progress is mapped onto
 * the TOWN's lighting minutes (`BALANCE.restaurant.cafeLight.minutes` over
 * `BALANCE.lighting.keyframes`: morning at the doors opening, full day in
 * the middle, evening toward the end, night at close) and read through
 * `lightingAtMinute`, the frame the square and the camps are lit by. The
 * room's night is a light map (`LightMapLayer`, the square v5 model), its
 * ambient the town's (`lightMapAmbient`) taken `indoorShare` of the way back
 * to white, because this is a lit room and not an open sky. Its lights are
 * the back wall's two brass sconces, which come on with the evening one after
 * the other exactly as the hub's lamps do (`LampSchedule`, the lamps' own
 * tuning), and a warm glow over each stove.
 *
 * Readability (the owner's rule): the map draws at `CAFE_LIGHT_DEPTH`, over
 * the room, the furniture, the chefs and the customers, and UNDER every
 * piece of the kitchen's UI: the planning overlay (40), the FX (48), the
 * station rings, doneness arcs, chips and prompts (49 and up), the patience
 * meters and bubbles (52 and up). The HUD and tickets are DOM. What the map
 * does cover (the station tags, the sprites) never falls below the indoor
 * floor's light: `cafe-daylight.spec.ts` holds the darkest frame's contrast.
 *
 * Settings: "Always daytime" keeps the room as it is by day; reduced motion
 * holds every lamp steady and snaps a jump in the hour (a new day's morning
 * after last night) instead of easing it.
 */

/** Over every body and the room's art, under every piece of the kitchen's UI (see above). */
export const CAFE_LIGHT_DEPTH = DISTRICT_DEPTHS.above + 0.5;

const L = BALANCE.restaurant.cafeLight;
/** The lobby, and any room with no service: the town's full day (white, no map). */
const DAY_MINUTE = L.minutes[1].minute;

/**
 * How far through its day a service is, 0…1: 0 through the countdown (and in
 * a run's planning, the next morning), the clock's share while the doors are
 * open, 1 from the clock's end on (the closing room and the results). Null
 * without a service: the room keeps the day.
 */
export function cafeDayProgress(state: Pick<KitchenState, 'phase' | 'tick' | 'clock'> | null | undefined): number | null {
    if (!state) return null;
    if (state.phase === 'planning' || state.phase === 'countdown') return 0;
    if (state.phase === 'ended' || state.phase === 'over') return 1;
    const { start, end } = state.clock;
    if (!(end > start)) return 1;
    return Math.min(1, Math.max(0, (state.tick - start) / (end - start)));
}

/** The town's lighting minute for a day's progress: linear between `cafeLight.minutes`' points. */
export function cafeLightMinute(progress: number): number {
    const points = L.minutes;
    const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        if (p <= b.at) return a.minute + ((b.minute - a.minute) * (p - a.at)) / (b.at - a.at);
    }
    return points[points.length - 1].minute;
}

/** The room's ambient for a frame: the town's light-map ambient, `indoorShare` of the way back to white. */
export function cafeAmbient(frame: Pick<LightingFrame, 'tint' | 'duskMix'>): number {
    return mixTint(lightMapAmbient(frame), 0xffffff, L.indoorShare);
}

/** What a probe reads back (`__pmdTestApi.restaurantLight`). */
export interface CafeLightReport {
    readonly progress: number | null;
    readonly minute: number;
    readonly phase: LightingPhase;
    readonly ambient: number;
    readonly duskMix: number;
    /** Each sconce's level now, 0…~1.05 (its schedule's, before the evening's presence). */
    readonly sconces: readonly number[];
    readonly lightMap: LightMapReport;
}

export interface CafeDaylightOptions {
    /** The room's art in world px: x from 0, y from `top` (the back wall stands above y = 0). */
    readonly width: number;
    readonly top: number;
    readonly height: number;
    /** Each sconce's lamp, world px. */
    readonly sconces: readonly { x: number; y: number }[];
    /** Each stove's center, world px. */
    readonly stoves: readonly { x: number; y: number }[];
    /** The service day's progress now (`cafeDayProgress`), null with none. */
    progress(): number | null;
    alwaysDaytime(): boolean;
    reducedMotion(): boolean;
}

export class CafeDaylight {
    private readonly map: LightMapLayer;
    private readonly lamps: LampSchedule;
    private shown = DAY_MINUTE;
    private ease: { from: number; at: number } | null = null;
    private pinned: number | null | undefined;
    private last: CafeLightReport | null = null;
    private sconceLevels: number[] = [];

    constructor(scene: Phaser.Scene, private readonly opts: CafeDaylightOptions) {
        this.map = new LightMapLayer(scene, {
            x: 0,
            y: opts.top,
            width: opts.width,
            height: opts.height,
            depth: CAFE_LIGHT_DEPTH,
        });
        this.lamps = new LampSchedule(opts.sconces.map((_, i) => ({ id: `cafe-sconce-${i}` })));
    }

    /** Pin the day's progress (a probe's stills), or `undefined` to follow the service again. */
    pin(progress: number | null | undefined): void {
        this.pinned = progress;
        this.ease = null;
    }

    /** Once a frame, at scene time `time`. */
    update(time: number): void {
        const day = this.opts.alwaysDaytime();
        const reduced = this.opts.reducedMotion();
        const progress = this.pinned !== undefined ? this.pinned : this.opts.progress();
        const target = day || progress === null ? DAY_MINUTE : cafeLightMinute(progress);
        this.shown = this.follow(target, time, reduced || this.pinned !== undefined);
        const frame = lightingAtMinute(this.shown, day ? { alwaysDaytime: true } : { reducedMotion: reduced }, time);
        const ambient = day ? 0xffffff : cafeAmbient(frame);
        const states = this.lamps.update(day ? 0 : frame.duskMix, time, reduced);
        this.sconceLevels = states.map(state => state.level);
        const lights: LightSource[] = [
            ...this.opts.sconces.map((at, i) => ({
                id: `sconce-${i}`,
                x: at.x,
                y: at.y,
                radius: L.sconce.radius * (states[i]?.reach ?? 1),
                baseRadius: L.sconce.radius,
                colour: L.sconce.colour,
                strength: L.sconce.strength,
                level: states[i]?.level ?? 0,
            })),
            ...this.opts.stoves.map((at, i) => ({
                id: `stove-${i}`,
                x: at.x,
                y: at.y,
                radius: L.stove.radius,
                colour: L.stove.colour,
                strength: L.stove.strength,
                level: 1,
            })),
        ];
        this.map.update(ambient, day ? [] : presentLights(lights, frame.duskMix), time);
        this.last = {
            progress,
            minute: this.shown,
            phase: lightingPhaseAtMinute(this.shown),
            ambient,
            duskMix: frame.duskMix,
            sconces: [...this.sconceLevels],
            lightMap: this.map.report(),
        };
    }

    /**
     * The minute to show: the target itself while the day runs on (a service
     * moves it a fraction of a minute a frame), and an ease over `returnMs`
     * when it jumps (the lobby's day to a service's morning, last night to
     * the next day's morning). Reduced motion snaps.
     */
    private follow(target: number, time: number, snap: boolean): number {
        if (snap) {
            this.ease = null;
            return target;
        }
        if (!this.ease && Math.abs(target - this.shown) > L.jumpMinutes) this.ease = { from: this.shown, at: time };
        if (!this.ease) return target;
        const t = (time - this.ease.at) / L.returnMs;
        if (!(t < 1)) {
            this.ease = null;
            return target;
        }
        const k = t * t * (3 - 2 * t);
        return this.ease.from + (target - this.ease.from) * k;
    }

    report(): CafeLightReport | null {
        return this.last;
    }

    destroy(): void {
        this.map.destroy();
    }
}
