import Phaser from 'phaser';
import type { CameraFadeEvents } from './camera-fade';

/**
 * The camera-fade event names, read off the real bundle here so
 * `camera-fade.ts` can stay `import type Phaser` only (a spec drives it with
 * plain strings against a camera double).
 */
export const CAMERA_FADE_EVENTS: CameraFadeEvents = {
    outComplete: Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE,
    inStart: Phaser.Cameras.Scene2D.Events.FADE_IN_START,
};
