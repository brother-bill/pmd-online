import { isConvertedFurniture, isReplacedFurniture } from './furniture-old.config';
import type { StatusType } from '../types/status';
import type { IndefiniteArticle } from '../lib/items/indefinite-item';
import type { TypeName } from '@pkmn/data';
import { BALANCE } from './balance.config';
import { CRAFT_RECIPES } from './craft-recipes.config';
import type { BerryGuard } from '../lib/berry-guards/berry-guards';
import { DEPOSIT_BOXES } from './deposit-box.config';
import { TREASURE_BOX, registryItemId } from './treasure-box.config';
import type { EvolutionBand } from './evolution-band.config';
import { EXCLUSIVE_ITEM_DEFS } from './exclusive-items/exclusive-item-defs';
import { describeExclusiveItem } from './exclusive-items/exclusive-effect-text';
import type { EosExclusiveItem } from './exclusive-items/exclusive-item-source';
import { COMPOST_ITEM_ID, LUCKY_CHARM_ITEM_ID, SHOVEL_ITEM_ID } from './flower-genetics';
import { CRAFTING_TABLE_ID, FURNITURE_PIECES, furniturePrice, getFurnitureDef, type FurnitureDef } from './furniture-registry';
import { SWATCH_LIST, getSwatchDef, swatchPrice, swatchTexture } from './swatch-registry';

/**
 * Data-driven item registry (design doc 06). Effects execute through the
 * item-use-handler executor; textures are CDN-verified (audit-item-assets).
 *
 * TEXTURE NOTE: textures follow PMDODump's own item→sprite assignments
 * (RawAsset/Item, 287 sprites, mirrored to the CDN item/ prefix). The five
 * berries PMDO draws no sprite for (Pecha, Cheri, Chesto, Rawst, Aspear) wear
 * their own PixelLab icons, styled after Berry_Oran (2026-12-07; they wore
 * another berry's picture before, berry-seed-icons.spec.ts).
 * scripts/audit-item-assets.ts verifies every referenced texture exists.
 */

export type PermanentStat = 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed' | 'maxHp';

export type RoomEffect =
    | 'reveal-map'
    | 'confuse-foes'
    | 'warp-foes'
    | 'hold-foes'
    /** Slumber Orb: every foe in the room falls asleep. */
    | 'sleep-foes'
    | 'team-speed'
    /** All-Protect Orb: the whole team gets the Protect state for its duration. */
    | 'team-protect'
    /**
     * Invisify Orb (doc 30 §1.1, G4d): the whole team drops out of every
     * enemy's target SEARCH for a while. Team-wide rather than user-only,
     * like `team-protect` and for the same reason — a leader nobody can see
     * standing beside a partner everybody can is not an invisibility, it is
     * a way to get your partner killed.
     */
    | 'team-invisible';

/**
 * The combat stats an item may move on the PMD stage scale (0–20, neutral
 * 10). Speed is deliberately absent: it is not a stage here but a travel
 * LEVEL (`DEFAULT_PMD_STAT_STAGES.speed` is 1, not 10) which replicates as a
 * step rather than a stage — see `CombatResolver.stepTravelSpeed`. An item
 * that wants to change it uses the `travel-speed` effect below.
 */
export type StageStat = 'atk' | 'def' | 'spAtk' | 'spDef';

export type ItemEffect =
    | { kind: 'heal-hp'; amount: number }
    /**
     * `maxBellyRaise`: eaten with the belly already FULL, the run's max belly
     * grows by this much for the rest of the expedition, never past
     * `BALANCE.maxBellyCeiling` (Explorers of Sky's apples, owner 2026-12-06).
     * Never permanent: the run store starts every run at its base again.
     * `raisesAlways`: the raise happens however full the belly was, and
     * before the refill, so the eater ends full at the new max. Explorers
     * of Sky's `TryIncreaseBelly` raises max belly for a restore of 999
     * whatever the belly (pret/pmd-sky `asm/overlay_29_0231516C.s` from
     * L2055; the Huge and Golden Apples are its 999 callers,
     * `src/overlay_29_0231CBC8.c` L360-L368, L432-L434), #6317,
     * `docs/audit/belly-costs.md` row 13.
     */
    | { kind: 'heal-belly'; amount: number; grimyRisk?: boolean; maxBellyRaise?: number; raisesAlways?: boolean }
    | { kind: 'restore-pp'; amount: number | 'all' }
    /** `guard`: what the berry leaves on its eater, so the cured condition cannot land again for a while (doc 07 §6). */
    | { kind: 'cure-status'; statuses: StatusType[] | 'all'; guard?: BerryGuard }
    | { kind: 'apply-status'; status: StatusType }
    | { kind: 'damage'; amount: number }
    | { kind: 'warp' }
    | { kind: 'permanent-stat'; stat: PermanentStat; amount: number }
    | { kind: 'level-change'; delta: number }
    /**
     * Violent / Vile Seed: move the target's PMD stat stages (0–20, neutral
     * 10) for the rest of the floor. `delta` applies to every stat in
     * `stats`, so one seed can raise (or drop) a matched pair the way the
     * source game's do — and a single-stat item is just a one-entry list.
     */
    | { kind: 'stat-stage'; stats: readonly StageStat[]; delta: number }
    /**
     * Quick Seed: raise ONE Pokémon's travel speed, the single-target twin of
     * the All-Mach Orb's `team-speed`. A separate kind rather than a stage
     * because PMD speed is a level, not a stage (see `StageStat`).
     */
    | { kind: 'travel-speed' }
    | { kind: 'revive'; full?: boolean }
    | { kind: 'escape' }
    | { kind: 'room-effect'; effect: RoomEffect }
    | { kind: 'teach-move'; move: string }
    // Gummi → IQ (doc 16): type gummis carry `gummiType` (gain is type-derived
    // vs the eater), special gummis carry a `flat` amount (Wonder +15, Nectar +10),
    // and the Rainbow Gummi `allTypes`: a Gummi of every type, so the eater
    // gets the best type-derived gain (`iqGainFor`). `belly` is what it
    // restores eaten in a dungeon when that is not `GUMMI_DUNGEON_BELLY`.
    | { kind: 'iq-gain'; gummiType?: TypeName; flat?: number; allTypes?: true; belly?: number }
    | { kind: 'held' }
    /**
     * Cleanse Orb (doc 30 §1.4): unsticks every pile in the bag AND every
     * held item the team is wearing. Nothing else in the game clears
     * `sticky`, so this orb is the whole answer to a Sticky Trap — and for
     * the held half not even walking the run out helps, since a stuck held
     * item rides home on its holder's roster entry.
     */
    | { kind: 'cleanse-sticky' }
    /**
     * The Key (doc 30 §1.3.3). Used at a SEALED STAIRCASE, not from the bag:
     * the tile handler spends it when the leader steps onto one, and using
     * it from the bag says so instead of doing nothing. A verb of its own
     * rather than `none` because doc 30's audit called keys "enum only" —
     * the whole defect was an item nothing read.
     */
    | { kind: 'sealed-key' }
    /**
     * A deposit box (doc 30 §1.3.4). Opened by Xatu at the hub; using it in
     * a dungeon names who opens it. Same reasoning as `sealed-key`.
     */
    | { kind: 'deposit-box' }
    /**
     * The Link Box (owner, 2026-09-22). Spent in the MOVES menu, not from the
     * bag: linking two move slots in a dungeon takes one box
     * (`BALANCE.linkBoxRequiredInDungeon`), and using it from the bag says so
     * instead of doing nothing — the `sealed-key` treatment, for the same
     * reason. Breaking a link gives nothing back.
     */
    | { kind: 'link-box' }
    /**
     * The Tunnel Wand: breaks the straight line of breakable walls its user
     * faces, up to the first wall that will not break, open ground or the
     * map's border (`digTunnel`, the turn engine's one wall-break path).
     * Spent only when it broke something.
     */
    | { kind: 'tunnel' }
    /**
     * An Egg (doc 91 §6, §8). It is walked, never used: carried through a
     * dungeon in the bag it counts steps toward hatching, and using it from
     * the bag says so instead of doing nothing (the `sealed-key` treatment).
     */
    | { kind: 'egg' }
    /**
     * An Explorers of Sky exclusive item (doc 88 §3). It works from the bag
     * by being there, never by being used, so using it says so and keeps
     * the item and the turn (the `egg` treatment). What it does is the row's
     * `exclusive.effect`, which the engine reads from the bag once that
     * effect's kind is wired (`EXCLUSIVE_EFFECT_KINDS_WIRED`).
     */
    | { kind: 'exclusive' }
    /**
     * A lookalike item (doc 06 §3.12, #6643): Explorers of Sky's pun on a real
     * item, which wears that item's icon and Info text and does something
     * else. A kind of its own, with one `variant` per novel effect, so that
     * no reader keyed on an existing kind (`pp-restore.ts`, the juice bar,
     * `reviveFromHeldSeed`, `itemRevivesTeammate`, the town's Gummi and TM
     * uses) ever picks one up by accident. The executor runs none of them
     * yet (`executeEffect`'s default branch): each variant's effect lands in
     * a block of its own, and no lookalike can be found until then.
     */
    | ({ kind: 'lookalike' } & LookalikeEffect)
    | { kind: 'none' };

/**
 * What a lookalike really does, one variant per effect nothing else in the
 * game has (doc 06 §3.12). The numbers are Explorers of Sky's.
 *
 * - `hurt-eater` (Oren Berry): the eater takes `damage`.
 * - `species-pp` (Mix Elixir): restores every move's PP, but only for a
 *   Pokémon of `species`; anyone else drinks it for nothing.
 * - `species-iq` (Gravelyrock): food for anyone, restoring `belly` (Sky's
 *   Fullness +11) and raising max Belly by `maxBellyRaise` when eaten with
 *   the Belly full; eaten by one of `species`, it also raises IQ by `iq`.
 * - `sob-endure` (Gone Pebble): the user breaks down in tears, then Endures.
 * - `see-ya-warp` (Via Seed): the eater says "See-ya!" and warps away.
 * - `reviser` (Reviser Seed): revives a fainted Pokémon that knows Item
 *   Master, which then faints laughing; the seed becomes a Plain Seed.
 * - `dough` (Dough Seed): more Poké on the next floor, never in Aegis Cave.
 */
export type LookalikeEffect =
    | { variant: 'hurt-eater'; damage: number }
    | { variant: 'species-pp'; species: readonly string[] }
    | { variant: 'species-iq'; species: readonly string[]; iq: number; belly: number; maxBellyRaise: number }
    | { variant: 'sob-endure' }
    | { variant: 'see-ya-warp' }
    | { variant: 'reviser' }
    | { variant: 'dough' };

export type LookalikeVariant = LookalikeEffect['variant'];

/**
 * A lookalike's disguise and its truth (doc 06 §3.12). The player always
 * sees the pun name, with the real item's icon (`texture`, copied from the
 * counterpart's row) or a contributed near copy of it (`icon`), and the real item's Info text followed by "...?"
 * (`describeItem`). Explorers of Sky has no identify mechanic, so nothing
 * in the game ever says what it really does: `truth` is read by the wiki
 * and by nothing else.
 */
export type LookalikeDef = LookalikeDisguise & {
    /**
     * Its own bag and floor icon (`item/<name>.None.png`), drawn ahead of
     * `texture` in `itemIconChain`: a subtly different copy of the
     * counterpart's sprite, as Explorers of Sky draws its lookalikes. Drawn
     * by painnodanna, a player, and posted to the game's Discord on
     * 2026-12-16 (`docs/art/lookalikes/README.md`). `texture` stays the
     * counterpart's, so a 404 or a slow CDN still shows the disguise.
     * Absent for a lookalike nobody has drawn yet: it wears `texture` alone.
     */
    icon?: string;
};

/** What a lookalike pretends to be, and what it really does. */
type LookalikeDisguise =
    | {
          /** The registry row it imitates; `describeItem` borrows its Info text. */
          of: string;
          /** What it really does, in our own words. The wiki's alone. */
          truth: string;
      }
    | {
          /**
           * The item it imitates, which this game does not have (the
           * No-Stick Cap): its name for the wiki's "Looks like".
           */
          looksLike: string;
          /** That item's Info text, written in our own words (no Explorers of Sky text). */
          disguise: string;
          /** What it really does, in our own words. The wiki's alone. */
          truth: string;
      };

export type ItemCategoryId =
    | 'food'
    | 'berry'
    | 'seed'
    | 'orb'
    | 'drink'
    | 'held'
    | 'tm'
    | 'throwable'
    /**
     * A key: something spent on a THING rather than swallowed. The Key that
     * opens a sealed staircase (doc 30 §1.3.3) and the Link Box that joins
     * two move slots (owner, 2026-09-22) are both this shape — its own
     * category rather than `throwable` (which would drop it in handfuls of
     * three, `rollItemCount`) or `held` (which would offer it to a team
     * member as equipment): a Key is spent on a DOOR, a Link Box on a pair of
     * moves, and neither of the existing categories describes a thing like
     * that.
     */
    | 'key'
    /**
     * A deposit box (doc 30 §1.3.4) — carried out of the dungeon and opened
     * by Xatu at the hub, never used from the bag. The legacy
     * `ItemCategory.Box` enum member has been waiting for this since before
     * the registry was data-driven.
     */
    | 'box'
    /**
     * Home furniture, wallpapers and floors (doc 22 §5.1). Ordinary items in
     * every respect — bag, storage, Kecleon buy-back, the market — so no
     * system needs a special case; the *placement* data lives beside them in
     * `furniture-registry.ts` / `swatch-registry.ts`.
     */
    | 'furniture'
    /**
     * Crafting stock (doc 53 §1): gathered, bought or crafted, and SPENT at
     * a station. Never used from the bag, never thrown, never held.
     */
    | 'material'
    /**
     * A thing you own that lets you DO something (doc 53 §1). It gates a
     * verb and is never consumed: the Watering Can at a flower, the Saw and
     * Hammer a recipe names.
     */
    | 'tool'
    /**
     * An Egg (doc 91 §3.4, §8): one bag slot, one copy, never sold, traded,
     * sent by Post Vault or listed. Its details (species, steps, arrival)
     * are not the item's: they live in the `eggs` record on
     * `pmdTownRecords`, which the bag's `egg` row must agree with
     * (`eggRecordOf`). A category of its own so every `Record` over
     * categories (trade, bag sort, the shop's kind label) has to decide it.
     */
    | 'egg'
    /**
     * An Explorers of Sky exclusive item (doc 88 §3): it works from the bag,
     * and is never held, thrown, eaten, sold or stocked by a shop. One copy
     * per bag slot (doc 88 §6). The rows are `EXCLUSIVE_ITEM_DEFS`, built
     * from the source table (`exclusive-item-defs.ts`).
     */
    | 'exclusive';

/**
 * A family of minimap markers a held item can show on UNEXPLORED ground
 * (doc 06 §3.7). Deliberately NOT a marker list of everything the minimap
 * draws: `stairs` is absent on purpose, and the reasoning is in the X-Ray
 * Specs row below.
 *
 * `buried` is the one family with no walked-to form: an item buried in a
 * wall is never on the map without a held item that reveals it, explored
 * ground or not, because walking past a wall does not show what is in it.
 * `traps` is half like it (the Goggle Specs, doc 06 §3.14): a trap the floor
 * has given up shows on walked-to ground as before, and one nobody has
 * found shows only while the leader's reveals include `traps`.
 */
export type MinimapReveal = 'items' | 'foes' | 'buried' | 'traps';

const NO_REVEALS: readonly MinimapReveal[] = [];

export interface HeldBonuses {
    atk?: number;
    def?: number;
    spAtk?: number;
    spDef?: number;
    /** Statuses this held item blocks (doc 07 immunity hook). */
    immuneStatuses?: StatusType[];
    /** Friend Bow: additive recruit-chance bonus (doc 03). */
    recruitBonus?: number;
    /** Joy Ribbon: XP gained per point of damage taken (doc 06 §2). */
    xpFromDamage?: number;
    /**
     * X-Ray Specs: minimap marker families the LEADER holding this sees
     * through unexplored ground (doc 06 §3.7), and through walls for
     * `buried`. Read through
     * `minimapRevealsFor()` — never by reaching into `held` at a draw site.
     */
    revealsOnMap?: readonly MinimapReveal[];
    /**
     * Farsight Specs: the leader holding this can zoom the dungeon camera
     * (doc 06 §3.8). Read through `canZoomDungeon()`, which is also where
     * `BALANCE.dungeonZoomRequiresSpecs` is consulted — a caller that tests
     * this flag itself has bypassed the switch.
     */
    dungeonZoom?: boolean;
    /**
     * Pierce Band: every item this Pokémon THROWS travels the whole line,
     * hitting each target on it, even ammunition that does not pierce on its
     * own. Read in `ItemUseHandler.throwItem` alongside the item's own
     * `throwable.pierce` and the Pierce Hurler IQ skill — the three are ORed,
     * so the band is a permanent version of a skill some members have.
     */
    thrownPierce?: boolean;
    /**
     * Pierce Band: the share of extra damage this Pokémon's thrown items do
     * for each level it has above `BALANCE.pierceBandThrowFromLevel`. Read by
     * `thrownItemDamage()` through `heldBonuses()`, so Klutz turns it off.
     */
    thrownDamagePerLevel?: number;
    /**
     * Stamina Band: steps on the belly drain's table while the LEADER holds
     * it (`BALANCE.bellyDrainStepScales`, negative = slower). Read through
     * `heldBellyDrainSteps()`; the turn engine sums it with Energy Saver's,
     * a hearty café meal's and Gluttony's (#6317, Explorers of Sky's index).
     */
    bellyDrainSteps?: number;
    /**
     * Scope Lens (doc 06 §3.14): added to the holder's crit chance on its own
     * attacks (`BALANCE.scopeLensCritBonus`). Read by
     * `CombatResolver`'s crit roll through `heldBonuses()`, so Klutz turns it
     * off. It moves the threshold of the one draw and draws nothing more.
     */
    critBonus?: number;
    /**
     * Weather Band (doc 06 §3.14): the floor's weather chip (sandstorm, hail,
     * snow) passes the holder by, as a Rock type's sandstorm does. Read by
     * the turn engine's `chipImmune` and the status panel through
     * `heldBonuses()`, so Klutz turns it off.
     */
    weatherProof?: true;
    /**
     * Gaggle Specs (a lookalike, doc 06 §3.12): foes pick the Pokémon
     * holding it as their target before anyone else, below a decoy and
     * never an Invisible holder. Read in `EnemyAI.findTarget` through
     * `heldBonuses()`, so Klutz turns it off.
     */
    foesTargetFirst?: true;
    /**
     * No-Slip Cap (a lookalike, doc 06 §3.12): while a team member holds it,
     * items in the bag turn sticky one at a time as the floor goes on, at
     * `BALANCE.noSlipCapStickyChancePerTurn` a personal turn. Read in
     * `TurnEngine.rollNoSlipCap` through `heldBonuses()`.
     */
    bagTurnsSticky?: true;
    /**
     * Y-Ray Specs (a lookalike, doc 06 §3.12): marker families the LEADER
     * holding this can no longer see on the minimap, explored ground or not.
     * The opposite of `revealsOnMap`, and read the same way, through
     * `minimapHidesFor()`.
     */
    hidesOnMap?: readonly MinimapReveal[];
    /**
     * Y-Ray Specs again: any holder that is not the leader (an ally, a foe)
     * has Blinker for as long as it holds them. Read by `isBlinded` through
     * `yRaySpecsBlind` (status-engine.ts), so the AI's Blinker half applies.
     */
    blindsNonLeader?: true;
}

