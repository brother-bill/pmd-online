import type { PMDMoveRange, PMDMoveTarget, PMDAnimationType } from './pmd-types';

/**
 * PMD-specific move override data — THIS GAME'S tuning knob, applied on top
 * of the canonical wiki ranges (pmd-canon-ranges.ts) and the classifier
 * (pmd-move-adapter.ts classifyMove). Resolution: override → canon → classifier.
 *
 * Keep entries minimal: particleKey and balance numbers mostly. Only set
 * range/target/cutsCorners here when we DELIBERATELY deviate from mainline
 * PMD canon — every such deviation gets a comment saying why.
 */
export interface PMDMoveOverride {
    range?: PMDMoveRange;
    target?: PMDMoveTarget;
    cutsCorners?: boolean;
    isTypeless?: boolean;
    animationType?: PMDAnimationType;
    particleKey?: string;
    pmdPower?: number; // override basePower for PMD balance
    pmdAccuracy?: number; // override accuracy for PMD (0 = sure hit)
    pmdPp?: number; // override PP for PMD
    pmdDescription?: string; // PMD-authentic move description (preferred over @pkmn shortDesc)
}

/**
 * The subset of override fields populated by the generated EoS import
 * (pmd-move-data.generated.ts). It's the base layer beneath the hand-authored
 * PMD_MOVE_OVERRIDES — a hand override for the same move always wins.
 */
export type PMDMoveData = Pick<PMDMoveOverride, 'pmdPp' | 'pmdAccuracy' | 'pmdDescription'>;

/**
 * Known PMD move overrides. Keys are lowercased move IDs (@pkmn/data format).
 */
