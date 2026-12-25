import type { PMDAnimationType, PMDBeamShape } from './pmd-types';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import { getPMDMove } from './pmd-move-adapter';

/**
 * Every hand-authored move's EFFECT, pinned by name (R13).
 *
 * The owner saw Water Pulse "play some hyperbeam yellow giant effect" and
 * asked whether an update had shifted the indexes the move effects are
 * looked up by. Nothing is looked up by index: a move names its particle
 * sheet and beam as strings (`pmd-move-overrides.ts`), the adapter carries
 * those strings onto the move, and the loaders resolve them against the
 * CDN manifests by key. Water Pulse looked like that because its row SAID
 * so: the gold-rimmed `Beam`, the small twin of Hyper Beam's `Beam_2` shaft,
 * in the gold of Hyper Beam's `Charge_Beam_Shot`. So this table is the
 * thing that would have caught it: one row
 * per move in `PMD_MOVE_OVERRIDES`, written out as the sheet and beam names
 * a reviewer can read against the move's name and type. Any change to a
 * row's look fails here and has to be written down twice.
 *
 * Each row is what `getPMDMove(name)` resolves, so it includes what the row
 * leaves to the adapter: the inferred animation type, a particle key inferred
 * from the name, and the Electric `Lightning` fallback the type table adds.
 *
 * Key spellings (`Wave_Circle_Blue.Dir5` against `Wave_Circle_Pink`) are the
 * row's own. A full key plays exactly that sheet, and a bare one plays every
 * sheet it prefix-matches (type-particle-fallback.ts explains both).
 * Beam keys are checked against `beam/manifest.json` in
 * pmd-beam-moves.spec.ts, and the particle keys against the live manifest
 * by `pnpm run audit:move-vfx`.
 */

interface BeamSpec {
    beam?: string;
    beamFallback?: string;
    shape?: PMDBeamShape;
}

type EffectRow = readonly [
    name: string,
    animation: PMDAnimationType,
    particle: string,
    beam?: BeamSpec,
];

