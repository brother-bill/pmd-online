import { PACKS_URL } from '../../../../shared/config/pack-assets';
import { NAMELESS_PIECES, NUMBERED_ON, rightWords } from './piece-words';

/**
 * The furnished rooms' decorating, as data: what stands where, on what. A
 * room is rebuilt from this list after every change, so its seats, doors,
 * lamplight and walk always match it. Free of three.js.
 */

/** Where the server of the packs lists the packs' single pieces, and keeps their pictures. */
export const PACK_ROOM_CATALOG_URL = `${PACKS_URL}pack/`;
/** The interactive pack's list, the square rooms', and the packs that are only on show. */
export const PACK_ROOM_CATALOGS = ['catalog.json', 'catalog-squares.json', 'catalog-extras.json'] as const;

/** How a piece is held up: by what is under it, by a wall, or by nothing to be seen (a hanging lamp, a garland). */
export type DecorMount = 'stand' | 'wall' | 'free';

/** Middle of the piece's underside in the set's own meters, and degrees about it from how the pack stood it. */
export interface DecorPose {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly turn: number;
}

export interface DecorPiece extends DecorPose {
    readonly id: string;
    /** The pack's room file it is from, and its name there. */
    readonly file: number;
    readonly name: string;
    /** The piece it stands on, which carries it; null on the floor or a wall. */
    readonly on: string | null;
}

/** The room itself: never picked up. */
export function isShell(name: string): boolean {
    return /(^|_)(Wall|Floor|Tiles|Wall_Bricks|Doorway|Column|Stairs|Raised_Platform|Wi[nm]dow|WIndow|Window_Opening)(_?\d+)*$/.test(name);
}

/**
 * What each piece stands on, with no two holding each other up: whoever
 * follows a piece down to the floor always gets there. A ring is broken at
 * the piece it is first met from.
 */
export function unringed(pieces: readonly Pick<DecorPiece, 'id' | 'on'>[]): Map<string, string | null> {
    const on = new Map(pieces.map(piece => [piece.id, piece.on]));
    for (const { id } of pieces) {
        const seen = new Set([id]);
        for (let at = id, up = on.get(id) ?? null; up !== null; at = up, up = on.get(up) ?? null) {
            if (seen.has(up)) {
                on.set(at, null);
                break;
            }
            seen.add(up);
        }
    }
    return on;
}

/** A piece and everything it carries, itself first. */
export function familyOf(pieces: readonly DecorPiece[], id: string): Set<string> {
    const family = new Set([id]);
    for (let size = 0; size !== family.size;) {
        size = family.size;
        for (const piece of pieces) if (piece.on !== null && family.has(piece.on)) family.add(piece.id);
    }
    return family;
}

export function normalTurn(turn: number): number {
    return ((turn % 360) + 360) % 360;
}

