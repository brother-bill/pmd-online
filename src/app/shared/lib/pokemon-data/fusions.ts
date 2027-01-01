/**
 * Fusions (doc 113): two Pokémon that stand as one form. Kyurem with Zekrom is
 * Black Kyurem, with Reshiram White Kyurem; Necrozma with Solgaleo is Dusk
 * Mane, with Lunala Dawn Wings.
 *
 * **Nothing moves.** The partner stays in the box as it is, and the base
 * Pokémon's roster entry gets one note (`fusedWith`, roster schema v18) that
 * names it. Fusing and separating each write one entry, and a lost note leaves
 * two complete Pokémon. `FusionService` writes it, in town, for the three items
 * of doc 113 §3.
 *
 * `entryFormeSpecies` (battle-formes.ts) is the one answer to "which form is
 * this Pokémon in" and reads the note through `fusedFormeSpecies`. A reader
 * hands it the whole entry, never a copy of some fields, or the note is lost
 * on the way and that page alone shows the plain Pokémon.
 *
 * Stats, types and the ability are the dex's, read off the form's own species.
 *
 * Pure data and lookups: no dex read, no RNG, nothing on module load.
 */

/** The note on the base Pokémon's entry (`PmdRosterEntry.fusedWith`): its partner. */
export interface FusionNote {
    /** The partner's roster id. */
    readonly id: string;
    /** The partner's species. */
    readonly species: string;
}

export interface FusionRow {
    /** Whose form it is: the species the roster, the server and the register go on naming. */
    readonly base: string;
    /** The Pokémon it takes in. */
    readonly partner: string;
    /** Dex species name of the form. */
    readonly forme: string;
    /** What the player calls it. */
    readonly displayName: string;
    /** The registry id of the item that fuses them in town, and separates them. */
    readonly itemId: string;
    /** The species whose boss drops that item (doc 113 §3, `forme-item-drop.ts`). */
    readonly boss: string;
    /**
     * The moves that read as another while the two are one, in the same slot
     * (doc 113 §2): the save's name to the form's.
     */
    readonly moves: Readonly<Record<string, string>>;
}

export const FUSIONS: readonly FusionRow[] = [
    {
        base: 'Kyurem', partner: 'Zekrom', forme: 'Kyurem-Black', displayName: 'Black Kyurem', itemId: 'dna_splicers', boss: 'Kyurem',
        moves: { 'Scary Face': 'Fusion Bolt', 'Glaciate': 'Freeze Shock' },
    },
    {
        base: 'Kyurem', partner: 'Reshiram', forme: 'Kyurem-White', displayName: 'White Kyurem', itemId: 'dna_splicers', boss: 'Kyurem',
        moves: { 'Scary Face': 'Fusion Flare', 'Glaciate': 'Ice Burn' },
    },
    {
        base: 'Necrozma', partner: 'Solgaleo', forme: 'Necrozma-Dusk-Mane', displayName: 'Dusk Mane Necrozma', itemId: 'n_solarizer', boss: 'Solgaleo',
        moves: { 'Photon Geyser': 'Sunsteel Strike' },
    },
    {
        base: 'Necrozma', partner: 'Lunala', forme: 'Necrozma-Dawn-Wings', displayName: 'Dawn Wings Necrozma', itemId: 'n_lunarizer', boss: 'Lunala',
        moves: { 'Photon Geyser': 'Moongeist Beam' },
    },
];

/** A species or move name reduced the dex's way: 'Dusk Mane' → 'duskmane'. */
const toId = (name: unknown): string => (typeof name === 'string' ? name.toLowerCase().replace(/[^a-z0-9]/g, '') : '');
/** Loose species (or move) match, the dex's way: 'kyurem' is 'Kyurem', and 'Kyurem-Black' is not. */
export const sameSpecies = (a: unknown, b: unknown): boolean => toId(a) !== '' && toId(a) === toId(b);
const same = sameSpecies;

/** What a fusion is read from: a roster entry fits. */
export interface FusedEntry {
    readonly species: string;
    readonly fusedWith?: FusionNote | null;
}

/** The fusion `entry`'s note names, or undefined: no note, or a pair this build does not know. */
export function fusionOf(entry: FusedEntry): FusionRow | undefined {
    const partner = entry.fusedWith?.species;
    return partner ? FUSIONS.find(row => same(row.base, entry.species) && same(row.partner, partner)) : undefined;
}

/**
 * The form `entry` is in with the partner its note names, or undefined. A
 * Pokémon stored as its form ('Kyurem-Black', from another game) is always in
 * it, and can fuse with nobody.
 */
export function fusedFormeSpecies(entry: FusedEntry): string | undefined {
    return fusionOf(entry)?.forme;
}

/** The fusions `itemId` makes: both of Kyurem's for the DNA Splicers, none for any other item. */
export function fusionsByItem(itemId: string): readonly FusionRow[] {
    return FUSIONS.filter(row => row.itemId === itemId);
}

/** The fusion `base` and `partner` make, by their species, or undefined. */
export function fusionBetween(base: string, partner: string): FusionRow | undefined {
    return FUSIONS.find(row => same(row.base, base) && same(row.partner, partner));
}

/** The suffix a fused Pokémon shows in town ('Black', 'Dusk-Mane'), or '' for none: presence `tf`. */
export function fusionTownForme(entry: FusedEntry): string {
    const row = fusionOf(entry);
    return row ? suffixOf(row) : '';
}

