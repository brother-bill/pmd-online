import type { WeatherType } from '../../../lib/turn-system';
import type { HudIconName } from '../../../../../shared/components/hud-icon/hud-icon.component';

/**
 * The pack key of a floor weather's NAME on the leader panel's weather chip
 * ("Hail", "Granizo", "あられ"). The store carries the bare type, which the
 * panel used to print as it was.
 */
export function weatherNameKey(type: WeatherType): string {
    return `dungeon.hud.weather.${type}`;
}

/**
 * The weather chip's drawing, by sky (integration pass, 2026-11-06: every
 * weather drew the sun, so a Hail or Sandstorm chip showed a sunny glyph
 * beside its word). Decorative like every HUD icon: the word names it.
 */
export const WEATHER_ICONS: Readonly<Record<WeatherType, HudIconName>> = {
    sunny: 'weather',
    cloudy: 'weather-cloud',
    rain: 'weather-rain',
    hail: 'weather-hail',
    snow: 'weather-hail',
    sandstorm: 'weather-sand',
    fog: 'weather-fog',
};

export function weatherIcon(type: WeatherType): HudIconName {
    return WEATHER_ICONS[type];
}