export interface ItemDef {
    id: string;
    name: string;
    /**
     * The English article the log puts before `name` ("an Apple", "some
     * Twigs"). Absent = `derivedArticle(name)`, which reads the first letter;
     * a plural, a mass noun or a name its spelling misleads declares it here
     * (`indefinite-item.spec.ts` fails on one that does not).
     */
    article?: IndefiniteArticle;
    category: ItemCategoryId;
    /**
     * CDN item/{texture}.png — must pass scripts/audit-item-assets.ts. Empty
     * for an item with no picture on the CDN at all, not even a stand-in: its
     * `icon` is the file it waits for, and until then a bag draws its "?" and
     * the floor Phaser's missing texture (Ogerpon's masks, doc 109 §11).
     */
    texture: string;
    /**
     * The item's own picture (`item/<name>.None.png`), drawn ahead of
     * `texture` in `itemIconChain`, so the bag and the floor show `texture`
     * until the file is on the CDN, and whenever it fails to load. Written
     * in full, for `scripts/assets/asset-refs.ts`. A lookalike's is
     * `lookalike.icon`.
     */
    icon?: string;
    buyPrice: number;
    sellPrice: number;
    effect: ItemEffect;
    /** Present when the item can be thrown at a target. */
    throwable?: {
        pierce?: boolean;
        damage?: number;
        applyEffectOnHit?: boolean;
        /** Flight distance in tiles (default 10). Lobbed rocks fly shorter. */
        range?: number;
        /** Lobbed in an arc (Gravelerock family): sails OVER walls; straight
         *  throws stop at the first wall tile (doc 06 §3.6). */
        arc?: boolean;
    };
    /**
     * Relative chance in a Kecleon counter's roll; 0 = never in Kecleon
     * stock. May be fractional, since the counters roll a float against the
     * weight total, so a rare row can sit below 1 (Farsight Specs).
     */
    shopWeight: number;
    /**
     * Weight on a dungeon Kecleon stall when it differs from `shopWeight`.
     * Ursaring's bazaar shelves the stall's own roll, so this sets both.
     * Absent = `shopWeight`, which is what every row used until the Farsight
     * Specs (owner playtest 2026-11-29), and 0 keeps a row off every floor.
     * A stall sits at the end of a run with no other way to buy the thing,
     * and a Kecleon can be robbed, so a permanent upgrade is far rarer there
     * than at the square's counter.
     */
    stallWeight?: number;
    /**
     * Most copies of this item a single stock lists: a Kecleon counter's
     * daily roll, a dungeon stall's stack. Absent = no cap beyond the
     * roll's own (1 to 3 at the counters). Every held item a player only
     * ever needs one of carries 1 (owner playtest 2026-11-29: the counter
     * listed three Farsight Specs at once). The cap trims the quantity and
     * nothing else: the roll still spends its draw, so the rest of the day's
     * stock is the same with the cap or without it.
     */
    maxPerStock?: number;
    /** Appears in dungeon floor loot pools. */
    floorLoot?: boolean;
    /**
     * Base weight in the floor-loot pools when it differs from `shopWeight`
     * (furniture, doc 22 §5.2: a common shop row but a rare drop). Absent =
     * `shopWeight`, which is what every consumable used until the Reviver
     * Seed's 1.5 (owner 2026-11-04). May be fractional in steps of
     * 1 / `BALANCE.floorLoot.poolResolution`
     * (`floorLootEntries`).
     */
    lootWeight?: number;
    /** Passive stat/immunity/recruit hooks while held (category 'held'). */
    held?: HeldBonuses;
    stackable?: boolean;
    /**
     * Stacks in storage and only there (owner 2026-12-27): up to
     * `BALANCE.itemStackCap` copies are one storage space (`storageStackCap`),
     * while the bag, shops, trades, gifts and setting out still count each
     * copy as one. Only for an item that is not `stackable`.
     */
    stacksInStorage?: true;
    /** Particle base name (particle/manifest.json) played on use (doc 06 §3.6). */
    particle?: string;
    /**
     * An Explorers of Sky exclusive item (doc 88): it works from the bag. The
     * name of its row in `EOS_EXCLUSIVE_ITEMS`, and the facts this row
     * implements, which `exclusive-items-fidelity.spec.ts` holds equal to
     * that row. Set on every `exclusive` row and on no other
     * (`exclusiveItemDef`); the row does nothing until its effect's kind is
     * wired (doc 88 §8).
     */
    exclusive?: { eosName: string } & Pick<EosExclusiveItem, 'stars' | 'appliesTo' | 'effect'>;
    /**
     * Mega stone (2026-07-16): held by its own species, it lets the LEADER
     * Mega Evolve from the dungeon menu. A party ally holding it stays in
     * its base form (owner, 2026-12-04). The forme is resolved from the item
     * id via `resolveMega` — this is just the "is a stone" marker.
     */
    megaStone?: boolean;
    /**
     * The species a mega stone is FOR ('Sceptile' for the Sceptilite),
     * written by the generator beside `megaStone` so the stone's description
     * can name it without this leaf importing the dex (`resolveMega` stays
     * the rule; `pmd-mega.spec.ts` holds the two equal).
     */
    megaFor?: string;
    /**
     * An item that gives its one species another forme (doc 109): whose it is
     * ('Kyogre' for the Blue Orb). Not a mega stone, on purpose: `megaStone`
     * puts a row on the Mega counter and in the best deposit boxes, and this
     * one comes from its own Pokémon's boss and nowhere else
     * (`forme-item-drop.ts`). So the row has no weight anywhere, is worth
     * nothing to a counter, is never tradeable (`isTradeable`) and is left
     * out of the market table (`generate-market-items.ts`); no foe takes it
     * and a collapse does not lose it (`isFormeItem`). What it changes is
     * `HELD_FORMES`; `held-formes.spec.ts` holds the two to each other.
     */
    formeFor?: string;
    /**
     * The two move types a `formeFor` item that works by itself makes 20%
     * stronger in its forme's hands (Origin Dialga's Steel and Dragon), for
     * the item's words. The rule is `HELD_FORMES`' `boosts`, held equal by
     * `held-formes.spec.ts`: this leaf imports no dex. A Primal orb has none.
     */
    formeBoosts?: readonly string[];
    /**
     * What one of Ogerpon's masks makes of her, for the item's words (doc 109
     * §11): the second type, which Ivy Cudgel takes, and the ability. The rule
     * is `HELD_FORMES` and the dex, held equal by `held-formes.spec.ts`.
     */
    formeMask?: { readonly type: string; readonly ability: string };
    /**
     * What the Rusted Sword or Shield makes of its Pokémon, for the item's
     * words (doc 109 §12): both types, and the stats that are higher. The rule
     * is the dex's, held equal by `held-formes.spec.ts`.
     */
    formeCrown?: { readonly types: readonly [string, string]; readonly raises: string };
    /**
     * The forme its Pokémon has to be in before the item works ('Complete' for
     * the Zygardite, doc 114), for the item's words. The rule is
     * `HELD_FORMES`' `from`. Set on no other row.
     */
    formeFrom?: string;
    /**
     * A tool that fuses its `formeFor` species with another Pokémon in town
     * and separates them (doc 113 §3), for the item's words: the species it
     * can take in. Never held and never used up, so its category is `tool`.
     * The rule is `FUSIONS`, held equal by `fusion-items.spec.ts`.
     */
    formeFusion?: readonly string[];
    /** An evolution item (doc 16): consumed at the Luminous Spring, not equippable. */
    evolutionItem?: boolean;
    /**
     * Changes a Pokémon's gender to the other one its species can have (doc
     * 111): the Mirror Ribbon. Used in town (`GenderItemService`), never on a
     * floor. It is found where the special evolution items are, and only
     * while `BALANCE.genderItem.dropsEnabled` is on (`isHeldBackItem`).
     */
    genderItem?: true;
    /**
     * How rare an evolution item is (owner 2026-12-04), set on every row
     * with `evolutionItem` or `genderItem` and on no other. It decides where
     * the item can come from (an evolution stall, the tier-2 deposit box, a
     * 5-star notice); see `EvolutionBand`, `evolutionItemsInBand` for a band's
     * evolution items and `itemsInBand` for all it hands out.
     */
    evolutionBand?: EvolutionBand;
    /**
     * Trade Post eligible (doc 24 §5): the server may MINT this item into a
     * player's Vault, so it can be listed, imported and parcelled. It does
     * NOT mean a bag copy can be traded — nothing ever leaves the local save.
     *
     * The eligible set is deliberately narrow: mega stones, evolution items
     * and the key / rescue-reward items. Everyday consumables stay off the
     * market so the economy trades in things worth couriering, and
     * `poke_money` is never eligible (Poké moves as a `poke` Vault good, not
     * as an item stack). Mirrored into @singularity/pmd-contracts by
     * scripts/generate-market-items.ts — run `validate:market-items` after
     * changing this flag.
     */
    vaultEligible?: boolean;
    /**
     * Retired (owner, 2026-12-12; Heat Wave's TM was the first, and was
     * back on sale the same day, so none is today): no longer sold or found
     * anywhere. Its definition stays so a saved bag holding it still
     * loads, the player can still use it, and a counter still buys it back at
     * `sellPrice`. A retired row carries `shopWeight: 0` and `stallWeight: 0`
     * (no counter roll, no dungeon stall) and never `floorLoot`; it is left
     * out of the dungeon TM stalls and Electivire's list (`allTms`), the
     * wiki's item tables, and the Vault and board reward pools (the market
     * table's `vaultEligible`, `generate-market-items.ts`).
     * `retired-items.spec.ts` holds every one of those.
     */
    retired?: true;
    /**
     * An old piece of furniture that the art packs' took the place of
     * (`furniture-old.config.ts`). It never changes hands, in any build:
     * `isTradeable`, the market table and pmd-contracts' gift lists leave it
     * out, and no shop or dungeon stall has one. Where the furniture is
     * converted it is `retired` as well.
     */
    replaced?: true;
    /**
     * A TM's tier (`TM_LIST`): which dungeon level a TM stall first stocks
     * it at and what Electivire asks to teach it (`BALANCE.tmSupply`). Set
     * on every `tm` row and on nothing else.
     */
    tmTier?: TmTier;
    /**
     * A lookalike item (doc 06 §3.12, #6643): which real item it imitates,
     * and what it really does. Every lookalike carries `shopWeight: 0` and
     * never `floorLoot`, and is left out of the market table
     * (`generate-market-items.ts`) and the wiki's category tables. It lies
     * on its EoS dungeons' floors (`LOOKALIKE_LOOT`, drawn in a step of its
     * own), and the Y-Ray Specs alone are a deep stall's ware (`stallWeight`
     * from `BALANCE.stallMinDungeonLevel`); every other source keeps them
     * out (`features/wiki/lookalike-sources.spec.ts`).
     */
    lookalike?: LookalikeDef;
}

/** A TM's tier: 1 status disc, 2 workhorse attack, 3 finisher. */
export type TmTier = 1 | 2 | 3;

/**
 * Key / rescue-reward items (doc 24 §5): the non-stone, non-evolution items
 * the Post is allowed to carry. Rescue thank-you rewards and rank-tier
 * grants — the items a player earns rather than buys by the dozen.
 */
export const VAULT_KEY_ITEM_IDS: readonly string[] = [
    'reviver_seed',
    'max_reviver_seed',
    'max_elixir',
    'protein',
    'iron',
    'calcium',
    'zinc',
    'joy_seed',
    'friend_bow',
    'joy_ribbon',
    'luminous_ribbon',
    'power_band',
    'wonder_orb',
    'luminous_orb',
    'all_mach_orb',
];

function def(item: ItemDef): ItemDef {
    return item;
}

/** A forme item's row: held, one a player, and on no shelf, floor or counter (`ItemDef.formeFor`). */
function formeItem(
    id: string, name: string, texture: string, formeFor: string, formeBoosts?: readonly string[],
    more?: Pick<ItemDef, 'icon' | 'formeMask' | 'formeFrom' | 'formeCrown'>,
): ItemDef {
    return def({
        id,
        name,
        category: 'held',
        texture,
        buyPrice: 0,
        sellPrice: 0,
        effect: { kind: 'held' },
        shopWeight: 0,
        stallWeight: 0,
        maxPerStock: 1,
        stackable: false,
        vaultEligible: false,
        formeFor,
        ...(formeBoosts && { formeBoosts }),
        ...more,
    });
}

/** A fusion tool's row (doc 113 §3): a forme item that is used in town, never held, and waits for its own icon. */
function fusionTool(
    id: string, name: string, icon: string, formeFor: string, formeFusion: readonly string[], article?: IndefiniteArticle,
): ItemDef {
    return {
        ...formeItem(id, name, '', formeFor, undefined, { icon }),
        ...(article && { article }),
        category: 'tool', effect: { kind: 'none' }, formeFusion,
    };
}

// ─── gummis (IQ, doc 16) ───
// One per type + the two flat specials. The IQ gain is type-derived at feed
// time (pmd-gummi.ts), so these carry only the Gummi's type. Each type wears
// its canonical PMD gummi color (all 19 Gummi_* sprites are CDN-verified).
const GUMMI_TYPE_LIST = [
    'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison',
    'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark',
    'Steel', 'Fairy',
] as const;
/** Canonical PMD gummi color per type (RawAsset/Item Gummi_* sprites). */
const GUMMI_COLOR: Record<(typeof GUMMI_TYPE_LIST)[number], string> = {
    Normal: 'White', Fire: 'Red', Water: 'Blue', Electric: 'Yellow',
    Grass: 'Grass', Ice: 'Clear', Fighting: 'Orange', Poison: 'Pink',
    Ground: 'Brown', Flying: 'Sky', Psychic: 'Gold', Bug: 'Green',
    Rock: 'Gray', Ghost: 'Purple', Dragon: 'Royal', Dark: 'Black',
    Steel: 'Silver', Fairy: 'Magenta',
};
/**
 * Belly a Gummi (any `iq-gain` item: the 18 type Gummis, the Wonder Gummi
 * and Nectar) restores when it is eaten in a dungeon, on top of its IQ. Read
 * by `item-use-handler.ts` and by the Info text below (both through
 * `gummiDungeonBelly`), so the two cannot drift. The number is
 * `BALANCE.gummiDungeonBelly`.
 */
export const GUMMI_DUNGEON_BELLY = BALANCE.gummiDungeonBelly;

/**
 * Belly this Gummi restores eaten in a dungeon: its own `belly` (the Rainbow
 * Gummi's 30), else `GUMMI_DUNGEON_BELLY`.
 */
export function gummiDungeonBelly(effect: { belly?: number }): number {
    return effect.belly ?? GUMMI_DUNGEON_BELLY;
}

/**
 * Does eating this item from the bag also fill the belly a little
 * (`BALANCE.eatenItemBelly`, Explorers of Sky's +5)? Every berry, seed and
 * drink does, except one whose effect already IS belly (Dream Juice keeps its
 * own amount) and the Reviver Seeds, which the bag never eats.
 */
export function fillsBellyWhenEaten(def: ItemDef): boolean {
    if (def.category !== 'berry' && def.category !== 'seed' && def.category !== 'drink') return false;
    return def.effect.kind !== 'heal-belly' && def.effect.kind !== 'revive';
}

const GUMMI_DEFS: ItemDef[] = [
    ...GUMMI_TYPE_LIST.map(t =>
        def({
            id: `${t.toLowerCase()}_gummi`,
            name: `${t} Gummi`,
            category: 'food',
            texture: `Gummi_${GUMMI_COLOR[t]}.None`,
            buyPrice: 80,
            sellPrice: 20,
            effect: { kind: 'iq-gain', gummiType: t },
            shopWeight: 2,
            floorLoot: true,
            stackable: true,
        }),
    ),
    def({ id: 'wonder_gummi', name: 'Wonder Gummi', category: 'food', texture: 'Gummi_Gold_2.None', buyPrice: 500, sellPrice: 150, effect: { kind: 'iq-gain', flat: 15 }, shopWeight: 1, floorLoot: true, stackable: true }),
    def({ id: 'nectar', name: 'Nectar', article: 'some', category: 'food', texture: 'Gummi_Gold.None', buyPrice: 300, sellPrice: 90, effect: { kind: 'iq-gain', flat: 10 }, shopWeight: 1, floorLoot: true, stackable: true }),
    // Poké is a currency pile, not a tradeable stack: it moves through the
    // Post as a `poke` Vault good. Explicitly false so the eligibility
    // derivation below can never promote it.
    def({ id: 'poke_money', name: 'Poké', category: 'throwable', texture: 'Money_Yellow.None', buyPrice: 1, sellPrice: 0, effect: { kind: 'held' }, shopWeight: 0, vaultEligible: false }),
];

// ─── TMs (doc 06 §2, catalogue pass 2026-09-20) ───
/**
 * One row per teachable move. Generated rather than hand-listed because a TM
 * is entirely described by three facts — which move, what it costs, and what
 * the disc looks like — and a hundred copies of the same object literal is
 * a hundred chances to mistype one.
 *
 * **The disc colour carries the move's TYPE** (2026-10-04): every type has
 * its own `TM_Disc_<Type>` icon, so a Fire TM reads as fire before its Info
 * pane is opened. Before that the colour carried the damage class (blue =
 * physical, yellow = special, black = status), and `TM_DISC` below is still
 * that table — the fallback for a type whose disc is not on the CDN.
 *
 * `kind` and `type` are stated here rather than looked up from `@pkmn/dex`
 * on purpose: this module is imported by the content-audit scripts under
 * `node --experimental-strip-types`, which must not have to boot the dex to
 * read a texture name. `item-registry-effects.spec.ts` holds the table to the
 * dex's own answer, so a wrong `kind` or `type` — or a move the engine cannot
 * perform — fails there rather than shipping.
 */
type TmKind = 'phys' | 'spec' | 'stat';
const TM_DISC: Record<TmKind, string> = {
    phys: 'Disc_Blue.None',
    spec: 'Disc_Yellow.None',
    stat: 'Disc_Black.None',
};
type TmType =
    | 'Normal' | 'Fire' | 'Water' | 'Grass' | 'Electric' | 'Ice' | 'Fighting' | 'Poison' | 'Ground'
    | 'Flying' | 'Psychic' | 'Bug' | 'Rock' | 'Ghost' | 'Dark' | 'Fairy' | 'Dragon' | 'Steel';
/**
 * The type discs on the CDN. Dragon and Steel are missing on purpose: theirs
 * are being regenerated, and until they land those TMs keep the `TM_DISC`
 * damage-class disc.
 */
const TM_DISC_BY_TYPE: Partial<Record<TmType, string>> = {
    Normal: 'TM_Disc_Normal.None',
    Fire: 'TM_Disc_Fire.None',
    Water: 'TM_Disc_Water.None',
    Grass: 'TM_Disc_Grass.None',
    Electric: 'TM_Disc_Electric.None',
    Ice: 'TM_Disc_Ice.None',
    Fighting: 'TM_Disc_Fighting.None',
    Poison: 'TM_Disc_Poison.None',
    Ground: 'TM_Disc_Ground.None',
    Flying: 'TM_Disc_Flying.None',
    Psychic: 'TM_Disc_Psychic.None',
    Bug: 'TM_Disc_Bug.None',
    Rock: 'TM_Disc_Rock.None',
    Ghost: 'TM_Disc_Ghost.None',
    Dark: 'TM_Disc_Dark.None',
    Fairy: 'TM_Disc_Fairy.None',
};
/**
 * The Scarlet and Violet TMs (owner, 2026-12-12: rule A of doc 06 section
 * 3.11), in `TM_LIST`'s shape and sold at the end of it. A move gets a disc
 * here when Scarlet and Violet teach it by TM (a `9M` source in the dex), no
 * Mystery Dungeon table in `TM_LIST` already decides it, the engine performs
 * it (`isMoveImplemented`, nothing in `WITHHELD_MOVE_REASONS`) and its
 * doc-83 check reads `same`. Each is 6,500, what Sky asks for every TM past
 * TM50. Tier is 1 for a status move, 2 under 100 base power, 3 for 100 or
 * more. Rows run by the generation that introduced the move, then tier,
 * then how many species learn it. `scripts/tm-rule.spec.ts` derives the
 * list from the dex and fails on a move the rule admits that has no row
 * here, and on a row the rule does not admit.
 */
const SCARLET_VIOLET_TM_LIST: readonly [string, TmKind, TmType, TmTier, number][] = [
    // Generation 1.
    ['Confuse Ray', 'stat', 'Ghost', 1, 6500],
    ['Amnesia', 'stat', 'Psychic', 1, 6500],
    ['Metronome', 'stat', 'Normal', 1, 6500],
    ['Haze', 'stat', 'Ice', 1, 6500],
    ['Take Down', 'phys', 'Normal', 2, 6500],
    ['Body Slam', 'phys', 'Normal', 2, 6500],
    ['Swift', 'spec', 'Normal', 2, 6500],
    ['Low Kick', 'phys', 'Fighting', 2, 6500],
    ['Mega Punch', 'phys', 'Normal', 2, 6500],
    ['Thunder Punch', 'phys', 'Electric', 2, 6500],
    ['Ice Punch', 'phys', 'Ice', 2, 6500],
    ['Fire Punch', 'phys', 'Fire', 2, 6500],
    ['Fire Spin', 'spec', 'Fire', 2, 6500],
    ['Psybeam', 'spec', 'Psychic', 2, 6500],
    ['Night Shade', 'spec', 'Ghost', 2, 6500],
    ['Super Fang', 'phys', 'Normal', 2, 6500],
    ['Double-Edge', 'phys', 'Normal', 3, 6500],
    ['Hydro Pump', 'spec', 'Water', 3, 6500],
    // Generation 2.
    ['Scary Face', 'stat', 'Normal', 1, 6500],
    ['Curse', 'stat', 'Ghost', 1, 6500],
    ['Charm', 'stat', 'Fairy', 1, 6500],
    ['Encore', 'stat', 'Normal', 1, 6500],
    ['Spite', 'stat', 'Ghost', 1, 6500],
    ['Pain Split', 'stat', 'Normal', 1, 6500],
    ['Mud-Slap', 'spec', 'Ground', 2, 6500],
    ['Icy Wind', 'spec', 'Ice', 2, 6500],
    ['Crunch', 'phys', 'Dark', 2, 6500],
    ['Reversal', 'phys', 'Fighting', 2, 6500],
    ['Whirlpool', 'spec', 'Water', 2, 6500],
    ['Metal Claw', 'phys', 'Steel', 2, 6500],
    ['Outrage', 'phys', 'Dragon', 3, 6500],
    ['Future Sight', 'spec', 'Psychic', 3, 6500],
    // Generation 3.
    ['Helping Hand', 'stat', 'Normal', 1, 6500],
    ['Iron Defense', 'stat', 'Steel', 1, 6500],
    ['Imprison', 'stat', 'Psychic', 1, 6500],
    ['Fake Tears', 'stat', 'Dark', 1, 6500],
    ['Dragon Dance', 'stat', 'Dragon', 1, 6500],
    ['Charge', 'stat', 'Electric', 1, 6500],
    ['Metal Sound', 'stat', 'Steel', 1, 6500],
    ['Feather Dance', 'stat', 'Flying', 1, 6500],
    ['Uproar', 'spec', 'Normal', 2, 6500],
    ['Endeavor', 'phys', 'Normal', 2, 6500],
    ['Knock Off', 'phys', 'Dark', 2, 6500],
    ['Mud Shot', 'spec', 'Ground', 2, 6500],
    ['Hyper Voice', 'spec', 'Normal', 2, 6500],
    ['Weather Ball', 'spec', 'Normal', 2, 6500],
    ['Magical Leaf', 'spec', 'Grass', 2, 6500],
    ['Rock Blast', 'phys', 'Rock', 2, 6500],
    ['Air Cutter', 'spec', 'Flying', 2, 6500],
    // Heat Wave's disc, retired on 2026-12-12 and back since (owner,
    // 2026-12-12): Scarlet and Violet sell it. Same id, so a saved bag's
    // disc is the same item.
    ['Heat Wave', 'spec', 'Fire', 2, 6500],
    ['Muddy Water', 'spec', 'Water', 2, 6500],
    ['Sand Tomb', 'phys', 'Ground', 2, 6500],
    ['Icicle Spear', 'phys', 'Ice', 2, 6500],
    ['Poison Tail', 'phys', 'Poison', 2, 6500],
    ['Frenzy Plant', 'spec', 'Grass', 3, 6500],
    ['Blast Burn', 'spec', 'Fire', 3, 6500],
    ['Hydro Cannon', 'spec', 'Water', 3, 6500],
    // Generation 4.
    ['Nasty Plot', 'stat', 'Dark', 1, 6500],
    ['Tailwind', 'stat', 'Flying', 1, 6500],
    ['Gravity', 'stat', 'Psychic', 1, 6500],
    ['Zen Headbutt', 'phys', 'Psychic', 2, 6500],
    ['Iron Head', 'phys', 'Steel', 2, 6500],
    ['Earth Power', 'spec', 'Ground', 2, 6500],
    ['Seed Bomb', 'phys', 'Grass', 2, 6500],
    ['Fire Fang', 'phys', 'Fire', 2, 6500],
    ['Bug Bite', 'phys', 'Bug', 2, 6500],
    ['Ice Fang', 'phys', 'Ice', 2, 6500],
    ['Thunder Fang', 'phys', 'Electric', 2, 6500],
    ['Power Gem', 'spec', 'Rock', 2, 6500],
    ['Vacuum Wave', 'spec', 'Fighting', 2, 6500],
    ['Aura Sphere', 'spec', 'Fighting', 2, 6500],
    ['Close Combat', 'phys', 'Fighting', 3, 6500],
    ['Gunk Shot', 'phys', 'Poison', 3, 6500],
    ['Leaf Storm', 'spec', 'Grass', 3, 6500],
    ['Flare Blitz', 'phys', 'Fire', 3, 6500],
    ['Draco Meteor', 'spec', 'Dragon', 3, 6500],
    ['Brave Bird', 'phys', 'Flying', 3, 6500],
    // Generation 5.
    ['Foul Play', 'phys', 'Dark', 2, 6500],
    // Stored Power and Ice Spinner passed their doc-83 checks on 2026-12-13
    // (#6320) and went on sale with the contract regeneration.
    ['Stored Power', 'spec', 'Psychic', 2, 6500],
    ['Heavy Slam', 'phys', 'Steel', 2, 6500],
    ['Hex', 'spec', 'Ghost', 2, 6500],
    ['Electroweb', 'spec', 'Electric', 2, 6500],
    ['Electro Ball', 'spec', 'Electric', 2, 6500],
    ['Acid Spray', 'spec', 'Poison', 2, 6500],
    ['Drill Run', 'phys', 'Ground', 2, 6500],
    ['Heat Crash', 'phys', 'Fire', 2, 6500],
    // The three Pledges, Flip Turn, Temper Flare and Tera Blast passed
    // their doc-83 checks on 2026-12-13 (doc 06 section 3.11, build item 2).
    ['Grass Pledge', 'spec', 'Grass', 2, 6500],
    ['Fire Pledge', 'spec', 'Fire', 2, 6500],
    ['Water Pledge', 'spec', 'Water', 2, 6500],
    ['Hurricane', 'spec', 'Flying', 3, 6500],
    // Generation 6.
    ['Grassy Terrain', 'stat', 'Grass', 1, 6500],
    ['Electric Terrain', 'stat', 'Electric', 1, 6500],
    ['Eerie Impulse', 'stat', 'Electric', 1, 6500],
    ['Misty Terrain', 'stat', 'Fairy', 1, 6500],
    ['Play Rough', 'phys', 'Fairy', 2, 6500],
    ['Draining Kiss', 'spec', 'Fairy', 2, 6500],
    ['Disarming Voice', 'spec', 'Fairy', 2, 6500],
    ['Phantom Force', 'phys', 'Ghost', 2, 6500],
    ['Petal Blizzard', 'phys', 'Grass', 2, 6500],
    // Generation 7.
    ['Psychic Terrain', 'stat', 'Psychic', 1, 6500],
    ['Stomping Tantrum', 'phys', 'Ground', 2, 6500],
    // Throat Chop, Psychic Fangs, Grassy Glide, Expanding Force, Burning
    // Jealousy and Alluring Voice passed their doc-83 checks on 2026-12-19
    // (#7114) and went on sale with the contract regeneration.
    ['Throat Chop', 'phys', 'Dark', 2, 6500],
    ['Liquidation', 'phys', 'Water', 2, 6500],
    ['High Horsepower', 'phys', 'Ground', 2, 6500],
    ['Lunge', 'phys', 'Bug', 2, 6500],
    ['Psychic Fangs', 'phys', 'Psychic', 2, 6500],
    ['Pollen Puff', 'spec', 'Bug', 2, 6500],
    ['Solar Blade', 'phys', 'Grass', 3, 6500],
    // Generation 8.
    ['Coaching', 'stat', 'Fighting', 1, 6500],
    ['Body Press', 'phys', 'Fighting', 2, 6500],
    ['Lash Out', 'phys', 'Dark', 2, 6500],
    ['Skitter Smack', 'phys', 'Bug', 2, 6500],
    ['Grassy Glide', 'phys', 'Grass', 2, 6500],
    ['Dual Wingbeat', 'phys', 'Flying', 2, 6500],
    ['Scale Shot', 'phys', 'Dragon', 2, 6500],
    ['Scorching Sands', 'spec', 'Ground', 2, 6500],
    ['Breaking Swipe', 'phys', 'Dragon', 2, 6500],
    ['Expanding Force', 'spec', 'Psychic', 2, 6500],
    ['Flip Turn', 'phys', 'Water', 2, 6500],
    ['Burning Jealousy', 'spec', 'Fire', 2, 6500],
    ['Triple Axel', 'phys', 'Ice', 2, 6500],
    ['Meteor Beam', 'spec', 'Rock', 3, 6500],
    ['Steel Beam', 'spec', 'Steel', 3, 6500],
    ['Misty Explosion', 'spec', 'Fairy', 3, 6500],
    // Generation 9.
    ['Snowscape', 'stat', 'Ice', 1, 6500],
    ['Tera Blast', 'spec', 'Normal', 2, 6500],
    ['Trailblaze', 'phys', 'Grass', 2, 6500],
    ['Chilling Water', 'spec', 'Water', 2, 6500],
    ['Pounce', 'phys', 'Bug', 2, 6500],
    ['Temper Flare', 'phys', 'Fire', 2, 6500],
    ['Psychic Noise', 'spec', 'Psychic', 2, 6500],
    ['Alluring Voice', 'spec', 'Fairy', 2, 6500],
    ['Ice Spinner', 'phys', 'Ice', 2, 6500],
    ['Upper Hand', 'phys', 'Fighting', 2, 6500],
    ['Hard Press', 'phys', 'Steel', 2, 6500],
    // Supercell Slam passed its doc-83 check once a miss dealt crash damage
    // (#6485, 2026-12-14) and went on sale with the contract regeneration.
    ['Supercell Slam', 'phys', 'Electric', 3, 6500],
];
/** The Scarlet and Violet rows' moves, which `scripts/tm-rule.spec.ts` holds to the rule. */
export const SCARLET_VIOLET_TM_MOVES: readonly string[] = SCARLET_VIOLET_TM_LIST.map(([move]) => move);
/**
 * `[move, damage class, type, tier, buy]`. Ids are `tm_` + the slugged move
 * name.
 *
 * **Buy is Explorers of Sky's Kecleon price, per move** (owner, 2026-12-12):
 * TM01 to TM50 as Sky's table lists them (6,000 to 9,000), 6,500 for every
 * TM from TM51 up, and 7,500 for the HMs. A disc Sky's shop does not price
 * (its weather TMs, Double Team, Rock Tomb, and every disc from the later
 * games) takes the 6,500 Sky gives every TM past TM50. Sell is
 * `BALANCE.tmSupply.sellShare` (10%) of buy. Before that every disc sat on a
 * ladder of our own: 1,200 a status disc, 1,500 an attack, 2,500 a finisher.
 *
 * **Tier is the disc's, not its price's** (owner, 2026-12-12): 1 a status
 * disc, 2 a workhorse attack, 3 a 100+ base-power finisher. Sky's prices do
 * not follow power (Earthquake 6,500, Dragon Claw 8,000), so the tier a TM
 * stall and Electivire read is stated here; every disc kept the tier the
 * old ladder gave it (Dig, a launch disc priced under the ladder, is 1).
 */
