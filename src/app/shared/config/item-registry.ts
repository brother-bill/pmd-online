import type { StatusType } from '../lib/dungeon/turn-system/entity-types';
import { MEGA_FORMES } from '../lib/pokemon-data';

/**
 * Data-driven item registry (design doc 06). Effects execute through the
 * item-use-handler executor; textures are CDN-verified (audit-item-assets).
 *
 * TEXTURE NOTE: textures follow PMDODump's own item→sprite assignments
 * (RawAsset/Item, 287 sprites, mirrored to the CDN item/ prefix); berries
 * without a PMDO sprite are color-matched to the closest palette berry.
 * scripts/audit-item-assets.ts verifies every referenced texture exists.
 */

export type PermanentStat = 'atk' | 'def' | 'spAtk' | 'spDef' | 'speed' | 'maxHp';

export type RoomEffect =
    | 'reveal-map'
    | 'confuse-foes'
    | 'warp-foes'
    | 'hold-foes'
    | 'team-speed';

export type ItemEffect =
    | { kind: 'heal-hp'; amount: number }
    | { kind: 'heal-belly'; amount: number; grimyRisk?: boolean }
    | { kind: 'restore-pp'; amount: number | 'all' }
    | { kind: 'cure-status'; statuses: StatusType[] | 'all' }
    | { kind: 'apply-status'; status: StatusType }
    | { kind: 'damage'; amount: number }
    | { kind: 'warp' }
    | { kind: 'permanent-stat'; stat: PermanentStat; amount: number }
    | { kind: 'level-change'; delta: number }
    | { kind: 'revive' }
    | { kind: 'escape' }
    | { kind: 'room-effect'; effect: RoomEffect }
    | { kind: 'teach-move'; move: string }
    | { kind: 'held' }
    | { kind: 'none' };

export type ItemCategoryId =
    | 'food'
    | 'berry'
    | 'seed'
    | 'orb'
    | 'drink'
    | 'held'
    | 'tm'
    | 'throwable';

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
}

export interface ItemDef {
    id: string;
    name: string;
    category: ItemCategoryId;
    /** CDN item/{texture}.png — must pass scripts/audit-item-assets.ts. */
    texture: string;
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
    /** 0 = never in Kecleon stock. */
    shopWeight: number;
    /** Appears in dungeon floor loot pools. */
    floorLoot?: boolean;
    /** Passive stat/immunity/recruit hooks while held (category 'held'). */
    held?: HeldBonuses;
    stackable?: boolean;
    /** Particle base name (particle/manifest.json) played on use (doc 06 §3.6). */
    particle?: string;
    /**
     * Mega stone (2026-07-16): while its matching base species holds it, the
     * Pokémon enters dungeons in mega form. The forme is resolved from the
     * item id via `megaFormeForStone` — this is just the "is a stone" marker.
     */
    megaStone?: boolean;
}

function def(item: ItemDef): ItemDef {
    return item;
}

/** Stone texture tinted by the mega's primary type (all confirmed on CDN). */
const MEGA_STONE_TEXTURE: Record<string, string> = {
    Fire: 'Stone_Red.None',
    Water: 'Stone_Blue.None',
    Grass: 'Stone_Green.None',
    Electric: 'Stone_Yellow.None',
    Psychic: 'Stone_Purple.None',
    Ghost: 'Stone_Purple.None',
    Poison: 'Stone_Purple.None',
    Dragon: 'Stone_Purple.None',
    Fighting: 'Stone_Orange.None',
    Ground: 'Stone_Brown.None',
    Rock: 'Stone_Brown.None',
    Dark: 'Stone_Black.None',
    Ice: 'Stone_White.None',
    Steel: 'Stone_White.None',
    Fairy: 'Stone_White.None',
    Normal: 'Stone_White.None',
    Bug: 'Stone_Green.None',
    Flying: 'Stone_Blue.None',
};

