import type Phaser from 'phaser';
import { Scenes } from '../../shared/enums/scenes';
import type { Rgb } from '../../shared/lib/lighting/light-map';
import type { ZoneNightReport } from '../../features/town/scenes/zone/zone-night';

/** One lava surface sprite the zone's lava renderer named for its region. */
export interface ZoneNightLavaLayer {
    readonly region: string;
    /** Its atlas frame, `<row>:<index>`: index 0 is the still frame reduced motion holds. */
    readonly frame: string;
    readonly visible: boolean;
}

/** What the light map holds at one painting point (white is the art as painted). */
export interface ZoneNightSample {
    readonly x: number;
    readonly y: number;
    readonly light: Rgb;
}

export interface ZoneNightObservation {
    readonly scene: string;
    readonly slug: string;
    /** Phaser's own loop counter when this was read; a later read with a higher one saw later frames. */
    readonly loopFrame: number;
    /** `ZoneScene.nightReport()`, copied: the mood, the ambient, each light's level, the lamps and the map. */
    readonly report: ZoneNightReport;
    readonly lava: readonly ZoneNightLavaLayer[];
    readonly samples: readonly ZoneNightSample[];
}

type ZoneLike = Phaser.Scene & {
    row?: { slug?: string };
    nightReport?(): ZoneNightReport | null;
    nightSample?(x: number, y: number): Rgb | null;
};

/**
 * The live Friend Area's night, copied out (parent #4613): its report
 * (`ZoneScene.nightReport`), the frame each lava surface shows, and the light
 * map at the points asked for. Reads only; nothing here can mount, move or
 * release an object, and it carries no gameplay or player state. Null off a
 * live zone, or on a zone with no night (not a light-map visit).
 */
export function observeZoneNight(
    scene: Phaser.Scene | undefined, points: readonly { readonly x: number; readonly y: number }[] = [],
): ZoneNightObservation | null {
    const zone = scene as ZoneLike | undefined;
    const slug = zone?.row?.slug;
    if (!zone || !slug || zone.scene.key !== Scenes.Zone || !zone.scene.isActive()) return null;
    const report = zone.nightReport?.();
    if (!report) return null;
    const prefix = `${slug}:lava:`;
    const lava = zone.children.list
        .filter((object): object is Phaser.GameObjects.Sprite => object.name.startsWith(prefix) && 'frame' in object)
        .map(sprite => ({ region: sprite.name.slice(prefix.length), frame: String(sprite.frame.name), visible: sprite.visible }));
    const samples = points.flatMap(({ x, y }) => {
        const light = zone.nightSample?.(x, y);
        return light ? [{ x, y, light: { r: light.r, g: light.g, b: light.b } }] : [];
    });
    return {
        scene: zone.scene.key, slug, loopFrame: zone.game?.loop?.frame ?? 0,
        // A plain copy: the report is numbers, strings and arrays of them.
        report: JSON.parse(JSON.stringify(report)) as ZoneNightReport,
        lava, samples,
    };
}
