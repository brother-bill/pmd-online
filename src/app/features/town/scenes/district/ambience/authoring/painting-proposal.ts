import type { Scene, GameObjects } from 'phaser';
import type { ZoneRegistryEntry } from '../../../../../../shared/config/zones/zone-registry';
import { BALANCE } from '../../../../../../shared/config/balance.config';
import { PMD_INFO, PMD_GOLD } from '../../../../../../shared/config/ui-colours.config';
import type { ZoneAmbiencePolygon } from '../../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { proposeWater } from './water-proposal';
import type { WaterProposalOptions, WaterProposalResult } from './water-proposal';

/** Existing ZoneScene owns these fields. Read its loaded native art, never a
 * screenshot, graded frame, private fetch helper or scaled display surface.
 */
type PaintingScene = Scene & { row?: ZoneRegistryEntry; worldArt?: { below?: GameObjects.Image } };

export function readPaintingProposal(scene: Scene, options: WaterProposalOptions): WaterProposalResult {
    const { row, worldArt } = scene as PaintingScene;
    const failure = (issue: string): WaterProposalResult => ({ proposal: null, selectedPixels: 0, componentCount: 0, issues: [issue] });
    if (!row || !worldArt?.below) return failure('No active native zone painting.');
    const canvas = document.createElement('canvas');
    try {
        const source = worldArt.below.texture.getSourceImage() as HTMLImageElement | HTMLCanvasElement;
        if (!source) return failure('Native pixels are unreadable: missing image source.');
        const width = 'naturalWidth' in source ? source.naturalWidth : source.width;
        const height = 'naturalHeight' in source ? source.naturalHeight : source.height;
        const limits = BALANCE.zoneAmbience.limits;
        if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width > limits.maxPaintingDimension || height > limits.maxPaintingDimension || width * height > limits.maxPaintingPixels) return failure('Native painting exceeds contract dimensions.');
        canvas.width = width; canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return failure('Native pixels are unreadable: no canvas context.');
        // The loaded image must have CORS permission. SecurityError is a
        // diagnostic; never retry through an unapproved proxy or CDN write.
        context.drawImage(source, 0, 0);
        return proposeWater(row.slug, context.getImageData(0, 0, width, height), options);
    } catch {
        return failure('Native pixels are unreadable; check image CORS permission.');
    } finally {
        canvas.width = 0; canvas.height = 0;
    }
}

/** One removable graphics object; no atlas, particle pool or retained readback. */
export function previewProposal(scene: Scene, result: WaterProposalResult): () => void {
    const painting = (scene as PaintingScene).worldArt?.below;
    if (!result.proposal || !painting) return () => undefined;
    const graphics = scene.add.graphics();
    graphics.setPosition(painting.x - painting.displayOriginX, painting.y - painting.displayOriginY);
    graphics.setDepth(painting.depth + 1);
    const stroke = (ring: ZoneAmbiencePolygon) => {
        graphics.beginPath();
        graphics.moveTo(ring[0].x, ring[0].y);
        for (const point of ring.slice(1)) graphics.lineTo(point.x, point.y);
        graphics.closePath();
        graphics.strokePath();
    };
    for (const region of result.proposal.water) {
        graphics.lineStyle(1, Number.parseInt(PMD_INFO.slice(1), 16));
        stroke(region.outline);
        graphics.lineStyle(1, Number.parseInt(PMD_GOLD.slice(1), 16));
        for (const hole of region.holes ?? []) stroke(hole);
    }
    let removed = false;
    return () => { if (!removed) { removed = true; graphics.destroy(); } };
}