const TM_LIST: readonly [string, TmKind, TmType, TmTier, number][] = [
    // The launch ten — ids unchanged, so every saved bag still resolves.
    ['Dig', 'phys', 'Ground', 1, 6500],
    ['Thunderbolt', 'spec', 'Electric', 2, 8000],
    ['Ice Beam', 'spec', 'Ice', 2, 8000],
    ['Flamethrower', 'spec', 'Fire', 2, 8000],
    ['Surf', 'spec', 'Water', 2, 7500],
    ['Shadow Ball', 'spec', 'Ghost', 2, 6500],
    ['Earthquake', 'phys', 'Ground', 3, 6500],
    ['Psychic', 'spec', 'Psychic', 2, 6000],
    ['Rock Slide', 'phys', 'Rock', 1, 6500],
    ['Swords Dance', 'stat', 'Normal', 1, 6500],
    // The catalogue pass.
    ['Aerial Ace', 'phys', 'Flying', 2, 7500],
    ['Brick Break', 'phys', 'Fighting', 2, 6500],
    ['Poison Jab', 'phys', 'Poison', 2, 6500],
    ['Shadow Claw', 'phys', 'Ghost', 2, 6500],
    ['X-Scissor', 'phys', 'Bug', 2, 6500],
    ['Dragon Claw', 'phys', 'Dragon', 2, 8000],
    ['Drain Punch', 'phys', 'Fighting', 2, 6500],
    ['Iron Tail', 'phys', 'Steel', 3, 8000],
    ['Stone Edge', 'phys', 'Rock', 3, 6500],
    ['Energy Ball', 'spec', 'Grass', 2, 6500],
    ['Sludge Bomb', 'spec', 'Poison', 2, 7500],
    ['Dark Pulse', 'spec', 'Dark', 2, 6500],
    ['Dazzling Gleam', 'spec', 'Fairy', 2, 6500],
    ['Flash Cannon', 'spec', 'Steel', 2, 6500],
    // Air Slash, Bug Buzz and Agility (below) are in no Mystery Dungeon
    // table. They are Scarlet and Violet TMs, so that list's rule keeps
    // them on sale (#6499, owner 2026-12-12).
    ['Air Slash', 'spec', 'Flying', 2, 6500],
    ['Bug Buzz', 'spec', 'Bug', 2, 6500],
    ['Blizzard', 'spec', 'Ice', 3, 9000],
    ['Fire Blast', 'spec', 'Fire', 3, 9000],
    ['Solar Beam', 'spec', 'Grass', 3, 7000],
    ['Calm Mind', 'stat', 'Psychic', 1, 8000],
    ['Bulk Up', 'stat', 'Fighting', 1, 8000],
    ['Agility', 'stat', 'Psychic', 1, 6500],
    ['Toxic', 'stat', 'Poison', 1, 6000],
    ['Thunder Wave', 'stat', 'Electric', 1, 6500],
    ['Will-O-Wisp', 'stat', 'Fire', 1, 6500],
    ['Protect', 'stat', 'Normal', 1, 6000],
    ['Light Screen', 'stat', 'Psychic', 1, 6500],
    ['Reflect', 'stat', 'Psychic', 1, 6500],
    // The Explorers of Sky pass (Discord, owner-approved 2026-12-10, epic
    // #84): every Sky TM and HM the list above lacked. Left out, each for the reason `WITHHELD_MOVE_REASONS` gives:
    // Skill Swap, Snatch, Recycle, Stealth Rock and Sleep Talk (the engine
    // cannot perform them), and Cut, Vacuum-Cut and Wide Slash, which the
    // dex does not carry (doc 06 section 3.10). Dive came in the later-games
    // pass below.
    ['Focus Punch', 'phys', 'Fighting', 3, 6000],
    ['Water Pulse', 'spec', 'Water', 2, 7500],
    ['Roar', 'stat', 'Normal', 1, 6000],
    ['Hail', 'stat', 'Ice', 1, 6500],
    ['Bullet Seed', 'phys', 'Grass', 2, 6000],
    ['Hidden Power', 'spec', 'Normal', 2, 6500],
    ['Sunny Day', 'stat', 'Fire', 1, 6500],
    ['Taunt', 'stat', 'Dark', 1, 6000],
    ['Hyper Beam', 'spec', 'Normal', 3, 9000],
    ['Rain Dance', 'stat', 'Water', 1, 6500],
    ['Giga Drain', 'spec', 'Grass', 2, 7000],
    ['Safeguard', 'stat', 'Normal', 1, 6500],
    ['Frustration', 'phys', 'Normal', 2, 6000],
    ['Thunder', 'spec', 'Electric', 3, 9000],
    ['Return', 'phys', 'Normal', 2, 6500],
    ['Double Team', 'stat', 'Normal', 1, 6500],
    ['Shock Wave', 'spec', 'Electric', 2, 7500],
    ['Sandstorm', 'stat', 'Rock', 1, 6500],
    ['Rock Tomb', 'phys', 'Rock', 2, 6500],
    ['Torment', 'stat', 'Dark', 1, 6000],
    ['Facade', 'phys', 'Normal', 2, 6000],
    ['Secret Power', 'phys', 'Normal', 2, 6500],
    ['Rest', 'stat', 'Psychic', 1, 6500],
    ['Attract', 'stat', 'Normal', 1, 6500],
    ['Thief', 'phys', 'Dark', 2, 6500],
    ['Steel Wing', 'phys', 'Steel', 2, 7000],
    ['Overheat', 'spec', 'Fire', 3, 6500],
    ['Roost', 'stat', 'Flying', 1, 6500],
    ['Focus Blast', 'spec', 'Fighting', 3, 6500],
    ['False Swipe', 'phys', 'Normal', 2, 6500],
    ['Brine', 'spec', 'Water', 2, 6500],
    ['Fling', 'phys', 'Dark', 2, 6500],
    ['Charge Beam', 'spec', 'Electric', 2, 6500],
    ['Endure', 'stat', 'Normal', 1, 6500],
    ['Dragon Pulse', 'spec', 'Dragon', 2, 6500],
    ['Silver Wind', 'spec', 'Bug', 2, 6500],
    ['Embargo', 'stat', 'Dark', 1, 6500],
    ['Explosion', 'phys', 'Normal', 3, 6500],
    ['Payback', 'phys', 'Dark', 2, 6500],
    ['Giga Impact', 'phys', 'Normal', 3, 6500],
    ['Rock Polish', 'stat', 'Rock', 1, 6500],
    ['Flash', 'stat', 'Normal', 1, 6500],
    ['Avalanche', 'phys', 'Ice', 2, 6500],
    ['Gyro Ball', 'phys', 'Steel', 2, 6500],
    ['Psych Up', 'stat', 'Normal', 1, 6500],
    ['Captivate', 'stat', 'Normal', 1, 6500],
    ['Natural Gift', 'phys', 'Normal', 2, 6500],
    ['Dream Eater', 'spec', 'Psychic', 3, 6500],
    ['Grass Knot', 'spec', 'Grass', 2, 6500],
    ['Swagger', 'stat', 'Normal', 1, 6500],
    ['Pluck', 'phys', 'Flying', 2, 6500],
    ['U-turn', 'phys', 'Bug', 2, 6500],
    ['Substitute', 'stat', 'Normal', 1, 6500],
    ['Trick Room', 'stat', 'Psychic', 1, 6500],
    // Sky's HMs are TMs in a dungeon game (no field moves to keep).
    ['Fly', 'phys', 'Flying', 2, 7500],
    ['Strength', 'phys', 'Normal', 2, 7500],
    ['Defog', 'stat', 'Flying', 1, 7500],
    ['Rock Smash', 'phys', 'Fighting', 2, 7500],
    ['Waterfall', 'phys', 'Water', 2, 7500],
    ['Rock Climb', 'phys', 'Normal', 2, 7500],
    // Asked for by name in the same thread. Work Up is a Rescue Team DX TM;
    // Heat Wave, the other, is in no Mystery Dungeon table and is sold as a
    // Scarlet and Violet TM (below).
    ['Work Up', 'stat', 'Normal', 1, 6500],
    // The later games (owner, 2026-12-12, doc 06 section 3.10): Sky's Dive,
    // missed by the pass above, and every TM Super Mystery Dungeon or Rescue
    // Team DX sells that this list lacked. Nature Power
    // is left out for the reason `WITHHELD_MOVE_REASONS` gives.
    ['Dive', 'phys', 'Water', 2, 6500],
    // In both Super Mystery Dungeon and Rescue Team DX.
    ['Acrobatics', 'phys', 'Flying', 2, 6500],
    ['Bulldoze', 'phys', 'Ground', 2, 6500],
    ['Confide', 'stat', 'Normal', 1, 6500],
    ['Dragon Tail', 'phys', 'Dragon', 2, 6500],
    ['Echoed Voice', 'spec', 'Normal', 2, 6500],
    ['Flame Charge', 'phys', 'Fire', 2, 6500],
    ['Frost Breath', 'spec', 'Ice', 2, 6500],
    ['Infestation', 'spec', 'Bug', 2, 6500],
    ['Low Sweep', 'phys', 'Fighting', 2, 6500],
    ['Psyshock', 'spec', 'Psychic', 2, 6500],
    ['Quash', 'stat', 'Dark', 1, 6500],
    ['Round', 'spec', 'Normal', 2, 6500],
    ['Scald', 'spec', 'Water', 2, 6500],
    ['Sky Drop', 'phys', 'Flying', 2, 6500],
    ['Sludge Wave', 'spec', 'Poison', 2, 6500],
    ['Smack Down', 'phys', 'Rock', 2, 6500],
    ['Snarl', 'spec', 'Dark', 2, 6500],
    ['Venoshock', 'spec', 'Poison', 2, 6500],
    ['Volt Switch', 'spec', 'Electric', 2, 6500],
    ['Wild Charge', 'phys', 'Electric', 2, 6500],
    // Super Mystery Dungeon only.
    ['Hone Claws', 'stat', 'Dark', 1, 6500],
    ['Incinerate', 'spec', 'Fire', 2, 6500],
    ['Power-Up Punch', 'phys', 'Fighting', 2, 6500],
    ['Retaliate', 'phys', 'Normal', 2, 6500],
    ['Struggle Bug', 'spec', 'Bug', 2, 6500],
    // Rescue Team DX only.
    ['Aurora Veil', 'stat', 'Ice', 1, 6500],
    ['Brutal Swing', 'phys', 'Dark', 2, 6500],
    ['Leech Life', 'phys', 'Bug', 2, 6500],
    ['Smart Strike', 'phys', 'Steel', 2, 6500],
    // Scarlet and Violet: `SCARLET_VIOLET_TM_LIST` above.
    ...SCARLET_VIOLET_TM_LIST,
];
/**
 * TMs no longer sold or found (`ItemDef.retired`), in `TM_LIST`'s shape.
 * None today. Heat Wave's was the first (owner, 2026-12-12: no Mystery
 * Dungeon game has a Heat Wave TM), and came back the same day as a
 * Scarlet and Violet TM (doc 06 sections 3.10 and 3.11).
 */