// One line per move, in the override file's order.
// prettier-ignore
const EFFECTS: readonly EffectRow[] = [
    ['Grass Knot', 'projectile', 'Grass_Knot'],
    ['Flail', 'melee', 'Flail'],
    ['Reversal', 'melee', 'Reversal'],
    ['Gyro Ball', 'melee', 'Gyro_Ball'],
    ['Crush Grip', 'melee', 'Crush_Grip'],
    ['Wring Out', 'projectile', 'Wring_Out'],
    ['Trump Card', 'projectile', 'Trump_Card'],
    ['Eruption', 'projectile', 'Eruption'],
    ['Water Spout', 'special', 'Water_Spout'],
    ['Assurance', 'melee', 'Assurance'],
    ['Facade', 'melee', 'Facade'],
    ['Smelling Salts', 'melee', 'Smelling_Salts'],
    ['Last Resort', 'melee', 'Last_Resort'],
    ['Rage', 'projectile', 'Rage'],
    ['Electro Ball', 'projectile', 'Electro_Ball', { beamFallback: 'Lightning' }],
    ['Heavy Slam', 'melee', 'Heavy_Slam'],
    ['Heat Crash', 'melee', 'Heat_Crash'],
    ['Venoshock', 'projectile', 'Venoshock'],
    ['Hard Press', 'melee', 'Hard_Press'],
    ['Stomping Tantrum', 'melee', 'Stomping_Tantrum'],
    ['Temper Flare', 'melee', 'Temper_Flare'],
    ['Acrobatics', 'melee', 'Acrobatics'],
    ['Lash Out', 'melee', 'Lash_Out'],
    ['Dragon Energy', 'special', 'Dragon_Energy'],
    ['Bolt Beak', 'melee', 'Bolt_Beak', { beamFallback: 'Lightning' }],
    ['Fishious Rend', 'melee', 'Fishious_Rend'],
    ['Stored Power', 'projectile', 'Stored_Power'],
    ['Power Trip', 'melee', 'Power_Trip'],
    ['Rage Fist', 'melee', 'Rage_Fist'],
    ['Revelation Dance', 'projectile', 'Revelation_Dance'],
    ['Sonic Boom', 'projectile', 'Sonic_Boom'],
    ['Final Gambit', 'projectile', 'Final_Gambit'],
    ['Super Fang', 'melee', 'Fangs_RSE'],
    ['Nature\'s Madness', 'projectile', 'Nature\'s_Madness'],
    ['Ruination', 'projectile', 'Ruination'],
    ['Guardian of Alola', 'projectile', 'Guardian_of_Alola'],
    ['Endeavor', 'melee', 'Crush_Grip_Hit'],
    ['Fissure', 'melee', 'Fissure'],
    ['Guillotine', 'melee', 'Guillotine'],
    ['Sheer Cold', 'projectile', 'Sheer_Cold'],
    ['Horn Drill', 'melee', 'Guillotine'],
    ['Present', 'melee', 'Present'],
    ['Natural Gift', 'melee', 'Natural_Gift'],
    ['Hidden Power', 'projectile', 'Hidden_Power'],
    ['Weather Ball', 'projectile', 'Weather_Ball'],
    ['Beat Up', 'status', 'Beat_Up'],
    ['Fling', 'status', 'Knock_Off'],
    ['Metal Burst', 'projectile', 'Metal_Burst'],
    ['Comeuppance', 'melee', 'Comeuppance'],
    ['Payback', 'projectile', 'Payback'],
    ['Revenge', 'melee', 'Revenge'],
    ['Avalanche', 'melee', 'Avalanche'],
    ['Punishment', 'melee', 'Punishment'],
    ['Tackle', 'melee', 'Hit_Neutral'],
    ['Scratch', 'melee', 'Scratch'],
    ['Pound', 'melee', 'Arm_Thrust'],
    ['Bite', 'melee', 'Bite'],
    ['Slash', 'melee', 'Slash'],
    ['Cut', 'special', 'Cut'],
    ['Body Slam', 'melee', 'Superpower'],
    ['Take Down', 'melee', 'Hit_Super_Effective'],
    ['Headbutt', 'melee', 'Zen_Headbutt'],
    ['Crunch', 'melee', 'Crunch'],
    ['Iron Head', 'melee', 'Iron_Head'],
    ['Close Combat', 'melee', 'Arm_Thrust'],
    ['Drain Punch', 'melee', 'Bullet_Punch'],
    ['Mach Punch', 'melee', 'Bullet_Punch'],
    ['Mega Punch', 'melee', 'Bullet_Punch'],
    ['Extreme Speed', 'melee', 'Swift_Star'],
    ['Quick Attack', 'melee', 'Swift_Star'],
    ['Sucker Punch', 'melee', 'Sucker_Punch_Hit'],
    ['Vacuum Wave', 'projectile', 'Vacuum_Wave'],
    ['Razor Leaf', 'projectile', 'Razor_Leaf'],
    ['Magical Leaf', 'projectile', 'Razor_Leaf'],
    ['Air Cutter', 'projectile', 'Air_Slash_Particle'],
    ['Rock Blast', 'melee', 'Stone_Edge_Rock'],
    ['Bubble', 'projectile', 'Bubbles_Blue'],
    ['Water Gun', 'projectile', 'Bubbles_Blue'],
    ['Bubble Beam', 'projectile', 'Bubbles_Blue'],
    ['Hydro Pump', 'projectile', 'Hydro_Pump_RSE.Dir1'],
    ['Flamethrower', 'projectile', 'Flamethrower'],
    ['Fire Blast', 'projectile', 'Fire_Blast'],
    ['Thunderbolt', 'special', 'Spark', { beamFallback: 'Lightning' }],
    ['Thunder', 'projectile', 'Spark', { beam: 'Lightning', beamFallback: 'Lightning', shape: 'column' }],
    ['Ice Beam', 'projectile', 'Ice_Shard.Dir8'],
    ['Blizzard', 'special', 'Ice_Pieces'],
    ['Hyper Beam', 'beam', 'Charge_Beam_Shot', { beam: 'Beam_2' }],
    ['Shadow Ball', 'projectile', 'Shadow_Ball'],
    ['Energy Ball', 'projectile', 'Energy_Ball'],
    ['Aura Sphere', 'projectile', 'Aura_Sphere_Shot'],
    ['Focus Blast', 'projectile', 'Focus_Blast_Ball'],
    ['Psychic', 'projectile', 'Wave_Circle_Pink'],
    ['Dark Pulse', 'special', 'Dark_Pulse_Ranger'],
    ['Seed Bomb', 'melee', 'Bullet_Seed_Seed'],
    ['Sludge Bomb', 'projectile', 'Poison_Ball_Ranger'],
    ['Air Slash', 'projectile', 'Air_Slash_Particle'],
    ['Explosion', 'special', 'Explosion'],
    ['Self-Destruct', 'special', 'Explosion'],
    // Rows for their dungeon price's description (doc 83 §3.16): each plays
    // the sheet named after it, as the adapter infers it.
    ['Misty Explosion', 'special', 'Misty_Explosion'],
    // The live type changes' descriptions (doc 98): the looks the adapter
    // infers for them.
    ['Double Shock', 'melee', 'Double_Shock', { beamFallback: 'Lightning' }],
    ['Soak', 'status', 'Soak'],
    ['Magic Powder', 'status', 'Magic_Powder'],
    ["Forest's Curse", 'status', "Forest's_Curse"],
    ['Trick-or-Treat', 'status', 'Trick-or-Treat'],
    ['Mind Blown', 'special', 'Mind_Blown'],
    ['Steel Beam', 'projectile', 'Steel_Beam'],
    // Its teammate heal's description (move-rules/ally-heal.ts): the sheet
    // named after it, as the adapter infers it.
    ['Pollen Puff', 'projectile', 'Pollen_Puff'],
    // Their drain's description (doc 83 §4.8, half the damage dealt): the
    // sheet named after each, as the adapter infers it.
    ['Draining Kiss', 'projectile', 'Draining_Kiss'],
    ['Oblivion Wing', 'projectile', 'Oblivion_Wing'],
    // Its rampage's description (move-rules/multi-hit.ts): the look the
    // adapter infers for it.
    ['Raging Fury', 'melee', 'Raging_Fury'],
    ['Chloroblast', 'projectile', 'Chloroblast'],
    ['Clangorous Soul', 'status', 'Clangorous_Soul'],
    ['Fillet Away', 'status', 'Fillet_Away'],
    ['Surf', 'special', 'Water_Column_Ranger'],
    ['Heat Wave', 'special', 'Blast_Burn'],
    ['Discharge', 'special', 'Discharge', { beamFallback: 'Lightning' }],
    ['Lava Plume', 'special', 'Blast_Burn'],
    ['Earthquake', 'special', 'Earthquake_Ranger'],
    ['Growl', 'status', 'Growl'],
    ['Jungle Healing', 'status', 'Jungle_Healing'],
    ['Lunar Blessing', 'status', 'Lunar_Blessing'],
    ['Floral Healing', 'status', 'Floral_Healing'],
    ['Solar Beam', 'beam', 'Solar_Beam_Particle', { beam: 'Beam' }],
    ['Rock Slide', 'special', 'Stone_Edge_Rock'],
    ['Thunder Wave', 'projectile', 'Wave_Circle_Yellow', { beam: 'Lightning_RSE', beamFallback: 'Lightning', shape: 'column' }],
    ['Will-O-Wisp', 'projectile', 'Will_O_Wisp'],
    ['Toxic', 'projectile', 'Poison_Ball_Ranger'],
    ['Confuse Ray', 'projectile', 'Confuse_Ray'],
    ['Uproar', 'status', 'Uproar'],
    // An accuracy row only (EoS's 15): its effect is still the inferred one.
    ['Perish Song', 'status', 'Perish_Song'],
    ['Aurora Beam', 'beam', 'Aurora_Beam', { beam: 'Beam' }],
    ['Signal Beam', 'beam', 'Signal_Beam', { beam: 'Beam' }],
    ['Psybeam', 'beam', 'Circle_Small_Pink_Out', { beam: 'Beam_Pink' }],
    ['Flash Cannon', 'beam', 'Flash_Cannon', { beam: 'Beam' }],
    ['Dragon Pulse', 'projectile', 'Dragon_Pulse_Ball'],
    ['Water Pulse', 'projectile', 'Wave_Circle_Blue.Dir5'],
    ['Origin Pulse', 'beam', 'Origin_Pulse', { beam: 'Beam_2' }],
    ['Thunder Shock', 'projectile', 'Thunder_Shock', { beamFallback: 'Lightning' }],
    ['Volt Tackle', 'melee', 'Discharge_Hit', { beamFallback: 'Lightning' }],
    ['Zap Cannon', 'projectile', 'Shock_Wave', { beam: 'Lightning', beamFallback: 'Lightning' }],
    ['Thunder Punch', 'melee', 'Bullet_Punch', { beam: 'Lightning_RSE', beamFallback: 'Lightning', shape: 'column' }],
    ['Charge Beam', 'beam', 'Charge_Beam_Shot', { beam: 'Beam', beamFallback: 'Lightning' }],
    ['Spark', 'melee', 'Spark', { beam: 'Lightning_RSE', beamFallback: 'Lightning', shape: 'column' }],
    ['Charge', 'status', 'Charge_Up', { beam: 'Lightning_RSE', beamFallback: 'Lightning', shape: 'column' }],
    ['Nuzzle', 'melee', 'Nuzzle', { beam: 'Lightning_RSE', beamFallback: 'Lightning', shape: 'column' }],
    ['Swords Dance', 'status', 'Swords_Dance'],
    ['Agility', 'status', 'Swift_Star'],
    ['Bulk Up', 'status', 'Superpower'],
    ['Iron Defense', 'status', 'Protect'],
    ['Protect', 'status', 'Protect'],
    ['Detect', 'status', 'Protect_Blue'],
    ['Rest', 'status', 'Wish'],
    ['Recover', 'status', 'Synthesis_Sparkle'],
    ['Synthesis', 'status', 'Synthesis_Sparkle'],
    ['Sunny Day', 'status', 'Sun'],
    ['Rain Dance', 'status', 'Rain'],
    ['Sandstorm', 'status', 'Sand_Tomb_Sand'],
    ['Hail', 'status', 'Hail'],
    ['Snowscape', 'status', 'Hail'],
    ['Disable', 'status', 'X_RSE'],
    ['Struggle', 'melee', 'Hit_Neutral'],
    ['Attract', 'status', 'Captivate_Hearts'],
    ['Bind', 'melee', 'Wrap_White'],
    ['Constrict', 'melee', 'Wrap_Green'],
    ['Comet Punch', 'melee', 'Bullet_Punch'],
    ['Double Slap', 'melee', 'Arm_Thrust'],
    ['Crush Claw', 'melee', 'Fury_Swipes'],
    ['Double-Edge', 'melee', 'Hit_Super_Effective'],
    ['Mega Kick', 'melee', 'Hit_Super_Effective'],
    ['Horn Attack', 'melee', 'Fury_Attack'],
    ['Hyper Fang', 'melee', 'Fangs_Red'],
    ['Hyper Voice', 'projectile', 'Chatter_Waves'],
    ['Screech', 'status', 'Metal_Sound_Wave'],
    ['Sing', 'status', 'Music_Notes.None'],
    ['Supersonic', 'status', 'Circle_Uproar_Yellow_Out'],
    ['Howl', 'status', 'Circle_Uproar_Red_Out'],
    ['Glare', 'status', 'Leer'],
    ['Lock-On', 'status', 'Lock_On'],
    ['Mind Reader', 'status', 'Lock_On'],
    ['Imprison', 'status', 'X_RSE'],
    ['Block', 'status', 'Mean_Look.None'],
    ['Whirlwind', 'status', 'Gust_Wind'],
    ['Smokescreen', 'status', 'Smoke_Black'],
    ['Odor Sleuth', 'status', 'Foresight_Glass'],
    ['Sweet Scent', 'status', 'Puff_Pink'],
    ['Tail Whip', 'status', 'Stat_Blue_Ring'],
    ['Tickle', 'status', 'Stat_Red_Ring'],
    ['Growth', 'status', 'Stat_Red_Ring'],
    ['Minimize', 'status', 'Stat_White_Ring'],
    ['Double Team', 'status', 'Stat_White_Ring'],
    ['Morning Sun', 'status', 'Moonlight_Sparkles.None'],
    ['Slack Off', 'status', 'Synthesis_Sparkle'],
    ['Soft-Boiled', 'status', 'Soft_Boiled'],
    ['Refresh', 'status', 'Heal_Bell'],
    ['Pain Split', 'status', 'Heart_Swap'],
    ['Substitute', 'status', 'Materialize'],
    ['Mimic', 'status', 'Copycat'],
    ['Stockpile', 'status', 'Swallow_Blue.None'],
    ['Covet', 'melee', 'Thief_Hit'],
    ['Skull Bash', 'melee', 'Head_Smash'],
    ['Strength', 'melee', 'Superpower'],
    ['Thrash', 'melee', 'Rage'],
    ['Fake Out', 'melee', 'Feint_Hit'],
    ['Sleep Talk', 'status', 'Sleep_Z'],
    ['Yawn', 'status', 'Sleep_Z'],
    ['Vise Grip', 'melee', 'Vice_Grip'],
    ['Transform', 'status', 'Copycat'],
    ['Teeter Dance', 'status', 'Confuse_Ray'],
    ['Endure', 'status', 'Protect_Yellow'],
    ['Reflect', 'status', 'Screen_RSE_Blue'],
    ['Light Screen', 'status', 'Screen_RSE_Yellow'],
    ['Barrier', 'status', 'Harden_RSE'],
    ['Amnesia', 'status', 'Stat_Green_Ring'],
    ['Calm Mind', 'status', 'Stat_Purple_Ring'],
    ['Meditate', 'status', 'Stat_Red_Ring'],
    ['Cosmic Power', 'status', 'Stat_Blue_Ring'],
    ['Teleport', 'status', 'Circle_White_In'],
    ['Trick', 'status', 'Switcheroo'],
    ['Role Play', 'status', 'Copycat'],
    ['Magic Coat', 'status', 'Safeguard_Ring'],
    ['Mirror Coat', 'projectile', 'Metal_Burst.None'],
    ['Counter', 'projectile', 'Metal_Burst.None'],
    ['Hypnosis', 'status', 'Sleep_Z'],
    ['Dream Eater', 'projectile', 'Absorb'],
    ['Future Sight', 'status', 'Miracle_Eye_Eye'],
    ['Luster Purge', 'special', 'Light_Ball_White'],
    ['Trick Room', 'status', 'Gravity'],
    ['Wake-Up Slap', 'melee', 'Wake_Up_Slap'],
    ['Karate Chop', 'melee', 'Cross_Chop'],
    ['Brick Break', 'melee', 'Rock_Smash'],
    ['Dynamic Punch', 'melee', 'Dizzy_Punch_Hit'],
    ['Focus Punch', 'melee', 'Bullet_Punch'],
    ['Double Kick', 'melee', 'Close_Combat'],
    ['Triple Kick', 'melee', 'Close_Combat'],
    ['Rolling Kick', 'melee', 'Close_Combat'],
    ['Low Kick', 'melee', 'Close_Combat'],
    ['Jump Kick', 'melee', 'Sky_Uppercut'],
    ['High Jump Kick', 'melee', 'Sky_Uppercut'],
    ['Submission', 'melee', 'Superpower'],
    ['Seismic Toss', 'melee', 'Superpower'],
    ['Vital Throw', 'projectile', 'Superpower'],
    ['Peck', 'melee', 'Pluck'],
    ['Drill Peck', 'melee', 'Fury_Attack'],
    ['Aerial Ace', 'melee', 'Air_Slash_Slash'],
    ['Fly', 'melee', 'Wing_Attack'],
    ['Aeroblast', 'projectile', 'Razor_Wind'],
    ['Defog', 'status', 'Gust_Wind'],
    ['Feather Dance', 'status', 'Feather'],
    ['Mirror Move', 'status', 'Copycat'],
    ['Poison Fang', 'melee', 'Fangs_Purple'],
    ['Poison Sting', 'melee', 'Pin_Missile'],
    ['Poison Tail', 'melee', 'Cross_Poison'],
    ['Poison Gas', 'status', 'Smoke_Purple'],
    ['Smog', 'projectile', 'Smoke_Purple'],
    ['Poison Powder', 'status', 'Spores_RSE_Purple'],
    ['Toxic Spikes', 'status', 'Spikes_Purple_RSE'],
    ['Acid Armor', 'status', 'Acid_Purple'],
    ['Bone Club', 'melee', 'Bonemarang_Hit'],
    ['Bone Rush', 'melee', 'Bonemarang_Hit'],
    ['Bonemerang', 'projectile', 'Bonemarang.Flip'],
    ['Mud-Slap', 'projectile', 'Mud_Shot_Ball_Small'],
    ['Sand Attack', 'status', 'Sand_Tomb_Sand'],
    ['Magnitude', 'special', 'Earthquake_Ranger'],
    ['X-Scissor', 'melee', 'X_Scissor'],
    ['U-turn', 'melee', 'U_Turn_Hit'],
    ['Twineedle', 'projectile', 'Twin_Needle'],
    ['Spider Web', 'status', 'String_Shot_Web'],
    ['Leech Life', 'melee', 'Absorb'],
    ['Tail Glow', 'status', 'Light_Ball_Yellow'],
    ['Roar of Time', 'special', 'Roar_Of_Time'],
    ['Dragon Claw', 'melee', 'Wide_Slash.Dir8'],
    ['Outrage', 'melee', 'Rage'],
    ['Twister', 'projectile', 'Gust_Purple'],
    ['Crabhammer', 'melee', 'Crab_Hammer_PMDO'],
    ['Aqua Jet', 'melee', 'Aqua_Tail_Splash'],
    ['Waterfall', 'melee', 'Water_Column_Ranger'],
    ['Whirlpool', 'projectile', 'Aqua_Tail_Wave'],
    ['Muddy Water', 'special', 'Mud_Bomb_Hit'],
    ['Giga Drain', 'projectile', 'Absorb'],
    ['Mega Drain', 'projectile', 'Absorb'],
    ['Sleep Powder', 'status', 'Spore'],
    ['Stun Spore', 'status', 'Spores_RSE_Yellow'],
    ['Aromatherapy', 'status', 'Heal_Bell'],
    ['Shadow Punch', 'melee', 'Shadow_Sneak_Hit'],
    ['Astonish', 'melee', 'Scary_Face'],
    ['Ominous Wind', 'special', 'Gust_Purple'],
    ['Nightmare', 'status', 'Curse.None'],
    ['Snatch', 'status', 'Switcheroo'],
    ['Pursuit', 'projectile', 'Payback_Hit'],
    ['Memento', 'status', 'Grudge'],
    ['Fake Tears', 'status', 'Stat_Green_Ring'],
    ['Fire Punch', 'melee', 'Fire_Fang_Hit'],
    ['Blaze Kick', 'melee', 'Flame_Wheel'],
    ['Overheat', 'special', 'Blast_Burn'],
    ['Ice Punch', 'melee', 'Ice_Fang_Hit'],
    ['Powder Snow', 'special', 'Icy_Wind'],
    ['Haze', 'status', 'Smoke_White'],
    ['Iron Tail', 'melee', 'Iron_Head'],
    ['Rock Throw', 'melee', 'Stone_Edge_Rock'],
    ['Rollout', 'melee', 'Rock_Smash'],
    ['Baton Pass', 'status', 'Guard_Swap'],
    ['Bide', 'melee', 'Metal_Burst_Charge'],
    ['Conversion', 'status', 'Tri_Attack.None'],
    ['Conversion 2', 'status', 'Tri_Attack.None'],
    ['Frustration', 'melee', 'Taunt_Veins'],
    ['Return', 'melee', 'Giga_Impact_Front'],
    ['Nature Power', 'status', 'Natural_Gift'],
    ['Rapid Spin', 'melee', 'Gyro_Ball_Hit'],
    ['Recycle', 'status', 'Materialize'],
    ['Slam', 'melee', 'Punishment_Whip'],
    ['Spit Up', 'projectile', 'Swallow_Red'],
    ['Splash', 'status', 'Water_Sport'],
    ['Stomp', 'melee', 'Rock_Climb_Hit'],
    ['Confusion', 'projectile', 'Psycho_Shift_Hit'],
    ['Extrasensory', 'projectile', 'Miracle_Eye_Glow'],
    ['Psywave', 'projectile', 'Wave_Circle_Purple'],
    ['Dragon Breath', 'projectile', 'Dragon_Pulse_Charge'],
    ['Dragon Rage', 'projectile', 'Draco_Meteor_Explosion'],
    ['Bounce', 'melee', 'Hammer_Arm_Smoke'],
    ['Doom Desire', 'status', 'Light_Ball_White'],
    ['Mud Sport', 'status', 'Mud_Bomb_Hit'],
    ['Night Shade', 'special', 'Spite'],
    ['Silver Wind', 'special', 'Gust.None'],
];