/** One held-item def per @pkmn mega stone (buyable, gates the mode switch). */
const MEGA_STONE_DEFS: ItemDef[] = MEGA_FORMES.map(m =>
    def({
        id: m.stoneId,
        name: m.stoneName,
        category: 'held',
        texture: MEGA_STONE_TEXTURE[m.types[0]] ?? 'Stone_Red.None',
        // Powerful + gating: pricey, rare in daily stock
        buyPrice: 3000,
        sellPrice: 800,
        effect: { kind: 'held' },
        shopWeight: 1,
        megaStone: true,
    }),
);

export const ITEM_REGISTRY: Record<string, ItemDef> = Object.fromEntries(
    [
        // ─── food ───
        def({ id: 'apple_red', name: 'Apple', category: 'food', texture: 'Apple_Red.None', buyPrice: 40, sellPrice: 10, effect: { kind: 'heal-belly', amount: 50 }, shopWeight: 10, floorLoot: true, stackable: true }),
        def({ id: 'big_apple', name: 'Big Apple', category: 'food', texture: 'Apple_Red.None', buyPrice: 120, sellPrice: 35, effect: { kind: 'heal-belly', amount: 100 }, shopWeight: 4, floorLoot: true, stackable: true }),
        def({ id: 'grimy_food', name: 'Grimy Food', category: 'food', texture: 'Rock_Purple.None', buyPrice: 10, sellPrice: 2, effect: { kind: 'heal-belly', amount: 30, grimyRisk: true }, shopWeight: 0, floorLoot: true, stackable: true }),
        def({ id: 'rainbow_gummi', name: 'Rainbow Gummi', category: 'food', texture: 'Gummi_Gold.None', buyPrice: 800, sellPrice: 200, effect: { kind: 'heal-belly', amount: 30 }, shopWeight: 1, stackable: true }),

        // ─── berries ───
        def({ id: 'oran_berry', name: 'Oran Berry', category: 'berry', texture: 'Berry_Oran.None', buyPrice: 50, sellPrice: 15, effect: { kind: 'heal-hp', amount: 100 }, throwable: { applyEffectOnHit: true }, shopWeight: 10, floorLoot: true, stackable: true }),
        def({ id: 'sitrus_berry', name: 'Sitrus Berry', category: 'berry', texture: 'Berry_Sitrus.None', buyPrice: 150, sellPrice: 45, effect: { kind: 'heal-hp', amount: 200 }, shopWeight: 5, floorLoot: true, stackable: true }),
        def({ id: 'lum_berry', name: 'Lum Berry', category: 'berry', texture: 'Berry_Lum.None', buyPrice: 250, sellPrice: 70, effect: { kind: 'cure-status', statuses: 'all' }, shopWeight: 3, floorLoot: true, stackable: true }),
        def({ id: 'pecha_berry', name: 'Pecha Berry', category: 'berry', texture: 'Berry_Payapa.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'cure-status', statuses: ['poison', 'badPoison'] }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'cheri_berry', name: 'Cheri Berry', category: 'berry', texture: 'Berry_Chople.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'cure-status', statuses: ['paralysis'] }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'chesto_berry', name: 'Chesto Berry', category: 'berry', texture: 'Berry_Ganlon.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'cure-status', statuses: ['sleep', 'yawn'] }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'rawst_berry', name: 'Rawst Berry', category: 'berry', texture: 'Berry_Rindo.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'cure-status', statuses: ['burn'] }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'aspear_berry', name: 'Aspear Berry', category: 'berry', texture: 'Berry_Charti.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'cure-status', statuses: ['freeze'] }, shopWeight: 6, floorLoot: true, stackable: true }),

        // ─── seeds (throwing a seed feeds it to the target — PMD-critical) ───
        def({ id: 'reviver_seed', name: 'Reviver Seed', category: 'seed', texture: 'Seed_Yellow.None', buyPrice: 500, sellPrice: 150, effect: { kind: 'revive' }, shopWeight: 3, floorLoot: true, stackable: true }),
        def({ id: 'blast_seed', name: 'Blast Seed', category: 'seed', texture: 'Seed_Red.None', buyPrice: 90, sellPrice: 25, effect: { kind: 'damage', amount: 40 }, throwable: { damage: 40 }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'sleep_seed', name: 'Sleep Seed', category: 'seed', texture: 'Seed_DarkBlue.None', buyPrice: 80, sellPrice: 25, effect: { kind: 'apply-status', status: 'sleep' }, throwable: { applyEffectOnHit: true }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'stun_seed', name: 'Stun Seed', category: 'seed', texture: 'Seed_Brown.None', buyPrice: 80, sellPrice: 25, effect: { kind: 'apply-status', status: 'paralysis' }, throwable: { applyEffectOnHit: true }, shopWeight: 5, floorLoot: true, stackable: true }),
        def({ id: 'warp_seed', name: 'Warp Seed', category: 'seed', texture: 'Seed_Green.None', buyPrice: 70, sellPrice: 20, effect: { kind: 'warp' }, throwable: { applyEffectOnHit: true }, shopWeight: 4, floorLoot: true, stackable: true }),
        def({ id: 'heal_seed', name: 'Heal Seed', category: 'seed', texture: 'Seed_Blue.None', buyPrice: 100, sellPrice: 30, effect: { kind: 'cure-status', statuses: 'all' }, throwable: { applyEffectOnHit: true }, shopWeight: 5, floorLoot: true, stackable: true }),
        def({ id: 'doom_seed', name: 'Doom Seed', category: 'seed', texture: 'Seed_DarkBlue.None', buyPrice: 30, sellPrice: 5, effect: { kind: 'level-change', delta: -1 }, throwable: { applyEffectOnHit: true }, shopWeight: 0, floorLoot: true, stackable: true }),
        def({ id: 'joy_seed', name: 'Joy Seed', category: 'seed', texture: 'Seed_White.None', buyPrice: 2000, sellPrice: 500, effect: { kind: 'level-change', delta: 1 }, shopWeight: 1, floorLoot: true, stackable: true }),

        // ─── drinks ───
        def({ id: 'elixir', name: 'Elixir', category: 'drink', texture: 'Medicine_Green.None', buyPrice: 120, sellPrice: 35, effect: { kind: 'restore-pp', amount: 10 }, shopWeight: 6, floorLoot: true, stackable: true }),
        def({ id: 'max_elixir', name: 'Max Elixir', category: 'drink', texture: 'Medicine_Purple.None', buyPrice: 350, sellPrice: 100, effect: { kind: 'restore-pp', amount: 'all' }, shopWeight: 2, floorLoot: true, stackable: true }),
        def({ id: 'protein', name: 'Protein', category: 'drink', texture: 'Medicine_Red.None', buyPrice: 1500, sellPrice: 400, effect: { kind: 'permanent-stat', stat: 'atk', amount: 1 }, shopWeight: 1 }),
        def({ id: 'iron', name: 'Iron', category: 'drink', texture: 'Medicine_Yellow.None', buyPrice: 1500, sellPrice: 400, effect: { kind: 'permanent-stat', stat: 'def', amount: 1 }, shopWeight: 1 }),
        def({ id: 'calcium', name: 'Calcium', category: 'drink', texture: 'Medicine_Orange.None', buyPrice: 1500, sellPrice: 400, effect: { kind: 'permanent-stat', stat: 'spAtk', amount: 1 }, shopWeight: 1 }),
        def({ id: 'zinc', name: 'Zinc', category: 'drink', texture: 'Bottle_Gray.None', buyPrice: 1500, sellPrice: 400, effect: { kind: 'permanent-stat', stat: 'spDef', amount: 1 }, shopWeight: 1 }),

        // ─── orbs (room scope) ───
        def({ id: 'wonder_orb', name: 'Wonder Orb', category: 'orb', texture: 'Orb_Blue.None', buyPrice: 250, sellPrice: 75, effect: { kind: 'room-effect', effect: 'reveal-map' }, shopWeight: 3, floorLoot: true, particle: 'Wish' }),
        def({ id: 'escape_orb', name: 'Escape Orb', category: 'orb', texture: 'Orb_Green.None', buyPrice: 150, sellPrice: 45, effect: { kind: 'escape' }, shopWeight: 5, floorLoot: true, particle: 'Vacuum_Wave' }),
        def({ id: 'petrify_orb', name: 'Petrify Orb', category: 'orb', texture: 'Orb_Brown.None', buyPrice: 200, sellPrice: 60, effect: { kind: 'room-effect', effect: 'hold-foes' }, shopWeight: 4, floorLoot: true, particle: 'Stone_Edge_Rock' }),
        def({ id: 'luminous_orb', name: 'Luminous Orb', category: 'orb', texture: 'Orb_Yellow.None', buyPrice: 200, sellPrice: 60, effect: { kind: 'room-effect', effect: 'reveal-map' }, shopWeight: 4, floorLoot: true, particle: 'Sun' }),
        def({ id: 'all_mach_orb', name: 'All-Mach Orb', category: 'orb', texture: 'Orb_Red.None', buyPrice: 300, sellPrice: 90, effect: { kind: 'room-effect', effect: 'team-speed' }, shopWeight: 2, floorLoot: true, particle: 'Swift_Star' }),
        def({ id: 'totter_orb', name: 'Totter Orb', category: 'orb', texture: 'Orb_Pink.None', buyPrice: 220, sellPrice: 65, effect: { kind: 'room-effect', effect: 'confuse-foes' }, shopWeight: 3, floorLoot: true, particle: 'Wave_Circle_Pink' }),
        def({ id: 'foe_hold_orb', name: 'Foe-Hold Orb', category: 'orb', texture: 'Orb_Purple.None', buyPrice: 280, sellPrice: 85, effect: { kind: 'room-effect', effect: 'hold-foes' }, shopWeight: 2, floorLoot: true, particle: 'Protect_Blue' }),
        def({ id: 'warp_orb', name: 'Warp Orb', category: 'orb', texture: 'Orb_White.None', buyPrice: 250, sellPrice: 75, effect: { kind: 'room-effect', effect: 'warp-foes' }, shopWeight: 3, floorLoot: true, particle: 'Wave_Circle_Yellow' }),

        // ─── held items (passive; hooks in scene/status-engine/recruit rolls) ───
        def({ id: 'power_band', name: 'Power Band', category: 'held', texture: 'Band_Tan.None', buyPrice: 800, sellPrice: 250, effect: { kind: 'held' }, held: { atk: 10 }, shopWeight: 2 }),
        def({ id: 'special_band', name: 'Special Band', category: 'held', texture: 'Band_Pink.None', buyPrice: 800, sellPrice: 250, effect: { kind: 'held' }, held: { spAtk: 10 }, shopWeight: 2 }),
        def({ id: 'defense_scarf', name: 'Defense Scarf', category: 'held', texture: 'Scarf_Green.None', buyPrice: 800, sellPrice: 250, effect: { kind: 'held' }, held: { def: 10 }, shopWeight: 2 }),
        def({ id: 'zinc_band', name: 'Zinc Band', category: 'held', texture: 'Band_Gray.None', buyPrice: 800, sellPrice: 250, effect: { kind: 'held' }, held: { spDef: 10 }, shopWeight: 2 }),
        def({ id: 'pecha_scarf', name: 'Pecha Scarf', category: 'held', texture: 'Scarf_Pink.None', buyPrice: 1200, sellPrice: 350, effect: { kind: 'held' }, held: { immuneStatuses: ['poison', 'badPoison'] }, shopWeight: 1 }),
        def({ id: 'sleepless', name: 'Insomniscope', category: 'held', texture: 'Specs_DarkBlue.None', buyPrice: 1200, sellPrice: 350, effect: { kind: 'held' }, held: { immuneStatuses: ['sleep', 'yawn'] }, shopWeight: 1 }),
        def({ id: 'friend_bow', name: 'Friend Bow', category: 'held', texture: 'Bow_Pink.None', buyPrice: 3000, sellPrice: 900, effect: { kind: 'held' }, held: { recruitBonus: 0.1 }, shopWeight: 0 }),
        def({ id: 'joy_ribbon', name: 'Joy Ribbon', category: 'held', texture: 'Bow_Fuschia.None', buyPrice: 2000, sellPrice: 600, effect: { kind: 'held' }, held: { xpFromDamage: 1 }, shopWeight: 1 }),
        // Evolution catch-all (design doc 12): stands in for stones/trade/
        // friendship conditions at the Luminous Spring; consumed on use
        def({ id: 'luminous_ribbon', name: 'Luminous Ribbon', category: 'held', texture: 'Bow_Silver.None', buyPrice: 5000, sellPrice: 1500, effect: { kind: 'none' }, shopWeight: 1 }),

        // ─── throwables ───
        def({ id: 'gravelerock', name: 'Gravelerock', category: 'throwable', texture: 'Rock_Brown.None', buyPrice: 20, sellPrice: 4, effect: { kind: 'damage', amount: 10 }, throwable: { damage: 10, range: 5, arc: true }, shopWeight: 8, floorLoot: true, stackable: true }),
        def({ id: 'iron_thorn', name: 'Iron Thorn', category: 'throwable', texture: 'Stick_DarkBlue.None', buyPrice: 40, sellPrice: 8, effect: { kind: 'damage', amount: 15 }, throwable: { damage: 15, pierce: true, range: 8 }, shopWeight: 5, floorLoot: true, stackable: true }),
        def({ id: 'silver_spike', name: 'Silver Spike', category: 'throwable', texture: 'Stick_White.None', buyPrice: 60, sellPrice: 15, effect: { kind: 'damage', amount: 20 }, throwable: { damage: 20, pierce: true, range: 10 }, shopWeight: 3, floorLoot: true, stackable: true }),

        // ─── TMs (single-use, learnset-checked) ───
        def({ id: 'tm_dig', name: 'TM Dig', category: 'tm', texture: 'Disc_Blue.None', buyPrice: 1000, sellPrice: 300, effect: { kind: 'teach-move', move: 'Dig' }, shopWeight: 1 }),
        def({ id: 'tm_thunderbolt', name: 'TM Thunderbolt', category: 'tm', texture: 'Disc_Blue.None', buyPrice: 1500, sellPrice: 450, effect: { kind: 'teach-move', move: 'Thunderbolt' }, shopWeight: 1 }),
        def({ id: 'tm_ice_beam', name: 'TM Ice Beam', category: 'tm', texture: 'Disc_Blue.None', buyPrice: 1500, sellPrice: 450, effect: { kind: 'teach-move', move: 'Ice Beam' }, shopWeight: 1 }),
        def({ id: 'tm_flamethrower', name: 'TM Flamethrower', category: 'tm', texture: 'Disc_Blue.None', buyPrice: 1500, sellPrice: 450, effect: { kind: 'teach-move', move: 'Flamethrower' }, shopWeight: 1 }),
        def({ id: 'tm_surf', name: 'TM Surf', category: 'tm', texture: 'Disc_Blue.None', buyPrice: 1500, sellPrice: 450, effect: { kind: 'teach-move', move: 'Surf' }, shopWeight: 1 }),
        def({ id: 'tm_shadow_ball', name: 'TM Shadow Ball', category: 'tm', texture: 'Disc_Blue.None', buyPrice: 1500, sellPrice: 450, effect: { kind: 'teach-move', move: 'Shadow Ball' }, shopWeight: 1 }),
        def({ id: 'tm_earthquake', name: 'TM Earthquake', category: 'tm', texture: 'Disc_Blue.None', buyPrice: 2500, sellPrice: 750, effect: { kind: 'teach-move', move: 'Earthquake' }, shopWeight: 1 }),
        def({ id: 'tm_psychic', name: 'TM Psychic', category: 'tm', texture: 'Disc_Blue.None', buyPrice: 1500, sellPrice: 450, effect: { kind: 'teach-move', move: 'Psychic' }, shopWeight: 1 }),
        def({ id: 'tm_rock_slide', name: 'TM Rock Slide', category: 'tm', texture: 'Disc_Blue.None', buyPrice: 1200, sellPrice: 350, effect: { kind: 'teach-move', move: 'Rock Slide' }, shopWeight: 1 }),
        def({ id: 'tm_swords_dance', name: 'TM Swords Dance', category: 'tm', texture: 'Disc_Blue.None', buyPrice: 1200, sellPrice: 350, effect: { kind: 'teach-move', move: 'Swords Dance' }, shopWeight: 1 }),
        // ─── mega stones (generated from @pkmn dex, one per mega forme) ───
        ...MEGA_STONE_DEFS,
    ].map(item => [item.id, item]),
);

