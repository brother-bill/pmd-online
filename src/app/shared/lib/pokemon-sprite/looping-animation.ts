/**
 * Does this animation loop on its own? The one rule, shared by the atlas
 * registration (`PokemonSpriteManager`), by a driver that substitutes one
 * animation for another (a looping Idle standing in for a one-shot Attack
 * must still END, or whatever waits on it waits forever), and by a 3D
 * billboard playing what the 2D body shows (`PmdBillboard.play`).
 *
 * Its own file, with no Phaser, so the lazy 3D chunks can read it.
 */
export function isLoopingAnimation(animName: string): boolean {
    return animName === '' || /idle|sleep|breathe/i.test(animName);
}
