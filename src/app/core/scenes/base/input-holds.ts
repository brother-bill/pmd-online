/**
 * What keeps a map's walker from taking input, in closed words for the
 * in-game bug report ("I can't move in town" said nothing about why,
 * 2027-01-01). A scene that can answer has `inputHolds()`.
 *
 * - `chat`, `menu`, `map`, `card`: that surface owns the keys and the stick.
 * - `story`: a scripted scene. `leave`: on the way to another scene.
 * - `lock`: the walker's own `inputLocked`, with neither of those to explain it.
 * - `load`: the scene is not ready yet. `turn`: the turn-in-place hold is down.
 * - `other`: a subclass's own gate (a counter's list, the pond).
 */
export type InputHold = 'chat' | 'menu' | 'map' | 'card' | 'story' | 'leave' | 'lock' | 'load' | 'turn' | 'other';

/** `scene`'s holds now, none when its walker may walk; null for a scene that cannot say. */
export function readInputHolds(scene: unknown): readonly InputHold[] | null {
    const answers = scene as { inputHolds?: () => readonly InputHold[] } | null | undefined;
    return typeof answers?.inputHolds === 'function' ? answers.inputHolds() : null;
}
