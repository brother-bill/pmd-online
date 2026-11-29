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

    /** Who hears a visit start the moment it does (`onVisitStart`). */
    private readonly visitListeners = new Set<(scene: Scene | undefined) => void>();

    /**
     * `BaseScene.init` publishes every visit here, the incoming scene's,
     * before its preload and create.
     */
    setCurrentScene(scene: Scene | undefined) {
        this.scene.set(scene);
        for (const listener of [...this.visitListeners]) listener(scene);
    }

    /**
     * Hear every visit start SYNCHRONOUSLY, inside the incoming scene's
     * `init`, and return how to stop. For state that belongs to a visit and
     * has to be gone before the next visit's `create` reads it.
     *
     * An `effect` on `currentScene()` is too late for that: a 0 ms
     * transition inits and creates the next scene before the outgoing one
     * shuts down, and an effect runs whenever change detection next does.
     * The Landing's sea was still claimed when the square asked
     * `AmbienceService.placeMusic()` for its track, so the square played the
     * sea's music (owner playtest 2026-11-29).
     */
    onVisitStart(listener: (scene: Scene | undefined) => void): () => void {
        this.visitListeners.add(listener);
        return () => this.visitListeners.delete(listener);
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