const RETIRED_TM_LIST: readonly [string, TmKind, TmType, TmTier, number][] = [];
/** `Will-O-Wisp` → `will_o_wisp`. Stable for every launch id (`Dig` → `dig`). */
export function tmItemId(move: string): string {
    return `tm_${move.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
}
/** What a counter pays for a disc: `BALANCE.tmSupply.sellShare` of its price. */
function tmSellPrice(buyPrice: number): number {
    return Math.round(buyPrice * BALANCE.tmSupply.sellShare);
}
const TM_DEFS: ItemDef[] = TM_LIST.map(([move, kind, type, tmTier, buyPrice]) =>
    def({
        id: tmItemId(move),
        name: `TM ${move}`,
        // "a TM Acrobatics": the article belongs to "TM", never to a move
        // name that ends like a plural (`indefinite-item.spec.ts`).
        article: 'a',
        category: 'tm',
        texture: TM_DISC_BY_TYPE[type] ?? TM_DISC[kind],
        buyPrice,
        sellPrice: tmSellPrice(buyPrice),
        tmTier,
        effect: { kind: 'teach-move', move },
        // Never floor loot: a disc on the floor of a starter dungeon is a
        // move thirty levels early. A dungeon sells them instead, by depth
        // (`tm-stall.config.ts`), and Electivire teaches them for crafted
        // materials (`tm-tutor.ts`).
        shopWeight: 1,
    }),
);
const RETIRED_TM_DEFS: ItemDef[] = RETIRED_TM_LIST.map(([move, kind, type, tmTier, buyPrice]) =>
    def({
        id: tmItemId(move),
        name: `TM ${move}`,
        article: 'a',
        category: 'tm',
        texture: TM_DISC_BY_TYPE[type] ?? TM_DISC[kind],
        buyPrice,
        sellPrice: tmSellPrice(buyPrice),
        tmTier,
        effect: { kind: 'teach-move', move },
        shopWeight: 0,
        stallWeight: 0,
        retired: true,
    }),
);

// ─── evolution items (doc 16) ───
// The specific EoS evolution items (stones, Link Cable, Ribbons…) — used at the
// Luminous Spring for item-gated evolutions. Ids match pmd-evolution.generated
// (PMD_ITEM_EVOLUTION). Each has its own `Evo_*` icon (2026-10-04); before
// that they shared the Stone/Bow/Rock/Scarf/Band art. King's Rock is the one
// still on a shared texture — no `Evo_` icon was drawn for it.
//
// `band` is Explorers of Sky's own split (owner 2026-12-04, `docs/faq/
// evolution.txt` §4.3): `common` is the Common Evolution Shop's list,
// `special` the Special Evolution Shop's (less Upgrade and Dubious Disc, which
// this game does not have), and `treasure` the three EoS never sold.
const EVO_ITEM: Record<string, { name: string; texture: string; band: EvolutionBand }> = {
    fire_stone: { name: 'Fire Stone', texture: 'Evo_Fire_Stone.None', band: 'common' },
    water_stone: { name: 'Water Stone', texture: 'Evo_Water_Stone.None', band: 'common' },
    leaf_stone: { name: 'Leaf Stone', texture: 'Evo_Leaf_Stone.None', band: 'common' },
    thunderstone: { name: 'Thunderstone', texture: 'Evo_Thunderstone.None', band: 'common' },
    moon_stone: { name: 'Moon Stone', texture: 'Evo_Moon_Stone.None', band: 'common' },
    sun_stone: { name: 'Sun Stone', texture: 'Evo_Sun_Stone.None', band: 'common' },
    shiny_stone: { name: 'Shiny Stone', texture: 'Evo_Shiny_Stone.None', band: 'special' },
    dusk_stone: { name: 'Dusk Stone', texture: 'Evo_Dusk_Stone.None', band: 'special' },
    dawn_stone: { name: 'Dawn Stone', texture: 'Evo_Dawn_Stone.None', band: 'special' },
    oval_stone: { name: 'Oval Stone', texture: 'Evo_Oval_Stone.None', band: 'special' },
    sun_ribbon: { name: 'Sun Ribbon', texture: 'Evo_Sun_Ribbon.None', band: 'treasure' },
    lunar_ribbon: { name: 'Lunar Ribbon', texture: 'Evo_Lunar_Ribbon.None', band: 'treasure' },
    link_cable: { name: 'Link Cable', texture: 'Evo_Link_Cable.None', band: 'common' },
    kings_rock: { name: "King's Rock", texture: 'Rock_Brown.None', band: 'common' },
    metal_coat: { name: 'Metal Coat', texture: 'Evo_Metal_Coat.None', band: 'common' },
    deepseatooth: { name: 'DeepSeaTooth', texture: 'Evo_DeepSeaTooth.None', band: 'special' },
    deepseascale: { name: 'DeepSeaScale', texture: 'Evo_DeepSeaScale.None', band: 'special' },
    electrizer: { name: 'Electirizer', texture: 'Evo_Electirizer.None', band: 'special' },
    magmarizer: { name: 'Magmarizer', texture: 'Evo_Magmarizer.None', band: 'special' },
    protector: { name: 'Protector', texture: 'Evo_Protector.None', band: 'special' },
    razor_claw: { name: 'Razor Claw', texture: 'Evo_Razor_Claw.None', band: 'special' },
    razor_fang: { name: 'Razor Fang', texture: 'Evo_Razor_Fang.None', band: 'special' },
    reaper_cloth: { name: 'Reaper Cloth', texture: 'Evo_Reaper_Cloth.None', band: 'special' },
    beauty_scarf: { name: 'Beauty Scarf', texture: 'Evo_Beauty_Scarf.None', band: 'treasure' },
    dragon_scale: { name: 'Dragon Scale', texture: 'Evo_Dragon_Scale.None', band: 'special' },
    coronet_rock: { name: 'Coronet Rock', texture: 'Evo_Coronet_Rock.None', band: 'special' },
    mossy_rock: { name: 'Mossy Rock', texture: 'Evo_Mossy_Rock.None', band: 'special' },
    frozen_rock: { name: 'Frozen Rock', texture: 'Evo_Frozen_Rock.None', band: 'special' },
};
const EVO_DEFS: ItemDef[] = Object.entries(EVO_ITEM).map(([id, { name, texture, band }]) =>
    def({
        id,
        name,
        category: 'held',
        texture,
        buyPrice: 3000,
        sellPrice: 800,
        effect: { kind: 'none' },
        shopWeight: 0,
        evolutionItem: true,
        evolutionBand: band,
    }),
);

/**
 * Stamp `vaultEligible` from the doc 24 §5 rule instead of repeating the flag
 * on eighty defs — the mega-stone block is machine-generated, so a
 * hand-written flag there would be wiped on the next regeneration. An
 * explicit value on a def always wins (that is how `poke_money` stays false).
 */
function withVaultEligibility(item: ItemDef): ItemDef {
    if (item.vaultEligible !== undefined) return item;
    const eligible =
        item.megaStone === true ||
        item.evolutionItem === true ||
        VAULT_KEY_ITEM_IDS.includes(item.id);
    return eligible ? { ...item, vaultEligible: true } : item;
}
// ─── crafting materials and tools (doc 53 §1) ───
// Bag icons are the PixelLab set on the CDN (`item/Mat_*`, `item/Tool_*`,
// 2026-10-04). An id is doc 53's where the doc names the same material — the
// `Mat_Log` icon is `wood`, `Mat_Fiber` is `plant_fiber` — and the icon's own
// name otherwise.
//
// Both kinds have `shopWeight: 0` and never `floorLoot`: a weighted row would
// join the green counter's daily roll and the in-dungeon stall, and a loot row
// would move `FLOOR_LOOT_POOL` under every existing floor seed (doc 53 §2.1).
// Materials come from the haul, the pond and the workshop shelf instead.
type MaterialBand = keyof typeof BALANCE.crafting.materialPrice;
const MATERIAL: Record<string, { name: string; texture: string; band: MaterialBand; article?: IndefiniteArticle }> = {
    wood: { name: 'Wood', texture: 'Mat_Log.None', band: 'common', article: 'some' },
    twigs: { name: 'Twigs', texture: 'Mat_Twigs.None', band: 'common', article: 'some' },
    plant_fiber: { name: 'Plant Fiber', texture: 'Mat_Fiber.None', band: 'common', article: 'some' },
    clay: { name: 'Clay', texture: 'Mat_Clay.None', band: 'common', article: 'some' },
    sand: { name: 'Sand', texture: 'Mat_Sand.None', band: 'common', article: 'some' },
    shell: { name: 'Shell', texture: 'Mat_Shell.None', band: 'common' },
    feather: { name: 'Feather', texture: 'Mat_Feather.None', band: 'common' },
    wool_tuft: { name: 'Wool Tuft', texture: 'Mat_Wool.None', band: 'uncommon' },
    leather: { name: 'Leather', texture: 'Mat_Leather.None', band: 'uncommon', article: 'some' },
    iron_ore: { name: 'Iron Ore', texture: 'Mat_Iron_Ore.None', band: 'uncommon' },
    copper_ore: { name: 'Copper Ore', texture: 'Mat_Copper_Ore.None', band: 'uncommon' },
    plank: { name: 'Plank', texture: 'Mat_Plank.None', band: 'uncommon' },
    nails: { name: 'Nails', texture: 'Mat_Nails.None', band: 'uncommon', article: 'some' },
    string: { name: 'String', texture: 'Mat_String.None', band: 'uncommon', article: 'some' },
    glass: { name: 'Glass', texture: 'Mat_Glass.None', band: 'uncommon', article: 'some' },
    cloth: { name: 'Cloth', texture: 'Mat_Cloth.None', band: 'rare', article: 'some' },
    iron_ingot: { name: 'Iron Ingot', texture: 'Mat_Iron_Ingot.None', band: 'rare' },
    gold_nugget: { name: 'Gold Nugget', texture: 'Mat_Gold_Nugget.None', band: 'rare' },
    crystal_shard: { name: 'Crystal Shard', texture: 'Mat_Crystal.None', band: 'rare' },
    // Crafting v2 (doc 53 §15): stone is a haul find, paper and dye are made.
    stone: { name: 'Stone', texture: 'Mat_Stone.None', band: 'common', article: 'some' },
    paper: { name: 'Paper', texture: 'Mat_Paper.None', band: 'uncommon', article: 'some' },
    dye: { name: 'Dye', texture: 'Mat_Dye.None', band: 'uncommon', article: 'some' },
    // Garden v2 (doc 31 §2.4, 2026-11-18). A picked bloom is
    // `bloom_<colour>` (`bloomItemId`), one row a `FLOWER_COLOURS` colour,
    // and is what the flower recipes spend. Compost is spent at a flower, not
    // a station; the Lucky Clover is a weed patch's rare find and Honey a
    // Combee resident's gift.
    bloom_white: { name: 'White Bloom', texture: 'Bloom_White.None', band: 'common' },
    bloom_yellow: { name: 'Yellow Bloom', texture: 'Bloom_Yellow.None', band: 'common' },
    bloom_red: { name: 'Red Bloom', texture: 'Bloom_Red.None', band: 'common' },
    bloom_orange: { name: 'Orange Bloom', texture: 'Bloom_Orange.None', band: 'common' },
    bloom_gold: { name: 'Gold Bloom', texture: 'Bloom_Gold.None', band: 'common' },
    bloom_purple: { name: 'Purple Bloom', texture: 'Bloom_Purple.None', band: 'common' },
    bloom_blue: { name: 'Blue Bloom', texture: 'Bloom_Blue.None', band: 'common' },
    bloom_black: { name: 'Black Bloom', texture: 'Bloom_Black.None', band: 'common' },
    bloom_pink: { name: 'Pink Bloom', texture: 'Bloom_Pink.None', band: 'common' },
    bloom_green: { name: 'Green Bloom', texture: 'Bloom_Green.None', band: 'common' },
    compost: { name: 'Compost', texture: 'Compost.None', band: 'uncommon', article: 'some' },
    lucky_clover: { name: 'Lucky Clover', texture: 'Lucky_Clover.None', band: 'rare' },
    honey: { name: 'Honey', texture: 'Honey_Jar.None', band: 'uncommon', article: 'some' },
};
const MATERIAL_DEFS: ItemDef[] = Object.entries(MATERIAL).map(([id, { name, texture, band, article }]) =>
    def({
        id,
        name,
        ...(article && { article }),
        category: 'material',
        texture,
        buyPrice: BALANCE.crafting.materialPrice[band].buy,
        sellPrice: BALANCE.crafting.materialPrice[band].sell,
        effect: { kind: 'none' },
        shopWeight: 0,
        // 99 to a slot, the ordinary `itemStackCap` — a recipe spends them
        // by the handful.
        stackable: true,
    }),
);

const TOOL: Record<string, { name: string; texture: string; article?: IndefiniteArticle }> = {
    hammer: { name: 'Hammer', texture: 'Tool_Hammer.None' },
    saw: { name: 'Saw', texture: 'Tool_Saw.None' },
    axe: { name: 'Axe', texture: 'Tool_Axe.None' },
    pickaxe: { name: 'Pickaxe', texture: 'Tool_Pickaxe.None' },
    shovel: { name: 'Shovel', texture: 'Tool_Shovel.None' },
    needle: { name: 'Needle', texture: 'Tool_Needle.None' },
    paintbrush: { name: 'Paintbrush', texture: 'Tool_Paintbrush.None' },
    recipe_scroll: { name: 'Recipe Scroll', texture: 'Tool_Recipe_Scroll.None' },
    blueprint: { name: 'Blueprint', texture: 'Tool_Blueprint.None' },
    net: { name: 'Net', texture: 'Tool_Net.None' },
    chisel: { name: 'Chisel', texture: 'Tool_Chisel.None' },
    tongs: { name: 'Tongs', texture: 'Tool_Tongs.None', article: 'some' },
    glue: { name: 'Glue', texture: 'Tool_Glue.None', article: 'some' },
    ruler: { name: 'Ruler', texture: 'Tool_Ruler.None' },
    scissors: { name: 'Scissors', texture: 'Tool_Scissors.None', article: 'some' },
    toolbox: { name: 'Toolbox', texture: 'Tool_Toolbox.None' },
};
const TOOL_DEFS: ItemDef[] = Object.entries(TOOL).map(([id, { name, texture, article }]) =>
    def({
        id,
        name,
        ...(article && { article }),
        category: 'tool',
        texture,
        buyPrice: BALANCE.crafting.toolPrice.buy,
        sellPrice: BALANCE.crafting.toolPrice.sell,
        effect: { kind: 'none' },
        shopWeight: 0,
        // One per slot: a tool is owned, not spent, so a second copy is
        // only ever something to sell.
        stackable: false,
    }),
);

// ─── home furniture + swatches (doc 22 §5, T2b) ───
// Generated, not hand-listed: the placement registries are the source of
// truth for what a piece IS, and an ItemDef is only its shape in the bag.
// Duplicating 250 rows by hand would guarantee the two tables drift.
const FURNITURE_DEFS: ItemDef[] = FURNITURE_PIECES.map((f: (typeof FURNITURE_PIECES)[number] & Pick<Partial<FurnitureDef>, 'retired'>) => {
    const { buy, sell } = furniturePrice(f);
    return def({
        id: f.id,
        name: f.label,
        ...(f.article && { article: f.article }),
        category: 'furniture',
        texture: f.itemTexture,
        buyPrice: buy,
        sellPrice: sell,
        effect: { kind: 'none' },
        shopWeight: f.shopWeight,
        floorLoot: f.floorLoot,
        lootWeight: f.lootWeight,
        ...(isReplacedFurniture(f.id) && { replaced: true, stallWeight: 0 }),
        ...((f.retired || isConvertedFurniture(f.id)) && { retired: true, stallWeight: 0 }),
        ...(isConvertedFurniture(f.id) && { sellPrice: 0, shopWeight: 0 }),
        // One piece, one place (doc 22 §4 inventory truth): a stacked
        // "×3 table" has no meaning once placement moves items out of the
        // bag one at a time.
        stackable: false,
    });
});

const SWATCH_DEFS: ItemDef[] = SWATCH_LIST.map(s => {
    const { buy, sell } = swatchPrice();
    return def({
        id: s.id,
        name: `${s.themeName} ${s.section === 'wall' ? 'Wallpaper' : 'Floor'}`,
        category: 'furniture',
        texture: swatchTexture(s.section),
        buyPrice: buy,
        sellPrice: sell,
        effect: { kind: 'none' },
        // Swatches are never in the DAILY rotation — the Wares counter
        // carries the whole owned catalogue at once (swatch-registry).
        shopWeight: 0,
        stackable: false,
    });
});

/**
 * The Watering Can (doc 31 §2.1, D4) — "a *Watering Can* item (Kecleon Wares,
 * one-time buy, in the bag)".
 *
 * A `tool` (doc 53 §1.2): never consumed, never thrown, never held for a
 * stat, and no `effect` at all. What it does is gate a verb — `plot.scene.ts`
 * refuses the `water` interaction without it — which is behaviour that lives
 * at the verb, not on the item.
 *
 * It was `held` until crafting gave the game more tools than this one, and
 * `held` cost it: a teammate could be handed it to hold, and storage filed it
 * under held items. `tool` keeps what `held` was there for. It is not
 * `furniture`, so it stays out of the editor's palette (you cannot place a
 * can) and out of the `'wares'` DAILY roll, which filters on the furniture
 * category. It reaches the counter through `gardenShelf()` instead — always
 * in stock until you own one, then gone, which is what "one-time buy" means
 * and is the same not-a-dice-roll treatment the swatch shelf gets (doc 22
 * §5.3). A tool the whole feature needs must never be something you wait out
 * a rotation for. Both that shelf and `GardenService.hasWateringCan()` match
 * the can by id, not by category.
 *
 * `stackable: false` says the second one is not a thing; `shopWeight: 0`
 * keeps it out of every other counter's roll.
 */
export const WATERING_CAN_ID = 'watering_can';

/**
 * The two better cans (doc 31 v2, `BALANCE.gardenV2.wateringCans`): Copper
 * waters a 3×3 patch and lifts tonight's breed chance, Gold lifts it more
 * and starts the radiant chain. Tools like the plain can, matched by id, and
 * reached two ways: the garden shelf offers each once the can below it is
 * owned (`gardenShelf`), and the Crafting Table makes each from the can
 * below it, which the recipe needs but does not spend. Unlike the plain can
 * they sell back, for more than the ore a crafted one spends.
 */
export const GARDEN_CAN_IDS: readonly string[] = BALANCE.gardenV2.wateringCans
    .map(can => can.itemId)
    .filter(id => id !== WATERING_CAN_ID);

/** The Info pane's line for a garden tool, by id. */
const GARDEN_TOOL_TEXT: Readonly<Record<string, string>> = {
    [WATERING_CAN_ID]: 'A garden tool. It lets you water the flowers on your plot, and it is never used up.',
    watering_can_copper: 'A garden tool. It waters a flower and the ones around it, and the flowers it waters are a little likelier to breed tonight. It is never used up.',
    watering_can_gold: 'A garden tool. Flowers it waters are likelier still to breed tonight, and a hybrid it waters may give a radiant seed. It is never used up.',
    [SHOVEL_ITEM_ID]: 'A garden and crafting tool. It digs a flower up whole, so you can plant it somewhere else. It is never used up.',
    [LUCKY_CHARM_ITEM_ID]: 'A lucky garden charm. While it is in your bag, the flowers on your plot are a little likelier to breed. It is never used up.',
};

/**
 * The Key (doc 30 §1.3.3) — one id, named here because three systems reach
 * for it: the tile handler spends it at a sealed staircase, the floor loot
 * pool carries it, and the wiki quotes its drop rate.
 */
export const SEALED_KEY_ITEM_ID = 'key';

/**
 * The Link Box (owner, 2026-09-22) — named here for the same reason the Key
 * is: the thing that SPENDS it is not the bag. The turn engine takes one when
 * a dungeon link is confirmed, the ground menu counts them to decide whether
 * a gap can be chained at all, and the wiki quotes where they come from.
 */
export const LINK_BOX_ITEM_ID = 'link_box';

/**
 * The keepsakes of A3-4b's return jobs (doc 70 §7, #6490): Team Rascal's
 * stash going home, one per board job (`story-quests.ts`, the `return-*`
 * quests). Why a bag row at all: a `deliver-item` job finds its target in
 * the leader's bag (`looseInBag` in the tile handler), so the thing carried
 * down to the client has to be an item. The job hands its keepsake over at
 * acceptance (`StoryQuestDef.handsOver`).
 *
 * Filed under `key`, beside the Key and the Link Box: a thing spent on
 * something other than the bag (here, a client), never traded. Nothing
 * sells it (`sellPrice: 0` keeps it off Kecleon's sell list), no shelf or
 * floor carries it, and it never reaches the Post Vault. The art is a
 * CDN-verified icon another row already uses, as the Watering Can's is.
 */
export const KEEPSAKE_ITEMS = {
    ribbon: 'keepsake_ribbon',
    kiteString: 'keepsake_kite_string',
    teacup: 'keepsake_teacup',
    shell: 'keepsake_m_shell',
} as const;

const KEEPSAKE_ROWS: readonly { id: string; name: string; texture: string; article?: IndefiniteArticle }[] = [
    { id: KEEPSAKE_ITEMS.ribbon, name: 'Ribbon', texture: 'Bow_Pink.None' },
    { id: KEEPSAKE_ITEMS.kiteString, name: 'Kite String', texture: 'Mat_String.None' },
    { id: KEEPSAKE_ITEMS.teacup, name: 'Teacup', texture: 'Mat_Clay.None' },
    // Said "em": "an M Shell", which the first letter would get wrong.
    { id: KEEPSAKE_ITEMS.shell, name: 'M Shell', texture: 'Mat_Shell.None', article: 'an' },
];

const KEEPSAKE_TEXT =
    'A keepsake from Team Rascal\'s stash, its label still on it. A job on the board says whose it is and where they are waiting. It cannot be used, sold or traded.';

/**
 * The Egg (doc 91 §8) — one id, because the egg service keeps the bag's row
 * and the `eggs` record in step, and the sale and trade doors refuse it.
 */
export const EGG_ITEM_ID = 'egg';

/**
 * The Plain Seed (doc 06 §3.12): what the Reviser Seed leaves behind. It is
 * not a lookalike, but it comes from nowhere else, so every source the
 * lookalikes are kept out of keeps it out too (`isLookalikeFamily`).
 */
export const PLAIN_SEED_ITEM_ID = 'plain_seed';

export const ITEM_REGISTRY: Record<string, ItemDef> = Object.fromEntries(
    [
        ...GUMMI_DEFS,
        def({
            id: WATERING_CAN_ID,
            name: 'Watering Can',
            category: 'tool',
            // A CDN-verified sprite another row already uses — the asset audit
            // HEAD-checks every texture, so a guessed `Watering_Can.None`
            // would be a red CI run for art nobody has drawn.
            texture: 'Bottle_Gray.None',
            buyPrice: 400,
            sellPrice: 0,
            effect: { kind: 'none' },
            shopWeight: 0,
            stackable: false,
        }),
        def({
            id: 'watering_can_copper',
            name: 'Copper Watering Can',
            category: 'tool',
            texture: 'Watering_Can_Copper.None',
            buyPrice: BALANCE.gardenV2.canPrice.watering_can_copper.buy,
            sellPrice: BALANCE.gardenV2.canPrice.watering_can_copper.sell,
            effect: { kind: 'none' },
            shopWeight: 0,
            stackable: false,
        }),
        def({
            id: 'watering_can_gold',
            name: 'Gold Watering Can',
            category: 'tool',
            texture: 'Watering_Can_Gold.None',
            buyPrice: BALANCE.gardenV2.canPrice.watering_can_gold.buy,
            sellPrice: BALANCE.gardenV2.canPrice.watering_can_gold.sell,
            effect: { kind: 'none' },
            shopWeight: 0,
            stackable: false,
        }),
        // The Lucky Charm (2026-11-18): a trinket crafted from a Lucky
        // Clover. A `tool` because it is owned and never spent; what it does
        // is passive, read off the bag at the garden's roll
        // (`carriesLuckyCharm`, `BALANCE.gardenV2.luckyCharmBreedBonus`).
        def({
            id: LUCKY_CHARM_ITEM_ID,
            name: 'Lucky Charm',
            category: 'tool',
            texture: 'Lucky_Charm.None',
            buyPrice: BALANCE.crafting.toolPrice.buy,
            sellPrice: BALANCE.crafting.toolPrice.sell,
            effect: { kind: 'none' },
            shopWeight: 0,
            stackable: false,
        }),
        ...EVO_DEFS,
        ...MATERIAL_DEFS,
        ...TOOL_DEFS,
        ...FURNITURE_DEFS,
        ...SWATCH_DEFS,
        // ─── food ───
        // The apples raise max belly when eaten with the belly full, by
        // Explorers of Sky's table (owner 2026-12-06): Apple +5, Big Apple
        // +10, Huge Apple +10, Golden Apple +50. Huge Apple shares the red
        // apple's icon as Big Apple does (EoS draws all three alike).
        def({ id: 'apple_red', name: 'Apple', category: 'food', texture: 'Apple_Red.None', buyPrice: 40, sellPrice: 10, effect: { kind: 'heal-belly', amount: 50, maxBellyRaise: 5 }, shopWeight: 10, floorLoot: true, stackable: true }),
        def({ id: 'big_apple', name: 'Big Apple', category: 'food', texture: 'Apple_Red.None', buyPrice: 120, sellPrice: 35, effect: { kind: 'heal-belly', amount: 100, maxBellyRaise: 10 }, shopWeight: 4, floorLoot: true, stackable: true }),
        // Huge and Golden Apples (2026-12-07) are finds, never stock: no shop
        // weight. The Huge Apple is a floor item at the pool's smallest
        // weight (1, rarer than any berry); the Golden Apple only comes out
        // of a wall, a rare row of `BURIED_LOOT_TABLE`. Both restore
        // `BALANCE.maxBellyCeiling`, so either fills any belly there is.
        def({ id: 'huge_apple', name: 'Huge Apple', category: 'food', texture: 'Apple_Red.None', buyPrice: 300, sellPrice: 90, effect: { kind: 'heal-belly', amount: BALANCE.maxBellyCeiling, maxBellyRaise: 10, raisesAlways: true }, shopWeight: 0, floorLoot: true, lootWeight: 1, stackable: true }),
        def({ id: 'golden_apple', name: 'Golden Apple', category: 'food', texture: 'Apple_Gold.None', buyPrice: 2500, sellPrice: 750, effect: { kind: 'heal-belly', amount: BALANCE.maxBellyCeiling, maxBellyRaise: 50, raisesAlways: true }, shopWeight: 0, stackable: true }),
        def({ id: 'grimy_food', name: 'Grimy Food', article: 'some', category: 'food', texture: 'Rock_Purple.None', buyPrice: 10, sellPrice: 2, effect: { kind: 'heal-belly', amount: 30, grimyRisk: true }, shopWeight: 0, floorLoot: true, stackable: true }),
        def({ id: 'rainbow_gummi', name: 'Rainbow Gummi', category: 'food', texture: 'Gummi_Gold.None', buyPrice: 800, sellPrice: 200, effect: { kind: 'iq-gain', allTypes: true, belly: 30 }, shopWeight: 1, stackable: true }),
        // Crafting v2 (doc 53 §15). The order asked for a belly fill AND a
        // heal on each; an item has one effect, so each keeps its main one
        // (the Meal Box its belly, the Berry Snack its heal). Neither drops
        // on a floor, which would reshuffle every floor seed's loot.
        def({ id: 'meal_box', name: 'Meal Box', category: 'food', texture: 'Meal_Box.None', buyPrice: 100, sellPrice: 30, effect: { kind: 'heal-belly', amount: 100 }, shopWeight: 2, stackable: true }),
        def({ id: 'berry_snack', name: 'Berry Snack', category: 'food', texture: 'Berry_Snack.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'heal-hp', amount: 50 }, shopWeight: 3, stackable: true }),

        // ─── berries ───
        def({ id: 'oran_berry', name: 'Oran Berry', category: 'berry', texture: 'Berry_Oran.None', buyPrice: 50, sellPrice: 15, effect: { kind: 'heal-hp', amount: 100 }, throwable: { applyEffectOnHit: true }, shopWeight: 10, floorLoot: true, stackable: true }),
        def({ id: 'sitrus_berry', name: 'Sitrus Berry', category: 'berry', texture: 'Berry_Sitrus.None', buyPrice: 150, sellPrice: 45, effect: { kind: 'heal-hp', amount: 200 }, throwable: { applyEffectOnHit: true }, shopWeight: 5, floorLoot: true, stackable: true }),
        def({ id: 'lum_berry', name: 'Lum Berry', category: 'berry', texture: 'Berry_Lum.None', buyPrice: 250, sellPrice: 70, effect: { kind: 'cure-status', statuses: 'all', guard: 'lumGuard' }, throwable: { applyEffectOnHit: true }, shopWeight: 3, floorLoot: true, stackable: true }),
        def({ id: 'pecha_berry', name: 'Pecha Berry', category: 'berry', texture: 'Berry_Pecha.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'cure-status', statuses: ['poison', 'badPoison'], guard: 'poisonGuard' }, throwable: { applyEffectOnHit: true }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'cheri_berry', name: 'Cheri Berry', category: 'berry', texture: 'Berry_Cheri.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'cure-status', statuses: ['paralysis'], guard: 'paralysisGuard' }, throwable: { applyEffectOnHit: true }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'chesto_berry', name: 'Chesto Berry', category: 'berry', texture: 'Berry_Chesto.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'cure-status', statuses: ['sleep', 'yawn'], guard: 'sleepGuard' }, throwable: { applyEffectOnHit: true }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'rawst_berry', name: 'Rawst Berry', category: 'berry', texture: 'Berry_Rawst.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'cure-status', statuses: ['burn'], guard: 'burnGuard' }, throwable: { applyEffectOnHit: true }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'aspear_berry', name: 'Aspear Berry', category: 'berry', texture: 'Berry_Aspear.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'cure-status', statuses: ['freeze'], guard: 'freezeGuard' }, throwable: { applyEffectOnHit: true }, shopWeight: 6, floorLoot: true, stackable: true }),
        // Leppa Berry: the Elixir's cheap, throwable cousin. PMD's own PP
        // berry, and the only way to top a teammate's PP up from across a
        // room — a thrown Elixir does nothing, because a drink is not
        // throwable, while a berry is eaten by whoever it hits.
        def({ id: 'leppa_berry', name: 'Leppa Berry', category: 'berry', texture: 'Berry_Leppa.None', buyPrice: 100, sellPrice: 30, effect: { kind: 'restore-pp', amount: 10 }, throwable: { applyEffectOnHit: true }, shopWeight: 5, floorLoot: true, stackable: true }),

        // ─── seeds (throwing a seed feeds it to the target — PMD-critical) ───
        def({ id: 'reviver_seed', name: 'Reviver Seed', category: 'seed', texture: 'Seed_Yellow.None', buyPrice: 500, sellPrice: 150, effect: { kind: 'revive' }, shopWeight: 3, floorLoot: true, lootWeight: BALANCE.reviverSeedSupply.floorLootWeight, stackable: true }),
        def({ id: 'max_reviver_seed', name: 'Max Reviver Seed', category: 'seed', texture: 'Seed_White.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'revive', full: true }, shopWeight: 1, stackable: true }),
        def({ id: 'blast_seed', name: 'Blast Seed', category: 'seed', texture: 'Seed_Red.None', buyPrice: 90, sellPrice: 25, effect: { kind: 'damage', amount: 40 }, throwable: { damage: 40 }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'sleep_seed', name: 'Sleep Seed', category: 'seed', texture: 'Seed_DarkBlue.None', buyPrice: 80, sellPrice: 25, effect: { kind: 'apply-status', status: 'sleep' }, throwable: { applyEffectOnHit: true }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'stun_seed', name: 'Stun Seed', category: 'seed', texture: 'Seed_Brown.None', buyPrice: 80, sellPrice: 25, effect: { kind: 'apply-status', status: 'paralysis' }, throwable: { applyEffectOnHit: true }, shopWeight: 5, floorLoot: true, stackable: true }),
        def({ id: 'warp_seed', name: 'Warp Seed', category: 'seed', texture: 'Seed_Green.None', buyPrice: 70, sellPrice: 20, effect: { kind: 'warp' }, throwable: { applyEffectOnHit: true }, shopWeight: 4, floorLoot: true, stackable: true }),
        def({ id: 'heal_seed', name: 'Heal Seed', category: 'seed', texture: 'Seed_Blue.None', buyPrice: 200, sellPrice: 60, effect: { kind: 'cure-status', statuses: 'all' }, throwable: { applyEffectOnHit: true }, shopWeight: 3, floorLoot: true, stackable: true }),
        def({ id: 'doom_seed', name: 'Doom Seed', category: 'seed', texture: 'Seed_DarkBlue.None', buyPrice: 30, sellPrice: 5, effect: { kind: 'level-change', delta: -1 }, throwable: { applyEffectOnHit: true }, shopWeight: 0, floorLoot: true, stackable: true }),
        def({ id: 'joy_seed', name: 'Joy Seed', category: 'seed', texture: 'Seed_White.None', buyPrice: 2000, sellPrice: 500, effect: { kind: 'level-change', delta: 1 }, shopWeight: 1, floorLoot: true, stackable: true }),
        // The catalogue pass (2026-09-20). The seed shelf is where PMD keeps
        // its verbs, so this is where the new EFFECTS live rather than new
        // numbers: two stage-movers, a speed-up and two permanent rewards.
        // They wear the dump's seed sprite, the Reviver Seed's shape (owner
        // 2026-12-09: a seed must look like a seed). They wore its `Herb_*`
        // sprites before, which are leaves, PMDO's White, Mental and Power
        // Herb. The seed comes in seven colors and every one was already
        // worn, so each of these shares one until its own recolor lands
        // (`docs/art/orders/2026-12-04-berry-seed-icons.md`, rows 11 to 15):
        // the herb's own color where the seed has it (Totter red, Quick
        // green, Life blue), PMDO's own dark-blue seed for the Vile, and red
        // for the Violent, whose yellow herb would have made it the Reviver
        // Seed's exact picture.
        //
        // Totter Seed: the Totter Orb's single target, and the cheap answer
        // to one dangerous foe rather than to a room. Thrown, it confuses
        // whoever it hits — eaten, it confuses YOU, which is PMD's own joke
        // and the reason the Info pane says so plainly.
        // The Blinker Seed and its answer (doc 30 §1.1, G4d). Both are canon
        // Explorers of Sky seeds and both ride the existing `apply-status` /
        // `cure-status` kinds, so the pair is two registry rows and nothing
        // else — including thrown, which is the way you use the blinding one
        // on somebody other than yourself.
        //
        // Both textures are SHARED with an older seed, which the registry
        // already does in three places (Seed_Yellow is the Reviver and the
        // Golden, Seed_DarkBlue the Sleep and the Doom): the dump ships seeds
        // in seven colours and all seven were spoken for. Dark for the one
        // that blinds, blue for the one that cures, matching the Sleep and
        // Heal Seeds they sit beside. The Eyedrop Seed clears Dropeye too
        // (#6643): Explorers of Sky keeps Blinker, Dropeye and its Eyedrops
        // in one slot, so the Eyedrops it gives end either.
        def({ id: 'blinker_seed', name: 'Blinker Seed', category: 'seed', texture: 'Seed_DarkBlue.None', buyPrice: 80, sellPrice: 25, effect: { kind: 'apply-status', status: 'blinker' }, throwable: { applyEffectOnHit: true }, shopWeight: 5, floorLoot: true, stackable: true }),
        def({ id: 'eyedrop_seed', name: 'Eyedrop Seed', category: 'seed', texture: 'Seed_Blue.None', buyPrice: 100, sellPrice: 30, effect: { kind: 'cure-status', statuses: ['blinker', 'dropeye'] }, throwable: { applyEffectOnHit: true }, shopWeight: 4, floorLoot: true, stackable: true }),
        def({ id: 'totter_seed', name: 'Totter Seed', category: 'seed', texture: 'Seed_Red.None', buyPrice: 90, sellPrice: 25, effect: { kind: 'apply-status', status: 'confusion' }, throwable: { applyEffectOnHit: true }, shopWeight: 5, floorLoot: true, stackable: true }),
        // Violent Seed: the eater's own Attack and Sp. Attack go up together,
        // so it helps a mixed attacker and a boss fight rather than a build.
        def({ id: 'violent_seed', name: 'Violent Seed', category: 'seed', texture: 'Seed_Red.None', buyPrice: 300, sellPrice: 90, effect: { kind: 'stat-stage', stats: ['atk', 'spAtk'], delta: BALANCE.violentSeedStages }, shopWeight: 2, floorLoot: true, stackable: true }),
        // Vile Seed: the mirror image, thrown. Both defences of whoever it
        // hits drop for the floor — the answer to a wall you cannot dent.
        def({ id: 'vile_seed', name: 'Vile Seed', category: 'seed', texture: 'Seed_DarkBlue.None', buyPrice: 300, sellPrice: 90, effect: { kind: 'stat-stage', stats: ['def', 'spDef'], delta: -BALANCE.vileSeedStages }, throwable: { applyEffectOnHit: true }, shopWeight: 2, floorLoot: true, stackable: true }),
        // Quick Seed: one member moves at double speed for
        // `BALANCE.travelSpeedBoostTurns` turns (timed, like every item
        // speed-up, `travel-speed.ts`) — the All-Mach Orb's effect for two
        // thirds of the price, spent on one body instead of the team.
        def({ id: 'quick_seed', name: 'Quick Seed', category: 'seed', texture: 'Seed_Green.None', buyPrice: 200, sellPrice: 60, effect: { kind: 'travel-speed' }, shopWeight: 3, floorLoot: true, stackable: true }),
        // Life Seed: the only permanent max-HP gain in the game. Deliberately
        // NOT throwable — a permanent reward should be a choice about who
        // eats it, made in the bag, not a thing that lands on whoever is
        // standing in the way.
        // Its rose picture (owner, 2026-12-24) goes ahead of the blue seed it
        // shared with the Heal Seed (docs/art/orders/2026-12-04-berry-seed-icons.md).
        def({ id: 'life_seed', name: 'Life Seed', category: 'seed', texture: 'Seed_Blue.None', icon: 'item/Seed_Life.None.png', buyPrice: 2500, sellPrice: 700, effect: { kind: 'permanent-stat', stat: 'maxHp', amount: BALANCE.lifeSeedMaxHp }, shopWeight: 1, floorLoot: true, stackable: true }),
        // Golden Seed: the Joy Seed's rare big brother — five levels at once,
        // and the deepest-floor find in the pool.
        def({ id: 'golden_seed', name: 'Golden Seed', category: 'seed', texture: 'Seed_Yellow.None', buyPrice: 5000, sellPrice: 1200, effect: { kind: 'level-change', delta: BALANCE.goldenSeedLevels }, shopWeight: 1, floorLoot: true, stackable: true }),

        // ─── drinks ───
        def({ id: 'elixir', name: 'Elixir', category: 'drink', texture: 'Medicine_Green.None', buyPrice: 120, sellPrice: 35, effect: { kind: 'restore-pp', amount: 10 }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'max_elixir', name: 'Max Elixir', category: 'drink', texture: 'Medicine_Purple.None', buyPrice: 350, sellPrice: 100, effect: { kind: 'restore-pp', amount: 'all' }, shopWeight: 2, floorLoot: true, stackable: true }),
        def({ id: 'protein', name: 'Protein', category: 'drink', texture: 'Medicine_Red.None', buyPrice: 1500, sellPrice: 400, effect: { kind: 'permanent-stat', stat: 'atk', amount: 1 }, shopWeight: 1, floorLoot: true, lootWeight: BALANCE.vitaminSupply.floorLootWeight, stacksInStorage: true }),
        def({ id: 'iron', name: 'Iron', category: 'drink', texture: 'Medicine_Yellow.None', buyPrice: 1500, sellPrice: 400, effect: { kind: 'permanent-stat', stat: 'def', amount: 1 }, shopWeight: 1, floorLoot: true, lootWeight: BALANCE.vitaminSupply.floorLootWeight, stacksInStorage: true }),
        def({ id: 'calcium', name: 'Calcium', category: 'drink', texture: 'Medicine_Orange.None', buyPrice: 1500, sellPrice: 400, effect: { kind: 'permanent-stat', stat: 'spAtk', amount: 1 }, shopWeight: 1, floorLoot: true, lootWeight: BALANCE.vitaminSupply.floorLootWeight, stacksInStorage: true }),
        def({ id: 'zinc', name: 'Zinc', category: 'drink', texture: 'Bottle_Gray.None', buyPrice: 1500, sellPrice: 400, effect: { kind: 'permanent-stat', stat: 'spDef', amount: 1 }, shopWeight: 1, floorLoot: true, lootWeight: BALANCE.vitaminSupply.floorLootWeight, stacksInStorage: true }),
        // Dream Juice — the Stadium bar's only line (doc 26 §10.4b). NEW on
        // 2026-09-20: the owner asked for a bar "you can drink dream juice"
        // at, and nothing in the game had ever been called that. The closest
        // thing that already existed is the `juice` anchor on the north map,
        // whose painted owner is a Shuckle — the series' juice-maker — so the
        // bar's keeper is a Shuckle and this is what he pours. Deliberately
        // modest: a cheap belly refill, `shopWeight: 0` so Kecleon never
        // stocks it and no floor drops it. It is bought at the bar or not at
        // all, which is the whole reason to walk over to the bar.
        def({ id: 'dream_juice', name: 'Dream Juice', article: 'some', category: 'drink', texture: 'Bottle_Purple.None', buyPrice: 80, sellPrice: 20, effect: { kind: 'heal-belly', amount: 50 }, shopWeight: 0, stackable: true }),
        // Crafting v2's drinks (doc 53 §15): a Violent Seed's pair of stages,
        // one each and up only, and a Quick Seed's speed, for one floor.
        def({ id: 'power_drink', name: 'Power Drink', category: 'drink', texture: 'Drink_Power.None', buyPrice: 120, sellPrice: 35, effect: { kind: 'stat-stage', stats: ['atk', 'spAtk'], delta: 1 }, shopWeight: 2, stackable: true }),
        def({ id: 'guard_drink', name: 'Guard Drink', category: 'drink', texture: 'Drink_Guard.None', buyPrice: 120, sellPrice: 35, effect: { kind: 'stat-stage', stats: ['def', 'spDef'], delta: 1 }, shopWeight: 2, stackable: true }),
        def({ id: 'swift_drink', name: 'Swift Drink', category: 'drink', texture: 'Drink_Swift.None', buyPrice: 150, sellPrice: 45, effect: { kind: 'travel-speed' }, shopWeight: 2, stackable: true }),

        // ─── orbs (room scope) ───
        def({ id: 'wonder_orb', name: 'Wonder Orb', category: 'orb', texture: 'Orb_Blue.None', buyPrice: 250, sellPrice: 75, effect: { kind: 'room-effect', effect: 'reveal-map' }, shopWeight: 3, floorLoot: true, particle: 'Wish' }),
        def({ id: 'escape_orb', name: 'Escape Orb', category: 'orb', texture: 'Orb_Green.None', buyPrice: 150, sellPrice: 45, effect: { kind: 'escape' }, shopWeight: 5, floorLoot: true, stackable: true, particle: 'Vacuum_Wave' }),
        def({ id: 'petrify_orb', name: 'Petrify Orb', category: 'orb', texture: 'Orb_Brown.None', buyPrice: 200, sellPrice: 60, effect: { kind: 'room-effect', effect: 'hold-foes' }, shopWeight: 4, floorLoot: true, particle: 'Stone_Edge_Rock' }),
        def({ id: 'luminous_orb', name: 'Luminous Orb', category: 'orb', texture: 'Orb_Yellow.None', buyPrice: 200, sellPrice: 60, effect: { kind: 'room-effect', effect: 'reveal-map' }, shopWeight: 4, floorLoot: true, particle: 'Sun' }),
        def({ id: 'all_mach_orb', name: 'All-Mach Orb', category: 'orb', texture: 'Orb_Red.None', buyPrice: 300, sellPrice: 90, effect: { kind: 'room-effect', effect: 'team-speed' }, shopWeight: 2, floorLoot: true, particle: 'Swift_Star' }),
        def({ id: 'totter_orb', name: 'Totter Orb', category: 'orb', texture: 'Orb_Pink.None', buyPrice: 220, sellPrice: 65, effect: { kind: 'room-effect', effect: 'confuse-foes' }, shopWeight: 3, floorLoot: true, particle: 'Wave_Circle_Pink' }),
        def({ id: 'foe_hold_orb', name: 'Foe-Hold Orb', category: 'orb', texture: 'Orb_Purple.None', buyPrice: 280, sellPrice: 85, effect: { kind: 'room-effect', effect: 'hold-foes' }, shopWeight: 2, floorLoot: true, particle: 'Protect_Blue' }),
        def({ id: 'warp_orb', name: 'Warp Orb', category: 'orb', texture: 'Orb_White.None', buyPrice: 250, sellPrice: 75, effect: { kind: 'room-effect', effect: 'warp-foes' }, shopWeight: 3, floorLoot: true, particle: 'Wave_Circle_Yellow' }),
        // Cleanse Orb (doc 30 §1.4): the counter to a Sticky Trap. Stocked
        // and dropped like the other orbs; the `Wish` sparkle is reused
        // rather than guessed — every particle key here is CDN-verified.
        def({ id: 'cleanse_orb', name: 'Cleanse Orb', category: 'orb', texture: 'Orb_Blue.None', buyPrice: 200, sellPrice: 60, effect: { kind: 'cleanse-sticky' }, shopWeight: 3, floorLoot: true, particle: 'Wish' }),
        // Slumber Orb: the room sleeps. Distinct from Petrify/Foe-Hold in the
        // one way that matters in PMD — sleep BREAKS when the sleeper is hit,
        // so this buys a free approach rather than a free kill, and the
        // status engine's own wake roll is what makes that true.
        def({ id: 'slumber_orb', name: 'Slumber Orb', category: 'orb', texture: 'Orb_DarkBlue.None', buyPrice: 260, sellPrice: 80, effect: { kind: 'room-effect', effect: 'sleep-foes' }, shopWeight: 3, floorLoot: true, particle: 'Wave_Circle_Pink' }),
        // All-Protect Orb: the only orb in the game aimed at the TEAM's
        // defence rather than at the foes. Everyone who is with you gets the
        // Protect state — the same one the move grants, expiring the same way.
        // Invisify Orb (doc 30 §1.1, G4d). Priced with the All-Protect Orb:
        // both buy the whole team a few turns of not being hit, one by
        // refusing the damage and one by never being aimed at.
        def({ id: 'invisify_orb', name: 'Invisify Orb', category: 'orb', texture: 'Orb_Tan.None', buyPrice: 380, sellPrice: 115, effect: { kind: 'room-effect', effect: 'team-invisible' }, shopWeight: 2, floorLoot: true, particle: 'Vacuum_Wave' }),
        // Tunnel Wand: digs the straight line of breakable rock in front of
        // its user. It is never sold and never lies on the floor: no
        // `shopWeight` (a weighted row would join the counters' daily roll
        // and the dungeon stall) and no `floorLoot` (a loot row would move
        // FLOOR_LOOT_POOL under every existing floor seed). It comes only out
        // of a wall, as a rare row of `BURIED_LOOT_TABLE`: you dig the wand
        // out of the rock. Filed with the orbs because it is used from the
        // bag and spent the same way.
        def({ id: 'tunnel_wand', name: 'Tunnel Wand', category: 'orb', texture: 'Wand_Green.None', buyPrice: 600, sellPrice: 180, effect: { kind: 'tunnel' }, shopWeight: 0, particle: 'Rock_Smash' }),
        def({ id: 'all_protect_orb', name: 'All-Protect Orb', category: 'orb', texture: 'Orb_LightBlue.None', buyPrice: 400, sellPrice: 120, effect: { kind: 'room-effect', effect: 'team-protect' }, shopWeight: 2, floorLoot: true, particle: 'Protect_Blue' }),

        // ─── held items (passive; hooks in scene/status-engine/recruit rolls) ───
        // Every row with a passive `held` effect carries `maxPerStock: 1`: a
        // counter lists one at a time, never the 1 to 3 copies the roll
        // gives a berry (owner playtest 2026-11-29). The Luminous Ribbon is
        // spent at the Spring, one per evolution, so it keeps the roll.
        // The four +10 bands: 1,900 to buy (owner 2026-12-23, was 800), so the
        // first one comes after about four dungeons instead of two. Under
        // 2,000 on purpose: that line moves an item into the daily board's
        // `unique` pool (docs/audit/held-item-value.md).
        def({ id: 'power_band', name: 'Power Band', category: 'held', texture: 'Band_Tan.None', buyPrice: 1900, sellPrice: 250, effect: { kind: 'held' }, held: { atk: 10 }, shopWeight: 2, maxPerStock: 1 }),
        def({ id: 'special_band', name: 'Special Band', category: 'held', texture: 'Band_Pink.None', buyPrice: 1900, sellPrice: 250, effect: { kind: 'held' }, held: { spAtk: 10 }, shopWeight: 2, maxPerStock: 1 }),
        def({ id: 'defense_scarf', name: 'Defense Scarf', category: 'held', texture: 'Scarf_Green.None', buyPrice: 1900, sellPrice: 250, effect: { kind: 'held' }, held: { def: 10 }, shopWeight: 2, maxPerStock: 1 }),
        def({ id: 'zinc_band', name: 'Zinc Band', category: 'held', texture: 'Band_Gray.None', buyPrice: 1900, sellPrice: 250, effect: { kind: 'held' }, held: { spDef: 10 }, shopWeight: 2, maxPerStock: 1 }),
        def({ id: 'pecha_scarf', name: 'Pecha Scarf', category: 'held', texture: 'Scarf_Pink.None', buyPrice: 1200, sellPrice: 350, effect: { kind: 'held' }, held: { immuneStatuses: ['poison', 'badPoison'] }, shopWeight: 1, maxPerStock: 1 }),
        def({ id: 'sleepless', name: 'Insomniscope', category: 'held', texture: 'Specs_DarkBlue.None', buyPrice: 1200, sellPrice: 350, effect: { kind: 'held' }, held: { immuneStatuses: ['sleep', 'yawn'] }, shopWeight: 1, maxPerStock: 1 }),
        // The catalogue pass (2026-09-20). Two more of PMD's status bands —
        // the statuses they block are the two the existing shelf left open,
        // so the set now reads as a choice between threats rather than a
        // choice between an item and nothing.
        def({ id: 'persim_band', name: 'Persim Band', category: 'held', texture: 'Band_Brown.None', buyPrice: 1200, sellPrice: 350, effect: { kind: 'held' }, held: { immuneStatuses: ['confusion'] }, shopWeight: 1, maxPerStock: 1 }),
        def({ id: 'twist_band', name: 'Twist Band', category: 'held', texture: 'Band_Green.None', buyPrice: 1200, sellPrice: 350, effect: { kind: 'held' }, held: { immuneStatuses: ['cringe'] }, shopWeight: 1, maxPerStock: 1 }),
        // Pierce Band: the first held item that changes a VERB rather than a
        // number — every Gravelerock, seed and berry this Pokémon throws runs
        // the whole line instead of stopping at the first body. It is the
        // Pierce Hurler IQ skill made permanent and buyable, so a member who
        // will never roll that skill can still be the party's thrower. Its
        // throws also grow with the holder's level (owner 2026-12-23).
        def({ id: 'pierce_band', name: 'Pierce Band', category: 'held', texture: 'Belt_Brown.None', buyPrice: 1500, sellPrice: 450, effect: { kind: 'held' }, held: { thrownPierce: true, thrownDamagePerLevel: BALANCE.pierceBandThrowDamagePerLevel }, shopWeight: 1, maxPerStock: 1 }),
        // ─── the Specs (doc 06 §3.7–§3.8) ───
        // Both are shop-only on purpose: `floorLoot` would widen
        // the floor-loot pools, and every seeded floor in the game draws its
        // items from one of those arrays by index. Adding a row shifts every subsequent draw
        // on every existing seed — a determinism change smuggled in with a
        // content addition. Putting them in the catalogue lane's hands is the
        // right place for that decision, not this one.
        //
        // X-Ray Specs: PMD's own item, and PMD's own reading of it — the
        // Explorers/Rescue Team text is "see the location of items and
        // Pokémon on the map", so `items` and `foes` and nothing else.
        // Traps are deliberately absent: those are the Goggle Specs' job, in
        // the source game and here (`goggle_specs`, below). Stairs are
        // absent too, and that one is OURS rather than PMD's — the hidden
        // staircase (doc 30 §1.3) only enters `minimapStairs` once it has
        // actually been seen, and a held item that launders a secret the
        // floor has not shown you yet would make that rule unobservable.
        // Items buried in walls ARE shown: they are items, and "see the
        // location of items" is the source game's own text. They are the
        // one family only the Specs show, explored ground or not.
        def({ id: 'xray_specs', name: 'X-Ray Specs', article: 'some', category: 'held', texture: 'Specs_Red.None', buyPrice: 2400, sellPrice: 700, effect: { kind: 'held' }, held: { revealsOnMap: ['items', 'foes', 'buried'] }, shopWeight: 1, maxPerStock: 1 }),
        // Farsight Specs: NOT a PMD item — original to this game (owner,
        // 2026-09-20). It is the other half of making the dungeon camera an
        // earned thing rather than a free one: see
        // `BALANCE.dungeonZoomRequiresSpecs` for what the gate costs a player
        // who has not bought these, and doc 06 §3.8 for why it is an item at
        // all.
        //
        // Priced as a long-term goal (owner playtest 2026-11-29: "1500poke
        // for one, and offering THREE at the shop all at once is not a great
        // experience for the economy"). The camera is a permanent
        // convenience that one pair buys for every run after, so it costs
        // what a stretch of runs earns rather than what one run does.
        // Median cash per clear (the clear reward plus every Poké pile on
        // the floors, measured on real floors through `fingerprintFloor`,
        // 12 seeds per dungeon) is 493 in Act 1 and 2,505 in Act 2, and 750
        // to 970 across Act 1's last three dungeons. So 12,000 is about 24
        // median Act 1 clears, 12 to 16 at the end of Act 1, where a
        // saver first has the money for it, and about 5 in Act 2. Board
        // pay and loot sold at the counter shorten that. It now costs five
        // times the X-Ray pair, which reveals more; whether X-Ray Specs
        // should climb too is the owner's call, not settled here.
        //
        // Selling back pays 10%, so buying and selling is never a profit
        // and a pair from a stall is a good find, not a jackpot.
        //
        // Rare on purpose: weight 0.35 puts it in about 1.0% of the green
        // counter's rolls at rank tier 0, rising to 1.3% at the top tier as
        // the stock grows (40,000 seeded days each; it was 2.9% to 3.7% at
        // weight 1). That is a pair about every 97 days at tier 0, so the
        // counter first shows one weeks into a save, by which time the
        // 12 to 16 runs above are the honest count. A dungeon stall rolls it
        // at `stallWeight` 0.05: 0.12% of stalls and 0.06% of Ursaring's
        // bazaars (200,000 floor seeds, from 2.3% and 1.1%). Never more
        // than one pair in a stock (`maxPerStock`): the counter used to roll
        // 1 to 3 copies of every row, and 2% of days listed two or three.
        // The Trade Post's Imports stall and the daily board read this
        // price through pmd-contracts' `market-items.generated.ts`.
        def({ id: 'farsight_specs', name: 'Farsight Specs', article: 'some', category: 'held', texture: 'Specs_Yellow.None', buyPrice: 12000, sellPrice: 1200, effect: { kind: 'held' }, held: { dungeonZoom: true }, shopWeight: 0.35, stallWeight: 0.05, maxPerStock: 1 }),
        def({ id: 'friend_bow', name: 'Friend Bow', category: 'held', texture: 'Bow_Pink.None', buyPrice: 3000, sellPrice: 900, effect: { kind: 'held' }, held: { recruitBonus: 0.1 }, shopWeight: 0, maxPerStock: 1 }),
        // Stamina Band (Explorers of Sky, owner 2026-12-06): the leader
        // holding it drains belly at half the rate. A rare find, never stock:
        // a floor item at the pool's smallest weight (1) and no shop weight.
        // Its icon is the light-blue belt, an existing CDN sprite (no band
        // of that color was free; the Pierce Band wears a belt too).
        def({ id: 'stamina_band', name: 'Stamina Band', category: 'held', texture: 'Belt_LightBlue.None', buyPrice: 1500, sellPrice: 450, effect: { kind: 'held' }, held: { bellyDrainSteps: BALANCE.staminaBandBellyDrainSteps }, shopWeight: 0, floorLoot: true, lootWeight: 1, maxPerStock: 1 }),
        def({ id: 'joy_ribbon', name: 'Joy Ribbon', category: 'held', texture: 'Bow_Fuschia.None', buyPrice: 2000, sellPrice: 600, effect: { kind: 'held' }, held: { xpFromDamage: 1 }, shopWeight: 1, maxPerStock: 1 }),
        // ─── Discord's held-item pass (doc 06 §3.14, owner 2026-12-19) ───
        // Three Explorers of Sky held items players asked for: the Goggle
        // Specs first, then the Scope Lens and the Weather Band. The Mobile
        // Scarf is held by the owner (a Ghost already walks through walls
        // here), and the Heal Ribbon waits on that call.
        //
        // Counter only, like the Specs above: `stallWeight: 0` keeps all three
        // off the dungeon stalls, whose stock is drawn from the floor seed, so
        // no seeded floor's stall moves and the generator keeps its version.
        //
        // Goggle Specs: the leader holding them sees every trap on the floor
        // on the minimap, found or not, explored ground or not. The map only:
        // the floor still hides the trap, and stepping on it still springs
        // it. That is the line the Gaggle Specs have shown as the Goggle
        // Specs' Info text since 2026-12-15. They wear the light-blue Specs,
        // the icon the Gaggle Specs borrowed for them.
        def({ id: 'goggle_specs', name: 'Goggle Specs', article: 'some', category: 'held', texture: 'Specs_LightBlue.None', buyPrice: 1800, sellPrice: 550, effect: { kind: 'held' }, held: { revealsOnMap: ['traps'] }, shopWeight: 1, stallWeight: 0, maxPerStock: 1 }),
        // Scope Lens: the holder lands critical hits more often. The CDN has
        // no lens, so it wears the yellow scarf, which no other row does.
        def({ id: 'scope_lens', name: 'Scope Lens', article: 'a', category: 'held', texture: 'Scarf_Yellow.None', buyPrice: 1500, sellPrice: 450, effect: { kind: 'held' }, held: { critBonus: BALANCE.scopeLensCritBonus }, shopWeight: 1, stallWeight: 0, maxPerStock: 1 }),
        // Weather Band: sandstorm, hail and snow do not hurt the holder. Every
        // band color is taken, so it wears the white belt, as the Pierce and
        // Stamina Bands wear belts.
        def({ id: 'weather_band', name: 'Weather Band', category: 'held', texture: 'Belt_White.None', buyPrice: 1200, sellPrice: 350, effect: { kind: 'held' }, held: { weatherProof: true }, shopWeight: 1, stallWeight: 0, maxPerStock: 1 }),
        // Evolution catch-all (design doc 12): stands in for stones/trade/
        // friendship conditions at the Luminous Spring; consumed on use
        def({ id: 'luminous_ribbon', name: 'Luminous Ribbon', category: 'held', texture: 'Bow_Silver.None', buyPrice: 5000, sellPrice: 1500, effect: { kind: 'none' }, shopWeight: 1 }),
        // Mirror Ribbon (doc 111): priced and found like a special evolution
        // item. It wears the CDN's blue bow, which no other row does.
        def({ id: 'mirror_ribbon', name: 'Mirror Ribbon', category: 'held', texture: 'Bow_Blue.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'none' }, shopWeight: 0, stallWeight: 0, vaultEligible: false, genderItem: true, evolutionBand: 'special' }),

        // ─── the Key, and the boxes it buys you (doc 30 §1.3.3–§1.3.4) ───
        // Two item kinds that are USED somewhere other than the bag, which
        // is why they carry their own effect verbs rather than `none`: a
        // `none` here would be indistinguishable from a bug, and doc 30's
        // audit called both of these "enum only" precisely because nothing
        // ever read them.
        def({
            id: SEALED_KEY_ITEM_ID,
            name: 'Key',
            category: 'key',
            texture: 'Key_Brown.None',
            // Never on a SHELF — `shopWeight: 0` is what keeps a Key off
            // every counter, because a Key you could buy would turn the
            // sealed staircase from a find into a purchase (EoS does not
            // sell them). `buyPrice` is still a real number because it is
            // also what Kecleon's buy-back is derived from, and every item
            // in the registry must be worth more to buy than to sell or the
            // counter is a money printer (`item-registry.spec.ts`).
            buyPrice: 200,
            sellPrice: 60,
            effect: { kind: 'sealed-key' },
            shopWeight: 0,
            floorLoot: true,
            // The rarest thing in the flat loot bag, alongside the boxes.
            lootWeight: 1,
            stackable: true,
        }),
        // ─── the Link Box (owner, 2026-09-22) ───
        // Rescue Team's own item, and Rescue Team's own rule: linking two
        // moves in the field spends one. Filed with the Key above because it
        // is the same KIND of thing — an item whose use happens somewhere
        // other than the bag (here, the ground menu's Link Moves page) — and
        // `item-use-handler` says so rather than eating it silently.
        def({
            id: LINK_BOX_ITEM_ID,
            name: 'Link Box',
            category: 'key',
            // CDN-verified and used by no other row. The eight Box_* sprites
            // are spoken for by the deposit boxes, and a Link Box that looked
            // like a Nifty Box would read as something to carry to Xatu.
            texture: 'Machine_Blue.None',
            // Mid-shelf: dearer than a staple berry, well under a TM. Sky
            // sells these at Kecleon's and so do we — the fee for arranging a
            // chain, not a rare drop you hoard.
            buyPrice: 300,
            sellPrice: 90,
            // On the green counter (uncommon, ~1 in 5 rolls of the weight
            // total) and on the floor at the same weight — `lootWeight` is
            // deliberately absent, which means "as often as the shelf", the
            // default every consumable uses.
            shopWeight: 2,
            floorLoot: true,
            stackable: true,
            effect: { kind: 'link-box' },
        }),
        ...DEPOSIT_BOXES.map(box =>
            def({
                id: box.id,
                name: box.name,
                category: 'box',
                texture: box.texture,
                // Unbuyable for the same reason and in the same way as the
                // Key above: `shopWeight: 0`, and a nominal buy price that
                // stays above the sell price.
                buyPrice: 700 * box.tier,
                // Xatu's counter is the point of a box; selling one is the
                // player deciding otherwise, and the price rises with tier.
                sellPrice: 200 * box.tier,
                effect: { kind: 'deposit-box' },
                shopWeight: 0,
                // Only the boxes marked `onFloors` are floor loot: the
                // tier-1 three and the Pretty Box (common evolution items,
                // 2026-12-07). The eight together would be 3.4% of every
                // item tile — a box every second floor — and a Gorgeous Box
                // you can find lying around is not what a Key is for: the
                // rest come out of sealed chambers and nowhere else
                // (`chamberTreasure`).
                floorLoot: box.onFloors,
                lootWeight: box.lootWeight,
                // One box, one appraisal — a stacked "×3 Nifty Box" would
                // have to be opened three times anyway, and the dialog lists
                // boxes one row each.
                stackable: false,
            }),
        ),
        // ─── the Treasure Box (doc 88 §5, EX-4a) ───
        // Opened by Xatu like the eight above, so it shares their effect and
        // its words, at a tier-1 box's prices. It is on no floor, shelf or
        // stall, and off the market with what it holds (doc 88 §9 Q5).
        def({
            id: TREASURE_BOX.id,
            name: TREASURE_BOX.name,
            category: 'box',
            texture: TREASURE_BOX.texture,
            buyPrice: 700,
            sellPrice: 200,
            effect: { kind: 'deposit-box' },
            shopWeight: 0,
            stallWeight: 0,
            stackable: false,
            vaultEligible: false,
        }),
        // ─── A3-4b's keepsakes (see `KEEPSAKE_ITEMS`) ───
        ...KEEPSAKE_ROWS.map(row =>
            def({
                id: row.id,
                name: row.name,
                ...(row.article && { article: row.article }),
                category: 'key',
                texture: row.texture,
                // Never bought; the buy price only has to stay above the sell.
                buyPrice: 1,
                sellPrice: 0,
                effect: { kind: 'none' },
                shopWeight: 0,
                stallWeight: 0,
                vaultEligible: false,
                stackable: false,
            }),
        ),
        // ─── the Egg (doc 91 §6, §8) ───
        // One copy in one bag slot, given only by a board notice's "???"
        // (EG-4) and kept in step with its `eggs` record by `EggService`.
        // Never on a shelf, a stall or a floor (`shopWeight`/`stallWeight`
        // 0, no `floorLoot`), never vault-eligible (so never sent by Post
        // Vault or listed), `never` in `TRADE_CATEGORY_RULES`, and worth
        // nothing to a counter: `sellPrice: 0` keeps it off the green
        // counter's buy-back list, and the dungeon's carpet and Swalot refuse
        // it by `isEggItem`. `buyPrice` is nominal, above the sell price like
        // every row's (`item-registry.spec.ts`). The icon is EG-8's own
        // Egg (`EGG_ART.icon`, `docs/art/eggs/README.md`), so the bag and a
        // dungeon floor, which reads `texture`, both draw it.
        def({
            id: EGG_ITEM_ID,
            name: 'Egg',
            category: 'egg',
            texture: 'Egg_Spotted.None',
            buyPrice: 1,
            sellPrice: 0,
            effect: { kind: 'egg' },
            shopWeight: 0,
            stallWeight: 0,
            stackable: false,
            vaultEligible: false,
        }),

        // ─── Explorers of Sky exclusive items (doc 88, EX-1a) ───
        // One row per source item whose effect kind is one of EX-1's ten,
        // built from the source row (`exclusiveItemDef`): never on a shelf,
        // a stall or a floor, worth nothing to a counter, never vault-eligible.
        ...EXCLUSIVE_ITEM_DEFS,

        // ─── lookalikes (doc 06 §3.12, #6643) ───
        // Explorers of Sky's puns on real items. Each wears its counterpart's
        // icon (the `texture` below is the counterpart's own) and shows its
        // counterpart's Info text followed by "...?" (`describeItem`); what it
        // really does is the wiki's alone (`lookalike.truth`). None is sold
        // at a counter (`shopWeight: 0`) or is `floorLoot`: they lie on
        // their Explorers of Sky dungeons' floors (`LOOKALIKE_LOOT`, at
        // `BALANCE.floorLoot.lookalikes`), and the Y-Ray Specs, which Sky
        // sells only at Zero Isle South's Kecleon shop, are on dungeon
        // stalls from `BALANCE.stallMinDungeonLevel` instead
        // (`features/wiki/lookalike-sources.spec.ts`). Sell prices are
        // Explorers of Sky's; a buy price is Sky's where it sells the item
        // (Oren Berry, Gravelyrock, Mix Elixir, the Y-Ray Specs' 9,000 on the
        // Mystery Dungeon Wiki) and 0 where it never does, which
        // `item-registry.spec.ts` exempts from buy > sell.
        // Categories are Sky's too: the Gravelyrock is food there, and the
        // Gone Pebble ammunition that can also be used from the bag
        // (`isThrowOnlyItem`).
        //
        // The No-Stick Cap is not in this game, so the No-Slip Cap borrows the
        // nearest CDN icon no other row wears (the gray crown, the only
        // headwear on the CDN) and its counterpart's Info text is written
        // here in our own words (`disguise`). The Gaggle Specs did the same
        // until the Goggle Specs arrived (doc 06 §3.14): they now wear the
        // Goggle Specs' row, icon and Info text, as every other lookalike
        // wears its counterpart's.
        def({ id: 'dough_seed', name: 'Dough Seed', category: 'seed', texture: 'Seed_DarkBlue.None', buyPrice: 0, sellPrice: 20, effect: { kind: 'lookalike', variant: 'dough' }, throwable: { applyEffectOnHit: true }, shopWeight: 0, stallWeight: 0, stackable: true, lookalike: { of: 'doom_seed', icon: 'item/Seed_Dough.None.png', truth: 'Eaten in a dungeon, it scatters more Poké across the next floor. In Aegis Cave it does nothing.' } }),
        def({ id: 'gaggle_specs', name: 'Gaggle Specs', article: 'some', category: 'held', texture: 'Specs_LightBlue.None', buyPrice: 0, sellPrice: 350, effect: { kind: 'held' }, held: { foesTargetFirst: true }, shopWeight: 0, stallWeight: 0, maxPerStock: 1, lookalike: { of: 'goggle_specs', truth: 'Foes go after the Pokémon holding it before anyone else.' } }),
        def({ id: 'gone_pebble', name: 'Gone Pebble', category: 'throwable', texture: 'Rock_Gray.None', buyPrice: 0, sellPrice: 2, effect: { kind: 'lookalike', variant: 'sob-endure' }, throwable: { damage: 10, range: 5, arc: true }, shopWeight: 0, stallWeight: 0, stackable: true, lookalike: { of: 'geo_pebble', icon: 'item/Rock_Gone.None.png', truth: 'Used from the bag, it moves its user to tears, and then the user Endures: a hit that would knock it out leaves it at 1 HP. Thrown, it deals 10 damage, lobbed over walls like a rock.' } }),
        def({ id: 'gravelyrock', name: 'Gravelyrock', category: 'food', texture: 'Rock_Brown.None', buyPrice: 50, sellPrice: 5, effect: { kind: 'lookalike', variant: 'species-iq', species: ['Sudowoodo', 'Bonsly'], iq: 10, belly: 11, maxBellyRaise: 5 }, shopWeight: 0, stallWeight: 0, stackable: true, lookalike: { of: 'gravelerock', icon: 'item/Rock_Gravely.None.png', truth: 'Any Pokémon can eat it: it restores 11 belly, and eaten with the Belly full it raises max Belly by 5 for the rest of the expedition. A Sudowoodo or a Bonsly that eats it also gains 10 IQ.' } }),
        def({ id: 'mix_elixir', name: 'Mix Elixir', category: 'drink', texture: 'Medicine_Purple.None', buyPrice: 250, sellPrice: 25, effect: { kind: 'lookalike', variant: 'species-pp', species: ['Linoone'] }, shopWeight: 0, stallWeight: 0, stackable: true, lookalike: { of: 'max_elixir', icon: 'item/Medicine_Mix.None.png', truth: 'Restores all PP for every move, but only for a Linoone. Any other Pokémon drinks it for nothing.' } }),
        def({ id: 'no_slip_cap', name: 'No-Slip Cap', category: 'held', texture: 'Crown_Gray.None', buyPrice: 0, sellPrice: 550, effect: { kind: 'held' }, held: { bagTurnsSticky: true }, shopWeight: 0, stallWeight: 0, maxPerStock: 1, lookalike: { looksLike: 'No-Stick Cap', disguise: 'Held: keeps items from turning sticky.', truth: 'While a team member holds it, the items in the bag turn sticky one at a time.' } }),
        def({ id: 'oren_berry', name: 'Oren Berry', category: 'berry', texture: 'Berry_Oran.None', buyPrice: 50, sellPrice: 5, effect: { kind: 'lookalike', variant: 'hurt-eater', damage: 10 }, throwable: { applyEffectOnHit: true }, shopWeight: 0, stallWeight: 0, stackable: true, lookalike: { of: 'oran_berry', icon: 'item/Berry_Oren.None.png', truth: 'Eating it hurts: the eater takes 10 damage.' } }),
        def({ id: 'reviser_seed', name: 'Reviser Seed', category: 'seed', texture: 'Seed_Yellow.None', buyPrice: 0, sellPrice: 80, effect: { kind: 'lookalike', variant: 'reviser' }, shopWeight: 0, stallWeight: 0, stackable: true, lookalike: { of: 'reviver_seed', icon: 'item/Seed_Reviser.None.png', truth: 'It revives a fainted Pokémon only if that Pokémon knows the Item Master IQ skill, and the Pokémon then faints again, laughing. The seed is left behind as a Plain Seed.' } }),
        // The two lookalike seeds whose statuses are their own (#6643): Dropeye
        // and Slip, eaten or thrown like the Eyedrop and Sleep Seeds they wear.
        def({ id: 'dropeye_seed', name: 'Dropeye Seed', category: 'seed', texture: 'Seed_Blue.None', buyPrice: 0, sellPrice: 6, effect: { kind: 'apply-status', status: 'dropeye' }, throwable: { applyEffectOnHit: true }, shopWeight: 0, stallWeight: 0, stackable: true, lookalike: { of: 'eyedrop_seed', truth: `Eating it gives the eater Dropeye for ${BALANCE.dropeyeTurns.min} to ${BALANCE.dropeyeTurns.max} turns: a leader sees only a few tiles around itself, even in a lit room, though its map still works. An Eyedrop Seed clears it. Thrown, it gives Dropeye to whoever it hits.` } }),
        def({ id: 'slip_seed', name: 'Slip Seed', category: 'seed', texture: 'Seed_DarkBlue.None', buyPrice: 0, sellPrice: 35, effect: { kind: 'apply-status', status: 'slip' }, throwable: { applyEffectOnHit: true }, shopWeight: 0, stallWeight: 0, stackable: true, lookalike: { of: 'sleep_seed', icon: 'item/Seed_Slip.None.png', truth: 'Eating it gives the eater Slip: it can walk on water until the floor ends. Lava and chasms stay closed. Thrown, it gives Slip to whoever it hits, foe or not.' } }),
        def({ id: 'via_seed', name: 'Via Seed', category: 'seed', texture: 'Seed_DarkBlue.None', buyPrice: 0, sellPrice: 50, effect: { kind: 'lookalike', variant: 'see-ya-warp' }, throwable: { applyEffectOnHit: true }, shopWeight: 0, stallWeight: 0, stackable: true, lookalike: { of: 'vile_seed', icon: 'item/Seed_Via.None.png', truth: 'The eater says "See-ya!" and warps to another spot on the floor.' } }),
        def({ id: 'wander_gummi', name: 'Wander Gummi', category: 'food', texture: 'Gummi_Gold_2.None', buyPrice: 0, sellPrice: 60, effect: { kind: 'apply-status', status: 'blinker' }, shopWeight: 0, stallWeight: 0, stackable: true, lookalike: { of: 'wonder_gummi', icon: 'item/Gummi_Wander.None.png', truth: 'Eating it blinds the eater (Blinker). It raises no IQ.' } }),
        // The Y-Ray Specs are on dungeon stalls from DL 70
        // (`BALANCE.stallMinDungeonLevel`) at a quarter of the X-Ray Specs'
        // stall weight: Sky sells them in one deep shop, and nowhere else.
        def({ id: 'yray_specs', name: 'Y-Ray Specs', article: 'some', category: 'held', texture: 'Specs_Red.None', buyPrice: 9000, sellPrice: 900, effect: { kind: 'held' }, held: { hidesOnMap: ['items', 'foes'], blindsNonLeader: true }, shopWeight: 0, stallWeight: 0.25, maxPerStock: 1, lookalike: { of: 'xray_specs', truth: 'Held by the leader, it hides items and Pokémon on the minimap. Any other Pokémon holding it is blinded (Blinker).' } }),
        // The Plain Seed: a real Explorers of Sky seed with no special
        // effect, which fills the Belly a little when eaten (its sell price
        // and its 6 Poké are Sky's). Never sold, stalled or found: only the
        // Reviser Seed leaves one behind.
        def({ id: PLAIN_SEED_ITEM_ID, name: 'Plain Seed', category: 'seed', texture: 'Seed_Brown.None', buyPrice: 6, sellPrice: 1, effect: { kind: 'heal-belly', amount: BALANCE.eatenItemBelly }, shopWeight: 0, stallWeight: 0, stackable: true }),

        // ─── throwables ───
        def({ id: 'gravelerock', name: 'Gravelerock', category: 'throwable', texture: 'Rock_Brown.None', buyPrice: 20, sellPrice: 4, effect: { kind: 'damage', amount: 10 }, throwable: { damage: 10, range: 5, arc: true }, shopWeight: 8, floorLoot: true, stackable: true }),
        def({ id: 'iron_thorn', name: 'Iron Thorn', category: 'throwable', texture: 'Stick_DarkBlue.None', buyPrice: 40, sellPrice: 8, effect: { kind: 'damage', amount: 15 }, throwable: { damage: 15, pierce: true, range: 8 }, shopWeight: 5, floorLoot: true, stackable: true }),
        def({ id: 'silver_spike', name: 'Silver Spike', category: 'throwable', texture: 'Stick_White.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'damage', amount: 20 }, throwable: { damage: 20, pierce: true, range: 10 }, shopWeight: 3, floorLoot: true, stackable: true }),
        // The two ENDS of the ammunition ladder, added 2026-09-20. The middle
        // of PMD's list was left out then as re-tiers of the three rows
        // above; crafting v2 added three of it, below.
        //
        // Geo Pebble: what a rank-1 team can afford by the dozen — lobbed
        // over walls like a Gravelerock, for less than half the damage.
        def({ id: 'geo_pebble', name: 'Geo Pebble', category: 'throwable', texture: 'Rock_Gray.None', buyPrice: 10, sellPrice: 2, effect: { kind: 'damage', amount: 6 }, throwable: { damage: 6, range: 5, arc: true }, shopWeight: 8, floorLoot: true, stackable: true }),
        // Golden Thorn: the top of the ladder, and the reason to keep a
        // throwing slot free late — a full-line pierce for 35.
        def({ id: 'golden_thorn', name: 'Golden Thorn', category: 'throwable', texture: 'Thorn_Yellow.None', buyPrice: 200, sellPrice: 50, effect: { kind: 'damage', amount: 35 }, throwable: { damage: 35, pierce: true, range: 10 }, shopWeight: 2, floorLoot: true, stackable: true }),
        // Crafting v2 (doc 53 §15): the cheap straight throws a workshop
        // makes by the handful. Not floor loot, so no floor seed changes.
        def({ id: 'stick', name: 'Stick', category: 'throwable', texture: 'Stick.None', buyPrice: 10, sellPrice: 2, effect: { kind: 'damage', amount: 4 }, throwable: { damage: 4, range: 10 }, shopWeight: 4, stackable: true }),
        def({ id: 'corsola_twig', name: 'Corsola Twig', category: 'throwable', texture: 'Corsola_Twig.None', buyPrice: 30, sellPrice: 6, effect: { kind: 'damage', amount: 8 }, throwable: { damage: 8, range: 10 }, shopWeight: 3, stackable: true }),
        def({ id: 'cacnea_spike', name: 'Cacnea Spike', category: 'throwable', texture: 'Cacnea_Spike.None', buyPrice: 40, sellPrice: 8, effect: { kind: 'damage', amount: 12 }, throwable: { damage: 12, range: 10 }, shopWeight: 3, stackable: true }),

        // ─── forme items (doc 109) ───
        // Each is from its own Pokémon's boss and nowhere else (`formeFor`).
        // The textures are stand-ins from the CDN until the items' own icons
        // are drawn (doc 109 §10 lists them).
        formeItem('blue_orb', 'Blue Orb', 'Orb_Blue.None', 'Kyogre'),
        formeItem('red_orb', 'Red Orb', 'Orb_Red.None', 'Groudon'),
        formeItem('adamant_crystal', 'Adamant Crystal', 'Crystal_Blue.None', 'Dialga', ['Steel', 'Dragon']),
        formeItem('lustrous_globe', 'Lustrous Globe', 'Crystal_Pink.None', 'Palkia', ['Water', 'Dragon']),
        formeItem('griseous_core', 'Griseous Core', 'Stone_Gold.None', 'Giratina', ['Ghost', 'Dragon']),
        // Ogerpon's masks (doc 109 §11), found once `BALANCE.ogerponMasks` is
        // on. No stand-in: nothing on the CDN looks like a mask, so each waits
        // for its own icon (`PENDING_UPLOAD`) and shows as plainly missing.
        formeItem('wellspring_mask', 'Wellspring Mask', '', 'Ogerpon', undefined, { icon: 'item/Wellspring_Mask.None.png', formeMask: { type: 'Water', ability: 'Water Absorb' } }),
        formeItem('hearthflame_mask', 'Hearthflame Mask', '', 'Ogerpon', undefined, { icon: 'item/Hearthflame_Mask.None.png', formeMask: { type: 'Fire', ability: 'Mold Breaker' } }),
        formeItem('cornerstone_mask', 'Cornerstone Mask', '', 'Ogerpon', undefined, { icon: 'item/Cornerstone_Mask.None.png', formeMask: { type: 'Rock', ability: 'Sturdy' } }),
        // Found once `BALANCE.zygardeMega` is on (doc 114). Its own icon waits on
        // `PENDING_UPLOAD`, and the green stone stands in until then.
        formeItem('zygardite', 'Zygardite', 'Stone_Green.None', 'Zygarde', undefined, { icon: 'item/Mega_Zygardite.None.png', formeFrom: 'Complete' }),
        // Found once `BALANCE.crownedFormes` is on (doc 109 §12). No stand-in, as
        // with the masks: each waits for its own icon (`PENDING_UPLOAD`).
        formeItem('rusted_sword', 'Rusted Sword', '', 'Zacian', undefined, { icon: 'item/Rusted_Sword.None.png', formeCrown: { types: ['Fairy', 'Steel'], raises: 'Attack' } }),
        formeItem('rusted_shield', 'Rusted Shield', '', 'Zamazenta', undefined, { icon: 'item/Rusted_Shield.None.png', formeCrown: { types: ['Fighting', 'Steel'], raises: 'Defense and Sp. Def' } }),

        // ─── fusion tools (doc 113 §3) ───
        // Nothing hands one out until `BALANCE.fusions` is on. No stand-in, as
        // with the masks: each waits for its own icon (`PENDING_UPLOAD`).
        fusionTool('dna_splicers', 'DNA Splicers', 'item/DNA_Splicers.None.png', 'Kyurem', ['Zekrom', 'Reshiram'], 'some'),
        fusionTool('n_solarizer', 'N-Solarizer', 'item/N-Solarizer.None.png', 'Necrozma', ['Solgaleo']),
        fusionTool('n_lunarizer', 'N-Lunarizer', 'item/N-Lunarizer.None.png', 'Necrozma', ['Lunala']),

        // ─── TMs (single-use, learnset-checked) ───
        // Generated from TM_LIST above — the disc colour is the move's
        // damage class. Add a TM by adding a row there, not here.
        ...TM_DEFS,
        ...RETIRED_TM_DEFS,
        // ─── mega stones ───
        // GENERATED by scripts/generate-mega-stones.ts — do not hand-edit.
        // Inlined (not imported) so item-registry stays a self-contained
        // leaf: the content-audit scripts import it under node
        // --experimental-strip-types, which can't resolve a local value
        // import. Regenerate: pnpm --filter @singularity/pmd-online generate:mega-stones
        // <<< MEGA_STONES_START
        def({ id: 'abomasite', name: 'Abomasite', category: 'held', texture: 'Mega_Abomasite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Abomasnow' }),
        def({ id: 'absolite', name: 'Absolite', category: 'held', texture: 'Mega_Absolite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Absol' }),
        def({ id: 'aerodactylite', name: 'Aerodactylite', category: 'held', texture: 'Mega_Aerodactylite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Aerodactyl' }),
        def({ id: 'aggronite', name: 'Aggronite', category: 'held', texture: 'Mega_Aggronite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Aggron' }),
        def({ id: 'alakazite', name: 'Alakazite', category: 'held', texture: 'Mega_Alakazite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Alakazam' }),
        def({ id: 'altarianite', name: 'Altarianite', category: 'held', texture: 'Mega_Altarianite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Altaria' }),
        def({ id: 'ampharosite', name: 'Ampharosite', category: 'held', texture: 'Mega_Ampharosite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Ampharos' }),
        def({ id: 'audinite', name: 'Audinite', category: 'held', texture: 'Mega_Audinite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Audino' }),
        def({ id: 'banettite', name: 'Banettite', category: 'held', texture: 'Mega_Banettite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Banette' }),
        def({ id: 'beedrillite', name: 'Beedrillite', category: 'held', texture: 'Mega_Beedrillite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Beedrill' }),
        def({ id: 'blastoisinite', name: 'Blastoisinite', category: 'held', texture: 'Mega_Blastoisinite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Blastoise' }),
        def({ id: 'blazikenite', name: 'Blazikenite', category: 'held', texture: 'Mega_Blazikenite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Blaziken' }),
        def({ id: 'cameruptite', name: 'Cameruptite', category: 'held', texture: 'Mega_Cameruptite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Camerupt' }),
        def({ id: 'charizardite_x', name: 'Charizardite X', category: 'held', texture: 'Mega_Charizardite_X.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Charizard' }),
        def({ id: 'charizardite_y', name: 'Charizardite Y', category: 'held', texture: 'Mega_Charizardite_Y.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Charizard' }),
        def({ id: 'diancite', name: 'Diancite', category: 'held', texture: 'Mega_Diancite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Diancie' }),
        def({ id: 'galladite', name: 'Galladite', category: 'held', texture: 'Mega_Galladite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Gallade' }),
        def({ id: 'garchompite', name: 'Garchompite', category: 'held', texture: 'Mega_Garchompite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Garchomp' }),
        def({ id: 'gardevoirite', name: 'Gardevoirite', category: 'held', texture: 'Mega_Gardevoirite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Gardevoir' }),
        def({ id: 'gengarite', name: 'Gengarite', category: 'held', texture: 'Mega_Gengarite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Gengar' }),
        def({ id: 'glalitite', name: 'Glalitite', category: 'held', texture: 'Mega_Glalitite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Glalie' }),
        def({ id: 'gyaradosite', name: 'Gyaradosite', category: 'held', texture: 'Mega_Gyaradosite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Gyarados' }),
        def({ id: 'heracronite', name: 'Heracronite', category: 'held', texture: 'Mega_Heracronite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Heracross' }),
        def({ id: 'houndoominite', name: 'Houndoominite', category: 'held', texture: 'Mega_Houndoominite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Houndoom' }),
        def({ id: 'kangaskhanite', name: 'Kangaskhanite', category: 'held', texture: 'Mega_Kangaskhanite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Kangaskhan' }),
        def({ id: 'latiasite', name: 'Latiasite', category: 'held', texture: 'Mega_Latiasite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Latias' }),
        def({ id: 'latiosite', name: 'Latiosite', category: 'held', texture: 'Mega_Latiosite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Latios' }),
        def({ id: 'lopunnite', name: 'Lopunnite', category: 'held', texture: 'Mega_Lopunnite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Lopunny' }),
        def({ id: 'lucarionite', name: 'Lucarionite', category: 'held', texture: 'Mega_Lucarionite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Lucario' }),
        def({ id: 'manectite', name: 'Manectite', category: 'held', texture: 'Mega_Manectite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Manectric' }),
        def({ id: 'mawilite', name: 'Mawilite', category: 'held', texture: 'Mega_Mawilite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Mawile' }),
        def({ id: 'medichamite', name: 'Medichamite', category: 'held', texture: 'Mega_Medichamite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Medicham' }),
        def({ id: 'metagrossite', name: 'Metagrossite', category: 'held', texture: 'Mega_Metagrossite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Metagross' }),
        def({ id: 'mewtwonite_x', name: 'Mewtwonite X', category: 'held', texture: 'Mega_Mewtwonite_X.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Mewtwo' }),
        def({ id: 'mewtwonite_y', name: 'Mewtwonite Y', category: 'held', texture: 'Mega_Mewtwonite_Y.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Mewtwo' }),
        def({ id: 'pidgeotite', name: 'Pidgeotite', category: 'held', texture: 'Mega_Pidgeotite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Pidgeot' }),
        def({ id: 'pinsirite', name: 'Pinsirite', category: 'held', texture: 'Mega_Pinsirite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Pinsir' }),
        def({ id: 'sablenite', name: 'Sablenite', category: 'held', texture: 'Mega_Sablenite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Sableye' }),
        def({ id: 'salamencite', name: 'Salamencite', category: 'held', texture: 'Mega_Salamencite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Salamence' }),
        def({ id: 'sceptilite', name: 'Sceptilite', category: 'held', texture: 'Mega_Sceptilite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Sceptile' }),
        def({ id: 'scizorite', name: 'Scizorite', category: 'held', texture: 'Mega_Scizorite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Scizor' }),
        def({ id: 'sharpedonite', name: 'Sharpedonite', category: 'held', texture: 'Mega_Sharpedonite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Sharpedo' }),
        def({ id: 'slowbronite', name: 'Slowbronite', category: 'held', texture: 'Mega_Slowbronite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Slowbro' }),
        def({ id: 'steelixite', name: 'Steelixite', category: 'held', texture: 'Mega_Steelixite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Steelix' }),
        def({ id: 'swampertite', name: 'Swampertite', category: 'held', texture: 'Mega_Swampertite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Swampert' }),
        def({ id: 'tyranitarite', name: 'Tyranitarite', category: 'held', texture: 'Mega_Tyranitarite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Tyranitar' }),
        def({ id: 'venusaurite', name: 'Venusaurite', category: 'held', texture: 'Mega_Venusaurite.None', buyPrice: 3000, sellPrice: 800, effect: { kind: 'held' }, shopWeight: 1, megaStone: true, megaFor: 'Venusaur' }),
        // <<< MEGA_STONES_END
    ]
        .map(withVaultEligibility)
        .map(item => [item.id, item]),
);

/**
 * Poké money pile (doc 06): a floor pickup that credits RUN MONEY directly —
 * it never enters the bag (tile-interaction special-cases the id), never
 * shops (shopWeight 0), and never rolls from FLOOR_LOOT_POOL (floorLoot
 * false — DungeonStateManager seeds piles separately with a DL-scaled
 * amount stored in the tile's count).
 */
export const POKE_MONEY_ITEM_ID = 'poke_money';

/**
 * How many entries an item takes in a floor-loot pool: its base weight
 * (`lootWeight`, else `shopWeight`, at least 1) times `multiplier` (the
 * pool's theme, band and signature multipliers, multiplied together) times
 * `BALANCE.floorLoot.poolResolution`, rounded and at least 1, so a half
 * weight (the Reviver Seed's 1.5, owner 2026-11-04) or a 0.4 multiplier is
 * still a whole number of entries. A `multiplier` of 0 is none at all: a
 * gated row (a Golden Seed below its band) is out of the pool, not rare.
 */
export function floorLootEntries(item: Pick<ItemDef, 'lootWeight' | 'shopWeight'>, multiplier = 1): number {
    if (multiplier === 0) return 0;
    return Math.max(
        1,
        Math.round(Math.max(1, item.lootWeight ?? item.shopWeight) * multiplier * BALANCE.floorLoot.poolResolution),
    );
}

/**
 * The floor treasure rows: the Key and every deposit box that lies on floors
 * (`onFloors`). They are never in a theme pool. A floor item draws them from
 * their own sub-pool (`TREASURE_SUBPOOL`, `shared/lib/items/floor-loot-pool.ts`)
 * at `BALANCE.floorLoot.treasureShare`, so a treasure's odds are one number in
 * every dungeon.
 */
const FLOOR_TREASURE_IDS: ReadonlySet<string> = new Set([
    SEALED_KEY_ITEM_ID,
    ...DEPOSIT_BOXES.filter(box => box.onFloors).map(box => box.id),
]);

/** Whether `itemId` is a floor treasure row (the Key or an `onFloors` box). */
export function isFloorTreasure(itemId: string): boolean {
    return FLOOR_TREASURE_IDS.has(itemId);
}

/**
 * The neutral beginner floor-loot pool, for readers that want "the" pool: a
 * floor of a run with no theme tags at DL 14 or below. It is exactly
 * `floorLootPool(NEUTRAL_LOOT_KEY)` (`shared/lib/items/floor-loot-pool.ts`,
 * which the floors draw from since generator v16, and whose spec holds the
 * two equal): every non-treasure `floorLoot` row in `ITEM_REGISTRY` order,
 * at its base weight and the beginner band's multipliers, so it holds no
 * Golden or Joy Seed and no Key or box.
 */
export const FLOOR_LOOT_POOL: readonly string[] = Object.freeze(
    Object.values(ITEM_REGISTRY)
        .filter(item => item.floorLoot && !isFloorTreasure(item.id))
        .flatMap(item =>
            Array<string>(floorLootEntries(item, BALANCE.floorLoot.bandMultipliers.beginner[item.id] ?? 1)).fill(item.id),
        ),
);

/** The rows of the boxes that remember their foe, one object an id, so a template binding stays stable. */
const FOE_BOX_DEFS = new Map<string, ItemDef>();

/**
 * An item's row. A Treasure Box that remembers its foe (`treasureBoxFoe`) has
 * no row of its own: it is the Treasure Box's, under the id it was asked by.
 */
export function getItemDef(id: string): ItemDef | undefined {
    const row = ITEM_REGISTRY[id];
    if (row) return row;
    const base = registryItemId(id);
    if (base === id) return undefined;
    let def = FOE_BOX_DEFS.get(id);
    if (!def) FOE_BOX_DEFS.set(id, (def = { ...ITEM_REGISTRY[base], id }));
    return def;
}

/**
 * Whether `itemId` is the Egg (doc 91 §8). What the sale doors ask before
 * they offer Poké or a swap for a bag row: an Egg is never sold.
 */
export function isEggItem(itemId: string): boolean {
    return itemId === EGG_ITEM_ID;
}

/**
 * Whether `itemId` is an Explorers of Sky exclusive item (doc 88 §3). What
 * the sale and hold doors ask before they offer Poké, a swap or a slot for a
 * bag row: an exclusive item works from the bag and is never sold or held.
 */
export function isExclusiveItem(itemId: string): boolean {
    return ITEM_REGISTRY[itemId]?.category === 'exclusive';
}

/**
 * Whether `itemId` gives a Pokémon another forme (doc 109, `ItemDef.formeFor`).
 * What everything that could lose or sell one asks: a foe's theft, Knock Off,
 * a Trip Trap, a collapse, a trade and Kecleon's stall all leave it alone.
 */
export function isFormeItem(itemId: string | null | undefined): boolean {
    return !!itemId && ITEM_REGISTRY[itemId]?.formeFor !== undefined;
}

/** The item that changes a Pokémon's gender (doc 111). */
export const MIRROR_RIBBON_ID = 'mirror_ribbon';

/**
 * In the registry, but handed out by nothing until its switch is on: the
 * Mirror Ribbon (`BALANCE.genderItem`), Ogerpon's masks
 * (`BALANCE.ogerponMasks`), the Zygardite (`BALANCE.zygardeMega`), the Rusted
 * Sword and Shield (`BALANCE.crownedFormes`) and the fusion tools
 * (`BALANCE.fusions`). Every source and every public list of
 * items leaves such a row out; a copy somebody holds all the same still works.
 */
export function isHeldBackItem(item: Pick<ItemDef, 'genderItem' | 'formeMask' | 'formeFrom' | 'formeCrown' | 'formeFusion'>): boolean {
    return (item.genderItem === true && !BALANCE.genderItem.dropsEnabled)
        || (item.formeMask !== undefined && !BALANCE.ogerponMasks.dropsEnabled)
        || (item.formeFrom !== undefined && !BALANCE.zygardeMega.dropsEnabled)
        || (item.formeCrown !== undefined && !BALANCE.crownedFormes.dropsEnabled)
        || (item.formeFusion !== undefined && !BALANCE.fusions.dropsEnabled);
}

// ─── The Specs: two rules, two predicates, read nowhere else (doc 06 §3.7–§3.8) ───

/**
 * Minimap marker families the holder of `heldItemId` sees through unexplored
 * ground. Empty for everyone who is not wearing X-Ray or Goggle Specs.
 *
 * This is a RULE, not a redraw: the minimap asks it once per render and
 * threads the answer through a single visibility predicate, so "what do the
 * Specs show" is answerable by reading this line rather than by auditing
 * every marker loop for an `if`.
 *
 * Same `getItemDef(id)?.held` idiom as the status-immunity hook in
 * `status-engine.ts` — a held item is a lookup, never a stored flag, so a
 * mid-run give/take or a leader switch is live the moment it happens.
 */
export function minimapRevealsFor(
    heldItemId: string | null | undefined,
): readonly MinimapReveal[] {
    if (!heldItemId) return NO_REVEALS;
    return getItemDef(heldItemId)?.held?.revealsOnMap ?? NO_REVEALS;
}

/**
 * Minimap marker families the LEADER holding `heldItemId` can NOT see, on
 * explored ground or not: the Y-Ray Specs' `hidesOnMap` (doc 06 §3.12), the
 * lookalike of the X-Ray Specs. Empty for every other item. The rule beside
 * `minimapRevealsFor`, read the same way: once per render, by the minimap,
 * and never by reaching into `held` at a draw site (`markerShows` in
 * dungeon-minimap.component.ts).
 */
export function minimapHidesFor(
    heldItemId: string | null | undefined,
): readonly MinimapReveal[] {
    if (!heldItemId) return NO_REVEALS;
    return getItemDef(heldItemId)?.held?.hidesOnMap ?? NO_REVEALS;
}

/**
 * Whether the dungeon camera will zoom for the party this leader is running.
 *
 * THE one predicate. Every zoom route in the dungeon — the wheel, the
 * two-finger pinch, and the per-frame guard that pins the camera back when
 * the Specs leave the leader's hand mid-floor — goes through here, and
 * `BALANCE.dungeonZoomRequiresSpecs` is consulted here and nowhere else. A
 * caller that reads that flag itself has bypassed the switch; a route that
 * does not call this is an ungated route.
 *
 * With the flag off this is unconditionally true, which is exactly the
 * pre-2026-09-20 behaviour: everybody zooms, and Farsight Specs grant
 * something that was already free rather than something broken.
 */
export function canZoomDungeon(heldItemId: string | null | undefined): boolean {
    if (!BALANCE.dungeonZoomRequiresSpecs) return true;
    if (!heldItemId) return false;
    return getItemDef(heldItemId)?.held?.dungeonZoom === true;
}

/**
 * The belly drain's steps for a leader holding `heldItemId`: the Stamina
 * Band's `bellyDrainSteps`, else 0. Read in the turn engine's belly clock,
 * which sums it with Energy Saver's, a hearty meal's and Gluttony's.
 */
export function heldBellyDrainSteps(heldItemId: string | null | undefined): number {
    if (!heldItemId) return 0;
    return getItemDef(heldItemId)?.held?.bellyDrainSteps ?? 0;
}

// ─── Lookalikes (doc 06 §3.12, #6643) ───

/** Whether `item` is a lookalike (it has a `lookalike` disguise). */
export function isLookalike(item: Pick<ItemDef, 'lookalike'> | undefined): boolean {
    return item?.lookalike !== undefined;
}

/**
 * A lookalike, or the Plain Seed the Reviser Seed leaves behind: the rows
 * every source is kept from (shops, stalls, floors, the market table, the
 * board's rewards, the café, the crafts). `lookalike-sources.spec.ts`.
 */
export function isLookalikeFamily(item: Pick<ItemDef, 'id' | 'lookalike'> | undefined): boolean {
    return item !== undefined && (item.lookalike !== undefined || item.id === PLAIN_SEED_ITEM_ID);
}

/** The registry row a lookalike imitates, when this game has it (not the No-Slip Cap's). */
export function lookalikeCounterpart(item: Pick<ItemDef, 'lookalike'> | undefined): ItemDef | undefined {
    const disguise = item?.lookalike;
    return disguise && 'of' in disguise ? getItemDef(disguise.of) : undefined;
}

/** The name of the item a lookalike imitates: its counterpart row's, else the `looksLike` it carries. */
export function lookalikeLooksLike(item: Pick<ItemDef, 'lookalike'>): string | undefined {
    const disguise = item.lookalike;
    if (!disguise) return undefined;
    return 'of' in disguise ? getItemDef(disguise.of)?.name : disguise.looksLike;
}

/**
 * A lookalike's Info text: its counterpart's, with its last full stop turned
 * into "...?", Explorers of Sky's own tell. Nothing in the game shows the
 * truth (Sky has no way to identify one); the wiki does.
 */
function lookalikeInfoText(item: ItemDef): string {
    const disguise = item.lookalike!;
    const text = 'of' in disguise ? describeItem(disguise.of) : disguise.disguise;
    return `${text.trim().replace(/[.!]$/, '')}...?`;
}

/** The Plain Seed's Info text (Explorers of Sky's item, in our words). */
const PLAIN_SEED_TEXT =
    `A seed with no special effect. Eaten in a dungeon, it restores ${BALANCE.eatenItemBelly} belly, and that is all.`;

// ─── Info text (docs 06/08: item Info panels) ───

const STAT_LABELS: Record<PermanentStat, string> = {
    atk: 'Attack',
    def: 'Defense',
    spAtk: 'Sp. Attack',
    spDef: 'Sp. Defense',
    speed: 'Speed',
    maxHp: 'max HP',
};

/** Where a furniture piece goes, in words (doc 22 §5.1 layer stack). */
const LAYER_TEXT: Record<string, string> = {
    floor: 'Covers the ground; you can walk on it.',
    rug: 'Lies on the floor; you can walk on it.',
    object: 'Stands on the floor.',
    wall: 'Hangs on a wall.',
    surface: 'Sits on top of a table or shelf.',
};

function describeFurnitureItem(itemId: string): string {
    const swatch = getSwatchDef(itemId);
    if (swatch) {
        return swatch.section === 'wall'
            ? `A wallpaper from ${swatch.themeName}. Choose it in the home editor.`
            : `A floor from ${swatch.themeName}. Choose it in the home editor.`;
    }
    const furniture = getFurnitureDef(itemId);
    // The old furniture is placed nowhere any more, so there is no size to tell; the Crafting Table is the one still sold.
    if (!furniture || (isReplacedFurniture(itemId) && itemId !== CRAFTING_TABLE_ID)) return 'Something for the house.';
    const parts = [LAYER_TEXT[furniture.layer] ?? 'Goes in the house.'];
    parts.push(`Takes ${furniture.footprint.w}×${furniture.footprint.h} cells.`);
    if (furniture.rotations > 1) parts.push('Can be rotated.');
    if (furniture.surfaceSlots) {
        parts.push(`Holds ${furniture.surfaceSlots} item(s) on top.`);
    }
    if (furniture.outdoors) parts.push('May go in the yard.');
    if (furniture.placeholder) parts.push('(Art still on the way.)');
    return parts.join(' ');
}

const ROOM_EFFECT_TEXT: Record<RoomEffect, string> = {
    'reveal-map': 'Reveals the whole floor layout.',
    'confuse-foes': 'Confuses every foe in the room.',
    'warp-foes': 'Warps every foe in the room away.',
    'hold-foes': 'Petrifies every foe in the room in place.',
    'sleep-foes': 'Puts every foe in the room to sleep — until something wakes them.',
    'team-speed': `Gives the whole team double travel speed for ${BALANCE.travelSpeedBoostTurns} turns.`,
    'team-protect': 'Shields the whole team from harm for a short while.',
    'team-invisible': 'Hides the whole team — enemies stop picking you out to chase.',
};

const STAGE_LABELS: Record<StageStat, string> = {
    atk: 'Attack',
    def: 'Defense',
    spAtk: 'Sp. Attack',
    spDef: 'Sp. Defense',
};

/**
 * A status id as the Info text says it. Most ids already read as words; the
 * ones that do not are spelled out here, so a player never reads
 * "badPoison" (the cure and held-immunity lists used to print the raw id).
 */
const STATUS_WORDS: Partial<Record<StatusType, string>> = {
    badPoison: 'bad poison',
    yawn: 'yawning',
};

/** What a cure berry's guard does, up to how long it lasts (`BERRY_GUARDS`). */
const BERRY_GUARD_TEXT: Record<BerryGuard, string> = {
    poisonGuard: 'The eater can’t be poisoned again',
    paralysisGuard: 'The eater can’t be paralyzed again',
    sleepGuard: 'The eater can’t be put to sleep again',
    burnGuard: 'The eater can’t be burned again',
    freezeGuard: 'The eater can’t be frozen again',
    lumGuard: 'The eater can’t be put to sleep, poisoned, burned, paralyzed, frozen or confused',
};

/**
 * What a berry is spent on at the Crafting Table, read off the recipe list
 * so it cannot go out of date (owner, 2026-12-23); undefined for one no
 * recipe takes.
 */
function berryCraftText(berryId: string): string | undefined {
    const made = CRAFT_RECIPES
        .filter(recipe => recipe.inputs.some(input => input.itemId === berryId))
        .map(({ output }) => getItemDef(output.id)?.name ?? output.id);
    return made.length > 0 ? `Also crafts into ${englishList([...new Set(made)])}.` : undefined;
}

function statusList(statuses: readonly StatusType[], joiner: string): string {
    return statuses.map(status => STATUS_WORDS[status] ?? status).join(joiner);
}

/** What each X-Ray family is called in the Info text and the wiki. */
export const REVEAL_WORDS: Record<MinimapReveal, string> = {
    items: 'items',
    foes: 'Pokémon',
    buried: 'buried items',
    traps: 'traps',
};

/** "a", "a and b", "a, b and c". */
function englishList(words: readonly string[]): string {
    if (words.length <= 2) return words.join(' and ');
    return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

function describeItemEffect(effect: ItemEffect): string {
    switch (effect.kind) {
        case 'heal-hp':
            return `Restores ${effect.amount} HP.`;
        case 'heal-belly':
            // Grimy Food's pool is `GRIMY_STATUSES` in item-use-handler.ts:
            // poison, sleep and muzzled, one drawn when the risk fires.
            return `Restores ${effect.amount} belly${
                effect.grimyRisk
                    ? ` — grimy: a ${Math.round(BALANCE.grimyStatusChance * 100)}% chance it leaves the eater poisoned, asleep or muzzled`
                    : ''
            }.${
                effect.maxBellyRaise
                    ? ` ${effect.raisesAlways ? 'It also raises' : 'Eaten with a full belly, it raises'} max belly by ${effect.maxBellyRaise} for the rest of the expedition (up to ${BALANCE.maxBellyCeiling}).`
                    : ''
            }`;
        case 'restore-pp':
            return effect.amount === 'all'
                ? 'Restores all PP for every move.'
                : `Restores ${effect.amount} PP to one move.`;
        case 'cure-status': {
            const cures = effect.statuses === 'all'
                ? 'Cures every status condition.'
                : `Cures ${statusList(effect.statuses, ' and ')}.`;
            return effect.guard ? `${cures} ${BERRY_GUARD_TEXT[effect.guard]} for ${BALANCE.berryGuardTurns} turns, or until the next floor.` : cures;
        }
        case 'apply-status':
            return `Inflicts ${effect.status} on the target.`;
        case 'damage':
            return `Deals ${effect.amount} damage.`;
        case 'warp':
            return 'Warps the user to a random spot on the floor.';
        case 'permanent-stat':
            return `Permanently raises ${STAT_LABELS[effect.stat]} by ${effect.amount}.`;
        case 'level-change':
            return effect.delta > 0
                ? `Raises the eater's level by ${effect.delta}.`
                : `Lowers the eater's level by ${-effect.delta}.`;
        case 'stat-stage': {
            const stats = effect.stats.map(stat => STAGE_LABELS[stat]).join(' and ');
            const steps = Math.abs(effect.delta);
            const plural = steps === 1 ? 'stage' : 'stages';
            return effect.delta > 0
                ? `Raises the eater's ${stats} by ${steps} ${plural} for the rest of the floor.`
                : `Lowers ${stats} by ${steps} ${plural} for the rest of the floor.`;
        }
        case 'travel-speed':
            return `Gives the eater double travel speed for ${BALANCE.travelSpeedBoostTurns} turns.`;
        case 'revive':
            // Solo and ally revives only. A friend in a party is stood up by
            // the floor host at half HP and half PP from either seed (doc 10
            // §5, `handleCoopRevive`); saying so here moves the Trade Post
            // DOM golden, so it is a ticket of its own (#5448 audit).
            // The Belly line is Explorers of Sky's: a revived leader gets
            // a full Belly (`TurnEngine.refillBellyOnRevive`). An ally has
            // no Belly of its own, so its revive leaves the team's alone.
            return effect.full
                ? 'Revives a fainted team member with full HP and all PP restored. Reviving the leader also fills the Belly.'
                : 'Revives a fainted team member with full HP and half PP. Reviving the leader also fills the Belly.';
        case 'escape':
            return 'Whisks the team out of the dungeon, ending the expedition safely.';
        case 'room-effect':
            return ROOM_EFFECT_TEXT[effect.effect];
        case 'teach-move':
            return `Teaches ${effect.move} to a team member (single use).`;
        case 'iq-gain':
            // Fed at base (the team menu) or eaten in a dungeon, the IQ is the
            // same (`SaveService.applyGummiIq`); only the dungeon fills belly.
            {
                const belly = `Eaten in a dungeon, it also restores ${gummiDungeonBelly(effect)} belly.`;
                if (effect.flat) return `Raises the eater's IQ by ${effect.flat}. ${belly}`;
                if (effect.allTypes) return `A Gummi of every type: raises the eater's IQ as much as a Gummi of its own type does. ${belly}`;
                return `A ${effect.gummiType}-type Gummi: raises the eater's IQ, most for a ${effect.gummiType}-type eater. ${belly}`;
            }
        case 'cleanse-sticky':
            return 'Frees every sticky item in the bag and on the team.';
        case 'held':
            return 'Give it to a team member to carry.';
        case 'sealed-key':
            return 'Opens one sealed staircase, then it is gone.';
        case 'deposit-box':
            return 'Locked. Xatu at the guild will open it and keep nothing.';
        case 'link-box':
            return 'Links one pair of moves together in the Moves menu, then it is gone. Breaking a link costs nothing.';
        case 'tunnel':
            return 'Digs a tunnel through the line of walls in front of the user, up to a wall that will not break. Anything buried in them comes out. It is not used up when there is no wall to dig.';
        case 'egg':
            return 'An Egg. It cannot be used: carry it in your bag through dungeons to help it hatch.';
        case 'exclusive':
            // Never reached through `describeItem`, which describes the row's
            // `exclusive` facts (`describeExclusiveItem`); here only so the
            // switch stays exhaustive.
            return 'An exclusive item. It works from the bag.';
        case 'lookalike':
            // Never reached through `describeItem`, which shows a lookalike
            // its counterpart's text (`lookalikeInfoText`); here only so the
            // switch stays exhaustive.
            return 'It looks familiar...?';
        case 'none':
            return 'No effect when eaten… maybe it does something else.';
    }
}

/**
 * Dedicated ammunition has a thrown effect, never a Use action. A lookalike
 * filed as ammunition is the exception: the Gone Pebble is thrown like its
 * Geo Pebble AND used from the bag, as in Explorers of Sky.
 */
export function isThrowOnlyItem(item: ItemDef): boolean {
    return item.category === 'throwable' && item.throwable !== undefined && item.effect.kind !== 'lookalike';
}

/**
 * Human-readable item info (doc 06/08 Info panels): the eaten/used effect,
 * plus what happens when it's thrown and what it does while held.
 */
/**
 * What a mega stone does, by the rule `pmd-mega.ts` resolves: its own
 * species only (not a pre-evolution), the leader only, by the dungeon
 * menu's Mega Evolve row, for the rest of the expedition.
 */
function megaStoneText(species: string): string {
    return `${species}’s Mega Stone. A ${species} leader holding it can Mega Evolve: open the dungeon menu and choose Mega Evolve. It costs a turn and lasts the rest of the expedition.`;
}

/** A Primal orb's whole rule (doc 109). Short: the bag's Info box shows four lines. */
function primalOrbText(species: string): string {
    return `Lets a ${species} leader holding it become Primal ${species}: choose Primal Reversion in the dungeon menu. It costs a turn and lasts the expedition. ${FORME_ITEM_SAFE_TEXT}`;
}

/** An Origin item's whole rule (doc 109): it works by itself, for whoever of its species holds it. */
function originItemText(species: string, boosts: readonly string[]): string {
    return `A ${species} holding it is in its Origin Forme, and its ${boosts.join('- and ')}-type moves are 20% stronger. ${FORME_ITEM_SAFE_TEXT}`;
}

/** A mask's whole rule (doc 109 §11): it too works by itself, and on every move. */
function maskItemText(species: string, { type, ability }: NonNullable<ItemDef['formeMask']>): string {
    return `An ${species} holding it is Grass- and ${type}-type with ${ability}, its Ivy Cudgel is ${type}-type, and all its moves are 20% stronger. ${FORME_ITEM_SAFE_TEXT}`;
}

/** The Zygardite's whole rule (doc 114 §3.4): a Mega Stone that waits for another forme. */
function bossMegaStoneText(species: string, from: string): string {
    return `Lets a ${from} ${species} leader holding it become Mega ${species}: choose Mega Evolve in the dungeon menu. It costs a turn and lasts the expedition. ${FORME_ITEM_SAFE_TEXT}`;
}

/** The Rusted Sword's or Shield's whole rule (doc 109 §12): it works by itself and makes no move stronger. */
function crownItemText(species: string, { types, raises }: NonNullable<ItemDef['formeCrown']>): string {
    return `A ${species} holding it is in its crowned form: ${types.join('- and ')}-type, with higher ${raises}. ${FORME_ITEM_SAFE_TEXT}`;
}

/** A fusion tool's whole rule (doc 113 §3). Short: the bag's Info box shows four lines. */
function fusionToolText(species: string, partners: readonly string[]): string {
    return `Used in town, from the bag or storage: fuses ${species} with a ${partners.join(' or ')} from the box, or separates them again. It is never used up. ${FORME_ITEM_SAFE_TEXT}`;
}

/** What every forme item is spared (`isFormeItem`). */
const FORME_ITEM_SAFE_TEXT = 'Foes cannot take it, and a fallen team keeps it.';

function formeItemText({ formeFor = '', formeBoosts, formeMask, formeFrom, formeCrown, formeFusion }: ItemDef): string {
    if (formeFusion) return fusionToolText(formeFor, formeFusion);
    if (formeMask) return maskItemText(formeFor, formeMask);
    if (formeCrown) return crownItemText(formeFor, formeCrown);
    if (formeFrom) return bossMegaStoneText(formeFor, formeFrom);
    return formeBoosts ? originItemText(formeFor, formeBoosts) : primalOrbText(formeFor);
}

/**
 * The Luminous Ribbon's whole rule (`evolution.ts`): it stands in for an
 * evolution that needs no item of its own, never for a stone.
 */
const LUMINOUS_RIBBON_TEXT =
    'Spent at the Luminous Spring in town to evolve a Pokémon whose evolution needs no item of its own: a trade or friendship evolution, or an IQ evolution that also calls for a Sun or Lunar Ribbon. It never replaces a stone or another evolution item. It works from the bag or held by the Pokémon. The Spring lists what each Pokémon needs.';

/** The Mirror Ribbon's whole rule (doc 111). Short: the bag's Info box shows four lines. */
const GENDER_ITEM_TEXT =
    'Used in town, from the bag or storage: a Pokémon whose species can be male or female becomes the other. Nothing else about it changes, and the ribbon is used up.';

const EVOLUTION_ITEM_TEXT =
    'An evolution item. Spent at the Luminous Spring in town to evolve a Pokémon that needs it, from the bag or held by that Pokémon. The Spring lists which Pokémon need which item.';

export function describeItem(itemId: string): string {
    const def = getItemDef(itemId);
    if (!def) return 'An unidentified item.';
    // Furniture is placed, not used — "no effect when eaten" is true but
    // unhelpful, and the info pane is the only place a player learns that a
    // bookshelf goes on the floor and a painting goes on the wall.
    if (def.category === 'furniture') return describeFurnitureItem(itemId);
    // The same holds for crafting stock and tools (doc 53 §1): they are spent
    // or used at a station or a plot, never from the bag.
    if (def.id === COMPOST_ITEM_ID) return 'Garden compost. Spread it on a seed, sprout or bud to grow it one stage. A flower takes one a day.';
    if (def.category === 'material') return 'A crafting material. It is spent at a crafting station, not used from the bag.';
    if (def.formeFusion) return formeItemText(def);
    if (def.category === 'tool') return GARDEN_TOOL_TEXT[def.id] ?? 'A crafting tool. It is kept, never used up.';
    // Both act at the Luminous Spring and nowhere else, and "no effect when
    // eaten" left players guessing which evolutions the Ribbon covers
    // (player reports 2026-12-04: it would not take a Skitty or a Gligar).
    if (def.id === 'luminous_ribbon') return LUMINOUS_RIBBON_TEXT;
    if (KEEPSAKE_ROWS.some(row => row.id === def.id)) return KEEPSAKE_TEXT;
    if (def.evolutionItem) return EVOLUTION_ITEM_TEXT;
    if (def.genderItem) return GENDER_ITEM_TEXT;
    if (def.lookalike) return lookalikeInfoText(def);
    if (def.id === PLAIN_SEED_ITEM_ID) return PLAIN_SEED_TEXT;
    if (def.exclusive) return describeExclusiveItem(def.exclusive);
    // A stone's whole use is the Mega Evolve row, which nothing else in the
    // game points at (player report 2026-12-03).
    const parts: string[] = [def.megaFor ? megaStoneText(def.megaFor) : def.formeFor ? formeItemText(def) : describeItemEffect(def.effect)];
    // Second, because the bag's Info box shows four lines and cuts the rest.
    const craft = def.category === 'berry' ? berryCraftText(def.id) : undefined;
    if (craft) parts.push(craft);
    if (fillsBellyWhenEaten(def)) parts.push(`Used in a dungeon, it also restores ${BALANCE.eatenItemBelly} belly.`);

    const t = def.throwable;
    if (t) {
        const bits: string[] = [];
        if (t.damage) bits.push(`deals ${t.damage} damage`);
        if (t.applyEffectOnHit) bits.push('applies its effect to whoever it hits');
        if (t.pierce) bits.push('pierces every target in line');
        bits.push(
            t.arc
                ? `lobbed in an arc over walls and teammates (range ${t.range ?? 10})`
                : `flies straight and stops at walls (range ${t.range ?? 10})`,
        );
        parts.push(`Thrown: ${bits.join('; ')}.`);
    }

    const h = def.held;
    if (h) {
        const bits: string[] = [];
        if (h.atk) bits.push(`+${h.atk} Atk`);
        if (h.def) bits.push(`+${h.def} Def`);
        if (h.spAtk) bits.push(`+${h.spAtk} Sp.Atk`);
        if (h.spDef) bits.push(`+${h.spDef} Sp.Def`);
        if (h.immuneStatuses?.length) bits.push(`blocks ${statusList(h.immuneStatuses, '/')}`);
        if (h.recruitBonus) bits.push('improves recruit chances');
        if (h.xpFromDamage) bits.push('earns XP from damage taken');
        if (h.revealsOnMap?.length) {
            bits.push(
                `shows ${englishList(h.revealsOnMap.map(r => REVEAL_WORDS[r]))} on the map, even where you have not been`,
            );
        }
        // Worth saying even when the gate is off: the player is reading this
        // to decide whether to spend 12,000 Poké on it.
        if (h.dungeonZoom) bits.push('lets the leader zoom the dungeon view in and out');
        if (h.thrownPierce) {
            bits.push('every item it throws pierces the whole line');
        }
        if (h.thrownDamagePerLevel) {
            const percent = Math.round(h.thrownDamagePerLevel * 100);
            bits.push(`its throws do ${percent}% more damage for each level above ${BALANCE.pierceBandThrowFromLevel}`);
        }
        if (h.bellyDrainSteps !== undefined && h.bellyDrainSteps < 0) {
            bits.push('the leader holding it gets hungry more slowly');
        }
        if (h.critBonus) bits.push('lands critical hits more often');
        if (h.weatherProof) bits.push('sandstorm, hail and snow do not hurt it');
        if (bits.length > 0) parts.push(`Held: ${bits.join('; ')}.`);
    }

    return parts.join(' ');
}
