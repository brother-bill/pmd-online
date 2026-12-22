import type { SeededLogBazaarStall } from '@singularity/pmd-contracts';
import type { EntityAction } from './entity-types';

/**
 * The prompts a run puts to the player that are answered yes or no. A null
 * answer is a prompt withdrawn unanswered (`LeaveAnswer`): the floor moved
 * on while it stood open.
 */
export type PlayerYesNoPrompt =
    | 'stairs'
    | 'hidden-stairs'
    | 'sealed-stairs'
    | 'leave-mission'
    | 'delivery'
    | 'ally-revive'
    | 'shop-sell';

/**
 * One command the turn engine accepted from the player (`TurnEngine.onPlayerInput`):
 * the leader's action at the prompt, or an answer to a prompt the run put to
 * them. A seeded attempt's input log is built from these (doc 87 §5.3,
 * SR-6, `seeded-input-recorder.ts`).
 */
export type PlayerInput =
    | { readonly kind: 'action'; readonly action: EntityAction }
    | { readonly kind: 'choice'; readonly prompt: PlayerYesNoPrompt; readonly answer: boolean | null }
    /** Learning a move with four known: the one forgotten, or null to keep them. */
    | { readonly kind: 'choice'; readonly prompt: 'learn-move'; readonly forget: string | null }
    /** An item stepped on with the bag full: the slot dropped for it, or null to leave it. */
    | { readonly kind: 'choice'; readonly prompt: 'full-bag'; readonly drop: number | null }
    /**
     * Kecleon's checkout: `ShopCheckoutChoice`'s three answers, spelled out
     * rather than imported, because `kecleon-shop.ts` reaches back into the
     * turn system. The engine hands a `ShopCheckoutChoice` to this field, so
     * a fourth answer there fails to compile until it is added here.
     */
    | { readonly kind: 'choice'; readonly prompt: 'checkout'; readonly answer: 'pay' | 'put-back' | 'steal' }
    /**
     * A Secret Bazaar keeper's sheet (doc 30 §1.3.2): the stall stepped up
     * to (`BazaarStallDef.key`, typed as the input log's stall so a new
     * keeper with no digit there fails to compile) and the offer taken there (`BazaarOffer.id`:
     * `heal`, `belly`, `escape`, `buy:<item>`, `swap:<slot>`, `sell:<slot>`),
     * or null when the player left the stall without one. The offer chosen,
     * not what it bought: Kecleon's checkout is kept the same way.
     */
    | { readonly kind: 'choice'; readonly prompt: 'bazaar'; readonly stall: SeededLogBazaarStall; readonly offer: string | null }
    /**
     * The Trawl omen's pick as a floor begins (doc 95 §4): the key of the
     * gathered item the leader kept, or null for "Keep none".
     */
    | { readonly kind: 'choice'; readonly prompt: 'trawl'; readonly keep: string | null };
