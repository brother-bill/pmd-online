// Seeded LCG faithful to the decomp structure (int32 math via Math.imul so
// results are identical on every platform). Seed with InitDungeonRng for
// deterministic floors (multiplayer shared seeds, rescues, golden tests).

const LCG_MULTIPLIER = 0x5d588b65;
const ADD_T1 = 0x269ec3;

//2^32
//const MODULUS = 0x100000000;
/*
function dec2bin(dec: number) 
{
	return (dec >>> 0).toString(2);
}*/

//NA: 02353570
export class DungeonRandom {
    use_secondary = false;

    //type 0
    seq_num_primary = 0;
    preseed = 0;
    last_value_primary = 0;

    //type 1
    idx_secondary = 0;
    seeds_t1: number[] = Array(5);

    showDebug = false;

    SetShowDebug(showDebug: boolean) {
        this.showDebug = showDebug;
    }

    SetDungeonRngPreseed(preseed: number) {
        this.preseed = preseed;
    }

    /**
     * NA: 022EA980
     * GenerateDungeonRngSeed - Seed for initializing the dungeon Primary RNG
     *
     * Based on the preseed, performs two Primary LCG iterations
     * Stores the second iteration as a new preseed, returns an RNG seed
     */
    GenerateDungeonRngSeed(): number {
        const firstIter = this.preseed * LCG_MULTIPLIER + 1;
        const secondIter = firstIter * LCG_MULTIPLIER + 1;

        this.preseed = secondIter;

        //console.log("GenerateDungeonRngSeed " + [firstIter, secondIter, (secondIter & 0xff0000) | (firstIter >> 0x10) | 1]);

        return (secondIter & 0xff0000) | (firstIter >> 0x10) | 1;
    }

    InitDungeonRng(seed: number) {
        this.last_value_primary = seed | 1;
        this.seq_num_primary = 0;

        for (let i = 0; i < this.seeds_t1.length; i++) {
            this.seeds_t1[i] = seed;
        }
    }

    /**
     * NA: 022EAA20
     * DungeonRand16Bit
     *
     * returns: pseudorandom integer on the interval [0, 65535]
     */
    Rand16Bit(): number {
        let result;

        if (!this.use_secondary) {
            this.seq_num_primary++;

            const intermediate = (Math.imul(this.last_value_primary, LCG_MULTIPLIER) + 1) | 0;
            this.last_value_primary = intermediate;
            result = intermediate;
        } else {
            const next = (Math.imul(this.seeds_t1[this.idx_secondary], LCG_MULTIPLIER) + ADD_T1) | 0;
            this.seeds_t1[this.idx_secondary] = next;
            result = next;
        }

        return (result >>> 16) & 0xffff;
    }

    /**
     * NA: 022EAA98
     * DungeonRandInt
     *
     * returns: pseudorandom integer on the interval [0, n - 1]
     */
    RandInt(n: number): number {
        if (n <= 0) return 0;
        const value = this.Rand16Bit() & 0xffff;
        return Math.floor((value * n) / 0x10000);
    }

    /**
     * NA: 022EAAC0
     * DungeonRandRange
     *
     * returns: pseudorandom integer on the interval [min(x, y), max(x, y) - 1]
     */
    RandRange(x: number, y: number): number {
        if (x === y) return x;
        const lo = Math.min(x, y);
        const hi = Math.max(x, y);
        return lo + this.RandInt(hi - lo);
    }

    /**
     * NA: 022EAC5C
     * DungeonRngSetSecondary - Sets the Dungeon PRNG to use one of the 5 secondary LCGs for random number generation.
     */
    DungeonRngSetSecondary(secondary_index: number) {
        this.use_secondary = true;
        this.idx_secondary = secondary_index;
    }
}
