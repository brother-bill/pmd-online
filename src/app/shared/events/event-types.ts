import type { DungeonGenerationResult } from '../types/dungeon-generation';
import type { ScreenFlashPreset } from '../lib/rendering/screen-flash';
import type { ExclusiveType } from '../config/exclusive-items/exclusive-effects';
import type { LevelUpSummary } from '../types/level-up';

export const AppEvents = {
    DUNGEON_GENERATED: 'dungeon-generated',
    DUNGEON_CHANGED: 'DUNGEON_CHANGED',
    POKEMON_CHANGED: 'pokemon-changed',
    PLAY_ANIMATION: 'play-animation',
    PLAY_PARTICLE: 'play-particle',
    /** Head/body/tail beam along a line (doc 30 §3.3) — see PLAY_BEAM below. */
    PLAY_BEAM: 'play-beam',
    PLAY_BATTLE_SFX: 'play-battle-sfx',
    ENTITY_DAMAGED: 'entity-damaged',
    ENTITY_DEFEATED: 'entity-defeated',
    ITEM_PICKED_UP: 'item-picked-up',
    MONSTER_HOUSE_TRIGGERED: 'monster-house-triggered',
    /** Unpaid goods left the shop (doc 30 §1.3): the scene pours the Kecleon
     *  wave in, swaps to the boss track, and MP tells the host. */
    KECLEON_THEFT: 'kecleon-theft',
    ITEM_THROWN: 'item-thrown',
    PEER_ITEM_HIT: 'peer-item-hit',
    /**
     * A Reviver Seed is being spent on a DOWNED teammate (doc 10 §5) — from
     * the bag's picker, or thrown onto the tile they fell on. The engine
     * cannot send an intent (or refund one), so it asks the scene, which owns
     * the bag half of the deal: it spends the seed, submits the intent, and
     * puts the seed back if the host refuses.
     */
    PEER_REVIVE_REQUEST: 'peer-revive-request',
    PEER_ATTACK_HIT: 'peer-attack-hit',
    ITEM_GIVEN: 'item-given',
    /** A held item left its holder's hand (taken into the bag, or eaten); see its payload. */
    ITEM_TAKEN: 'item-taken',
    HELD_ITEM_STICKY: 'held-item-sticky',
    ITEM_DROPPED: 'item-dropped',
    ITEM_STAT_BOOST: 'item-stat-boost',
    ITEM_IQ_GAIN: 'item-iq-gain',
    /** One of OUR team grew a level or more (never a peer's or a foe's):
     *  the HUD's level-up panel pops (owner brief 2026-11-04). */
    LEVEL_UP: 'level-up',
    TRAP_TRIGGERED: 'trap-triggered',
    /** A trap was seen WITHOUT going off (Trap Seer, Trap Avoider, a
     *  floater), or laid in plain sight (Toxic Debris) — the scene draws it
     *  exactly like a triggered one. */
    TRAP_REVEALED: 'trap-revealed',
    /** A trap is off the floor for good (Trap Buster smashed it) — the scene
     *  takes its sprite away. A sprung trap does NOT send this: it stays
     *  armed and fires again for whoever steps on it next. */
    TRAP_DESTROYED: 'trap-destroyed',
    /** A trap with a use limit sprang for the last time (the Summon Trap,
     *  `BALANCE.trapSummonUses`) and is off the floor: the scene takes its
     *  sprite away. Unlike TRAP_DESTROYED it is not reported to the party as
     *  a smash: the spring that spent it is already on the wire, and the
     *  shared ledger counts it to the same answer. */
    TRAP_SPENT: 'trap-spent',
    /** Floor items were destroyed by something that is NOT a pick-up (the
     *  Pokémon trap turning them into enemies, an explosion's blast) —
     *  re-render, and in a party claim the tiles so they vanish for
     *  everyone. */
    FLOOR_ITEMS_CONSUMED: 'floor-items-consumed',
    FLOOR_ADVANCED: 'floor-advanced',
    /** A floor is staged and fading in — the HUD's title card (doc 30 §1.7). */
    FLOOR_CARD: 'floor-card',
    /** Full-screen impact flashes, guarded by the reduced-motion setting. */
    SCREEN_FLASH: 'screen-flash',
    /** A hidden staircase came into view (doc 30 §1.3) — draw it. */
    HIDDEN_STAIRS_REVEALED: 'hidden-stairs-revealed',
    /** The player accepted the hidden staircase: detour to the secret room. */
    HIDDEN_STAIRS_TAKEN: 'hidden-stairs-taken',
    /** A Key turned a sealed staircase: detour to the chamber (doc 30 §1.3.3). */
    SEALED_STAIRS_TAKEN: 'sealed-stairs-taken',
    RETURN_TO_HUB: 'return-to-hub',
    /** Reopen the frozen-run review (bulletin board Expeditions tab). */
    OPEN_EXPEDITION_REVIEW: 'open-expedition-review',
    /** The board's seeded-run notice (doc 87 §4.4): the square opens the gate on that run's row. */
    OPEN_SEEDED_ENTRY: 'open-seeded-entry',
    SUSPEND_RUN: 'suspend-run',
    /** Ground menu → Party → Switch: hand the input to a party ally (doc 30 §1.5). */
    SWITCH_DUNGEON_LEADER: 'switch-dungeon-leader',
    /** Ground menu → Party → Send home, confirmed: a member leaves for storage (owner 2026-12-29). */
    SEND_MEMBER_HOME: 'send-member-home',
    /** Ground menu → Moves → Link: chain a move slot into the next (doc 30 §1.6). */
    TOGGLE_MOVE_LINK: 'toggle-move-link',
    /** Ground menu → Moves → Reorder: step a leader move up or down (owner 2026-12-04). */
    MOVE_MOVE_SLOT: 'move-move-slot',
    /** Ground menu → Moves → Link: link any two moves, the second brought under the first (owner 2026-12-10). */
    LINK_MOVES: 'link-moves',
    MISSION_CLIENT_REACHED: 'mission-client-reached',
    /** A chat line landed (doc 23) — scenes float a bubble over the speaker. */
    CHAT_BUBBLE: 'chat-bubble',
} as const;

