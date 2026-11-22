import { BALANCE } from '../../config/balance.config';
import type { ZoneRegistryEntry, ZoneTag } from '../../config/zones/zone-contract';
import { lightingSpanAtMinute, mixTint } from '../lighting/lighting-clock';
import type { LightingPhase } from '../lighting/lighting-clock';
import type { LightingProfile } from '../lighting/lighting.types';
import type { ZoneAmbienceBiome, ZoneAmbienceSpec, ZoneMood } from './zone-ambience-contract';

/**
 * A habitat tag's mood, in PRIORITY order: a row tagged `cave` and `arena`
 * is underground, `ice` and `mountain` alpine. The order runs from the most
 * defining habitat (under the sea, inside a volcano, under the ground) to
 * the most general. Tags that name no habitat (`arena`, `day`, `evening`,
 * `night`, `intro-candidate`) are absent and never decide.
 */
const TAG_MOODS: readonly (readonly [ZoneTag, ZoneMood])[] = [
    ['sea', 'underwater'], ['volcano', 'volcanic'], ['cave', 'underground'],
    ['ice', 'alpine'], ['mountain', 'alpine'], ['sky', 'alpine'],
    ['desert', 'arid'], ['badlands', 'arid'],
    ['swamp', 'eerie'], ['ruins', 'eerie'],
    ['beach', 'coastal'], ['island', 'coastal'],
    ['forest', 'forest'],
    ['plains', 'temperate'], ['pond', 'temperate'], ['lake', 'temperate'], ['river', 'temperate'], ['camp', 'temperate'],
];

/** An authored biome override's mood: the boss arenas carry only `arena` as a tag, and their biome says more. */
const BIOME_MOODS: Readonly<Record<ZoneAmbienceBiome, ZoneMood>> = {
    forest: 'forest', ice: 'alpine', desert: 'arid', swamp: 'eerie', volcano: 'volcanic',
    cave: 'underground', plains: 'temperate', beach: 'coastal', sky: 'alpine', relic: 'eerie',
};

/**
 * The mood a zone's night is graded in: the sidecar's own `mood`, else its
 * authored `biome` override, else the row's habitat tags (`TAG_MOODS`), else
 * `temperate`. The grades are the night renderer's; this only names one.
 */
export function zoneMoodFor(
    row: Pick<ZoneRegistryEntry, 'tags'>,
    spec?: Pick<ZoneAmbienceSpec, 'mood' | 'biome'> | null,
): ZoneMood {
    if (spec?.mood) return spec.mood;
    if (spec?.biome) return BIOME_MOODS[spec.biome];
    for (const [tag, mood] of TAG_MOODS) if (row.tags.includes(tag)) return mood;
    return 'temperate';
}

/** One of a mood's four grades (`BALANCE.zoneNight.moods`). */
export type ZoneMoodGradeName = 'dawn' | 'day' | 'dusk' | 'night';

/** A mood's four multiply colours, 0xrrggbb. */
export type ZoneMoodGrade = Readonly<Record<ZoneMoodGradeName, number>>;

/** A mood's grades as `BALANCE` tunes them. */
export function zoneMoodGrade(mood: ZoneMood): ZoneMoodGrade {
    return BALANCE.zoneNight.moods[mood];
}

/** The grade a town keyframe stands for in a zone (`BALANCE.zoneNight.phaseGrades`). */
export function zoneGradeOfPhase(phase: LightingPhase): ZoneMoodGradeName {
    return BALANCE.zoneNight.phaseGrades[phase];
}

/**
 * A zone's light-map ambient at `minute` (fractional New York civil minutes,
 * cyclic): the mood's grade for the keyframe the town is easing FROM, mixed
 * toward the next keyframe's on the town's own eased span
 * (`lightingSpanAtMinute`). The same span the sky reads, so a zone's night
 * falls on the town's minutes and never runs ahead of it. A profile that is
 * always daytime (the player's setting) is the mood's day grade.
 */
export function zoneMoodAmbientAt(mood: ZoneMood, minute: number, profile: Pick<LightingProfile, 'alwaysDaytime'> = {}): number {
    const grade = zoneMoodGrade(mood);
    if (profile.alwaysDaytime || !Number.isFinite(minute)) return grade.day;
    const { from, to, mix } = lightingSpanAtMinute(minute);
    const frames = BALANCE.lighting.keyframes;
    return mixTint(grade[zoneGradeOfPhase(frames[from].phase)], grade[zoneGradeOfPhase(frames[to].phase)], mix);
}
