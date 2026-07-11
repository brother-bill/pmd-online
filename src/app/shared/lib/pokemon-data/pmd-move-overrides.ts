import type { PMDMoveRange, PMDMoveTarget, PMDAnimationType } from './pmd-types';

/**
 * PMD-specific move override data.
 * These properties don't exist in the mainline data and must be defined manually.
 * Only properties that differ from defaults need to be specified.
 */
export interface PMDMoveOverride {
    range?: PMDMoveRange;
    target?: PMDMoveTarget;
    cutsCorners?: boolean;
    isTypeless?: boolean;
    animationType?: PMDAnimationType;
    particleKey?: string;
    pmdPower?: number; // override basePower for PMD balance
    pmdAccuracy?: number; // override accuracy for PMD
    pmdPp?: number; // override PP for PMD
}

/**
 * Known PMD move overrides.
 * Keys are lowercased move IDs (matching @pkmn/data format).
 *
 * Moves not listed here use defaults:
 * - Physical moves: range='front-1', animationType='melee'
 * - Special moves: range='front-10', animationType='projectile'
 * - Status moves: range='self' or 'room', animationType='status'
 */
export const PMD_MOVE_OVERRIDES: Record<string, PMDMoveOverride> = {
    // --- Melee attacks (front-1) ---
    // particleKey values must match base names in particle/manifest.json
    tackle: { range: 'front-1', animationType: 'melee', particleKey: 'Hit_Neutral' },
    scratch: { range: 'front-1', animationType: 'melee', particleKey: 'Scratch' },
    pound: { range: 'front-1', animationType: 'melee', particleKey: 'Arm_Thrust' },
    bite: { range: 'front-1', animationType: 'melee', particleKey: 'Bite' },
    slash: { range: 'front-1', animationType: 'melee', particleKey: 'Slash' },
    cut: { range: 'front-1', animationType: 'melee', cutsCorners: true, particleKey: 'Cut' },
    bodyslam: { range: 'front-1', animationType: 'melee', particleKey: 'Superpower' },
    takedown: { range: 'front-1', animationType: 'melee', particleKey: 'Hit_Super_Effective' },
    headbutt: { range: 'front-1', animationType: 'melee', particleKey: 'Zen_Headbutt' },
    crunch: { range: 'front-1', animationType: 'melee', particleKey: 'Crunch' },
    ironhead: { range: 'front-1', animationType: 'melee', particleKey: 'Iron_Head' },
    irontail: { range: 'front-1', animationType: 'melee' },
    closecombat: { range: 'front-1', animationType: 'melee', particleKey: 'Arm_Thrust' },
    crosschop: { range: 'front-1', animationType: 'melee' },
    brickbreak: { range: 'front-1', animationType: 'melee' },
    drainpunch: { range: 'front-1', animationType: 'melee', particleKey: 'Bullet_Punch' },
    machpunch: { range: 'front-1', animationType: 'melee', particleKey: 'Bullet_Punch' },
    megapunch: { range: 'front-1', animationType: 'melee', particleKey: 'Bullet_Punch' },
    megakick: { range: 'front-1', animationType: 'melee' },
    highhorsepower: { range: 'front-1', animationType: 'melee' },
    earthquake: {
        range: 'room',
        target: 'all',
        animationType: 'special',
        particleKey: 'Earthquake_Ranger',
    },
    magnitude: { range: 'room', target: 'all', animationType: 'special' },

    // --- Extended melee (front-2) ---
    extremespeed: {
        range: 'front-2',
        animationType: 'melee',
        cutsCorners: true,
        particleKey: 'Swift_Star',
    },
    quickattack: {
        range: 'front-2',
        animationType: 'melee',
        cutsCorners: true,
        particleKey: 'Swift_Star',
    },
    suckerpunch: {
        range: 'front-2',
        animationType: 'melee',
        cutsCorners: true,
        particleKey: 'Sucker_Punch_Hit',
    },
    feint: { range: 'front-2', animationType: 'melee' },
    vacuumwave: { range: 'front-2', animationType: 'melee', particleKey: 'Vacuum_Wave' },

    // --- Wide arc attacks (front-1-wide: front + two diagonal flanks) ---
    razorleaf: { range: 'front-1-wide', animationType: 'melee', particleKey: 'Razor_Leaf' },
    magicalleaf: { range: 'front-1-wide', animationType: 'melee', particleKey: 'Razor_Leaf' },
    aircutter: { range: 'front-1-wide', animationType: 'melee', particleKey: 'Air_Slash_Particle' },
    razorwind: { range: 'front-1-wide', animationType: 'melee' },
    rockblast: { range: 'front-1-wide', animationType: 'melee', particleKey: 'Stone_Edge_Rock' },

    // --- Front area attacks (front-area: 2-row cone) ---
    mudbomb: { range: 'front-area', target: 'enemy', animationType: 'special' },
    mudslap: { range: 'front-area', target: 'enemy', animationType: 'special' },
    lavaPlume: {
        range: 'front-area',
        target: 'all',
        animationType: 'special',
        particleKey: 'Blast_Burn',
    },

    // --- Projectile attacks (front-10 or similar) ---
    // Bubble's dex target is allAdjacentFoes, which infers to an around-1
    // 'special' burst at the caster; in PMD it's a ranged projectile.
    bubble: { range: 'front-10', animationType: 'projectile', particleKey: 'Bubbles_Blue' },
    watergun: { range: 'front-10', animationType: 'projectile', particleKey: 'Bubbles_Blue' },
    hydropump: { range: 'front-10', animationType: 'projectile', particleKey: 'Water_Spout_Up' },
    flamethrower: { range: 'front-10', animationType: 'projectile', particleKey: 'Flamethrower' },
    fireblast: { range: 'front-10', animationType: 'projectile', particleKey: 'Fire_Blast' },
    thunderbolt: { range: 'front-10', animationType: 'projectile', particleKey: 'Spark' },
    thunder: { range: 'front-10', animationType: 'projectile', particleKey: 'Spark' },
    icebeam: { range: 'front-10', animationType: 'projectile', particleKey: 'Aurora_Beam_Custom' },
    blizzard: { range: 'room', target: 'all', animationType: 'special', particleKey: 'Ice_Pieces' },
    hyperbeam: { range: 'front-10', animationType: 'projectile', particleKey: 'Charge_Beam_Shot' },
    solarbeam: {
        range: 'front-10',
        animationType: 'projectile',
        particleKey: 'Solar_Beam_Particle',
    },
    shadowball: { range: 'front-10', animationType: 'projectile', particleKey: 'Shadow_Ball' },
    energyball: { range: 'front-10', animationType: 'projectile', particleKey: 'Energy_Ball' },
    aurasphere: { range: 'front-10', animationType: 'projectile', particleKey: 'Aura_Sphere_Shot' },
    focusblast: { range: 'front-10', animationType: 'projectile', particleKey: 'Focus_Blast_Ball' },
    psychic: { range: 'front-10', animationType: 'projectile', particleKey: 'Wave_Circle_Pink' },
    darkpulse: { range: 'front-10', animationType: 'projectile', particleKey: 'Dark_Pulse_Ranger' },
    flashcannon: { range: 'front-10', animationType: 'projectile' },
    dracometeor: { range: 'front-10', animationType: 'projectile' },
    dragonpulse: { range: 'front-10', animationType: 'projectile' },
    mudshot: { range: 'front-10', animationType: 'projectile' },
    seedbomb: { range: 'front-10', animationType: 'projectile', particleKey: 'Bullet_Seed_Seed' },
    sludgebomb: {
        range: 'front-10',
        animationType: 'projectile',
        particleKey: 'Poison_Ball_Ranger',
    },
    powergem: { range: 'front-10', animationType: 'projectile' },
    airslash: { range: 'front-10', animationType: 'projectile', particleKey: 'Air_Slash_Particle' },

    // --- Area attacks (around/room) ---
    explosion: {
        range: 'around-2',
        target: 'all',
        animationType: 'special',
        particleKey: 'Explosion',
    },
    selfdestruct: {
        range: 'around-1',
        target: 'all',
        animationType: 'special',
        particleKey: 'Explosion',
    },
    surf: {
        range: 'room',
        target: 'all',
        animationType: 'special',
        particleKey: 'Water_Column_Ranger',
    },
    heatwave: {
        range: 'room',
        target: 'enemy',
        animationType: 'special',
        particleKey: 'Blast_Burn',
    },
    discharge: {
        range: 'around-1',
        target: 'all',
        animationType: 'special',
        particleKey: 'Discharge',
    },
    bulldoze: { range: 'around-1', target: 'all', animationType: 'special' },
    rockslide: {
        range: 'room',
        target: 'enemy',
        animationType: 'special',
        particleKey: 'Stone_Edge_Rock',
    },
    dazzlinggleam: { range: 'around-1', target: 'enemy', animationType: 'special' },

    // --- Self-targeting status ---
    swordsdance: {
        range: 'self',
        target: 'self',
        animationType: 'status',
        particleKey: 'Swords_Dance',
    },
    agility: { range: 'self', target: 'self', animationType: 'status', particleKey: 'Swift_Star' },
    nastyplot: { range: 'self', target: 'self', animationType: 'status' },
    calmmind: { range: 'self', target: 'self', animationType: 'status' },
    bulkup: { range: 'self', target: 'self', animationType: 'status', particleKey: 'Superpower' },
    irondefense: { range: 'self', target: 'self', animationType: 'status', particleKey: 'Protect' },
    protect: { range: 'self', target: 'self', animationType: 'status', particleKey: 'Protect' },
    detect: { range: 'self', target: 'self', animationType: 'status', particleKey: 'Protect_Blue' },
    endure: { range: 'self', target: 'self', animationType: 'status' },
    rest: { range: 'self', target: 'self', animationType: 'status', particleKey: 'Wish' },
    recover: {
        range: 'self',
        target: 'self',
        animationType: 'status',
        particleKey: 'Synthesis_Sparkle',
    },
    synthesis: {
        range: 'self',
        target: 'self',
        animationType: 'status',
        particleKey: 'Synthesis_Sparkle',
    },
    moonlight: { range: 'self', target: 'self', animationType: 'status' },

    // --- Targeted status ---
    thunderwave: {
        range: 'front-10',
        target: 'enemy',
        animationType: 'projectile',
        particleKey: 'Wave_Circle_Yellow',
    },
    willowisp: {
        range: 'front-10',
        target: 'enemy',
        animationType: 'projectile',
        particleKey: 'Will_O_Wisp',
    },
    toxic: {
        range: 'front-10',
        target: 'enemy',
        animationType: 'projectile',
        particleKey: 'Poison_Ball_Ranger',
    },
    confuseray: { range: 'front-10', target: 'enemy', animationType: 'projectile' },
    hypnosis: { range: 'front-10', target: 'enemy', animationType: 'projectile' },
    sing: { range: 'around-2', target: 'enemy', animationType: 'status' },
    sweetscent: { range: 'room', target: 'enemy', animationType: 'status' },
    growl: { range: 'room', target: 'enemy', animationType: 'status', particleKey: 'Growl' },
    screech: { range: 'front-10', target: 'enemy', animationType: 'status' },
    tailwhip: { range: 'front-1', target: 'enemy', animationType: 'status' },

    // --- Support moves (ally-targeting) ---
    helpinghand: { range: 'around-1', target: 'ally', animationType: 'status' },
    healpulse: { range: 'front-10', target: 'ally', animationType: 'projectile' },

    // --- Weather ---
    sunnyday: { range: 'floor', target: 'all', animationType: 'status', particleKey: 'Sun' },
    raindance: { range: 'floor', target: 'all', animationType: 'status', particleKey: 'Rain' },
    sandstorm: {
        range: 'floor',
        target: 'all',
        animationType: 'status',
        particleKey: 'Sand_Tomb_Sand',
    },
    hail: { range: 'floor', target: 'all', animationType: 'status', particleKey: 'Hail' },
    snowscape: { range: 'floor', target: 'all', animationType: 'status', particleKey: 'Hail' },

    // --- Typeless moves ---
    struggle: {
        range: 'front-1',
        animationType: 'melee',
        isTypeless: true,
        particleKey: 'Hit_Neutral',
    },
};
