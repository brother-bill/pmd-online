import { checkScenePack } from '@singularity/pmd-contracts';
import type { ScenePack } from '@singularity/pmd-contracts';
import { placeOfPath, type FindingPlace } from './editor-outline';
import { validateScenePack, type ScenePackFindingCode, type ScenePackRegistries } from './validate-pack';

/**
 * The editor's Check (doc 90 §4.1, §4.4 3.3.1 and 3.3.3): every reason the
 * draft cannot be saved or played, in words, with where it is and how to
 * fix it. Two sources, in order:
 *
 * 1. **The contract** (`checkScenePack`): the shape. In a draft that is
 *    almost always an empty field (a line not written yet) or one past its
 *    limit. Its issues are English for logs, so each is sorted into one of
 *    a few keyed kinds by what it says.
 * 2. **The game's validator** (`validateScenePack`, PS-4), once the shape
 *    passes: names the game lacks and references that do not land.
 *
 * Pure. A finding carries a key and params, never a sentence, so the
 * editor renders it in the reader's language (doc 90 §4.6).
 */

/** What the contract said, as a kind the editor has words for. */
export const CONTRACT_ISSUE_KINDS = ['empty', 'tooLong', 'tooMany', 'tooLarge', 'shape'] as const;
export type ContractIssueKind = (typeof CONTRACT_ISSUE_KINDS)[number];

export interface EditorFinding {
    /** The contract's path (`acts[0].scenes[1].blocks[3].say`). */
    readonly path: string;
    /** Where the editor can take the player to fix it. */
    readonly place: FindingPlace;
    /** `contract.<kind>` or a validator code: the sentence's key under the editor's `check.code` subtree. */
    readonly code: `contract.${ContractIssueKind}` | ScenePackFindingCode;
    /** The name that did not resolve, for the sentence. */
    readonly subject: string;
}

/** The editor's verdict on a draft: playable and saveable only with no finding. */
export interface EditorCheck {
    readonly findings: readonly EditorFinding[];
    /** Whether the contract accepts it, so the store will keep it (validator findings do not stop a save). */
    readonly storable: boolean;
}

/** Check a draft: the contract's shape, then the game's meaning. */
export function checkDraft(pack: ScenePack, registries: ScenePackRegistries): EditorCheck {
    const contract = checkScenePack(pack);
    if (!contract.ok) {
        return {
            storable: false,
            findings: contract.issues.map(issue => contractFinding(issue, contract.reason === 'tooLarge')),
        };
    }
    return {
        storable: true,
        findings: validateScenePack(contract.pack, registries).map(finding => ({
            path: finding.path,
            place: placeOfPath(finding.path),
            code: finding.code,
            subject: finding.subject,
        })),
    };
}

/** One contract issue (`path: message`) as a finding. */
export function contractFinding(issue: string, tooLarge = false): EditorFinding {
    const colon = issue.indexOf(': ');
    const rawPath = colon >= 0 ? issue.slice(0, colon) : '';
    const message = colon >= 0 ? issue.slice(colon + 2) : issue;
    const path = rawPath.startsWith('(') ? '' : rawPath;
    return { path, place: placeOfPath(path), code: `contract.${tooLarge ? 'tooLarge' : contractKind(message)}`, subject: '' };
}

function contractKind(message: string): ContractIssueKind {
    if (/>=\s*1 characters|expected string to have >=1/i.test(message)) return 'empty';
    if (/Too big: expected string/i.test(message)) return 'tooLong';
    if (/Too big: expected array|over the limit of/i.test(message)) return 'tooMany';
    if (/bytes of canonical JSON/i.test(message)) return 'tooLarge';
    return 'shape';
}