export interface EventMap {
    [AppEvents.MISSION_CLIENT_REACHED]: {
        missionId: string;
        kind: 'rescue' | 'deliver';
        satisfied: boolean;
    };
    [AppEvents.DUNGEON_GENERATED]: { dungeon: DungeonGenerationResult };
    [AppEvents.DUNGEON_CHANGED]: { mapName: string };
    /**
     * `spots` is sent only for a species with a spot pattern (Spinda): the
     * seed its leader is painted from, or null for the stock spots.
     */
    [AppEvents.POKEMON_CHANGED]: { pokemonId: string; variantId: string; spots?: number | null };
    [AppEvents.PLAY_ANIMATION]: { animationName: string; direction: string };
    [AppEvents.PLAY_PARTICLE]: {
        key: string;
        /** Played when `key` resolves to no sheet (doc 30 §1.7). */
        fallbackKey?: string;
        /**
         * A BEAM to draw instead of `fallbackKey`'s type burst when `key`
         * resolves to no sheet (doc 30 §3.3, A5): Electric is a `Lightning`
         * bolt, not a puff. Carried on the particle event because "did the
         * manifest have that sheet" is answered per client, at render time —
         * a peer replaying our move must be free to answer it differently.
         */
        beamFallback?: {
            key: string;
            from?: { x: number; y: number };
            to?: { x: number; y: number };
            column?: boolean;
        };
        direction?:
            | 'down'
            | 'down-right'
            | 'right'
            | 'up-right'
            | 'up'
            | 'up-left'
            | 'left'
            | 'down-left';
        durationMs?: number;
        mode?: 'once' | 'for' | 'to';
        distanceTiles?: number;
        worldX?: number;
        worldY?: number;
        targetWorldX?: number;
        targetWorldY?: number;
        /** Mode `to`: how many times its usual speed the shot flies; 1 when absent (`partner-pace.ts`). */
        pace?: number;
    };
    /**
     * A beam from one tile to another (`beam/manifest.json`, doc 30 §3.3):
     * Tail on `from`, Body along the line, Head on `to`.
     *
     * Geometry is in GRID TILES and nothing else — the same rule
     * `MoveVfxHit` follows, so the payload is compact on the wire and a
     * peer can replay it without owning any of our sprites. `key` is the
     * manifest beam key (`Lightning`, `Column_Blue`, `Beam_Pink`, …).
     *
     * Both tiles are OPTIONAL, and what fills them in is the scene (A5):
     *  - no `to` → the scene's own player tile, the same anchor rule
     *    `PLAY_PARTICLE` already follows for a payload with no position.
     *  - no `from` → straight up from `to` by `COLUMN_LIFT_TILES`, i.e. the
     *    vertical `Column_*` shaft. `column: true` says that is deliberate.
     * `resolveBeamGeometry()` (sheets/column-vfx.ts) is the ONE reader of
     * those rules — scenes call it rather than re-deriving them.
     */
    [AppEvents.PLAY_BEAM]: {
        key: string;
        from?: { x: number; y: number };
        to?: { x: number; y: number };
        /** Draw straight down onto `to` — an arrival/departure column, or
         *  Thunder's strike from above (doc 30 §3.3). */
        column?: boolean;
        /** The sheets carry no timing; omit to take the renderer's rate. */
        fps?: number;
        /** Loop the layers this long before removing (0/absent = one cycle). */
        holdMs?: number;
        /** Reduced motion: hold THIS frame still for `holdMs` instead of
         *  animating — a column shortened to a single flash (A5). */
        flashFrame?: number;
    };
    /** Combat audio cues, mapped to sound/battle/DUN_*.mp3 by BattleSfxService. */
    [AppEvents.PLAY_BATTLE_SFX]: {
        kind: 'use' | 'hit' | 'miss' | 'critical';
        moveName?: string;
        /** Type effectiveness of the hit (>1 super, <1 NVE, 0 immune). */
        effectiveness?: number;
    };
    [AppEvents.ENTITY_DAMAGED]: {
        entityId: string;
        damage: number;
        remainingHp: number;
        /** Delay VISUAL feedback (damage number) this long — projectile
         *  travel time, so numbers appear on impact, not on resolve. */
        visualDelayMs?: number;
        /** How many times its usual speed the number floats; 1 when absent (`partner-pace.ts`). */
        pace?: number;
            /** Authoritative echo of a hit resolved elsewhere — render only,
         *  NEVER re-report to the host (that would double-apply damage). */
        replicated?: boolean;
        /** Dealt by a trap nobody could see when it was stepped on. No
         *  handler reads it since no hit turns a calm shopkeeper (owner
         *  2026-12-29); kept while his answer about a blast in plain sight,
         *  which angers him in the originals, is open. */
        hiddenTrap?: boolean;
    };
    [AppEvents.ENTITY_DEFEATED]: { entityId: string; defeatedBy: string };
    [AppEvents.ITEM_PICKED_UP]: {
        x: number;
        y: number;
        itemKey: string;
        count: number;
        /** Exact find-item objective instance, when this was its staged item. */
        missionId?: string;
        /** It lay on this player's floor alone (`TileState.hasItem.own`): a party has nothing to claim. */
        own?: true;
    };
    [AppEvents.MONSTER_HOUSE_TRIGGERED]: { x: number; y: number };
    /** Poké value of the goods walked off with (the run-end penalty rides it). */
    [AppEvents.KECLEON_THEFT]: { value: number };
    /** Arc/pierce throw visual (doc 06 §3.6): scene tweens the item sprite. */
    [AppEvents.PEER_ITEM_HIT]: {
        peerEntityId: string;
        itemKey: string;
        /**
         * This hit carries the item that left OUR bag (doc 39 §3.1, #6482):
         * the first supportive hit of a throw we resolved ourselves. A co-op
         * refund for a hit that never reached the floor host pays back only
         * a marked one. Absent on a second teammate down a piercing line,
         * and beside a host-resolved throw, whose own intent carries it.
         */
        fromBag?: true;
    };
    /**
     * Spend `itemKey` to bring `peerId` back (doc 10 §5). `thrown` only
     * changes the line in the log — the intent, the spend and the refund are
     * the same three steps whichever way the seed got there.
     */
    [AppEvents.PEER_REVIVE_REQUEST]: {
        peerId: string;
        itemKey: string;
        thrown?: boolean;
    };
    /**
     * Our own move landed on another player's mirror (a heal, a stat
     * change, a spar's hit, friendly fire). The mirror is cosmetic —
     * presence re-clamps its HP — so the scene routes the whole hit to the
     * OWNING client, same owner-authority rule as a thrown item.
     */
    [AppEvents.PEER_ATTACK_HIT]: {
        peerEntityId: string;
        moveName?: string;
        /** The hit as the wire names it (`PeerHit`, the multiplayer protocol). */
        hit: {
            damage: number;
            status?: string[];
            crit?: boolean;
            eff?: number;
            boosts?: Record<string, number>;
            cured?: string[];
            heal?: number;
            formeAfter?: string;
            warp?: boolean;
            typeShift?: ExclusiveType;
            stockpile?: number;
            grudge?: boolean;
        };
    };
    [AppEvents.ITEM_THROWN]: {
        itemKey: string;
        from: { x: number; y: number };
        to: { x: number; y: number };
        pierce: boolean;
        /** The bodies' tiles it hits on the way, in flight order (`ItemThrowVisual.hits`). */
        hits?: { x: number; y: number }[];
        /** Scene registers its flight so effects and floor drops wait for landing. */
        animate?: (animation: Promise<void>) => void;
    };
    /** A held item was equipped in-dungeon (doc 06 §3.5); scene persists it. */
    [AppEvents.ITEM_GIVEN]: {
        targetId: string;
        itemKey: string;
        returnedItemKey: string | null;
    };
    /**
     * A held item left its holder's hand in-dungeon: taken back into the bag
     * (ticket #3111, the mirror of `ITEM_GIVEN`), or used up by an Item
     * Master ally (IQ), shaken loose onto the floor by a Trip Trap (an
     * ally's hand; #5850), or taken by a foe's Magician or Pickpocket
     * (#6486, part 13). The scene persists the empty slot to the holder's
     * roster entry (never in a dojo bout, whose entrants are copies). Without that the item would still be on the roster, and
     * every floor rebuild would hand it out again.
     */
    [AppEvents.ITEM_TAKEN]: {
        /** 'player' for the leader, otherwise the ally's roster id. */
        targetId: string;
        /** The item that left the hand: into the bag, eaten, or dropped. */
        itemKey: string;
    };
    /**
     * A held item got stuck, or came unstuck (doc 30 §1.4). The Sticky Trap
     * and the Cleanse Orb both raise it and the scene persists the flag to
     * the holder's roster entry, exactly like `ITEM_GIVEN` persists the item
     * itself — that immediacy is what makes stickiness survive a reload, a
     * collapse and a sync without a second field in the run quicksave.
     */
    [AppEvents.HELD_ITEM_STICKY]: {
        /** 'player' for the leader, otherwise the ally's roster id. */
        targetId: string;
        sticky: boolean;
    };
    /** A stack landed on a floor tile: a full-bag swap (doc 06 §3.1), a
     *  scatter, a throw, a shop ware; see its fields. */
    [AppEvents.ITEM_DROPPED]: {
        x: number;
        y: number;
        itemKey: string;
        /** Stack size laid down; absent reads as 1. In a party this is what
         *  teammates materialize, so a swapped-out pile of 12 must say 12. */
        count?: number;
        /** Applied FROM a peer's itemDropped event — don't echo it back. */
        replicated?: boolean;
        /** Kecleon checkout restored this ware through the shop protocol. */
        shopReturn?: boolean;
        /**
         * A thrown item a remote teammate caught (doc 06 §3.6): the entity
         * id of their mirror. The drop replicates with them named, and their
         * client picks it up — see `ItemUseHandler.catchThrow`.
         */
        catcherEntityId?: string;
        /**
         * The item left OUR bag to make this drop (doc 39 §3.1, #6482): the
         * full-bag swap, the leader's Trip-trap fall, a thrown item's landing
         * or hand-off, the debug drop. A co-op refund for a drop that never
         * reached the floor host reads it, and pays back only a marked drop.
         * Absent on a drop that never was ours or was already paid for: the
         * Collector's box, a sold ware, an ally's or a foe's Trip-trap fall,
         * a shop return, a replicated drop.
         */
        fromBag?: true;
        /**
         * The floor made it: what a beaten foe left (a box, a Poké pile, the
         * item it carried), or a floor item laid down again. Absent, it is a
         * player's goods, and a party applies the trade table and the daily
         * limit to it (`multiplayer/lib/party-goods.ts`, doc 100 §4.8).
         */
        spawned?: true;
    };
    /** A vitamin's permanent boost landed (doc 06 §4); scene persists it
     *  to the eater's roster entry so it survives the run. */
    [AppEvents.ITEM_STAT_BOOST]: {
        entityId: string;
        stat: 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed' | 'maxHp';
        amount: number;
    };
    /** A Gummi was eaten in-dungeon (doc 16); scene persists the
     *  type-derived IQ gain to the eater's roster entry. */
    [AppEvents.ITEM_IQ_GAIN]: { entityId: string; itemKey: string };
    [AppEvents.LEVEL_UP]: LevelUpSummary;
    [AppEvents.TRAP_TRIGGERED]: { x: number; y: number; trapType: string };
    [AppEvents.TRAP_REVEALED]: { x: number; y: number; trapType: string };
    [AppEvents.TRAP_DESTROYED]: { x: number; y: number; trapType: string };
    [AppEvents.TRAP_SPENT]: { x: number; y: number; trapType: string };
    [AppEvents.FLOOR_ITEMS_CONSUMED]: {
        tiles: {
            x: number;
            y: number;
            itemKey: string;
            count: number;
            own?: true;
            /** The ally whose Pickup put it in its own hand; absent when it went anywhere else. */
            holderId?: string;
        }[];
        /** A wild Pokémon took them, so nobody on the team received anything. */
        byWild?: true;
        /** `pickup`: an ally's Pickup ability took them, or a wild the
         *  leader can see picked one up (a pickup, with its sound).
         *  `unseen-pickup`: a wild out of the leader's sight picked one up,
         *  so it leaves the floor without a sound. `reinforcement`: a
         *  Pokémon trap turned them into Pokémon, and nobody picked anything
         *  up. `blast`: an explosion destroyed them. */
        cause: 'pickup' | 'unseen-pickup' | 'reinforcement' | 'blast';
    };
    [AppEvents.FLOOR_ADVANCED]: {
        floor: number;
        /** Down a Pitfall, not by the stairs. */
        fell?: true;
    };
    /** Arrival on a floor: the name and depth the card announces. */
    [AppEvents.FLOOR_CARD]: { dungeonName: string; floor: number };
    [AppEvents.SCREEN_FLASH]: { preset: ScreenFlashPreset };
    [AppEvents.HIDDEN_STAIRS_REVEALED]: { x: number; y: number };
    [AppEvents.HIDDEN_STAIRS_TAKEN]: { floor: number };
    [AppEvents.SEALED_STAIRS_TAKEN]: { floor: number };
    [AppEvents.RETURN_TO_HUB]: Record<string, never>;
    [AppEvents.OPEN_EXPEDITION_REVIEW]: Record<string, never>;
    [AppEvents.OPEN_SEEDED_ENTRY]: { mode: 'daily' | 'weekly' };
    /** Rest: park the run (quicksave) and return home; resume from the board. */
    [AppEvents.SUSPEND_RUN]: Record<string, never>;
    /**
     * Mid-dungeon leader switch: `allyId` is the ally's ROSTER id, which is
     * also its entity id. The scene runs the guard again before acting —
     * the menu's grey-out and this event can both go stale in the turn it
     * takes the player to press the button.
     */
    [AppEvents.SWITCH_DUNGEON_LEADER]: { allyId: string };
    /** `allyId` is the member's body, as above; the scene asks its guard again. */
    [AppEvents.SEND_MEMBER_HOME]: { allyId: string };
    /**
     * Flip the link between move slot `index` and the one after it
     * (doc 30 §1.6). The engine owns the flags and re-validates the toggle —
     * a chain over `BALANCE.maxLinkedMoves` comes back refused — so this
     * carries the gap, and `memberId`, the party member whose moves these
     * are (absent: the leader). Arranging links costs no turn.
     */
    [AppEvents.TOGGLE_MOVE_LINK]: { index: number; memberId?: string };
    /**
     * Step move slot `index` of `memberId` (absent: the leader) one place up
     * (-1) or down (+1), its linked chain with it (`moveSlot`). The engine
     * owns the moveset, its PP and its links, and refuses a step off the
     * end. Free, and no turn.
     */
    [AppEvents.MOVE_MOVE_SLOT]: { index: number; step: -1 | 1; memberId?: string };
    /**
     * Link move slot `first` of `memberId` (absent: the leader) with slot
     * `second`, wherever they are (`TurnEngine.linkMoves`): the second
     * move's chain moves to sit under the first's, then the two link. The
     * engine re-validates and spends the Link Box. No turn.
     */
    [AppEvents.LINK_MOVES]: { first: number; second: number; memberId?: string };
    /** Chat bubble over a speaker: 'self' or a peer id (doc 23 §2).
     *  Text is display-ready (filtered/translated); '' = glyph-only line.
     *
     *  `emoteId` (doc 23 §11) names an `emote-registry.ts` row when the line
     *  is an emote. A scene with a sprite for the speaker PERFORMS it — the
     *  body animation, the portrait bubble or the PMD particle — and one
     *  without falls back to bubbling `text`, which for an emote is its
     *  name. The field is optional precisely so every existing listener
     *  keeps working unchanged: an emote degrades to a chat bubble, never
     *  to nothing. */
    /**
     * A line or an emote to float over `speakerId` ('self' or a peer id).
     * `emoteId` asks the scene to PERFORM it (doc 23 §11.3); `announce` is
     * what the scene that performs it says to a screen reader, since an
     * emote is no longer a chat line (owner 2026-12-03).
     */
    [AppEvents.CHAT_BUBBLE]: { speakerId: string; text: string; emoteId?: string; announce?: string };
}

export interface TypedEventEmitter<T> {
    emit<K extends keyof T>(event: K, args: T[K]): boolean;
    on<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    off<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    once<K extends keyof T>(event: K, fn: (args: T[K]) => void): this;
    removeAllListeners<K extends keyof T>(event?: K): this;
}
