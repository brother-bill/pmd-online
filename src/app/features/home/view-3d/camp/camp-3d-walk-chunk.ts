/**
 * What the walk's first paint never draws, in a lazy chunk of its own rather
 * than the camp's, which asks for it right after that paint: the hover
 * outline's hull and ring (`ObjectOutline`, `Camp3dScene.outlineLayer`), and
 * the dig target, the watering and the emote particles
 * (`Camp3dScene.walkEffectsLayer`), and a click's wider hit on a way off
 * the camp (`camp3dExitAt`) with the ground march under every click
 * (`camp3dGroundAt`), and the pointing hand over what a click would use
 * (`Camp3dWalkHover`): none of them draws, and the curtain is still down
 * when this lands (`Camp3dScene.walkPick`).
 */
export { camp3dExitAt } from './camp-3d-exit-hit';
export { camp3dGroundAt } from './camp-3d-walk-pick';
export { campOutline, compileWalkLooks } from './camp-3d-walk-looks';
export { Camp3dWalkHover } from './camp-3d-walk-hover';
export { campWalkEffects } from './camp-3d-walk-effects';
