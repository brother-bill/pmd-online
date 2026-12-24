import type * as THREE from 'three';

/** The camp's scene, as much of it as the yard's pieces need (`Camp3dScene`). Imports nothing of the game's, so a service can name it. */
export interface CampStage {
    readonly scene: THREE.Scene;
    readonly field: { readonly worldPerPx: number; heightAt(xPx: number, yPx: number): number };
    readonly props: { editorYard(): { readonly layout: { readonly w: number; readonly h: number } | null; readonly origin: { readonly x: number; readonly y: number } } };
}
