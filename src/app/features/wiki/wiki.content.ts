import type { TypeName } from '@pkmn/data';
import { BALANCE } from '../../shared/config/balance.config';
import { FLOWER_SPECIES_DEFS } from '../../shared/config/flower-genetics';
import { getItemDef } from '../../shared/config/item-registry';
import { pmdGenerations } from '../../shared/lib/pokemon-data/pmd-generations';
import { calcPMDTypeEffectiveness } from '../../shared/lib/pokemon-data/pmd-type-effectiveness';
import { stageToMultiplier } from '../../shared/lib/pokemon-data/pmd-types';
import type { WikiSection, WikiTable } from './wiki.models';

const TYPES: readonly TypeName[] = [
    'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison',
    'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
];
const gen = pmdGenerations.get(9);

/** Derived from the SAME chart converter combat uses; unlisted pairings are neutral. */
export const TYPE_CHART: WikiTable = {
    caption: 'Single-type matchups: move type → defending types (unlisted types take ×1)',
    headings: ['Move type', '×1.4', '×0.7', '×0.5', 'Declared ×0*'],
    rows: TYPES.map(attack => [
        attack,
        ...[1.4, 0.7, 0.5, 0].map(multiplier => TYPES.filter(defend =>
            calcPMDTypeEffectiveness(attack, [defend], gen) === multiplier,
        ).join(', ') || 'None'),
    ]),
};

export const ACCURACY_STAGES: WikiTable = {
    caption: 'Accuracy and evasion stage multipliers (these are not the damage-stat multipliers)',
    headings: ['Stage relative to neutral', 'Multiplier'],
    rows: Array.from({ length: 21 }, (_, stage) => [
        stage > 10 ? `+${stage - 10}` : String(stage - 10),
        `×${stageToMultiplier(stage)}`,
    ]),
};

/** Small numeric item descriptions read the registry instead of copying its tuning. */
function recoveryItem(id: string): readonly string[] {
    const item = getItemDef(id);
    if (!item) throw new Error(`Wiki item missing: ${id}`);
    const effect = item.effect;
    let description: string;
    switch (effect.kind) {
        case 'heal-hp': description = `Restores up to ${effect.amount} HP, capped at maximum HP (before healing IQ bonuses).`; break;
        case 'heal-belly': description = `Restores ${effect.amount} Belly.${effect.grimyRisk ? ' May also cause poison or sleep.' : ''}`; break;
        case 'restore-pp': description = effect.amount === 'all'
            ? 'Restores all PP for all moves.'
            : `Restores ${effect.amount} PP to the first move slot that is below full PP.`; break;
        case 'cure-status': description = effect.statuses === 'all'
            ? 'Clears all currently stored statuses.'
            : `Cures: ${effect.statuses.join(', ')}.`; break;
        case 'permanent-stat': description = `Permanently adds ${effect.amount} to ${effect.stat}.`; break;
        default: throw new Error(`Wiki recovery item needs a description: ${id}`);
    }
    return [item.name, description];
}

/**
 * Add a section here; navigation and rendering need no change. Evidence paths
 * are repository-relative and checked by wiki.content.spec.ts. This is an
 * English reference page, separate from translated in-game story/dialogue.
 */