export const PMD_MOVE_OVERRIDES: Record<string, PMDMoveOverride> = {
    // ─── Particles for common melee (ranges come from canon/classifier) ───
    tackle: { particleKey: 'Hit_Neutral' },
    scratch: { particleKey: 'Scratch' },
    pound: { particleKey: 'Arm_Thrust' },
    bite: { particleKey: 'Bite' },
    slash: { particleKey: 'Slash' },
    cut: { particleKey: 'Cut' }, // canon: around-1 burst (classic Cut hits all sides)
    bodyslam: { particleKey: 'Superpower' },
    takedown: { particleKey: 'Hit_Super_Effective' },
    headbutt: { particleKey: 'Zen_Headbutt' },
    crunch: { particleKey: 'Crunch' },
    ironhead: { particleKey: 'Iron_Head' },
    closecombat: { particleKey: 'Arm_Thrust' },
    drainpunch: { particleKey: 'Bullet_Punch' },
    machpunch: { particleKey: 'Bullet_Punch' },
    megapunch: { particleKey: 'Bullet_Punch' },

    // ─── Particles for dashes (canon: front-2, no corner cutting) ───
    extremespeed: { particleKey: 'Swift_Star' },
    quickattack: { particleKey: 'Swift_Star' },
    suckerpunch: { particleKey: 'Sucker_Punch_Hit' },
    vacuumwave: { particleKey: 'Vacuum_Wave' },

    // ─── Particles for spits/shots/lines (ranges from canon) ───
    razorleaf: { particleKey: 'Razor_Leaf' },
    magicalleaf: { particleKey: 'Razor_Leaf' },
    aircutter: { particleKey: 'Air_Slash_Particle' },
    rockblast: { particleKey: 'Stone_Edge_Rock' },
    bubble: { particleKey: 'Bubbles_Blue' },
    watergun: { particleKey: 'Bubbles_Blue' },
    // No Bubble_Beam sheet on the CDN — reuse the bubble family
    bubblebeam: { particleKey: 'Bubbles_Blue' },
    hydropump: { particleKey: 'Water_Spout_Up' },
    flamethrower: { particleKey: 'Flamethrower' },
    fireblast: { particleKey: 'Fire_Blast' },
    thunderbolt: { particleKey: 'Spark' }, // canon: around-1 burst, not a line!
    thunder: { particleKey: 'Spark' },
    icebeam: { particleKey: 'Aurora_Beam_Custom' },
    blizzard: { particleKey: 'Ice_Pieces' },
    hyperbeam: { particleKey: 'Charge_Beam_Shot' },
    shadowball: { particleKey: 'Shadow_Ball' },
    energyball: { particleKey: 'Energy_Ball' },
    aurasphere: { particleKey: 'Aura_Sphere_Shot' },
    focusblast: { particleKey: 'Focus_Blast_Ball' },
    psychic: { particleKey: 'Wave_Circle_Pink' },
    darkpulse: { particleKey: 'Dark_Pulse_Ranger' }, // canon: around-1 burst
    seedbomb: { particleKey: 'Bullet_Seed_Seed' },
    sludgebomb: { particleKey: 'Poison_Ball_Ranger' },
    airslash: { particleKey: 'Air_Slash_Particle' },

    // ─── Particles for AoE (ranges from canon) ───
    explosion: { particleKey: 'Explosion' },
    selfdestruct: { particleKey: 'Explosion' },
    surf: { particleKey: 'Water_Column_Ranger' },
    heatwave: { particleKey: 'Blast_Burn' },
    discharge: { particleKey: 'Discharge' }, // canon: room-wide, not around-1
    lavaplume: { particleKey: 'Blast_Burn' },
    earthquake: { particleKey: 'Earthquake_Ranger' },
    growl: { particleKey: 'Growl' },

    // ─── Deliberate deviations from canon ───
    // No charge-turn mechanic exists: Solar Beam plays as the line it fires,
    // instead of canon's charge-then-front-hit.
    solarbeam: {
        range: 'front-10',
        cutsCorners: true,
        animationType: 'projectile',
        particleKey: 'Solar_Beam_Particle',
    },
    // Rock Slide isn't in the wiki tables; room-wide matches how our boss
    // fights already use it.
    rockslide: {
        range: 'room',
        target: 'enemy',
        animationType: 'special',
        particleKey: 'Stone_Edge_Rock',
    },
    // Ranged status: PMD canon has no entry for these mainline staples, and
    // the classifier would make them front-tile. Our game treats them as
    // aimed projectiles — more interesting on both sides of the HUD.
    thunderwave: {
        range: 'front-10',
        target: 'enemy',
        cutsCorners: true,
        animationType: 'projectile',
        particleKey: 'Wave_Circle_Yellow',
    },
    willowisp: {
        // Canon is front-tile; kept ranged for parity with thunderwave/toxic
        range: 'front-10',
        target: 'enemy',
        cutsCorners: true,
        animationType: 'projectile',
        particleKey: 'Will_O_Wisp',
    },
    toxic: {
        range: 'front-10',
        target: 'enemy',
        cutsCorners: true,
        animationType: 'projectile',
        particleKey: 'Poison_Ball_Ranger',
    },
    confuseray: {
        range: 'front-10',
        target: 'enemy',
        cutsCorners: true,
        animationType: 'projectile',
    },

    // ─── Self-status particles (canon: self) ───
    swordsdance: { particleKey: 'Swords_Dance' },
    agility: { particleKey: 'Swift_Star' }, // canon: room-wide party buff
    bulkup: { particleKey: 'Superpower' },
    irondefense: { particleKey: 'Protect' },
    protect: { particleKey: 'Protect' },
    detect: { particleKey: 'Protect_Blue' },
    rest: { particleKey: 'Wish' },
    recover: { particleKey: 'Synthesis_Sparkle' },
    synthesis: { particleKey: 'Synthesis_Sparkle' },

    // ─── Weather particles (canon: floor) ───
    sunnyday: { particleKey: 'Sun' },
    raindance: { particleKey: 'Rain' },
    sandstorm: { particleKey: 'Sand_Tomb_Sand' },
    hail: { particleKey: 'Hail' },
    snowscape: { particleKey: 'Hail' },

    // ─── Typeless moves ───
    struggle: {
        isTypeless: true,
        particleKey: 'Hit_Neutral',
    },
};
