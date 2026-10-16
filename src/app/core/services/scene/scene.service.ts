import { Injectable, signal, untracked } from '@angular/core';
import type { Scene } from 'phaser';

@Injectable({
    providedIn: 'root',
})
export class SceneService {
    /**
     * Every `setCurrentScene` is a change, even with the same object: Phaser
     * restarts a scene on the SAME instance, and a visit owner (the bulletin
     * board's Partner reaction) has to re-check on that re-entry. A consumer
     * that only cares about the key derives it in a `computed`, which
     * dedupes on its own.
     */
    private readonly scene = signal<Scene | undefined>(undefined, { equal: () => false });

    /** The live Phaser scene; read it in a template, `computed` or `effect`. */
    readonly currentScene = this.scene.asReadonly();

    setCurrentScene(scene: Scene | undefined) {
        this.scene.set(scene);
    }

    /**
     * A snapshot, never a dependency: inside a `computed` or `effect` this
     * read does not subscribe it to scene changes (read `currentScene()`
     * for that), so the many imperative callers stay imperative.
     */
    getCurrentScene(): Scene | undefined {
        return untracked(this.scene);
    }
}
