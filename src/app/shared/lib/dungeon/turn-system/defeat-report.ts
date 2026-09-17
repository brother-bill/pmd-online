/** Captured before a lethal HP change, independent of debug damage traces. */
export interface FatalDamage {
    source: string;
    move?: string;
    damage: number;
    hpBefore: number;
    maxHp: number;
    statuses: string[];
}

export interface DamageSource {
    source: string;
    move?: string;
    damage: number;
}
