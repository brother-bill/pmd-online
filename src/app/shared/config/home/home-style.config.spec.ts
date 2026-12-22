import { describe, expect, it } from 'vitest';
import { lightingAtMinute } from '../../lib/lighting/lighting-clock';
import { BALANCE } from '../balance.config';
import { ambientAtHour, HOME_STYLE_LIST, HOME_STYLES, homeStyleAmbient, homeStyleSheets } from './home-style.config';
import { isSheetSwatch } from '../swatch-registry';
import { LIGHT_TINT } from '../room-effects.config';
import { SWATCH_FIT } from '../swatch-fit.config';

const blue = (colour: number) => colour & 0xff;
const red = (colour: number) => (colour >> 16) & 0xff;

describe('the interior ambient leans toward the hour outside (owner 2026-10-13)', () => {
    const house = homeStyleAmbient('house');

    it('is the style’s own tint at noon', () => {
        expect(ambientAtHour(house, lightingAtMinute(12 * 60))).toEqual(house);
    });

    it('is cooler and a little heavier at night, by no more than the tuning allows', () => {
        const night = ambientAtHour(house, lightingAtMinute(23 * 60));
        expect(blue(night.colour)).toBeGreaterThan(blue(house.colour));
        expect(red(night.colour)).toBeLessThan(red(house.colour));
        expect(night.alpha).toBeCloseTo(house.alpha + BALANCE.homeInterior.hourBias.nightAlpha);
    });

    it('never covers labels harder than the heaviest declared room light', () => {
        const cap = Math.max(...Object.values(LIGHT_TINT).map(tint => tint.alpha));
        for (const style of Object.values(BALANCE.homeInterior.styles)) {
            for (let hour = 0; hour < 24; hour++) {
                expect(ambientAtHour(style.ambient, lightingAtMinute(hour * 60)).alpha).toBeLessThanOrEqual(cap);
            }
        }
    });
});

describe('the styles\' still fallbacks (#4727)', () => {
    // A dome or a hut draws its still tile for real: neither has a sheet on
    // the CDN. So each tile has to be one the swatch grading would offer as
    // that surface, never one it calls unsuited (a cliff, open water).
    it('names a graded dungeon atlas, offered for that surface, at its authored variant', () => {
        for (const style of HOME_STYLE_LIST) {
            for (const section of ['wall', 'floor'] as const) {
                const ref = style[section];
                expect(ref.variant, `${style.id} ${section}`).toBe('0');
                const fit = ref.tileset ? SWATCH_FIT[ref.tileset] : undefined;
                expect(fit, `${style.id} ${section}: ${ref.tileset}`).toBeDefined();
                expect(fit?.[section], `${style.id} ${section}: ${ref.tileset}`).not.toBe('unsuited');
            }
        }
    });

    it('stands the dome and the hut on the floors the 3D room was judged with', () => {
        // docs/art/home-surfaces/styles/: the vault's grated floor and the
        // meadow's flowered cobbles failed; a re-pick needs a new capture.
        expect([HOME_STYLES.dome.wall.tileset, HOME_STYLES.dome.floor.tileset]).toEqual(['BuriedRelic2', 'MtSteel2']);
        expect([HOME_STYLES.hut.wall.tileset, HOME_STYLES.hut.floor.tileset]).toEqual(['PitfallValley1', 'MtSteel1']);
    });

    it('names no sheet for the dome or the hut: their tiles are their art (owner 2026-12-19, #7148 item 5)', () => {
        for (const style of [HOME_STYLES.dome, HOME_STYLES.hut]) {
            expect(isSheetSwatch(style.wall), style.id).toBe(false);
            expect(isSheetSwatch(style.floor), style.id).toBe(false);
        }
        expect(homeStyleSheets().sort()).toEqual([
            'Floor_Home_House.None',
            'Floor_Home_Tent.None',
            'Wall_Home_House.None',
            'Wall_Home_Tent.None',
        ]);
    });
});
