import type { SpriteVariantSource } from '../../../shared/lib/sprites/sprite-variant';

/**
 * What a cast member's look is read from beyond its species and shiny flag:
 * the form it arrived as, the forme it is kept in (with the moves that keep
 * it), its altcolor look, a Spinda's spots and its gender. `spriteVariantFor` reads them
 * for the body and `speakerOf` for the face.
 */
export type StoryCastCoat = Pick<SpriteVariantSource, 'arrivedAs' | 'forme' | 'moves' | 'look' | 'spotSeed' | 'gender'>;
