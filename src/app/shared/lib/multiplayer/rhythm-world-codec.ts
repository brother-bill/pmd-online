import type { WorldPayload } from '@singularity/pmd-contracts';
import type { RhythmMessage } from './rhythm-protocol';

/**
 * The Stadium's messages on the Zosma world relay. A world payload is a flat
 * record of strings and numbers (`WorldPayloadSchema`), and `WorldRoom` drops
 * anything else without a word, so `run` and `authority` ride as dotted keys:
 * `{ run: { runId } }` ⇄ `{ 'run.runId': … }`. One level, because
 * `RhythmMessage` nests no deeper; every key stays under the world's 32
 * characters.
 */
export function encodeRhythmForWorld(message: RhythmMessage): WorldPayload {
    const out: [string, string | number][] = [];
    for (const [key, value] of Object.entries(message) as [string, unknown][]) {
        if (typeof value === 'string' || typeof value === 'number') {
            out.push([key, value]);
        } else if (typeof value === 'object' && value !== null) {
            for (const [inner, leaf] of Object.entries(value) as [string, string | number][]) {
                out.push([`${key}.${inner}`, leaf]);
            }
        }
    }
    return Object.fromEntries(out);
}

/**
 * The reverse, for a payload the relay delivered. Its result is still
 * untrusted: the receiver passes it to `parseRhythmMessage` like any party
 * frame. A key that is both a leaf and a group is malformed and yields `null`.
 */
export function decodeRhythmFromWorld(payload: WorldPayload): unknown {
    const flat: [string, unknown][] = [];
    const groups = new Map<string, [string, string | number][]>();
    for (const [key, value] of Object.entries(payload)) {
        const dot = key.indexOf('.');
        if (dot < 0) {
            flat.push([key, value]);
            continue;
        }
        const group = key.slice(0, dot);
        const entries = groups.get(group) ?? [];
        entries.push([key.slice(dot + 1), value]);
        groups.set(group, entries);
    }
    for (const [group, entries] of groups) {
        if (flat.some(([key]) => key === group)) return null;
        // `fromEntries` defines own properties, so a hostile `__proto__.x` key
        // is a plain field the parser ignores, never a prototype.
        flat.push([group, Object.fromEntries(entries)]);
    }
    return Object.fromEntries(flat);
}
