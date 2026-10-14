import type Phaser from 'phaser';
import { mountPagedZoneAnimation } from '../../../shared/lib/zones/zone-paged-animation';
import type { AssetService } from '../../services/asset.service';
import type { ZoneRegistryEntry } from '../../../shared/config/zone-registry';
import { mountAnimLayer } from '../district/district-anim-layer';
import type { MountedAnimLayer } from '../district/district-anim-layer';
import { DISTRICT_DEPTHS } from '../district/district-plumbing';

/** Reuse the district sheet loader; the whole painting is this layer's region. */
export function mountZoneFrames(
    scene: Phaser.Scene,
    assets: AssetService,
    row: ZoneRegistryEntry,
    reducedMotion: boolean,
    isCurrent?: () => boolean,
): Promise<MountedAnimLayer | null> {
    const frames = row.frames;
    if (!frames) return Promise.resolve(null);
    if ('pages' in frames) return mountPagedZoneAnimation(scene, frames,
        key => assets.getAssetUrl(key), { reducedMotion, depth: DISTRICT_DEPTHS.below, isCurrent });
    return mountAnimLayer(scene, assets, `zone-${row.slug}`, {
        name: 'painting',
        image: frames.sheet,
        region: { x: 0, y: 0, w: frames.frameW, h: frames.frameH },
        texOffset: { dx: 0, dy: 0 },
        sheetSize: [frames.frameW, frames.frameH * frames.count],
        sheet: frames.sheet,
        frames: frames.count,
        frameLength: 1 / frames.fps,
    }, { fps: frames.fps, reducedMotion, depth: DISTRICT_DEPTHS.below });
}
