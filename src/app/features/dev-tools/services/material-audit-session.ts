import type { ModelManifest } from '../../../shared/lib/graphics/model-tiers';
import { MATERIAL_AUDIT } from '../config/material-audit.config';
import { materialAuditRow, type MaterialAuditRow } from '../lib/material-audit/audit-row';
import { maskedAlbedoSamples } from '../lib/material-audit/cluster';
import type { NeutralShot } from '../lib/model-viewer/model-viewer-stage';

/**
 * The furniture material audit's page half (#4820, part 1): the model
 * viewer's stage on a canvas of its own, never shown, driven one furniture
 * id at a time by `__pmdTestApi.materialAudit` (dev or `debugHooks` only)
 * from `scripts/capture-furniture-material-audit.cjs`. Each capture shows
 * the id's desktop tier, shoots it on the neutral stage from the 3/4 and
 * the front angle (`captureNeutral`), clusters the albedo of both into its
 * audit row, and hands back the row with the lit shots as PNGs.
 *
 * The stage is a dynamic import, as the dialog's is (`model-viewer-chunk.spec.ts`):
 * nothing here loads three.js until a session opens.
 */

export interface MaterialAuditSessionDeps {
    readonly resolveUrl: (relative: string) => string;
    readonly manifest: () => Promise<ModelManifest | null>;
    /**
     * Shoot each model with its color grade (`FURNITURE_MATERIAL_GRADES`),
     * as a player sees it: the default. False shoots the files as they are,
     * the audit's "before".
     */
    readonly grades?: boolean;
}

export type MaterialAuditCapture =
    | {
          readonly ok: true;
          readonly row: MaterialAuditRow;
          /** PNG data URLs: the lit 3/4 and front shots, and the 3/4 albedo over black. */
          readonly images: { readonly threeQuarter: string; readonly front: string; readonly albedo: string };
      }
    | { readonly ok: false; readonly id: string; readonly reason: string };

export interface MaterialAuditSession {
    capture(id: string): Promise<MaterialAuditCapture>;
    close(): void;
}

/** RGBA rows, top down, as a PNG data URL. */
function toPng(rgba: Uint8Array, width: number, height: number): string {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return '';
    context.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    return canvas.toDataURL('image/png');
}

/** Both angles' albedo samples together, the cap shared between them. */
export function auditSamples(shots: readonly NeutralShot[]): ReturnType<typeof maskedAlbedoSamples> {
    const perShot = Math.ceil(MATERIAL_AUDIT.sampling.maxSamples / Math.max(1, shots.length));
    return shots.flatMap(shot => maskedAlbedoSamples(shot.albedoOnBlack, shot.albedoOnWhite, perShot));
}

export async function openMaterialAuditSession(deps: MaterialAuditSessionDeps): Promise<MaterialAuditSession> {
    const { ModelViewerThreeStage } = await import('../lib/model-viewer/model-viewer-stage');
    const canvas = document.createElement('canvas');
    let frameError: string | null = null;
    const stage = new ModelViewerThreeStage({
        canvas,
        resolveUrl: deps.resolveUrl,
        manifest: deps.manifest,
        ...(deps.grades === false ? { grades: {} } : {}),
        reducedMotion: true,
        onFrameError: error => {
            frameError = error instanceof Error ? error.message : String(error);
        },
        onContextLost: () => {
            frameError = 'context lost';
        },
    });
    stage.resize(MATERIAL_AUDIT.shotPx, MATERIAL_AUDIT.shotPx, 1);
    const angles = [MATERIAL_AUDIT.angles.threeQuarter, MATERIAL_AUDIT.angles.front];

    return {
        async capture(id: string): Promise<MaterialAuditCapture> {
            if (frameError) return { ok: false, id, reason: frameError };
            const shown = await stage.show({ id, tier: MATERIAL_AUDIT.tier, placed: false });
            if (shown.kind !== 'loaded') {
                const detail = shown.kind === 'missing' ? ` ${shown.urls.join(', ')}` : shown.kind === 'timeout' ? ` ${shown.url}` : '';
                return { ok: false, id, reason: `${shown.kind}${detail}` };
            }
            const shots = stage.captureNeutral(angles);
            if (shots.length !== angles.length) return { ok: false, id, reason: 'nothing stood to shoot' };
            const [threeQuarter, front] = shots;
            const row = materialAuditRow({ id, tier: shown.facts.tier, file: shown.facts.url, samples: auditSamples(shots) });
            return {
                ok: true,
                row,
                images: {
                    threeQuarter: toPng(threeQuarter.lit, threeQuarter.width, threeQuarter.height),
                    front: toPng(front.lit, front.width, front.height),
                    albedo: toPng(threeQuarter.albedoOnBlack, threeQuarter.width, threeQuarter.height),
                },
            };
        },
        close(): void {
            stage.dispose();
        },
    };
}
