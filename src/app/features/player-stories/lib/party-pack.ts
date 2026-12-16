import type { ScenePack } from '@singularity/pmd-contracts';
import { filterChatText } from '../../../shared/lib/chat-filter/chat-filter';
import { parseScenePackOffer, type ScenePackOfferRead } from '../../multiplayer/lib/parse';
import { applyKeyMoves, validateScenePack, type ScenePackFinding, type ScenePackRegistries } from './validate-pack';

/**
 * A story a party member showed us (doc 90 §9, PS-12), from the wire to
 * what this client plays: the contract's reader and the hash
 * (`parseScenePackOffer`), then the game's validator over this build's
 * registries, then the chat word filter over every one of the pack's own
 * words, on receive, as chat is filtered on receive.
 *
 * The validator is the one an import runs (doc 90 §7.1), with its party
 * rule: under a `local` choice, a `goto`, an `end`, a `set` or a choice is
 * `splitsParty`, because each player answers a local choice alone and the
 * party could otherwise be split across scenes. A pack that breaks it is
 * refused whole, never played in part.
 *
 * Our keys a later build renamed are rewritten for display (`applyKeyMoves`),
 * but the story keeps the hash it was offered under, which names it for
 * the vote, the phases and a report. A removed line is never turned into
 * the pack's own words here: what plays is what the host showed.
 */

/** A story ready to play with the party, or why this client will not play it. */
export type PartyPackCheck =
    | { readonly ok: true; readonly pack: ScenePack }
    | { readonly ok: false; readonly reason: 'meaning'; readonly findings: readonly ScenePackFinding[] };

/** Check a pack read off the wire against this build, and filter its words. */
export function checkPartyPack(pack: ScenePack, registries: ScenePackRegistries): PartyPackCheck {
    const moved = applyKeyMoves(pack, registries.keyMoves).pack;
    const findings = validateScenePack(moved, registries);
    if (findings.length > 0) return { ok: false, reason: 'meaning', findings };
    return { ok: true, pack: filterPackText(moved) };
}

/** A pack offer from the wire, read, checked and filtered; or the first reason it was dropped. */
export type PartyPackRead =
    | { readonly ok: true; readonly hash: string; readonly pack: ScenePack }
    | Extract<ScenePackOfferRead, { ok: false }>
    | Extract<PartyPackCheck, { ok: false }>;

/** The whole receive path for one `spPack` payload. Never throws. */
export async function readPartyPack(raw: unknown, registries: ScenePackRegistries): Promise<PartyPackRead> {
    const read = await parseScenePackOffer(raw);
    if (!read.ok) return read;
    const checked = checkPartyPack(read.pack, registries);
    return checked.ok ? { ok: true, hash: read.hash, pack: checked.pack } : checked;
}

/**
 * Every one of the pack's own words through `filterChatText`: a line, a
 * prompt and its answer, a choice's options, a premise, a name, a voice, a
 * title and a picture's words. One of our keys is ours and stays as it is.
 * The walk is over the pack's shape, not a list of fields, so a text a
 * later contract adds is filtered too: a piece of text is an object whose
 * keys are `text` and, optionally, `lang`, which is the contract's
 * `ScenePackText` and nothing else in a pack.
 */
export function filterPackText(pack: ScenePack): ScenePack {
    return filterValue(pack) as ScenePack;
}

function filterValue(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(filterValue);
    if (value === null || typeof value !== 'object') return value;
    const record = value as Record<string, unknown>;
    if (isOwnText(record)) return { ...record, text: filterChatText(record['text'] as string) };
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(record)) out[key] = filterValue(inner);
    return out;
}

function isOwnText(record: Record<string, unknown>): boolean {
    if (typeof record['text'] !== 'string') return false;
    return Object.keys(record).every(key => key === 'text' || key === 'lang');
}
