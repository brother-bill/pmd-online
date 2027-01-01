/**
 * Log tones and the segment renderer (doc 69 §5, ticket F2).
 *
 * A log line's TONE is derived, never stored: from its key family
 * (`dungeon.log.<family>.*`) through `LOG_TONES`, refined by a few
 * per-key overrides, and, for lines that report damage or a faint, by which
 * side the damaged Pokémon is on (`hurt`/`danger` for your side, `hit` for a
 * foe). A line can still force one with `LogLine.tone`.
 *
 * `segmentLine` splits a translated line into text, entity, term and number
 * segments so the HUD can bold names and numbers and colour entities by side
 * without ever parsing a translated sentence. Pure and Angular-free.
 */
import {
    isEntityRef,
    paramText,
    type LogLine,
    type LogParamValue,
    type LogSide,
    type LogTone,
    type Translate,
} from '../log-line/log-line';

export { LOG_TONE_NAMES, type LogTone } from '../log-line/log-line';

/** `dungeon.log.<rest>`: a regex, so the key spec does not read it as a key. */
const LOG_KEY = /^dungeon\.log\.(.+)$/;

/**
 * The tone of each `dungeon.log.<family>` (doc 69 §5.1). Every family in
 * `en.json` has a row (`log-tone.spec.ts`), so a new family has to choose.
 */
export const LOG_TONES: Readonly<Record<string, LogTone>> = {
    article: 'info',
    seeded: 'info',
    shop: 'info',
    iq: 'info',
    ability: 'status',
    tile: 'info',
    trap: 'danger',
    mission: 'reward',
    combat: 'hit',
    stat: 'status',
    item: 'info',
    status: 'status',
    move: 'info',
    bag: 'info',
    belly: 'danger',
    weather: 'info',
    floor: 'info',
    stairs: 'info',
    recruit: 'reward',
    party: 'info',
    exp: 'reward',
    bazaar: 'info',
    trawl: 'info',
    mp: 'info',
    rescue: 'info',
    boss: 'danger',
    buffer: 'info',
    rested: 'info',
    rest: 'info',
    cafeMeal: 'info',
    unstuck: 'info',
    // The lookalike items' lines (doc 06 §3.12): a joke on the player, told
    // as plainly as any item line; the overrides below are the ones that hurt,
    // heal or pay.
    lookalike: 'info',
    // The Egg's walk lines (doc 91, #6571): it moved, or it stays in the bag.
    egg: 'info',
    // Fishing in a floor's water (doc 27 §2.3).
    fish: 'info',
    // Type names a line fills in (AI Brooch, doc 88 EX-6g), never a line alone.
    type: 'info',
};

