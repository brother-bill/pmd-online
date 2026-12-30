/**
 * Set to true in the `userData` of what the ambient occlusion pass must not
 * see (`stage-post.ts` says why), by a part that comes to a view's scene from
 * a chunk of its own and so is not on that view's `hiddenFromAo` list. All it
 * holds goes with it.
 */
export const HIDDEN_FROM_AO = 'hiddenFromAo';