/** The gold-rimmed light sheet. It reads as light, so never under these types (R13). */
const GOLD_BEAM = 'Beam';
const NOT_LIGHT_TYPES = new Set([
    'Water',
    'Ice',
    'Dark',
    'Dragon',
    'Ghost',
    'Poison',
    'Ground',
    'Rock',
]);
/** An aurora IS light: Aurora Beam's rainbow rings carry its look, the shaft under them is fine. */
const LIGHT_BY_NAME = new Set(['Aurora Beam']);

describe('R13: every overridden move plays the effect its row names', () => {
    it('the table covers every override row, once, by its display name', () => {
        const names = EFFECTS.map(([name]) => name);
        expect(new Set(names).size).toBe(names.length);
        // A misspelled name resolves to the Tackle fallback, whose id is not
        // an override row, so it shows up here rather than passing quietly.
        const covered = names.map(name => getPMDMove(name).id).sort();
        expect(covered.filter(id => !(id in PMD_MOVE_OVERRIDES)), 'not an override row').toEqual([]);
        // A row that only sets numbers, a secondary's chance
        // (`pmdEffectChance`) or a power (`pmdPower`, Fury Cutter's), or only
        // its line (`pmdDescription`), names no look, so it needs no line
        // here (a description-only row may still have one, for its look).
        const noLook = new Set(['pmdEffectChance', 'pmdPower', 'pmdDescription']);
        const looks = Object.entries(PMD_MOVE_OVERRIDES)
            .filter(([, row]) => Object.keys(row).some(key => !noLook.has(key)))
            .map(([id]) => id);
        expect(looks.filter(id => !covered.includes(id)), 'a row with a look and no line here').toEqual([]);
    });

    it.each(EFFECTS.map(row => [row[0], row] as const))('%s', (_name, row) => {
        const [name, animation, particle, beam = {}] = row;
        const move = getPMDMove(name);
        expect({
            animation: move.animationType,
            particle: move.particleKey,
            beam: move.beamKey,
            beamFallback: move.beamFallbackKey,
            shape: move.beamShape,
        }).toEqual({
            animation,
            particle,
            beam: beam.beam,
            beamFallback: beam.beamFallback,
            shape: beam.shape,
        });
    });

    it('Water Pulse throws a blue ring of water, with no beam under it', () => {
        const pulse = getPMDMove('Water Pulse');
        expect(pulse.type).toBe('Water');
        expect(pulse.particleKey).toBe('Wave_Circle_Blue.Dir5');
        expect(pulse.animationType).toBe('projectile');
        expect(pulse.beamKey).toBeUndefined();
        expect(pulse.beamFallbackKey).toBeUndefined();
    });

    it('the gold Beam draws only under moves whose type can be light', () => {
        // Read off the resolved moves, not the table above, so a row and its
        // pin changed together still have to get past this.
        const wrong = EFFECTS.map(([name]) => getPMDMove(name))
            .filter(move => move.beamKey === GOLD_BEAM && !LIGHT_BY_NAME.has(move.name))
            .filter(move => NOT_LIGHT_TYPES.has(move.type))
            .map(move => move.name);
        expect(wrong).toEqual([]);
    });
});
