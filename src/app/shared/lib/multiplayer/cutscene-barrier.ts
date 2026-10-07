/**
 * Wire shapes of the retired shared-cutscene channels (`cutState`,
 * `cutReq`, `cutSignal`).
 *
 * Boss cutscenes play locally on every client now (#583), so this build
 * never opens a barrier and no incoming cutscene message touches its scene.
 * An older build still runs its host-authored dismissal barrier, though, and
 * would wait forever on a peer that never answers. What is left here is
 * that compatibility: the validators for the old payloads and the two
 * replies `PartySessionService` sends back (an old guest hosts its own
 * script; an old host drops us from its roster).
 */

import { BALANCE } from '../../config/balance.config';

export type SharedCutscenePhase = 'active' | 'finishing' | 'complete' | 'cancelled';

export interface SharedCutsceneState {
    instanceId: string;
    scriptId: string;
    floor: number;
    /** Dialogue-batch index currently open. */
    step: number;
    phase: SharedCutscenePhase;
    hostId: string;
    /** Snapshot roster for this barrier. Late joiners are added explicitly. */
    participants: string[];
    /** Participants that dismissed `step`, or reached the final barrier. */
    ready: string[];
}

export interface SharedCutsceneRequest {
    instanceId: string;
    scriptId: string;
    floor: number;
}

export interface SharedCutsceneSignal extends SharedCutsceneRequest {
    step: number;
    /** This participant reached the whole-script barrier, not a dialogue step. */
    final?: boolean;
    /** This participant cancelled/left locally; remaining peers must not wait. */
    leave?: boolean;
}

const MAX_ID = 192;
/** A full party, every member in the scene (`BALANCE.partyMaxPlayers`). */
const MAX_PARTICIPANTS = BALANCE.partyMaxPlayers;

function record(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function id(value: unknown): string | null {
    return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID
        ? value
        : null;
}

function uint(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
        ? value
        : null;
}

function ids(value: unknown): string[] | null {
    if (!Array.isArray(value) || value.length > MAX_PARTICIPANTS) return null;
    const parsed = value.map(id);
    if (parsed.some(entry => entry === null)) return null;
    const result = parsed as string[];
    return new Set(result).size === result.length ? result : null;
}

/** Parse an untrusted host state at the party transport boundary. */
export function parseSharedCutsceneState(value: unknown): SharedCutsceneState | null {
    const raw = record(value);
    if (!raw) return null;
    const instanceId = id(raw['instanceId']);
    const scriptId = id(raw['scriptId']);
    const floor = uint(raw['floor']);
    const step = uint(raw['step']);
    const hostId = id(raw['hostId']);
    const participants = ids(raw['participants']);
    const ready = ids(raw['ready']);
    const phase = raw['phase'];
    if (
        !instanceId || !scriptId || floor === null || step === null || !hostId ||
        !participants || !ready ||
        (phase !== 'active' && phase !== 'finishing' && phase !== 'complete' &&
            phase !== 'cancelled')
    ) {
        return null;
    }
    if (participants.length > 0 && !participants.includes(hostId)) return null;
    if (ready.some(peerId => !participants.includes(peerId))) return null;
    return { instanceId, scriptId, floor, step, phase, hostId, participants, ready };
}

/** Parse a late-join/state-replay request. */
export function parseSharedCutsceneRequest(value: unknown): SharedCutsceneRequest | null {
    const raw = record(value);
    if (!raw) return null;
    const instanceId = id(raw['instanceId']);
    const scriptId = id(raw['scriptId']);
    const floor = uint(raw['floor']);
    return instanceId && scriptId && floor !== null ? { instanceId, scriptId, floor } : null;
}

/** Parse a dismissal/final/cancellation signal. Sender identity is transport-owned. */
export function parseSharedCutsceneSignal(value: unknown): SharedCutsceneSignal | null {
    const request = parseSharedCutsceneRequest(value);
    const raw = record(value);
    if (!request || !raw) return null;
    const step = uint(raw['step']);
    if (step === null) return null;
    const final = raw['final'];
    const leave = raw['leave'];
    if (final !== undefined && typeof final !== 'boolean') return null;
    if (leave !== undefined && typeof leave !== 'boolean') return null;
    if (final === true && leave === true) return null;
    return {
        ...request,
        step,
        ...(final === true ? { final: true } : {}),
        ...(leave === true ? { leave: true } : {}),
    };
}

/**
 * Compatibility only: give an older guest its own presentation authority.
 * Its existing barrier then plays every line with a one-player roster. New
 * clients never open a barrier or consume the resulting state themselves.
 */
export function localCutsceneForLegacyPeer(value: unknown, peerId: string): SharedCutsceneState | null {
    const request = parseSharedCutsceneRequest(value);
    return request ? {
        ...request, hostId: peerId, participants: [peerId], ready: [], step: 0, phase: 'active',
    } : null;
}

/** An older host must not wait for this build to dismiss any of its lines. */
export function leaveLegacyCutscene(
    value: unknown,
    fromPeerId: string,
    selfId: string,
): SharedCutsceneSignal | null {
    const state = parseSharedCutsceneState(value);
    if (!state || state.hostId !== fromPeerId || !state.participants.includes(selfId) ||
        (state.phase !== 'active' && state.phase !== 'finishing')) return null;
    return {
        instanceId: state.instanceId, scriptId: state.scriptId, floor: state.floor,
        step: state.step, leave: true,
    };
}