/** Single keys whose tone differs from their family's (key without the prefix). */
export const LOG_TONE_OVERRIDES: Readonly<Record<string, LogTone>> = {
    'combat.recovered': 'heal',
    'rest.foe': 'danger',
    'rest.hurt': 'hurt',
    'combat.drained': 'heal',
    'combat.grit': 'status',
    'combat.protected': 'status',
    'combat.decoy': 'status',
    'combat.mega-evolved': 'levelUp',
    'combat.primal-reverted': 'levelUp',
    'exp.level-up': 'levelUp',
    'exp.level-up-banked': 'levelUp',
    'lookalike.hurt': 'hurt',
    'lookalike.reviser.revived': 'heal',
    'lookalike.reviser.laughing': 'danger',
    'lookalike.dough.next-floor': 'reward',
    'item.heal-hp': 'heal',
    'item.heal-belly': 'heal',
    'item.belly-side': 'heal',
    'item.gummi': 'heal',
    'item.pp-all': 'heal',
    'item.pp-one': 'heal',
    'item.revived': 'heal',
    'item.level-up': 'levelUp',
    'item.level-up-banked': 'levelUp',
    'item.tm-learned': 'reward',
    'item.tm-replaced': 'reward',
    'item.map-revealed': 'reward',
    'item.hit': 'hurt',
    'item.throw-hit': 'hit',
    'mission.escort-fallen': 'danger',
    'mission.outlaw-here': 'danger',
    'mission.deliver-ask': 'info',
    'mission.deliver-ask-left-in-bag': 'info',
    'mission.deliver-ask-stored': 'info',
    'mission.deliver-ask-stuck': 'info',
    'mission.deliver-declined': 'info',
    'mission.deliver-in-storage': 'info',
    'mission.deliver-left-in-bag': 'info',
    'mission.escort-offline-only': 'info',
    'mission.escort-start': 'info',
    'mission.item-found': 'info',
    // The special jobs (#7152): a bodyguard's attacker, the arrest jobs'
    // targets and a treasure hunt's box.
    'mission.thief-here': 'danger',
    'mission.gang-here': 'danger',
    'mission.impostor-here': 'danger',
    'mission.attacker-here': 'danger',
    'mission.attacker-defeated': 'reward',
    'mission.guard-failed': 'danger',
    'mission.treasure-found': 'info',
    'mission.treasure-out': 'reward',
    'recruit.declined': 'info',
    'recruit.boss-declined': 'info',
    'recruit.boss-owned-party': 'info',
    'recruit.stored': 'info',
    // A rare coat the register granted, revealed as the recruit joins: the
    // offer never showed it, so this line is how it is told in words.
    'recruit.sparkle': 'reward',
    // A Pokémon out of the floor's water joins as a recruit does (doc 27 §2.3).
    'fish.caught': 'reward',
    'fish.shiny': 'reward',
    'fish.rod-unlocked.good': 'reward',
    'fish.rod-unlocked.super': 'reward',
    'floor.conquered': 'reward',
    'floor.reinforcement': 'danger',
    'floor.shiny-nearby': 'reward',
    'floor.shiny-sighted': 'reward',
    // The Mega Evolution hints (player report 2026-12-03) are read aloud
    // under the default "Important" setting, as the shiny hint is: they are
    // how a player learns the ground menu's Mega Evolve row exists at all.
    'floor.mega-ready': 'reward',
    'floor.mega-wrong-stone': 'reward',
    'floor.mega-waiting': 'reward',
    // Primal Reversion's, the same two (doc 109).
    'floor.primal-ready': 'reward',
    'floor.primal-wrong-orb': 'reward',
    'party.leader-down': 'danger',
    'party.leader-defeated': 'danger',
    'party.peer-fallen': 'danger',
    'party.peer-down': 'danger',
    'party.peer-friendly-fire': 'hurt',
    'party.peer-item-hit': 'hurt',
    'party.revived-by': 'heal',
    'party.peer-revive-sent': 'heal',
    'party.peer-level-up': 'levelUp',
    'party.woke-on-new-floor': 'danger',
    'mp.desync': 'danger',
    'trap.sensed': 'info',
    'trap.floated-over': 'info',
    'trap.found': 'info',
    'trap.smashed': 'info',
    'trap.nothing-happened': 'info',
    'trap.nothing-appeared': 'info',
    'trap.scrambled-out': 'info',
    'status.ingrain.healed': 'heal',
    'status.napping.expired': 'heal',
};

/**
 * Keys that report the `name` param losing HP. Your side losing HP is
 * `hurt`; a foe losing HP is `hit` (a good moment for you). Unknown side (a
 * bare string name, before the call site passes a ref) reads `hit` too.
 */
const DAMAGE_KEYS: ReadonlySet<string> = new Set([
    'combat.took-damage',
    'combat.took-damage-plain',
    'combat.recoil',
    'combat.curse-cost',
    'status.counter.reflected',
    'status.mirrorCoat.reflected',
    'status.metalBurst.reflected',
]);

/** Status sub-keys that are damage ticks (`status.poison.hurt`, …). */
const DAMAGE_STATUS_SUFFIXES = ['.hurt', '.sapping', '.squeezed', '.sapped'];

/** Keys that report the `name` param fainting: `danger` for your side. */
const FAINT_KEYS: ReadonlySet<string> = new Set(['combat.fainted', 'combat.destroyed']);

