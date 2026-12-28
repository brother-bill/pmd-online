/**
 * What the packs' artists misspelled in the names of their models, put right
 * where a name is shown (`pieceLabel`). The names themselves never change:
 * they are the ids kept in players' homes and checked by the server. Free of
 * three.js.
 */

/** Wrong word, or words, to right; matched on whole words, whatever their case. */
export const PIECE_WORDS: Readonly<Record<string, string>> = {
    backet: 'bucket',
    baen: 'bean',
    boos: 'book',
    boosk: 'book',
    cabiner: 'cabinet',
    candlle: 'candle',
    canva: 'canvas',
    carr: 'car',
    celing: 'ceiling',
    chiken: 'chicken',
    childrens: "children's",
    cllock: 'clock',
    clothe: 'clothes',
    desentupidor: 'plunger',
    dnk: 'DNA',
    farland: 'garland',
    hunger: 'hanger',
    'ice ice': 'ice cream',
    jart: 'jar',
    lets: "let's",
    mover: 'mower',
    muddle: 'muddler',
    naplkin: 'napkin',
    offive: 'office',
    parfum: 'perfume',
    pg: 'pig',
    puff: 'pouf',
    // Not a wrong word: two pieces have it as "RooM".
    room: 'room',
    rubiks: "rubik's",
    servise: 'service',
    sikle: 'sickle',
    souchoir: 'hair dryer',
    stikers: 'stickers',
    tablee: 'table',
    theatre: 'theater',
    thermomete: 'thermometer',
    tomatos: 'tomatoes',
    towelt: 'towel',
    ttheatre: 'theater',
    ukelele: 'ukulele',
    vplant: 'plant',
    washng: 'washing',
    wiyh: 'with',
    wndow: 'window',
    wuth: 'with',
};

/** Models named by a number alone (`R309_3_1`), by their room or their own name: what their pictures show. */
export const NAMELESS_PIECES: Readonly<Record<string, string>> = {
    R309: 'Ice Cream',
    R356: 'Flowers',
    R361: 'Hot Dog',
    R361_10: 'Corn Dog',
    R367: 'Burger',
    R368: 'Chick with Headphones',
    R370: 'Sports Court',
    R402: 'Bike',
    R407: 'Flower',
    R416: 'Pickup Truck',
    R458: 'Flower Bed',
    R466: 'Book',
};

/** Where a right word gives two pieces of a room one name, the corrected ones are numbered on from the last of the others: room 151 has a `Book_5`, so `Boosk_1` is Book 6. */
export const NUMBERED_ON: Readonly<Record<string, number>> = { R151_Boosk: 5 };

const WRONG = new RegExp(`\\b(${Object.keys(PIECE_WORDS).join('|')})\\b`, 'gi');

/** A name with its words put right, each with a capital where the wrong one had it. */
export function rightWords(label: string): string {
    return label.replace(WRONG, wrong => {
        const right = PIECE_WORDS[wrong.toLowerCase()];
        return /^[A-Z]/.test(wrong) ? right.replace(/(^| )[a-z]/g, letter => letter.toUpperCase()) : right;
    });
}
