import type * as THREE from 'three';

import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { PlotTap } from '../../services/plot-scene-source';
import type { Camp3dLampSource } from '../camp/camp-3d-lights';

/** What a click on the camp means with a Crafting Table in the yard: that table, where the ray meets it before any other of the yard's pieces and before anything of the camp's own, and else what it always meant. */
export interface YardPick {
    walkHit(ray: THREE.Raycaster): PlotTap | null;
}

/** The camp's scene, as much of it as the yard's pieces need (`Camp3dScene`). Imports types alone, so a service can name it. */
export interface CampStage {
    readonly scene: THREE.Scene;
    readonly field: { readonly worldPerPx: number; heightAt(xPx: number, yPx: number): number };
    readonly props: YardPick & { editorYard(): { readonly layout: Pick<RoomLayout, 'w' | 'h' | 'placed'> | null; readonly origin: { readonly x: number; readonly y: number } } };
    /** Stand another yard in it, until its own next frame; resolves once its models are there. */
    showYard(yard: RoomLayout): Promise<void>;
    /** The camp's few lights, for what gives light among them too. */
    readonly lamps: { yard: readonly Camp3dLampSource[]; handOut(): void };
    /** Absent while no Crafting Table stands there. */
    yardPick?: YardPick;
}
