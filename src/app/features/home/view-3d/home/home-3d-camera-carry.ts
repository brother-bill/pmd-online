import { Injectable } from '@angular/core';

import type { Home3dStageCameraState } from './home-3d-stage-camera';

/** One mounted view's camera, read as it stands, and the room it frames. */
type CameraSource = () => { readonly room: string; readonly state: Home3dStageCameraState };

/**
 * The room's camera across a Decorate swap (owner 2026-12-19: "when
 * switching from different views, I see the camera jitter somewhere else
 * for a moment and then it rotates back into the same view it was on
 * before").
 *
 * Walk mode and the docked editor are two `Home3dViewComponent`s, and each
 * builds its own `Home3dStageCamera`. A swap takes one down and mounts the
 * other under the held picture (`View3dHandoverService`), so the incoming
 * camera used to start at its defaults (the config's distance, the room's
 * center, and in walk mode `enter()` from overhead) and ease back to where
 * the player already was. Each mounted view now `attach`es its camera here;
 * the one going leaves its last state behind, and the one coming up under a
 * swap's hold `take`s it and `resume`s from it.
 *
 * Only a camera framing the same room is handed on. What is kept is taken
 * once: the next mount reads it whether or not it uses it, so a view opened
 * from 2D later never resumes an old swap's camera.
 */
@Injectable({ providedIn: 'root' })
export class Home3dCameraCarry {
    private readonly live: CameraSource[] = [];
    private kept: ReturnType<CameraSource> | null = null;

    /** A mounted view's camera; the returned call keeps its last state as the view goes. */
    attach(source: CameraSource): () => void {
        this.live.push(source);
        return () => {
            const at = this.live.indexOf(source);
            if (at < 0) return;
            this.live.splice(at, 1);
            this.kept = source();
        };
    }

    /**
     * The camera a view mounting now carries on from: one still mounted (the
     * outgoing view, when it has not gone yet), else the last one kept, if
     * it framed `room`. Clears what was kept.
     */
    take(room: string): Home3dStageCameraState | null {
        const source = this.live[this.live.length - 1];
        const found = source ? source() : this.kept;
        this.kept = null;
        return found?.room === room ? found.state : null;
    }
}