/**
 * Floor loot pool (dungeon pickups roll from this). Weighted: each floorLoot
 * item appears `max(1, shopWeight)` times, so staples (Apple, Oran Berry)
 * roll far more often than rare orbs. A uniform pick over 30+ items made
 * apples a ~3% event — whole runs went by without a food drop.
 */
export const FLOOR_LOOT_POOL: readonly string[] = Object.values(ITEM_REGISTRY)
    .filter(item => item.floorLoot)
    .flatMap(item => Array<string>(Math.max(1, item.shopWeight)).fill(item.id));

export function getItemDef(id: string): ItemDef | undefined {
    return ITEM_REGISTRY[id];
}

// ─── Info text (docs 06/08: item Info panels) ───

const STAT_LABELS: Record<PermanentStat, string> = {
    atk: 'Attack',
    def: 'Defense',
    spAtk: 'Sp. Attack',
    spDef: 'Sp. Defense',
    speed: 'Speed',
    maxHp: 'max HP',
};

const ROOM_EFFECT_TEXT: Record<RoomEffect, string> = {
    'reveal-map': 'Reveals the whole floor layout.',
    'confuse-foes': 'Confuses every foe in the room.',
    'warp-foes': 'Warps every foe in the room away.',
    'hold-foes': 'Petrifies every foe in the room in place.',
    'team-speed': "Boosts the whole team's travel speed.",
};

