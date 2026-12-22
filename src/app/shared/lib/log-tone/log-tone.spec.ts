import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { logText } from '../../../../testing/log-text';
import { packText } from '../../../../testing/switchable-pack';
import { indefiniteItem } from '../items/indefinite-item';
import { entityRef, logLine, LOG_TONE_NAMES, translateLine, type Translate } from '../log-line/log-line';
import { LOG_TONE_OVERRIDES, LOG_TONES, segmentLine, toneOf } from './log-tone';

/** The tone table and the segment renderer (doc 69 §5, ticket F2). */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
interface Tree {
    [key: string]: Tree | string;
}
const logPack = (
    JSON.parse(readFileSync(join(nodeProcess?.cwd() ?? '', 'public/i18n/en.json'), 'utf8')) as {
        dungeon: { log: Tree };
    }
).dungeon.log;

function has(path: string): boolean {
    let node: Tree | string = logPack;
    for (const part of path.split('.')) {
        if (typeof node !== 'object' || !(part in node)) return false;
        node = node[part];
    }
    return typeof node === 'string';
}

/** The English pack, as the HUD resolves it. */
const en: Translate = (key, params) => logText(logLine(key, params));

describe('LOG_TONES (doc 69 §5.1)', () => {
    it('has a row for every dungeon.log family in en.json, and none that is not', () => {
        expect(Object.keys(LOG_TONES).sort()).toEqual(Object.keys(logPack).sort());
    });

    it('names only real keys in its overrides', () => {
        const missing = Object.keys(LOG_TONE_OVERRIDES).filter(key => !has(key));
        expect(missing).toEqual([]);
    });

    it('uses only known tones', () => {
        for (const tone of [...Object.values(LOG_TONES), ...Object.values(LOG_TONE_OVERRIDES)]) {
            expect(LOG_TONE_NAMES).toContain(tone);
        }
    });
});

describe('toneOf', () => {
    it('takes the family default', () => {
        expect(toneOf(logLine('dungeon.log.belly.starving'))).toBe('danger');
        expect(toneOf(logLine('dungeon.log.recruit.joined', { name: 'Pidgey' }))).toBe('reward');
        expect(toneOf(logLine('dungeon.log.stat.rose', { name: 'Pidgey' }))).toBe('status');
        expect(toneOf(logLine('dungeon.log.stairs.hidden-declined'))).toBe('info');
    });

    it('prefers a per-key override', () => {
        expect(toneOf(logLine('dungeon.log.exp.level-up', { name: 'A', level: 6, hp: 2 }))).toBe('levelUp');
        expect(toneOf(logLine('dungeon.log.item.heal-hp', { name: 'A' }))).toBe('heal');
        expect(toneOf(logLine('dungeon.log.party.peer-down', { name: 'A' }))).toBe('danger');
        expect(toneOf(logLine('dungeon.log.recruit.sparkle', { name: 'A' }))).toBe('reward');
    });

    it.each([
        ['thief-here', 'danger', 'A thief is on this floor, and it will run from you! (WANTED: Zubat)'],
        ['gang-here', 'danger', 'An outlaw gang lurks on this floor... (WANTED: Zubat and gang)'],
        ['impostor-here', 'danger', 'Someone on this floor is not who they seem... (WANTED: Zubat)'],
        ['attacker-here', 'danger', 'Zubat is after Pichu! Defeat it before you leave this floor.'],
        ['attacker-defeated', 'reward', 'Zubat was defeated! Pichu is safe.'],
        ['guard-failed', 'danger', 'Pichu could not be kept safe… the mission failed for this run.'],
        ['treasure-found', 'info', 'You found the treasure, the Deluxe Box! Carry it off this floor.'],
        [
            'treasure-out',
            'reward',
            "Pichu's treasure is safely out! Mission complete! Claim your reward at the bulletin board.",
        ],
    ])('a special job (#7152): mission.%s is %s', (key, tone, text) => {
        // The params each line takes: `name` the client, `target` the outlaw
        // or attacker, `item` the box.
        const line = logLine(`dungeon.log.mission.${key}`, { name: 'Pichu', target: 'Zubat', item: 'Deluxe Box' });
        expect(toneOf(line)).toBe(tone);
        expect(translateLine(line, en)).toBe(text);
    });

    it('reads damage as hurt for your side and hit for a foe', () => {
        const took = (ref: Parameters<typeof entityRef>[0]) =>
            toneOf(logLine('dungeon.log.combat.took-damage', { name: entityRef(ref, 'X'), damage: 3 }));
        expect(took('self')).toBe('hurt');
        expect(took('ally')).toBe('hurt');
        expect(took('peer')).toBe('hurt');
        expect(took('foe')).toBe('hit');
        expect(toneOf(logLine('dungeon.log.combat.took-damage', { name: 'X', damage: 3 }))).toBe('hit');
        expect(toneOf(logLine('dungeon.log.status.poison.hurt', { name: entityRef('self', 'X') }))).toBe('hurt');
    });

    it('reads a faint as danger for your side and hit for a foe', () => {
        expect(toneOf(logLine('dungeon.log.combat.fainted', { name: entityRef('ally', 'X') }))).toBe('danger');
        expect(toneOf(logLine('dungeon.log.combat.fainted', { name: entityRef('foe', 'X') }))).toBe('hit');
    });

    it('lets a line force its tone, and calls a key outside dungeon.log info', () => {
        expect(toneOf({ key: 'dungeon.log.belly.starving', tone: 'info' })).toBe('info');
        expect(toneOf(logLine('story.dungeon.item.no-effect'))).toBe('info');
    });
});

