import type { WeatherType } from '../../../../lib/dungeon/turn-system';

/**
 * The pack key of a floor weather's NAME on the leader panel's weather chip
 * ("Hail", "Granizo", "あられ"). The store carries the bare type, which the
 * panel used to print as it was.
 */
export function weatherNameKey(type: WeatherType): string {
    return `dungeon.hud.weather.${type}`;
}
