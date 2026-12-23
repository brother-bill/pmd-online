/**
 * Ground a standing scenery model has taken (`CampScenery.keepOut`, #3519):
 * no tree, bush, rock, fern or flower of the forest is drawn with its foot
 * inside the circle, so an authored piece never stands in a procedural one.
 */
export interface FoliageKeepOut {
    readonly x: number;
    readonly z: number;
    readonly r: number;
}

/** A rock standing in for a solid scenery piece's model: its centre and the half of its box's narrow side, world units. */
export interface FoliageStandIn {
    readonly x: number;
    readonly z: number;
    readonly r: number;
}