export const WIKI_SECTIONS: readonly WikiSection[] = [
    {
        id: 'exploring', title: 'Dungeons & town',
        summary: 'Build a rescue team, take on expeditions, and return to a town with more to do as you progress.',
        sources: [
            'src/app/shared/config/dungeon-registry.ts',
            'src/app/shared/config/town-features.ts',
            'src/app/shared/lib/dungeon/turn-system/turn-engine.ts',
            'src/app/core/services/dungeon-run/dungeon-run.service.ts',
        ],
        topics: [
            { title: 'Your expedition loop', bullets: [
                'Choose a dungeon at the gate, explore its floors, collect items and Poké, and find the stairs. Dungeon entries define their floors, enemies, bosses, and unlock requirements; not every destination has the same rules.',
                'Movement, attacks, moves and item actions take turns. Position and facing matter: moves can target the tile ahead, lines, nearby tiles, or a room. Check the move’s range before spending PP.',
                'Watch HP, Belly, and move PP. Food restores Belly; Elixirs restore PP. Your regular attack does not spend move PP.',
                'A leader faint normally ends a solo run unless a Reviver Seed intervenes. In multiplayer, a downed player can spectate while teammates continue; a revive or reaching the next floor can bring them back.',
                'The killer receives full knockout experience; other party members receive half. Level-ups can teach new moves.',
            ] },
            { title: 'A town worth returning to', bullets: [
                'Pokémon Square is the central hub for shops, storage, banking, team preparation, missions, and story conversations. Follow the district roads to other activities.',
                'The Guild Grounds contain the Play Yard and dojo. The Landing contains the pond and Trade Post. Your home plot is another place to explore and furnish.',
                'The Charter records town features. Story progress, cleared dungeons, and team rank open activities. Many have an alternate progression route, so an unfinished story thread need not lock you out forever.',
                'Beyond story dungeons, look for board missions, player rescues, weekly raids, and the Pit. Their entry screens show the rules and rewards for that activity.',
            ] },
        ],
    },
    {
        id: 'battle', title: 'Battle calculations',
        summary: 'This is a hybrid battle engine: generation-9 Pokémon data and Smogon’s calculator, followed by this game’s PMD adjustments.',
        sources: [
            'src/app/shared/lib/pokemon-data/pmd-damage.ts',
            'src/app/shared/lib/pokemon-data/pmd-type-effectiveness.ts',
            'src/app/shared/lib/pokemon-data/pmd-types.ts',
            'src/app/shared/lib/dungeon/turn-system/combat-resolver.ts',
            'src/app/shared/lib/dungeon/turn-system/iq-skills.ts',
            'src/app/shared/lib/dungeon/turn-system/ability-engine.ts',
            'src/app/shared/config/balance.config.ts',
        ],
        topics: [
            { title: 'From a move to a damage number', paragraphs: [
                'The engine first checks targeting, protection and accuracy. Status moves take their own effect path. For damaging moves, it rolls a critical hit and, where relevant, a multi-hit count.',
                'The base calculator uses species, level, move, stat boosts, abilities and supported weather. It calculates a damage range; our game takes the midpoint, replaces the type-effectiveness factor with PMD factors, then applies its own bonuses and penalties. This is not an exact recreation of an original Mystery Dungeon damage formula.',
                'Sixteen equally spaced rolls run from 87.5% to 112.5% of the adjusted midpoint. Each is rounded down, with a minimum of 1. One is chosen per strike. Multi-hit strikes are summed before burn, enemy difficulty tuning, and screens are applied.',
                'For moves with a 2–5 hit range, the chances are 35% for 2 hits, 35% for 3, 15% for 4, and 15% for 5. Accuracy and the critical flag are rolled once for that attack.',
                'Example: an adjusted midpoint of 40 gives integer rolls from 35 through 45 before later modifiers. Rounding at each step means multiplying a displayed final number backwards will not always recover the original value.',
            ], note: 'If the base calculation throws an error, combat falls back to a small 3–5 damage range. Some abilities and special move interactions follow the base calculator while others have explicit PMD overrides; this page does not promise mainline behavior for every move.' },
            { title: 'The PMD type chart', paragraphs: [
                'A super-effective pairing is ×1.4; a resistance is ×0.7; most mainline immunities are declared ×0.5. Neutral pairings are ×1. For two defending types, convert each pairing first and multiply: two weaknesses give ×1.96, two resistances ×0.49, and a weakness plus resistance ×0.98.',
                'Erratic Player IQ sharpens these factors to ×1.7, ×0.5, and ×0.25 respectively. The declared zero pairings remain zero.',
                'For example, Pikachu’s Thunder Shock against Sandshrew is declared ×0, while Sandshrew’s Earthquake against Pidgey is declared ×0.5. The current calculator returns a 1–1 damage range for both, before later combat modifiers.',
            ], table: TYPE_CHART,
            note: '*The chart declares Normal → Ghost, Ghost → Normal, Electric → Ground, and Fighting → Ghost as zero. However, the current damage routine floors its rolls at 1. Also, a mainline immunity makes the base calculator return zero, so even a declared ×0.5 pairing cannot recover a normal half-damage roll and usually reaches that minimum instead. Do not read either column as a guarantee of zero damage or half damage in combat. Ability absorption and move protection have separate blocking paths.' },
            { title: 'Same-type moves and the regular attack', paragraphs: [
                'A damaging move matching the attacker’s original type normally receives the base calculator’s ×1.5 same-type attack bonus (STAB), or ×2 with Adaptability.',
                'The regular attack borrows Tackle’s power, accuracy, and range but is typeless. It receives no STAB, ignores type weaknesses and resistances, and can hit Ghosts. It also has no attack type for type-absorbing abilities or Type-Advantage Master.',
            ] },
            { title: 'Stat stages: two different scales', paragraphs: [
                'Attack, Defense, Special Attack and Special Defense store stages from 0 to 20, with 10 neutral. For damage, the offset from neutral is multiplied by 0.6, rounded with JavaScript Math.round, and clamped to −6…+6 before going into the base calculator.',
                'For example, +1 and +2 PMD stages both become +1 calculator boost; −1 and −2 both become −1. A +1 calculator boost normally multiplies that stat by 1.5, and −1 by 2/3. More generally, positive boost b uses (2+b)/2 and negative boost b uses 2/(2−b). Critical-hit rules can ignore disadvantageous boosts.',
                'Accuracy and evasion do not use that conversion. They use the table below directly. Movement speed is a separate system, not a damage multiplier.',
            ], table: ACCURACY_STAGES },
            { title: 'Accuracy', paragraphs: [
                'Hit probability = move accuracy / 100 × attacker accuracy-stage multiplier / defender evasion-stage multiplier × accuracy IQ modifiers. A chance above 100% always succeeds. For example, an 80%-accurate move at +2 accuracy against neutral evasion has 80% × 1.25 = 100% before IQ modifiers.',
                'Moves recorded with accuracy 0 are sure-hit. Sure-Hit Attacker IQ also bypasses the accuracy roll. These bypass accuracy, not protection or ability absorption. Compound Eyes adds two accuracy stages, capped at stage 20.',
                'Concentrator multiplies outgoing accuracy by 1.25 but also makes the holder 1.15 times as easy to hit. Quick Dodger multiplies incoming accuracy by 0.9. Clutch Performer multiplies it by 0.6 at HP ≤ ceil(maximum HP × 0.25). These IQ modifiers multiply together.',
            ] },
            { title: 'Critical hits', paragraphs: [
                `The base critical chance is ${BALANCE.critRate * 100}%. Sharp Shooter adds 15 percentage points; Type-Advantage Master adds another 15 points when the typed attack is super-effective. Battle Armor, Shell Armor, and Critical Dodger block critical hits.`,
                'The critical flag is passed to the generation-9 calculator, where an ordinary critical uses ×1.5 damage and ignores negative attacking boosts and positive defending boosts. Ability interactions can modify it. The combat resolver uses its own critical chance rather than deriving a separate high-critical-move rate.',
            ] },
            { title: 'Other modifiers you can plan around', bullets: [
                'Non-team attackers have calculated damage divided by 340/256 (about ×0.753) before final difficulty tuning.',
                `Ordinary AI enemies attacking the player side then use ×${BALANCE.enemyDamageScalar}, with another ×${BALANCE.enemyRangedPenalty} for non-melee ranges. Story bosses use ×${BALANCE.bossDamageScalar} without that ranged penalty. Player-versus-player hits skip this AI difficulty layer.`,
                `Raid bosses use ×${BALANCE.raidBossDamageScalar}, with another ×${BALANCE.raidBossEnrageDamage} below ${BALANCE.raidBossEnrageAtHpFraction * 100}% HP.`,
                'Burn reduces physical damage unless the attacker has Guts. Reflect halves physical damage and Light Screen halves special damage after enemy tuning; each retains a 1-damage minimum.',
                'Below 25% HP, Torrent, Blaze, Overgrow, and Swarm double damage of their matching move type. Guts doubles physical damage while afflicted; Marvel Scale divides incoming physical damage by 1.5 while afflicted. Intimidate multiplies incoming physical damage by 0.8.',
                'Sunny, rain, sandstorm and hail map into the base calculator. Fog halves Electric damage; cloudy multiplies non-Normal damage by 0.75. Snow does not grant the mainline generation-9 Ice Defense bonus.',
                'Vitamins and held stat bands enter damage through tracked flat combat bonuses, expressed as ratios against the calculator’s unboosted stats. Their effect is not an extra stat stage.',
            ] },
        ],
    },
    {
        id: 'items', title: 'Items & effects',
        summary: 'Bring food, healing, PP recovery, and escape options. An item’s use, throw, and held effect are different actions.',
        sources: [
            'src/app/shared/config/item-registry.ts',
            'src/app/shared/lib/dungeon/turn-system/item-use-handler.ts',
            'src/app/shared/lib/dungeon/turn-system/turn-engine.ts',
        ],
        topics: [
            { title: 'Recovery and vitamins', table: {
                caption: 'Common recovery items (amounts read from the item registry)',
                headings: ['Item', 'Effect'],
                rows: ['apple_red', 'big_apple', 'oran_berry', 'sitrus_berry', 'pecha_berry',
                    'cheri_berry', 'chesto_berry', 'aspear_berry', 'heal_seed', 'elixir',
                    'max_elixir', 'protein', 'iron', 'calcium', 'zinc'].map(recoveryItem),
            }, paragraphs: ['HP recovery stops at maximum HP. Status cures can still be consumed when there is nothing to cure. Elixir chooses the first depleted move slot; it does not restore every move by 10.'] },
            { title: 'Seeds, orbs and equipment', table: {
                caption: 'Utility item reference', headings: ['Item', 'What it does'], rows: [
                    ['Reviver Seed / Max Reviver Seed', 'Restore full HP and clear statuses on revival; the ordinary seed restores half PP, the Max seed all PP. Leader faint interception is automatic; ally revival asks before spending a seed. They cannot be eaten directly.'],
                    ['Blast Seed', '40 damage to the target in front when used, or fixed thrown damage.'],
                    ['Sleep Seed / Stun Seed', 'Apply sleep / paralysis to the eater or thrown target; status immunity can prevent the effect.'],
                    ['Warp Seed', 'Warps its target. Enemy warps from a non-host multiplayer client currently do nothing.'],
                    ['Joy Seed / Doom Seed', 'Raise / lower the eater’s level by 1.'],
                    ['Escape Orb', 'Ends the run with the escape outcome.'],
                    ['Wonder Orb / Luminous Orb', 'Reveal the map.'],
                    ['Petrify Orb / Foe-Hold Orb', 'Hold foes in the room.'],
                    ['Totter Orb / Warp Orb', 'Confuse / warp foes in the room.'],
                    ['All-Mach Orb', 'Raises team movement speed through a room effect.'],
                    ['Cleanse Orb', 'Removes sticky flags from bag items; consumed even if nothing was sticky.'],
                    ['Power Band / Special Band', 'While held, add 10 Attack / Special Attack.'],
                    ['Defense Scarf / Zinc Band', 'While held, add 10 Defense / Special Defense.'],
                    ['Pecha Scarf / Insomniscope', 'Block poison and bad poison / sleep and yawn while held.'],
                    ['Friend Bow', `Adds ${(getItemDef('friend_bow')?.held?.recruitBonus ?? 0) * 100} percentage points to boostable recruitment rolls while held.`],
                    ['Joy Ribbon', 'Awards experience from damage taken.'],
                    ['TMs', 'Teach their named move; compatibility and move-slot handling apply.'],
                    ['Evolution items', 'Used by the evolution flow; carrying a stone is not a general dungeon combat buff.'],
                    ['Furniture and swatches', 'Place or apply them at home; they are not dungeon consumables.'],
                    ['Watering Can', 'Reusable garden tool kept in your bag.'],
                ],
            } },
            { title: 'Throwing and sticky items', paragraphs: [
                'Many seeds deliver their effect to a thrown target. Berries can support teammates. Straight throws stop at walls, while lobbed rocks can cross walls; range and piercing depend on the item and IQ skills.',
                'Sticky items are unusable until cleansed. The Cleanse Orb is the explicit counter to sticky bag items. Check what you are throwing: using a status seed yourself can inflict its status on you.',
            ] },
        ],
    },
    {
        id: 'recruitment', title: 'Recruitment & IQ',
        summary: 'Recruitment expands your roster; feeding Gummis develops each Pokémon’s own IQ skills.',
        sources: [
            'src/app/shared/lib/dungeon/progression/recruitment.ts',
            'src/app/shared/lib/dungeon/turn-system/turn-engine.ts',
            'src/app/core/scenes/dungeon/dungeon.scene.ts',
            'src/app/shared/lib/pokemon-data/pmd-gummi.ts',
            'src/app/shared/lib/pokemon-data/pmd-iq.ts',
            'src/app/shared/lib/dungeon/turn-system/iq-skills.ts',
        ],
        topics: [
            { title: 'Getting a new teammate', paragraphs: [
                'Wild recruitment is rolled for the local leader’s knockout. The recruit belongs to that player’s private roster, not everybody in the multiplayer room. A recruit can join the party or go to Kangaskhan Storage.',
                'For boostable species, chance = species base rate + leader level bonus + rank bonus + held recruitment bonus + Fast Friend IQ bonus, clamped to 0–100%. Some base rates are negative, so bonuses may be needed before a species can join at all. Fixed recruits and unboostable species have special rules.',
                'Species in the authored recruitment table use those rates. Others use a base-stat-total band, reduced for evolved forms. Do not assume a mainline capture rate or an original PMD rate applies to every newer Pokémon.',
                'Boss revisit recruitment starts at 20%, adds recruitment modifiers, and caps at 40%; the dungeon’s recruitment flow decides when that roll is offered. Fast Friend contributes 5 percentage points. The equipped Friend Bow currently contributes 10 points.',
            ], table: {
                caption: 'Leader level bonus for boostable wild recruitment', headings: ['Leader level', 'Added chance'],
                rows: [['1–29', '0 percentage points'], ['30–39', '5 points'], ['40–49', '7.5 points'], ['50–98', '12.5 points'], ['99–100', '24.5 points']],
            } },
            { title: 'Feeding Gummis', paragraphs: [
                'IQ belongs to an individual Pokémon and is capped at 999. A Gummi matching either of the eater’s types gives +5 IQ. Otherwise, compare the Gummi’s type against each defending type: super-effective gives +4, neutral +3, resisted +2, and immunity +1. For dual types, take the better single-type result, not their product.',
                'Wonder Gummi gives +15 IQ and Nectar +10 regardless of type. In a dungeon, the IQ-gain item path also restores 20 Belly. Feeding at base develops the selected roster member.',
                'IQ groups determine which skills unlock at each threshold. Older species have authored groups; species absent from that table use an egg-group mapping, with F as the fallback. Skills activate when the IQ threshold and group match; this is not a free choice of every skill.',
            ], note: 'An unlocked skill name does not always mean a separate mechanic exists. Escapist, Collector, No-Charger, Item Master and Item Catcher have no dedicated effect here. Course Checker, Exclusive Move-User and Status Checker overlap existing AI behavior; Nature Gifter’s party-wide seed effect is not wired. Use this guide’s implemented examples rather than assuming every original-game skill works.' },
            { title: 'Useful implemented skills', bullets: [
                'Sure-Hit Attacker bypasses accuracy; Critical Dodger prevents critical hits. Erratic Player sharpens type matchups.',
                'PP Saver can prevent PP spending; Fast Friend helps recruitment; Haggler affects Kecleon prices.',
                'Map Surveyor, Stair Sensor, and Acute Sniffer assist exploration. Trap Seer and Trap Buster interact with traps.',
                'All-Terrain Hiker permits water and lava traversal; Absolute Mover allows wall traversal while still respecting the floor boundary.',
            ] },
        ],
    },
    {
        id: 'home', title: 'Home & decorating',
        summary: 'Make your own place, then invite friends to see it.',
        sources: [
            'src/app/core/services/home/home-editor.store.ts',
            'src/app/core/services/home/home-visit.store.ts',
            'src/app/shared/config/furniture-registry.ts',
            'src/app/shared/config/swatch-registry.ts',
        ],
        topics: [
            { title: 'Furniture is inventory', paragraphs: [
                'Buy furniture through Wares, then place it with the home editor. A placed piece moves out of the bag: one piece occupies one place. Pick it back up to rearrange your inventory. Placement checks room limits and blocked spaces.',
                'Furniture, wallpaper, floor swatches, terrain and home upgrades provide different ways to customize the plot. Keep paths and entrances usable as you arrange a room.',
                'Live visits show the host’s home. Visitors cannot edit the owner’s layout or water their flowers; those changes belong to the owner.',
            ] },
        ],
    },
    {
        id: 'flowers', title: 'Growing flowers',
        summary: 'Water, leave room for seedlings, and breed new colors for your Garden Ledger.',
        sources: [
            'src/app/shared/lib/home/garden.ts',
            'src/app/shared/config/flower-genetics.ts',
            'src/app/core/services/home/garden.service.ts',
            'src/app/shared/config/balance.config.ts',
        ],
        topics: [
            { title: 'A day in the garden', paragraphs: [
                'Keep a Watering Can in your bag and water each flower once per garden day. Bought beds start in bloom and watered on their planting day. Bred flowers start as seeds.',
                'When a garden day advances, a watered plant grows one step: seed → sprout → bud → bloom. Rain counts as watering. The garden catches up when you enter your plot; a qualifying sleep advances it one day, with only one such sleep advance per local calendar day.',
                `A bloom wilts after ${BALANCE.flowerWiltDays} dry days and becomes weeds at ${BALANCE.flowerDeathDays}. Water a wilted flower before the next advance to bring it back as a bloom. Young plants wait for water rather than advancing for free.`,
                'The garden can be one day ahead of the calendar after sleeping. Watering follows that garden day, so you can tend the new day’s plants after your nap. Indoors and outdoors both use the garden growth rules.',
            ] },
            { title: 'Breeding and color', paragraphs: [
                `Two watered blooms of the same species can breed when their beds touch, including diagonally. They need a nearby empty, unblocked floor cell for the child. An eligible breeding attempt has a ${BALANCE.flowerBreedChance * 100}% chance to produce a seed; this is not a promise of a child from every pair each morning.`,
                'Each bloom chooses a watered neighbor, and the same pair is attempted at most once that day. A plant can also be chosen by another neighbor. A flower that has just opened does not breed on that same advance. Crowded or blocked plots leave no room for offspring.',
                'Color is inherited through three hidden gene pairs. A child receives one allele from each parent at each pair, then its species’ color table decides the result. Two flowers of the same visible color can carry different genes, so color alone does not predict the next generation.',
                'Garden randomness is seeded by the plot and day: reloading the plot does not give a fresh breeding roll.',
            ], table: {
                caption: 'Flower collections', headings: ['Species', 'Colors', 'Hybrid'],
                rows: Object.values(FLOWER_SPECIES_DEFS).map(def => [def.id, def.colours.join(', '), def.hybrids.join(', ') || 'None']),
            } },
            { title: 'Rewards', paragraphs: [
                `The Garden Ledger records first blooms by species and color. A hybrid’s first bloom awards ${BALANCE.flowerHybridTickets} Play Yard tickets. Collecting every color of a species unlocks its Wild variant in Wares.`,
                'Town beds 1–2 are daisies, Town 3 is a tulip, Town 4–5 are pansies. Tropical 1 and 3 are hibiscus; Tropical 2, 4 and 5 are lilies. Different shop beds can carry different starting genes.',
            ] },
        ],
    },
    {
        id: 'fishing', title: 'Fishing',
        summary: 'Fish at the Landing pond for Pokémon, records, prizes, and Whiscash’s lost lines.',
        sources: [
            'src/app/shared/config/fishing.config.ts',
            'src/app/shared/config/balance.config.ts',
            'src/app/shared/lib/fishing/fishing-machine.ts',
            'src/app/core/services/fishing/fishing.service.ts',
        ],
        topics: [
            { title: 'Cast, strike, reel', paragraphs: [
                'Cast and wait for the bite, then strike. Hold to reel, but release during pulls to reduce tension; too much tension snaps the line. The fishing overlay provides the controls and state feedback.',
                `The ordinary strike window is ${BALANCE.fishStrikeWindowMs} milliseconds. Patient fishing keeps that window open until you press, with the same catch odds. Reeling still has tension and a timeout unless Simple reel is enabled; that option lands the catch with one press and removes hold/release timing.`,
                'Catches can be Pokémon or junk, including pearls, berries, and lost lines. The journal records your catches; daily contests and pond tickets give you further goals.',
            ] },
            { title: 'Better rods', paragraphs: [
                `The game uses your best unlocked rod. The Good Rod requires the pond plus ${BALANCE.fishGoodRodCatches} catches or rank tier ${BALANCE.fishGoodRodRankTier}. The Super Rod requires ${BALANCE.fishSuperRodCatches} catches and the completed lost-lines story beat.`,
                'Rods change rarity weights. Legendary catches additionally require the Super Rod and the associated keeper dungeon clear; a tiny rarity weight alone does not unlock them.',
                `Shiny odds are 1 in ${1 / BALANCE.fishShinyChance}, improving to 1 in ${1 / BALANCE.fishShinyChanceSuperRod} with the Super Rod. These are fishing odds, not dungeon shiny odds.`,
            ], note: 'Some fishing furniture, rod-skin, and aquarium rewards are currently recorded as ownership or journal entries rather than fully realized placeable visuals. Do not assume every prize becomes a usable home object.' },
        ],
    },
    {
        id: 'dojo', title: 'The dojo',
        summary: 'Practice against authored teams and take part in friendly sparring.',
        sources: ['src/app/shared/config/dojo.config.ts', 'src/app/core/services/party/dojo-session.service.ts'],
        topics: [
            { title: 'The belt ladder', paragraphs: [
                'Solo bouts award a belt on the first clear and unlock the next challenge. The ladder runs from Marowak through the Bidoof gang, Magnemite patrol, Kecleon dispute, Team Rascal, Team Alakazam, and a final Marowak bout.',
                'Rulesets change the arena and level cap: Bare 15, Pillars 20, Hazard 30, Tide 40, Master 55. Pillars, traps and water make positioning part of the challenge. Some first clears award an item; repeat wins pay tickets.',
                'The dojo also has multiplayer sparring sessions. Their arena and team rules are separate from a normal dungeon expedition; AI enemy damage tuning does not weaken a peer’s attacks.',
            ] },
        ],
    },
    {
        id: 'trading-rescues', title: 'Trading & rescues',
        summary: 'Help other teams and exchange goods through the online services.',
        sources: ['src/app/core/services/market/market.service.ts', 'src/app/core/services/rescue/rescue.service.ts'],
        topics: [
            { title: 'Pelipper’s Trade Post', paragraphs: [
                'The Post handles listings, purchases, parcels, import stock, and Vault withdrawals. Trading requires sign-in and a working connection. If the courier is unavailable, a cached page may still be visible; it is not proof that a trade can complete.',
                'Only server-held Vault goods trade. Your local bag, storage, roster, and carried Poké are separate. There is no general deposit button that turns a locally saved item or Pokémon into a tradeable Vault good.',
                'Withdrawal moves eligible goods from the Vault into your save. Treat it as a one-way move, not a way to shuttle local goods back onto the market.',
            ] },
            { title: 'Player rescues', paragraphs: [
                'A fallen team can post an SOS. A rescuer claims a job and enters the same seeded dungeon to reach the fallen-team marker. These jobs need sign-in and an online service; ordinary solo play does not require a rescue connection.',
                'The rescue mission carries the team name, leader species, collapse floor and dungeon seed. The current mission adapter places a boss-floor collapse marker on the last regular floor (target floor capped at 5).',
                'Rescue rewards include 30 rank points and a difficulty-based item, plus an optional thank-you item from the fallen player. The job can be open, claimed, rescued, or expired; the fallen player can cancel their own request.',
            ] },
        ],
    },
    {
        id: 'credits', title: 'Credits & asset sources',
        summary: 'PMD Online is an unofficial fan project built on the work of many artists, researchers, and open-source contributors.',
        sources: ['docs/asset-attribution.md', 'public/asset-attribution/spritecollab.json', 'public/asset-attribution/audio.json', 'public/asset-attribution/manual.json', 'docs/asset-pipeline.md', 'docs/asset-cdn.md', 'docs/faq/iq skill.txt', 'package.json', 'src/styles.scss', 'public/fonts/PKMN-Mystery-Dungeon.ttf'],
        topics: [
            { title: 'Pokémon and the original games', paragraphs: [
                'Pokémon and the original Pokémon Mystery Dungeon characters, designs, art and audio belong to their respective creators and rights holders, including Nintendo, Creatures, GAME FREAK, The Pokémon Company, and Chunsoft / Spike Chunsoft. This fan game is not an official Pokémon release or an endorsement by those companies.',
                'Original-game assets and community-made additions are different kinds of work. A fan repository or an open-source engine does not make every asset original to PMD Online or place all artwork under the engine’s code license.',
            ] },
            { title: 'Sprites and portraits: PMDCollab / SpriteCollab', paragraphs: [
                'The game’s Pokémon sprites and portraits come through SpriteCollab, maintained by the PMDCollab community. The collection includes original Chunsoft material as well as fan-created sprites, portraits, additional emotions, forms and recolors.',
                'Credit belongs to the individual artists for each sprite and portrait. The upstream viewer and credit records identify those contributors; do not attribute the entire collection to one artist. SpriteCollab’s fan contributions have an attribution and noncommercial use policy; consult its own license and asset records for reuse.',
            ], links: [
                { label: 'SpriteCollab asset viewer and artist credits', href: 'https://sprites.pmdcollab.org/' },
                { label: 'SpriteCollab contributor names', href: 'https://github.com/PMDCollab/SpriteCollab/blob/master/credit_names.txt' },
                { label: 'SpriteCollab attribution and license', href: 'https://github.com/PMDCollab/SpriteCollab/blob/master/LICENSE.md' },
                { label: 'Download the captured sprite and portrait artist inventory (JSON)', href: '/asset-attribution/spritecollab.json' },
            ], note: 'The inventory records artists for each CDN-listed variant from two pinned SpriteCollab snapshots. The pipeline notes and CDN provenance stamp disagree about the shipped source commit, so both candidate credit records are retained. These are not yet verified matches to the served image bytes; today’s upstream credits may differ again.' },
            { title: 'World art and effects: PMDO', paragraphs: [
                'The asset pipeline takes dungeon tiles, particles, item images, backgrounds, icons, objects and beam effects from PMDODump’s RawAsset collection. PMD: Origins and its content-generation tools are developed by Audino (audinowho) and contributors.',
                'PMDO’s collection is an upstream source, not a claim that Audino personally drew every asset. It includes material with its own provenance; original PMD art and fan additions must retain their respective credits.',
                'PMD Online converts these sources into Phaser atlases and serves them through assets.tahatime.com on Cloudflare R2. Hosting and conversion do not transfer authorship.',
            ], links: [{ label: 'Audino and contributors — PMD: Origins / PMDODump', href: 'https://github.com/audinowho/PMDODump' }],
            note: 'The source collection does not establish every world-art contributor. The manual inventory records individual attribution gaps for UI images, title art and converted district paintings; “manually managed” does not establish who drew them.' },
            { title: 'Audio and manually managed assets', paragraphs: [
                'The downloadable soundtrack inventory preserves artist, composer and encoder credits embedded in the shipped MP3 files, where present. These tags may describe the whole album; they do not prove who composed a particular track. Missing roles remain listed separately.',
                'The manual inventory records menu and quiz music, UI art, district paintings and sound effects by CDN path. Original artists, sound designers, rippers and editors still need source records where no individual credit is established. An empty contributor list means unknown, not uncredited public-domain work.',
            ], table: {
                caption: 'Credits embedded in the served audio files (album-level metadata)',
                headings: ['Recording group', 'Credited names', 'Role recorded in the file'],
                rows: [
                    ['Blue Rescue Team', 'Arata Iiyoshi; Atsuhiro Ishizuna', 'Composer / artist'],
                    ['Explorers of Sky', 'Arata Iiyoshi; Hideki Sakamoto; Keisuke Ito; Ken-ichi Saito; Yoshihiro Maeda', 'Composer / artist'],
                    ['Rescue Team DX', 'Keisuke Ito; Arata Iiyoshi; Atsuhiro Ishizuna', 'Composer / artist'],
                    ['Explorers of Sky MP3s', 'Rat +_+', 'Encoder'],
                    ['Menu theme', '@ShinxHijinx', 'Artist'],
                    ['Quiz theme', 'Arata Iiyoshi; Rat +_+', 'Artist; encoder (Vorbis comments)'],
                ],
            }, links: [
                { label: 'Download soundtrack credits and missing roles (JSON)', href: '/asset-attribution/audio.json' },
                { label: 'Download UI, feature art and sound-effect attribution gaps (JSON)', href: '/asset-attribution/manual.json' },
                { label: 'Captured CDN source versions (JSON)', href: '/asset-attribution/versions.lock.json' },
                { label: 'Captured manifest fingerprints (JSON)', href: '/asset-attribution/evidence.json' },
            ], note: 'This is an inventory of public manifests and runtime references, not a complete bucket listing. It captures tags from 297 soundtrack files; 24 fanfare entries in the sound manifest returned 404. Battle sound effects are dynamically named and remain a prefix-level inventory gap. The asset owner’s upload and acquisition records are needed to resolve the remaining credits.' },
            { title: 'The game font', paragraphs: [
                'The bundled Pokémon-MD font credits David Fens (2013) in its own font metadata, which also identifies FontStruct and a FontStruct Non-Commercial License. The wiki uses your system font for longer reading.',
            ], links: [{ label: 'David Fens — original FontStruct entry recorded in the font', href: 'https://fontstruct.com/fontstructions/show/877600' }] },
            { title: 'Tools, libraries and research', bullets: [
                'Phaser — Richard Davey, Phaser Studio, and contributors; the 2D game engine.',
                'Tiled — Thorbjørn Lindeijer and contributors; the map editor whose JSON maps the game loads.',
                'Angular — the Angular team at Google and contributors; the application and UI framework.',
                'Trystero — Dan Motzenbecker and contributors; peer-to-peer multiplayer connections.',
                'Pokémon Showdown / Smogon contributors — @smogon/calc provides the base damage engine. The @pkmn/data and @pkmn/dex projects provide species, move, ability and type data.',
                'RxDB, RxJS, NgRx, ngx-translate, TypeScript and their contributors — storage, reactive state, translation and application tooling.',
                'FatRatKnight (Leeland Eric Kirwan) — the Explorers of Sky IQ Skills FAQ, credited in the checked-in source used by our IQ data generator. Our runtime rules can differ from that FAQ.',
            ], links: [
                { label: 'Phaser', href: 'https://github.com/phaserjs/phaser' },
                { label: 'Tiled', href: 'https://github.com/mapeditor/tiled' },
                { label: 'Angular', href: 'https://github.com/angular/angular' },
                { label: 'Trystero', href: 'https://github.com/dmotz/trystero' },
                { label: 'Smogon damage calculator', href: 'https://github.com/smogon/damage-calc' },
                { label: 'Pokémon data libraries', href: 'https://github.com/pkmn/ps' },
            ] },
        ],
    },
];
