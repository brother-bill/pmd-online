import type Phaser from 'phaser';
import { mountPagedZoneAnimation } from '../../../shared/lib/zones/zone-paged-animation';
import type { AssetService } from '../../services/asset.service';
import type { ZoneRegistryEntry } from '../../../shared/config/zone-registry';
import { mountAnimLayer } from '../district/district-anim-layer';
import { liveZoneAnimation } from '../../../shared/lib/zones/live-zone-animation';
import type { LiveZoneAnimation } from '../../../shared/lib/zones/live-zone-animation';
import { DISTRICT_DEPTHS } from '../district/district-plumbing';

/** Reuse the district sheet loader; the whole painting is this layer's region. */
export async function mountZoneFrames(
    scene: Phaser.Scene,
    assets: AssetService,
    row: ZoneRegistryEntry,
    reducedMotion: boolean | (() => boolean),
    isCurrent?: () => boolean,
    onLayer?: (visible: boolean) => void,
): Promise<LiveZoneAnimation | null> {
    const frames = row.frames;
    if (!frames) return null;
    const readMotion = typeof reducedMotion === 'function' ? reducedMotion : () => reducedMotion;
    const live = liveZoneAnimation(scene, {
        reducedMotion: readMotion, isCurrent,
        onLayer: layer => onLayer?.(!!layer),
        load: async (signal, current) => {
            if ('pages' in frames) return mountPagedZoneAnimation(scene, frames,
                key => assets.getAssetUrl(key), { reducedMotion: false, depth: DISTRICT_DEPTHS.below, signal, isCurrent: current });
            const layer = await mountAnimLayer(scene, assets, `zone-${row.slug}`, {
                name: 'painting', image: frames.sheet,
                region: { x: 0, y: 0, w: frames.frameW, h: frames.frameH },
                texOffset: { dx: 0, dy: 0 }, sheetSize: [frames.frameW, frames.frameH * frames.count],
                sheet: frames.sheet, frames: frames.count, frameLength: 1 / frames.fps,
            }, { fps: frames.fps, reducedMotion: false, depth: DISTRICT_DEPTHS.below, signal, isCurrent: current });
            if (!layer) return null;
            let held = false;
            return { ...layer, setReducedMotion: (reduced: boolean) => {
                if (reduced) layer.sprite.stop().setFrame(0);
                else if (held) layer.sprite.play(`district:zone-${row.slug}:painting@${frames.fps}`);
                held = reduced;
            } };
        },
    });
    await live.ready;
    return live;
}