/** Put a piece somewhere else, on something else; what it carries keeps its place on it. */
export function carry(pieces: readonly DecorPiece[], id: string, to: DecorPose, on: string | null): DecorPiece[] {
    const from = pieces.find(piece => piece.id === id);
    if (!from) return [...pieces];
    const family = familyOf(pieces, id);
    // Nothing stands on what it carries itself.
    const host = on !== null && family.has(on) ? null : on;
    const angle = ((to.turn - from.turn) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return pieces.map(piece => {
        if (piece.id === id) return { ...piece, ...to, turn: normalTurn(to.turn), on: host };
        if (!family.has(piece.id)) return piece;
        const [dx, dz] = [piece.x - from.x, piece.z - from.z];
        return {
            ...piece,
            x: to.x + dx * cos + dz * sin,
            y: to.y + piece.y - from.y,
            z: to.z - dx * sin + dz * cos,
            turn: normalTurn(piece.turn + to.turn - from.turn),
        };
    });
}

/** Take a piece out, with everything on it. */
export function putAway(pieces: readonly DecorPiece[], id: string): DecorPiece[] {
    const family = familyOf(pieces, id);
    return pieces.filter(piece => !family.has(piece.id));
}

/** Nearer than this to another a piece is in its very place, meters: two of one model, and any two. */
export const SPOT = { model: 0.08, any: 0.02 } as const;

/** What lies on the floor: anything may stand in the middle of it, and moving it leaves that where it is. */
export function isFlat(name: string): boolean {
    return /carpet|_mat(_|$)|rug/i.test(name);
}

/**
 * The one thing a piece may not do to another, indoors and in the yard: be
 * where it is (owner 2026-12-26: "most things can overlap as long as they
 * don't share the exact same spot"). Two of one model a little apart look like
 * one that flickers, so they keep further off.
 */
export function inPlaceOf(piece: Omit<DecorPiece, 'on'>, others: Iterable<Omit<DecorPiece, 'on'>>): boolean {
    for (const other of others) {
        if (other.id === piece.id) continue;
        const twins = other.file === piece.file && other.name === piece.name;
        if (!twins && isFlat(other.name) !== isFlat(piece.name)) continue;
        if (Math.hypot(other.x - piece.x, other.y - piece.y, other.z - piece.z) < (twins ? SPOT.model : SPOT.any)) return true;
    }
    return false;
}

/** An id no piece has yet. */
export function freshId(pieces: readonly DecorPiece[], name: string): string {
    const taken = new Set(pieces.map(({ id }) => id));
    let n = 1;
    while (taken.has(`${name}+${n}`)) n++;
    return `${name}+${n}`;
}

/** A model whose name is only a number, `R309_3_1`: its room, and its number there. */
const NAMELESS = /^(R\d+)_(\d+)_\d+$/;

/** A piece's name for people: `R10_Coffee_Bag_2` is a "Coffee Bag", and `R262_Boosk_1` a "Book". */
export function pieceLabel(name: string): string {
    const [, room, number] = NAMELESS.exec(name) ?? [];
    const seen = room && (NAMELESS_PIECES[`${room}_${number}`] ?? NAMELESS_PIECES[room]);
    // A digit after a lone letter is part of the name: vitamin B2.
    return seen || rightWords(name.replace(/^R\d+l?_/, '').replace(/([_ ]\d+|(?<=[a-z]{2})\d+)+$/i, '').replace(/_+/g, ' ').trim());
}

/** The same with its number, which no other piece of its room has: `R10_Coffee_Bag_2` is "Coffee Bag 2". */
export function numberedLabel(name: string): string {
    const [, stem, number] = NAMELESS.exec(name) ?? /^(.*)_(\d+)$/.exec(name) ?? [name, name, ''];
    const on = NUMBERED_ON[stem];
    return `${pieceLabel(name)} ${on ? Number(number) + on : number}`.trim();
}

/**
 * What a piece is, whichever of its kind: `R10_Coffee_Bag_2` and `Coffee_Bag`
 * are both `coffee bag`. In the artist's own words, which the departments and
 * the sorts go by: a "fried chiken" is food, and a chicken is a pet.
 */
export function pieceKind(name: string): string {
    return name.replace(/^R\d+l?_/, '').replace(/(_?\d+)+$/, '').replace(/_+/g, ' ').trim().toLowerCase();
}

function isSize(value: unknown): value is readonly [number, number, number] {
    return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

/** A kept arrangement, or null for anything that is not one. */
export function parseDecor(value: unknown): DecorPiece[] | null {
    if (!Array.isArray(value)) return null;
    const out: DecorPiece[] = [];
    for (const entry of value as readonly unknown[]) {
        if (typeof entry !== 'object' || entry === null) return null;
        const { id, file, name, x, y, z, turn, on } = entry as Record<string, unknown>;
        if (typeof id !== 'string' || typeof name !== 'string' || !(on === null || typeof on === 'string')) return null;
        if (![file, x, y, z, turn].every(Number.isFinite)) return null;
        out.push({ id, file, name, x, y, z, turn, on } as DecorPiece);
    }
    if (new Set(out.map(({ id }) => id)).size !== out.length) return null;
    const on = unringed(out);
    return out.map(piece => (on.get(piece.id) === piece.on ? piece : { ...piece, on: on.get(piece.id) ?? null }));
}

/** One piece the pack offers. */
export interface CatalogPiece {
    readonly name: string;
    readonly file: number;
    readonly label: string;
    /** What it is, whichever room it is from: `Chair`. */
    readonly kind: string;
    /** Width, depth and height, meters. */
    readonly size: readonly [number, number, number];
    /** Its picture's name: another's, where its room has several just like it. */
    readonly picture: string;
    /** Its room has one just like it listed before it. */
    readonly repeat: boolean;
    /** It hangs on a wall or from the ceiling, so it cannot stand outside. Absent where the list does not say. */
    readonly hangs?: boolean;
}

/**
 * Which pieces can come into a room that is furnished while its files land,
 * the large ones first: those whose file is here (`pack`), and nothing before
 * what it stands on, unless nothing more is to come (`all`).
 */
export function nextIn(wanted: readonly DecorPiece[], inside: ReadonlySet<string>, pack: { has(file: number, name: string): boolean; bulk(piece: DecorPiece): number }, all: boolean): DecorPiece[] {
    const known = new Set(wanted.map(({ id }) => id));
    return wanted
        .filter(({ id, file, name, on }) => !inside.has(id) && pack.has(file, name) && (all || on === null || inside.has(on) || !known.has(on)))
        .map(piece => ({ piece, bulk: pack.bulk(piece) }))
        .sort((a, b) => b.bulk - a.bulk)
        .map(({ piece }) => piece);
}

/** What a piece is called where many are shown together: `Chair`. Its number is its pack's own, so a page of them would read "Chair 1" throughout. */
export function pieceName({ label }: Pick<CatalogPiece, 'label'>): string {
    return label.replace(/ \d+$/, '');
}

/** One for the whole list: asking `localeCompare` for each pair of thousands held a room up for most of a second. */
const BY_NUMBER = new Intl.Collator('en', { numeric: true });
const BY_LETTER = new Intl.Collator('en');

/** The preview server's `catalog.json`, without the walls and floors. */
export function readCatalog(value: unknown): CatalogPiece[] {
    const pieces = (value as { pieces?: unknown } | null)?.pieces;
    if (!Array.isArray(pieces)) return [];
    return (pieces as readonly { id?: unknown; room?: unknown; kind?: unknown; size?: unknown; like?: unknown; hangs?: unknown }[]).flatMap(({ id, room, kind, size, like, hangs }) =>
        typeof id === 'string' && typeof room === 'number' && !isShell(id) && !NO_MODEL.has(id) ? [{
            name: id, file: room, label: numberedLabel(id),
            kind: typeof kind === 'string' ? pieceKind(kind) : pieceKind(id),
            // The list has the height second.
            size: isSize(size) ? [size[0], size[2], size[1]] as const : [0, 0, 0] as const,
            picture: typeof like === 'string' ? like : id,
            repeat: typeof like === 'string',
            ...(hangs === true && { hangs }),
        }] : [],
    ).sort((a, b) => BY_NUMBER.compare(a.label, b.label) || BY_LETTER.compare(a.name, b.name));
}

/**
 * What the pack's list calls a few models its room files name so differently
 * that `namesFor` does not find them, by the file's name: they could be bought
 * and never put down. The cassettes are one number on in the file, so the
 * green one that was bought came out red.
 */
export const LISTED_AS: ReadonlyMap<string, string> = new Map([
    ['R8_Floppy_Disk_Pin__', 'R8_Floppy_Disk_Pin_1'],
    ['R9_Mug_3', 'R9_Mug_2'],
    ['R10l_Wall_Lamp_1', 'R10_Wall_Lamp_1'],
    ['R11_Taco_1_Half_1', 'R11_Taco_Half_1'],
    ['R11_Taco_1_Half_2', 'R11_Taco_Half_2'],
    ['R13_Curtains_1', 'R13_Curtain'],
    ['R20_Wall_Decoration_Cassette_2', 'R20_Wall_Decoration_Cassette_1'],
    ['R20_Wall_Decoration_Cassette_3', 'R20_Wall_Decoration_Cassette_2'],
    ['R20_Wall_Decoration_Cassette_4', 'R20_Wall_Decoration_Cassette_3'],
    ['R20_Wall_Decoration_Cassette_5', 'R20_Wall_Decoration_Cassette_4'],
]);
/** Listed with a picture, and its room has no such model: nothing to put down, so nothing to sell. */
const NO_MODEL: ReadonlySet<string> = new Set(['R8_Pencil_5']);

/** The pack's list names some pieces a little otherwise than its rooms: `R13_Chair` is `R13_Chair_1` there. */
export function namesFor(name: string): string[] {
    const bare = name.replace(/^R\d+_/, '');
    return [name, `${name}_1`, bare, name.replace(/_\d+$/, '')];
}

/** The pack's list entry for a piece as its room names it. */
export function catalogEntry(catalog: readonly CatalogPiece[], piece: { readonly file: number; readonly name: string }): CatalogPiece | undefined {
    const near = catalog.filter(({ file }) => file === piece.file);
    return near.find(({ name }) => name === piece.name) ?? near.find(({ name }) => namesFor(name).includes(piece.name));
}

/** What decorating is at, for the dialog. */
export interface DecorState {
    /** The name of the piece in hand or last put down. */
    readonly chosen: string | null;
    /** That piece, to look it up by. */
    readonly piece: { readonly id: string; readonly file: number; readonly name: string } | null;
    /** It goes where the pointer goes. */
    readonly following: boolean;
    readonly fits: boolean;
    readonly canUndo: boolean;
    /** The room is not as the pack arranged it. */
    readonly changed: boolean;
    /** There is something to save. */
    readonly unsaved: boolean;
    /** How many steps away from the last save it is; asked of before they are all thrown away. */
    readonly edits: number;
    /** An arrangement is only being looked at, until it is kept or not. */
    readonly trying: boolean;
    /** How many are chosen: more than one are a group, with no `piece`. */
    readonly count: number;
    /** A group asked to go off the wall that one of it hangs on. */
    readonly bound: boolean;
    /** Every press adds a piece to them or takes it out. */
    readonly several: boolean;
    /** What is chosen can be turned: not with a piece on a wall in a group. */
    readonly turns: boolean;
    /** The piece the keys are at while several are chosen. */
    readonly cursor: { readonly name: string; readonly chosen: boolean } | null;
}
export const DECOR_IDLE: DecorState = { chosen: null, piece: null, following: false, fits: true, canUndo: false, changed: false, unsaved: false, edits: 0, trying: false, count: 0, bound: false, several: false, turns: true, cursor: null };
