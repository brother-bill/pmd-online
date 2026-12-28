import { WARE_ROOM_TABLE } from '@singularity/pmd-contracts/ware-rooms';
import { describe, expect, it } from 'vitest';

import { numberedLabel, pieceKind, pieceLabel, readCatalog } from './pack-room-decor';
import { NAMELESS_PIECES, NUMBERED_ON, PIECE_WORDS, rightWords } from './piece-words';
import { departmentOf } from './wares-departments';

const ROOMS = WARE_ROOM_TABLE.rooms.map(({ file, wares }) => ({ file, names: Object.values(wares).flat() }));
const NAMES = ROOMS.flatMap(({ names }) => names);
/** A name as it was shown before any word was put right. */
const asWritten = (name: string): string => name.replace(/^R\d+l?_/, '').replace(/(_?\d+)+$/, '').replace(/_+/g, ' ').trim();
const WRONG = Object.entries(PIECE_WORDS).filter(([wrong, right]) => wrong !== right).map(([wrong]) => wrong);
const has = (words: string): RegExp => new RegExp(`\\b${words}\\b`, 'i');

describe('the shown names of every released piece', () => {
    it('have no wrong word, and every wrong word on the list is some piece\'s', () => {
        const shown = NAMES.map(numberedLabel);
        for (const wrong of WRONG) {
            expect(shown.filter(name => has(wrong).test(name)), wrong).toEqual([]);
            expect(NAMES.some(name => has(wrong).test(asWritten(name))), wrong).toBe(true);
        }
        expect(shown.filter(name => !/[a-z]/i.test(name))).toEqual([]);
        expect(shown.filter(name => /[a-z][A-Z]/.test(name))).toEqual(['OpenBook 1', 'LaundryCart On Wheels 1']);
    });

    it('are all different within a room, in the shop\'s list and in the pack\'s own', () => {
        for (const { file, names } of ROOMS) {
            const shown = names.map(name => numberedLabel(name).toLowerCase());
            expect(shown.filter((name, i) => shown.indexOf(name) !== i), String(file)).toEqual([]);
            const listed = readCatalog({ pieces: names.map(id => ({ id, room: file })) });
            expect(new Map(listed.map(({ name, label }) => [name, label]))).toEqual(new Map(listed.map(({ name }) => [name, numberedLabel(name)])));
        }
    });

    it('keep the piece\'s own number, but where two would have one name or it has no word', () => {
        const kept = NAMES.filter(name => !/^R\d+_\d+_\d+$/.test(name) && !Object.keys(NUMBERED_ON).some(stem => name.startsWith(`${stem}_`)));
        for (const name of kept) expect(numberedLabel(name)).toBe(`${pieceLabel(name)} ${/_(\d+)$/.exec(name)?.[1] ?? ''}`.trim());
        expect(NAMES.length - kept.length).toBe(68);
        expect(['R151_Book_5', 'R151_Boosk_1', 'R151_Boosk_14', 'R262_Boosk_1'].map(numberedLabel)).toEqual(['Book 5', 'Book 6', 'Book 19', 'Book 1']);
    });

    it('name the models that only have a number, all of them by what they are', () => {
        const rooms = new Set(NAMES.filter(name => /^R\d+_\d+_\d+$/.test(name)).map(name => name.split('_')[0]));
        expect([...rooms].sort()).toEqual(Object.keys(NAMELESS_PIECES).filter(key => !key.includes('_')).sort());
        expect(['R309_3_1', 'R361_13_1', 'R361_10_1', 'R466_10_1'].map(numberedLabel)).toEqual(['Ice Cream 3', 'Hot Dog 13', 'Corn Dog 10', 'Book 10']);
    });

    it('leave every piece in its department', () => {
        for (const name of NAMES) expect(departmentOf(pieceKind(name)), name).toBe(departmentOf(asWritten(name).toLowerCase()));
        // By the right word some would move: a fried chicken to the pets.
        const at = {
            books: ['R151_Boosk_1', 'R167_Boos_5', 'R414_Offive_Pen_1'], storage: ['R18_Backet', 'R406_Cabiner_1', 'R367_Chiken_Bucket_1'], food: ['R367_Fried_Chiken_1'],
            lights: ['R256_Candlle_1', 'R20_Light_Farland'], seats: ['R115_Baen_bag_1', 'R304_Puff_1'], tables: ['R2_Bedside_Tablee_1'], kitchen: ['R366_Naplkin_1', 'R156_Jart_1'],
            bath: ['R116_Towelt_1', 'R2_Parfum_1', 'R4_Washng_machine_1'], plants: ['R212_VPlant_1', 'R269_Vase_wuth_Flowers_1'], walls: ['R257_Cllock_1', 'R309_Wndow_1'],
            work: ['R253_Desentupidor_1', 'R317_Souchoir_1', 'R309_1_1'],
        };
        for (const [department, names] of Object.entries(at)) for (const name of names) expect([name, departmentOf(pieceKind(name))]).toEqual([name, department]);
    });
});

describe('putting a word right', () => {
    it('takes whole words only, and keeps a capital where there was one', () => {
        expect(['Fried Chiken', 'Board with stikers', 'Souchoir', 'DNK Figurine', 'Childrens Drawing', 'Rubiks Cube', 'RooM 16 Table', 'Ice Ice Cone', 'Bedroom Boost'].map(rightWords))
            .toEqual(['Fried Chicken', 'Board with stickers', 'Hair Dryer', 'DNA Figurine', "Children's Drawing", "Rubik's Cube", 'Room 16 Table', 'Ice Cream Cone', 'Bedroom Boost']);
    });

    it('leaves the digit of a vitamin, and takes off a number however it is written', () => {
        expect(['R360_Vitamin_B2_1', 'R105_Gas_stove1_1', 'R452_Kettlebell_4KG_1', 'R3_Bundt_Cake_1_Half_2', 'camp bush 3', 'R456_Ukelele_01'].map(pieceLabel))
            .toEqual(['Vitamin B2', 'Gas stove', 'Kettlebell 4KG', 'Bundt Cake 1 Half', 'camp bush', 'Ukulele']);
    });
});
