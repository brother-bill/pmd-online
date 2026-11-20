import { STAGE_SET_CAMERA, type StageSetCameraConfig } from '../../../shared/config/stage-set-camera.config';

/**
 * The model viewer's stage (Dev tools → Home and garden → Model viewer).
 * Free of three.js, as every config is. Lengths are world units: a yard
 * cell and a room cell are both 0.5 (`HOME_3D.cellWorld`, the camp's
 * 16 px cell at `CAMP_3D.worldPerPx`).
 */
export const MODEL_VIEWER = {
    /** One ground cell: the grid's pitch, and the highlighted cell under the model. */
    cellWorld: 0.5,
    /** The grid is at least this many cells across, and an even count so a cell sits on the origin. */
    minGridCells: 8,
    /** Cells of grid beyond the shown models on each side. */
    gridMarginCells: 2,
    /** Empty ground between the yard copy and the room fit, side by side. */
    pairGap: 0.5,
    /**
     * On load and on Reset view the camera stands where the sphere round the
     * shown models fills the narrower field of view this many times over
     * (`modelViewerFrame`): the whole model in frame, at any turn, with room
     * round it.
     */
    fitMargin: 1.15,
    /** The smallest sphere the camera frames: a seed is not blown up to fill the stage. */
    minFitRadius: 0.15,
    /** The stage camera's vertical field of view, degrees. */
    fovDeg: 40,
    /** One turntable press. It goes all the way round: a model is not a painted set. */
    turnStep: Math.PI / 4,
    turnSec: 0.3,
    /**
     * The stage-set camera's numbers with one stop (the turntable turns the
     * model instead) and a reach from a seed mound to a cave mouth.
     */
    camera: {
        ...STAGE_SET_CAMERA,
        stops: [0],
        startAzimuth: 0,
        startDistance: 4,
        minDistance: 0.3,
        maxDistance: 60,
        zoomPerPress: 0.5,
    } satisfies StageSetCameraConfig,
    /** The grid's lines and the origin cell's tint. */
    colors: { grid: 0x6b7a8f, gridCentre: 0xd8e0ec, cell: 0xffd76a },
    /** How strongly the origin cell shows through the ground. */
    cellOpacity: 0.35,
} as const;
