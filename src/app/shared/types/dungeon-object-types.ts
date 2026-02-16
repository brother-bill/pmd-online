// dungeon-object-types.ts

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
    trap_warp: {
        name: 'Warp Trap',
        frameType: ObjectFrameType.Single,
        baseTexture: 'Trap_Warp.None',
    },
    trap_spin: {
        name: 'Spin Trap',
        frameType: ObjectFrameType.Single,
        baseTexture: 'Trap_Spin.None',
    },
    trap_poison: {
        name: 'Poison Trap',
        frameType: ObjectFrameType.Single,
        baseTexture: 'Trap_Poison.None',
    },
    trap_trip: {
        name: 'Trip Trap',
        frameType: ObjectFrameType.Single,
        baseTexture: 'Trap_Trip.None',
    },
    trap_hunger: {
        name: 'Hunger Trap',
        frameType: ObjectFrameType.Single,
        baseTexture: 'Trap_Hunger.None',
    },
};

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
