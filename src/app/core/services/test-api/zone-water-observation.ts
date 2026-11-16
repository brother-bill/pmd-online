import type Phaser from 'phaser';
import { Scenes } from '../../../shared/enums/scenes';
import type { LightingFrame } from '../../../shared/lib/lighting/lighting.types';
import type { ZoneAmbienceDiagnostics } from '../../../features/town/lib/zones/zone-ambience-contract';

export interface ZoneWaterLayerObservation {
    region: string;
    texture: string;
    /** The atlas is still registered with this game's texture manager. */
    textureLive: boolean;
    frame: string;
    x: number;
    y: number;
    width: number;
    height: number;
    depth: number;
    visible: boolean;
    tint: number;
}

export interface ZoneWaterObservation {
    scene: string;
    slug: string;
    /** Phaser's own loop counter when this was read; a later read with a higher one saw later frames. */
    loopFrame: number;
    ambience: ZoneAmbienceDiagnostics | null;
    painting: { texture: string; x: number; y: number; width: number; height: number; depth: number; visible: boolean; tint: number } | null;
    lighting: Pick<LightingFrame, 'tint' | 'duskMix' | 'nightStrength'> | null;
    water: ZoneWaterLayerObservation[];
    spray: { total: number; visible: number };
}

type ZoneLike = Phaser.Scene & {
    row?: { slug?: string };
    worldArt?: { below?: Phaser.GameObjects.Image };
    ambienceDiagnostics?(): ZoneAmbienceDiagnostics | undefined;
    outdoorLightingFrame?(): LightingFrame;
};

/**
 * What the live zone has on its display list for water, copied out: the
 * renderer's own named sprites, their atlas frames and the painting they sit
 * on. Reads only; nothing here can mount, move or release an object, and it
 * carries no gameplay or player state.
 */
export function observeZoneWater(scene: Phaser.Scene | undefined): ZoneWaterObservation | null {
    const zone = scene as ZoneLike | undefined;
    const slug = zone?.row?.slug;
    if (!zone || !slug || zone.scene.key !== Scenes.Zone || !zone.scene.isActive()) return null;
    const prefix = `${slug}:water:`;
    const layers = zone.children.list.filter((object): object is Phaser.GameObjects.Sprite =>
        object.name.startsWith(prefix) && 'frame' in object);
    const atlases = new Set(layers.map(sprite => sprite.texture.key));
    const spray = zone.children.list.filter((object): object is Phaser.GameObjects.Sprite =>
        'frame' in object && atlases.has((object as Phaser.GameObjects.Sprite).texture.key) &&
        String((object as Phaser.GameObjects.Sprite).frame.name) === 'spray');
    const diagnostics = zone.ambienceDiagnostics?.();
    const below = zone.worldArt?.below;
    const lighting = zone.outdoorLightingFrame?.();
    return {
        scene: zone.scene.key,
        slug,
        loopFrame: zone.game.loop.frame,
        ambience: diagnostics ? { ...diagnostics, issues: [...diagnostics.issues] } : null,
        painting: below ? {
            texture: below.texture.key, x: below.x, y: below.y, width: below.frame.width, height: below.frame.height,
            depth: below.depth, visible: below.visible, tint: below.tintTopLeft,
        } : null,
        lighting: lighting ? { tint: lighting.tint, duskMix: lighting.duskMix, nightStrength: lighting.nightStrength } : null,
        water: layers.map(sprite => ({
            region: sprite.name.slice(prefix.length),
            texture: sprite.texture.key,
            textureLive: zone.textures.exists(sprite.texture.key),
            frame: String(sprite.frame.name),
            x: sprite.x, y: sprite.y, width: sprite.frame.width, height: sprite.frame.height,
            depth: sprite.depth, visible: sprite.visible, tint: sprite.tintTopLeft,
        })),
        spray: { total: spray.length, visible: spray.filter(sprite => sprite.visible).length },
    };
}

/** Which of these water atlases this game still holds; any other key is not ours to report. */
export function liveZoneWaterTextures(game: Phaser.Game | undefined, keys: readonly string[]): boolean[] | null {
    if (!game) return null;
    return keys.map(key => key.startsWith('__zone-water-') && game.textures.exists(key));
}
