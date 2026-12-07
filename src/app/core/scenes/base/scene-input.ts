/**
 * Does `scene` take the player's input (`BaseScene.acceptsInput`)?
 *
 * Read off the scene rather than through an import of `BaseScene`, so the
 * walker and anything else that reads held keys can ask without loading
 * the scene base. A scene that does not say (a spec's stand-in, a scene
 * that is not a `BaseScene`) takes input: only a scene that says it is not
 * ready holds it back.
 */
export function sceneAcceptsInput(scene: unknown): boolean {
    return (scene as { acceptsInput?: unknown } | null | undefined)?.acceptsInput !== false;
}