/** A form's dex suffix: 'Necrozma-Dusk-Mane' → 'Dusk-Mane'. */
export function suffixOf({ base, forme }: Pick<FusionRow, 'base' | 'forme'>): string {
    return forme.slice(base.length + 1);
}

/** `entry` with no note, and no key for it: the plain Pokémon, as a copy. */
export function withoutFusion<Entry extends FusedEntry>(entry: Entry): Entry {
    const { fusedWith: _partner, ...plain } = entry;
    return plain as Entry;
}

// ─── the moves ───

/** The move `move` reads as on a body in `formeSpecies`: 'Scary Face' on Black Kyurem is 'Fusion Bolt'. */
export function moveInForme(move: string, formeSpecies: string | null | undefined): string {
    const row = formeSpecies ? FUSIONS.find(fusion => same(fusion.forme, formeSpecies)) : undefined;
    return Object.entries(row?.moves ?? {}).find(([plain]) => same(plain, move))?.[1] ?? move;
}

/**
 * A moveset as a body in `formeSpecies` has it, slot for slot. A move it knows
 * under the form's name already keeps its plain one.
 */
export function movesInForme(moves: readonly string[], formeSpecies: string | null | undefined): string[] {
    return moves.map(move => {
        const read = moveInForme(move, formeSpecies);
        return moves.some(known => same(known, read)) ? move : read;
    });
}

/** `entry` as it walks into a dungeon: its moves read as its form's (`movesInForme`). */
export function inFusionMoves<Entry extends FusedEntry & { readonly moves: string[] }>(entry: Entry): Entry {
    const forme = fusedFormeSpecies(entry);
    return forme ? { ...entry, moves: movesInForme(entry.moves, forme) } : entry;
}

/**
 * A body's moveset as the save names it: every form's move back under its
 * plain name, slot for slot. Read off the species alone, so it holds for a
 * body whose note went while it was out. `kept` are the moves saved for it
 * now: one it was saved with under the form's name is its own, and stays.
 */
export function plainMoves(species: string, moves: readonly string[], kept: readonly string[] = []): string[] {
    const swaps = FUSIONS.filter(row => same(row.base, species)).flatMap(row => Object.entries(row.moves));
    if (swaps.length === 0) return [...moves];
    return moves.map(move => {
        if (kept.some(known => same(known, move))) return move;
        const plain = swaps.find(([, read]) => same(read, move))?.[0];
        return plain === undefined || moves.some(other => same(other, plain)) ? move : plain;
    });
}

// ─── the check ───

/** What the check reads of a roster entry. */
export type FusionMember = FusedEntry & { readonly id: string; readonly partySlot: number };

/**
 * The ids whose note is no longer true (doc 113 §4): the partner is not on the
 * roster or is another species, the partner is in the party (an older tab put
 * it there), or another Pokémon's note names the same partner, and the first
 * of them by id keeps it. A pair this build does not know is held to the same
 * rules and otherwise left alone: a newer build wrote it.
 *
 * Only ever asked of a WHOLE roster. Between two pages of a sync a partner
 * still on its way would read as gone.
 */
export function endedFusions(roster: readonly FusionMember[]): string[] {
    const byId = new Map(roster.map(member => [member.id, member]));
    const held = new Set<string>();
    const ended: string[] = [];
    for (const { id, fusedWith } of [...roster].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
        if (!fusedWith) continue;
        const partner = byId.get(fusedWith.id);
        const holds = partner !== undefined && partner.id !== id && same(partner.species, fusedWith.species)
            && partner.partySlot < 0 && !held.has(partner.id);
        if (holds) held.add(partner.id);
        else ended.push(id);
    }
    return ended;
}

/** `roster` with every note that is no longer true taken off; the same array when all are. */
export function withTrueFusions<Member extends FusionMember>(roster: readonly Member[]): readonly Member[] {
    const ended = new Set(endedFusions(roster));
    return ended.size === 0 ? roster : roster.map(member => (ended.has(member.id) ? withoutFusion(member) : member));
}

// ─── who is in one ───

/** Who is fused with whom now, both ways, by roster id. */
export interface FusionLinks<Member> {
    /** The partner inside, by its own id: the Pokémon it is fused into. */
    readonly insideOf: ReadonlyMap<string, Member>;
    /** The fused Pokémon, by its own id: its partner. */
    readonly partnerOf: ReadonlyMap<string, Member>;
}

/**
 * The fusions of a WHOLE roster that are true now (`endedFusions`): a partner
 * an older tab put in the party is nobody's. What everything asks before it
 * lets a Pokémon leave the team, join the party or change hands (doc 113 §3).
 */
export function fusionLinks<Member extends FusionMember>(roster: readonly Member[]): FusionLinks<Member> {
    const insideOf = new Map<string, Member>();
    const partnerOf = new Map<string, Member>();
    const fused = roster.filter(member => member.fusedWith);
    if (fused.length > 0) {
        const ended = new Set(endedFusions(roster));
        const byId = new Map(roster.map(member => [member.id, member]));
        for (const base of fused) {
            const partner = ended.has(base.id) ? undefined : byId.get(base.fusedWith!.id);
            if (!partner) continue;
            insideOf.set(partner.id, base);
            partnerOf.set(base.id, partner);
        }
    }
    return { insideOf, partnerOf };
}

/** The other one of the pair `id` is in, whichever of the two it is, or undefined. */
export function fusedWithWhom<Member>({ insideOf, partnerOf }: FusionLinks<Member>, id: string): Member | undefined {
    return insideOf.get(id) ?? partnerOf.get(id);
}
