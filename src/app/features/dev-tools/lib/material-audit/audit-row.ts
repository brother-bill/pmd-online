import { furnitureFamily, type FurnitureFamily } from '../../../../shared/config/furniture-family';
import { MATERIAL_AUDIT, MATERIAL_CLASSES, type MaterialClass } from '../../config/material-audit.config';
import { labToRgb, rgbToHex, type Rgb } from '../../../../shared/lib/color/cielab';
import { clusterSamples, type ClusterOptions } from './cluster';
import { classifyMaterial } from './material-class';

/**
 * One row of the material audit's `audit.json`: a furniture model, its
 * family, and the colors its albedo clustered into, each with the share of
 * the model it covers and the class `classifyMaterial` gave it.
 */

export interface MaterialAuditCluster {
    /** The cluster's center as sRGB, `#rrggbb`. */
    readonly hex: string;
    /** The center in CIELAB, one decimal. */
    readonly lab: { readonly L: number; readonly a: number; readonly b: number };
    /** Of the model's sampled pixels, 0 to 1, three decimals. */
    readonly share: number;
    readonly class: MaterialClass;
}

/**
 * A reader's correction, kept across runs (the capture copies a row's
 * override from the `audit.json` it replaces): a cluster's class by its
 * hex, and a note. Null until somebody writes one.
 */
export interface MaterialAuditOverride {
    readonly classes?: Readonly<Record<string, MaterialClass>>;
    readonly note?: string;
}

export interface MaterialAuditRow {
    readonly id: string;
    readonly family: FurnitureFamily | null;
    /** The tier file that was shot (`MATERIAL_AUDIT.tier`, or the one below it the library fell back to). */
    readonly tier: string | null;
    readonly file: string | null;
    /** Pixels sampled (both angles, the coverage edge left out). */
    readonly samples: number;
    /** Largest first; a cluster under `MATERIAL_AUDIT.sampling.minShare` is not listed. */
    readonly clusters: readonly MaterialAuditCluster[];
    readonly override: MaterialAuditOverride | null;
}

function round(value: number, places: number): number {
    const scale = 10 ** places;
    return Math.round(value * scale) / scale;
}

export interface MaterialAuditInput {
    readonly id: string;
    readonly tier: string | null;
    readonly file: string | null;
    /** The model's albedo samples, every angle's together (`maskedAlbedoSamples`). */
    readonly samples: readonly Rgb[];
}

/** Cluster and classify one model's samples into its row. */
export function materialAuditRow(input: MaterialAuditInput, options: ClusterOptions = MATERIAL_AUDIT.sampling): MaterialAuditRow {
    const clusters = clusterSamples(input.samples, options).map((cluster): MaterialAuditCluster => ({
        hex: rgbToHex(labToRgb(cluster.lab)),
        lab: { L: round(cluster.lab.L, 1), a: round(cluster.lab.a, 1), b: round(cluster.lab.b, 1) },
        share: round(cluster.share, 3),
        class: classifyMaterial(cluster.lab),
    }));
    return {
        id: input.id,
        family: furnitureFamily(input.id),
        tier: input.tier,
        file: input.file,
        samples: input.samples.length,
        clusters,
        override: null,
    };
}

/** A cluster's class as the reader left it: the override's, else the rule's. */
export function effectiveClass(row: Pick<MaterialAuditRow, 'override'>, cluster: MaterialAuditCluster): MaterialClass {
    const override = row.override?.classes?.[cluster.hex];
    return override && MATERIAL_CLASSES.includes(override) ? override : cluster.class;
}

/** The row's clusters of one class (after any override), largest first: the chips a sheet draws. */
export function clustersOfClass(row: MaterialAuditRow, material: MaterialClass): MaterialAuditCluster[] {
    return row.clusters.filter(cluster => effectiveClass(row, cluster) === material);
}