function describeItemEffect(effect: ItemEffect): string {
    switch (effect.kind) {
        case 'heal-hp':
            return `Restores ${effect.amount} HP.`;
        case 'heal-belly':
            return `Restores ${effect.amount} belly${
                effect.grimyRisk ? ' — grimy: small chance of poison or sleep' : ''
            }.`;
        case 'restore-pp':
            return effect.amount === 'all'
                ? 'Restores all PP for every move.'
                : `Restores ${effect.amount} PP to one move.`;
        case 'cure-status':
            return effect.statuses === 'all'
                ? 'Cures every status condition.'
                : `Cures ${effect.statuses.join(', ')}.`;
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
        case 'revive':
            return 'Revives a fainted team member.';
        case 'escape':
            return 'Whisks the team out of the dungeon, ending the expedition safely.';
        case 'room-effect':
            return ROOM_EFFECT_TEXT[effect.effect];
        case 'teach-move':
            return `Teaches ${effect.move} to a team member (single use).`;
        case 'held':
            return 'Give it to a team member to carry.';
        case 'none':
            return 'No effect when eaten… maybe it does something else.';
    }
}

/**
 * Human-readable item info (doc 06/08 Info panels): the eaten/used effect,
 * plus what happens when it's thrown and what it does while held.
 */
export function describeItem(itemId: string): string {
    const def = getItemDef(itemId);
    if (!def) return 'An unidentified item.';
    const parts: string[] = [describeItemEffect(def.effect)];

    const t = def.throwable;
    if (t) {
        const bits: string[] = [];
        if (t.damage) bits.push(`deals ${t.damage} damage`);
        if (t.applyEffectOnHit) bits.push('applies its effect to whoever it hits');
        if (t.pierce) bits.push('pierces every target in line');
        bits.push(
            t.arc
                ? `lobbed in an arc over walls (range ${t.range ?? 10})`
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
        if (h.immuneStatuses?.length) bits.push(`blocks ${h.immuneStatuses.join('/')}`);
        if (h.recruitBonus) bits.push('improves recruit chances');
        if (h.xpFromDamage) bits.push('earns XP from damage taken');
        if (bits.length > 0) parts.push(`Held: ${bits.join('; ')}.`);
    }

    return parts.join(' ');
}
