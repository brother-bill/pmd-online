import type { ThemeTag } from '../../../../../../shared/config/dungeon-registry';
import type { GateTranslate } from '../../dungeon-select-dialog/gate-rows';

/**
 * What kind of place a dungeon is, in words (owner 2026-12-24): "Kind of
 * place: ice, forest". Its theme tags, which are also what decides the
 * materials under it (`haulPoolByBand`), in the crafting window's own words
 * for them, so a recipe that says "ice dungeons" names the places that say
 * "ice" here. '' for a place with no tags.
 */
export function placeKindLine(t: GateTranslate, themeTags: readonly ThemeTag[]): string {
    if (themeTags.length === 0) return '';
    return t('set_out.detail.glance.part', {
        label: t('set_out.detail.kind'),
        value: themeTags.map(tag => t(`story.crafting.biome.${tag}`)).join(', '),
    });
}
