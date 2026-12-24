import type { Object3D } from 'three';

/** A stretch of the ground, meters from the yard's middle. */
export interface YardBox {
    readonly minX: number;
    readonly minZ: number;
    readonly maxX: number;
    readonly maxZ: number;
}

export interface YardPlot {
    /** A cell of the camp's own grid is a meter of the packs', so that a Pokémon is as large beside them as indoors. */
    readonly w: number;
    readonly d: number;
    /** Where nothing can be put: the house, the garden's beds and whatever else already stands there. */
    readonly taken: readonly YardBox[];
    /** The camp round it as it looks now, to stand it in; its maker's to free. */
    readonly around?: () => YardScenery | null;
}

export interface YardScenery {
    readonly group: Object3D;
    /** What of it only fills the view: no soft shadows are worked out for it. */
    readonly far: readonly Object3D[];
    dispose(): void;
}