describe('segmentLine (doc 69 §5.2)', () => {
    it('splits names, terms and numbers out of the translated sentence', () => {
        const line = logLine('dungeon.log.combat.took-damage', {
            name: entityRef('foe', 'Rattata'),
            damage: 4,
            hp: 2,
            maxHp: 6,
        });
        expect(segmentLine(line, en)).toEqual([
            { kind: 'entity', text: 'Rattata', side: 'foe' },
            { kind: 'text', text: ' took ' },
            { kind: 'number', text: '4' },
            { kind: 'text', text: ' damage! (' },
            { kind: 'number', text: '2' },
            { kind: 'text', text: '/' },
            { kind: 'number', text: '6' },
            { kind: 'text', text: ' HP)' },
        ]);
    });

    it('renders a bare string name as an uncoloured term (the pre-sweep shape)', () => {
        const segs = segmentLine(logLine('dungeon.log.recruit.joined', { name: 'Pidgey' }), en);
        expect(segs[0]).toEqual({ kind: 'term', text: 'Pidgey' });
    });

    it('folds a nested line into the surrounding text', () => {
        const line = logLine('dungeon.log.stat.rose', {
            name: entityRef('self', 'Turtwig'),
            stat: logLine('dungeon.log.stat.name.atk'),
        });
        expect(segmentLine(line, en)).toEqual([
            { kind: 'entity', text: 'Turtwig', side: 'self' },
            { kind: 'text', text: "'s Attack rose!" },
        ]);
    });

    it('always joins back to exactly the translated string', () => {
        const lines = [
            logLine('dungeon.log.belly.starving'),
            logLine('dungeon.log.combat.used-move-on', {
                level: 5,
                name: entityRef('self', 'Turtwig'),
                move: 'Tackle',
                targetLevel: 3,
                target: entityRef('foe', 'Rattata'),
            }),
            logLine('dungeon.log.status.leechSeed.sapped', {
                name: entityRef('foe', 'Oddish'),
                seeder: entityRef('ally', 'Bulbasaur'),
                amount: 2,
            }),
            logLine('dungeon.log.no-such-key', { name: 'x' }),
        ];
        for (const line of lines) {
            const joined = segmentLine(line, en)
                .map(s => s.text)
                .join('');
            expect(joined).toBe(translateLine(line, en));
        }
    });

    it("translates an item's name as the plain line does, still as a term", () => {
        const es: Translate = (key, params) => packText('es', key, params);
        const heal = logLine('dungeon.log.item.heal-hp', { name: entityRef('self', 'Apple'), item: 'Oran Berry', amount: 40 });
        expect(segmentLine(heal, es)).toEqual([
            { kind: 'text', text: '¡' },
            { kind: 'entity', text: 'Apple', side: 'self' },
            { kind: 'text', text: ' se comió ' },
            { kind: 'term', text: 'Baya Aranja' },
            { kind: 'text', text: '! Recuperó ' },
            { kind: 'number', text: '40' },
            { kind: 'text', text: ' PS.' },
        ]);
        const lines = [
            heal,
            logLine('dungeon.log.tile.item-picked-up', { item: indefiniteItem('oran_berry') }),
            logLine('dungeon.log.bag.swapped', { dropped: 'Apple', item: 'Oran Berry' }),
            logLine('dungeon.log.shop.checkout', { items: 'Oran Berry ×2, Apple', amount: 90 }),
        ];
        for (const line of lines) {
            const plain = translateLine(line, es);
            expect(segmentLine(line, es).map(s => s.text).join('')).toBe(plain);
            expect(plain).toContain('Baya Aranja');
        }
    });

    it('keeps the word order of the translation (the param moves, not the text)', () => {
        const reversed: Translate = (_key, p) => `Ataque de ${String(p?.['target'])} por ${String(p?.['name'])}`;
        const segs = segmentLine(
            logLine('dungeon.log.combat.attacked', {
                name: entityRef('self', 'A'),
                target: entityRef('foe', 'B'),
            }),
            reversed,
        );
        expect(segs).toEqual([
            { kind: 'text', text: 'Ataque de ' },
            { kind: 'entity', text: 'B', side: 'foe' },
            { kind: 'text', text: ' por ' },
            { kind: 'entity', text: 'A', side: 'self' },
        ]);
    });

    it('gives a param-less line one text segment and an empty one none', () => {
        expect(segmentLine(logLine('dungeon.log.belly.getting-empty'), en)).toEqual([
            { kind: 'text', text: 'Your belly is getting empty...' },
        ]);
        expect(segmentLine(logLine('x'), () => '')).toEqual([]);
    });
});