function sideOf(value: LogParamValue | undefined): LogSide | null {
    return value !== undefined && typeof value === 'object' && isEntityRef(value) ? value.ref : null;
}

const isOurSide = (side: LogSide | null): boolean => side === 'self' || side === 'ally' || side === 'peer';

function isDamageKey(rest: string): boolean {
    if (DAMAGE_KEYS.has(rest)) return true;
    return rest.startsWith('status.') && DAMAGE_STATUS_SUFFIXES.some(s => rest.endsWith(s));
}

/** The tone a line is shown with (doc 69 §5.1). */
export function toneOf(line: LogLine): LogTone {
    if (line.tone) return line.tone;
    const rest = LOG_KEY.exec(line.key)?.[1];
    if (!rest) return 'info';
    const side = sideOf(line.params?.['name']);
    if (isDamageKey(rest)) return isOurSide(side) ? 'hurt' : 'hit';
    if (FAINT_KEYS.has(rest)) return isOurSide(side) ? 'danger' : 'hit';
    const override = LOG_TONE_OVERRIDES[rest];
    if (override) return override;
    const family = rest.split('.', 1)[0];
    return LOG_TONES[family] ?? 'info';
}

/**
 * One piece of a rendered line:
 *  - `text`: the sentence's own words;
 *  - `entity`: a named Pokémon passed as a ref; bold, coloured by `side`;
 *  - `term`: a plain string param (a species name not yet passed as a ref,
 *    a move, an item); bold, uncoloured;
 *  - `number`: a numeric param (damage, HP, EXP); bold.
 * A nested line param resolves into `text`: it is prose, not a name.
 */
export type LogSegment =
    | { readonly kind: 'text'; readonly text: string }
    | { readonly kind: 'entity'; readonly text: string; readonly side: LogSide }
    | { readonly kind: 'term'; readonly text: string }
    | { readonly kind: 'number'; readonly text: string };

// Private-use code points: never in a translation, never in a species name.
const OPEN = '';
const CLOSE = '';
const SENTINEL = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');

function segmentFor(key: string, name: string, value: LogParamValue, translate: Translate): LogSegment {
    const text = String(paramText(key, name, value, translate));
    if (typeof value === 'number') return { kind: 'number', text };
    if (typeof value === 'string') return { kind: 'term', text };
    if (isEntityRef(value)) return { kind: 'entity', text, side: value.ref };
    return { kind: 'text', text };
}

function pushText(out: LogSegment[], text: string): void {
    if (!text) return;
    const last = out[out.length - 1];
    if (last?.kind === 'text') out[out.length - 1] = { kind: 'text', text: last.text + text };
    else out.push({ kind: 'text', text });
}

/**
 * Translate a line into segments (doc 69 §5.2). Each top-level param is
 * replaced by a sentinel before translation, the result is split on the
 * sentinels, and each sentinel becomes its param's segment, so the words
 * around a name come from the translation and the name's styling from its
 * param, in any language and any word order. Joining every segment's text
 * gives exactly `translateLine`'s string.
 */
export function segmentLine(line: LogLine, translate: Translate): LogSegment[] {
    const entries = Object.entries(line.params ?? {});
    if (entries.length === 0) return textOnly(translate(line.key));
    const marked: Record<string, string> = {};
    entries.forEach(([name], i) => (marked[name] = `${OPEN}${i}${CLOSE}`));
    const sentence = translate(line.key, marked);
    const out: LogSegment[] = [];
    let at = 0;
    for (const match of sentence.matchAll(SENTINEL)) {
        pushText(out, sentence.slice(at, match.index));
        const entry = entries[Number(match[1])];
        if (entry) {
            const seg = segmentFor(line.key, entry[0], entry[1], translate);
            if (seg.kind === 'text') pushText(out, seg.text);
            else out.push(seg);
        }
        at = match.index + match[0].length;
    }
    pushText(out, sentence.slice(at));
    return out;
}

function textOnly(text: string): LogSegment[] {
    return text ? [{ kind: 'text', text }] : [];
}
