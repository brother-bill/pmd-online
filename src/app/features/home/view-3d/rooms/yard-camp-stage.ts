import type * as THREE from 'three';

import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { Camp3dLampSource } from '../camp/camp-3d-lights';

/** The Crafting Table a ray from the lens meets before any other of the yard's pieces: its id, and how far off it is met. */
export type YardTables = (ray: THREE.Ray) => { readonly id: string; readonly distance: number } | null;

/** The camp's scene, as much of it as the yard's pieces need (`Camp3dScene`). Imports types alone, so a service can name it. */
export interface CampStage {
    readonly scene: THREE.Scene;
    readonly field: { readonly worldPerPx: number; heightAt(xPx: number, yPx: number): number };
    readonly props: { editorYard(): { readonly layout: Pick<RoomLayout, 'w' | 'h' | 'placed'> | null; readonly origin: { readonly x: number; readonly y: number } } };
    /** Stand another yard in it, until its own next frame; resolves once its models are there. */
    showYard(yard: RoomLayout): Promise<void>;
    /** The camp's few lights, for what gives light among them too. */
    readonly lamps: { yard: readonly Camp3dLampSource[]; handOut(): void };
    /** What of the yard's pieces a click on the camp may mean; null while none stand there. */
    yardTables: YardTables | null;
}
