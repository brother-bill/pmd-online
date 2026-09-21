// dungeon-object-types.ts

import { TRAP_DEFS, trapObjectKey } from '../config/trap-table';

export enum ObjectFrameType {
    Single = 'single', // Single 24x24 frame
    MultiFrame = 'multi', // Multiple frames in sequence
    Directional = 'dir', // Multiple directional variations
}

export interface ObjectConfig {
    name: string; // Internal name
    frameType: ObjectFrameType;
    frameCount?: number; // For multi-frame objects
    frameWidth?: number; // Default 24
    frameHeight?: number; // Default 24
    frameTime?: number; // ms per frame for animations
    directions?: number; // For directional sprites
    baseTexture: string; // The base texture name to load
    offsetX?: number; // Pixel offset from center
    offsetY?: number; // Pixel offset from center
}

// Example configurations for our known object types
export const OBJECT_CONFIGS: Record<string, ObjectConfig> = {
    stairs_down: {
        name: 'Stairs Down',
        frameType: ObjectFrameType.Single,
        baseTexture: 'Stairs_Down.None',
    },
    /**
     * The sealed staircase (doc 30 §1.3.3) — the one staircase with its own
     * art rather than a tint, because a padlock is what says "Key".
     * `placeStairSprites` only asks for this once the texture has resolved.
     */
    stairs_sealed: {
        name: 'Sealed Stairs',
        frameType: ObjectFrameType.Single,
        baseTexture: 'Locked_Stairs.None',
    },
    portal_small: {
        name: 'Mystery Portal',
        frameType: ObjectFrameType.MultiFrame,
        frameCount: 6,
        frameTime: 150, // Adjust this for speed
        frameWidth: 64,
        frameHeight: 64,
        baseTexture: 'Portal_Small.None',
    },
    assembly_snow: {
        name: 'Snow Assembly',
        frameType: ObjectFrameType.Directional,
        directions: 4,
        frameWidth: 32,
        frameHeight: 32,
        baseTexture: 'Assembly_Snow.Flip',
    },
    // Every trap/tile config is generated from the trap table below — a row
    // added there is drawable without touching this file.
    ...trapObjectConfigs(),
};

/**
 * `trap_<type>` configs for every row of the trap table (doc 30 §1.2). The
 * five hand-written entries this replaced were the reason a sixth trap could
 * not be laid: `createObjectFromConfig` warned and drew nothing.
 */
function trapObjectConfigs(): Record<string, ObjectConfig> {
    const configs: Record<string, ObjectConfig> = {};
    for (const def of TRAP_DEFS) {
        configs[trapObjectKey(def.type)] = def.sheet
            ? {
                  name: `${def.label} Trap`,
                  frameType: ObjectFrameType.MultiFrame,
                  frameCount: def.sheet.frameCount,
                  frameWidth: def.sheet.frameWidth,
                  frameHeight: def.sheet.frameHeight,
                  frameTime: def.sheet.frameTime,
                  baseTexture: def.texture,
              }
            : {
                  name: def.kind === 'tile' ? def.label : `${def.label} Trap`,
                  frameType: ObjectFrameType.Single,
                  baseTexture: def.texture,
              };
    }
    return configs;
}

// Helper to get frame dimensions
export function getObjectDimensions(config: ObjectConfig): {
    width: number;
    height: number;
} {
    return {
        width: config.frameWidth || 24,
        height: config.frameHeight || 24,
    };
}
