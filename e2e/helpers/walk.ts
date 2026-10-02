// Keep existing e2e imports stable; the shared library owns the implementation.
export {
    type Point,
    INPUT_STEP_PX,
    playerPos,
    requirePlayerPos,
    walkerRested,
    nextFrame,
    waitForPlayerControl,
    walkTo,
    leanInto,
    type Leg,
    walkRoute,
    walkIntoExit,
} from '@singularity/pmd-capture/automation';
