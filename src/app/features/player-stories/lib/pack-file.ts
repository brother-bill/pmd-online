import {
    SCENE_PACK_FILE_FORMAT,
    SCENE_PACK_FILE_VERSION,
    SCENE_PACK_LIMITS,
    SCENE_PACK_REFUSALS,
    canonicalJson,
    checkScenePack,
    scenePackHash,
    type ScenePack,
    type ScenePackFile,
    type ScenePackRead,
} from '@singularity/pmd-contracts';
import { fileNameSlug } from '../../../shared/lib/page/download-text-file';
import { contractFinding, type EditorFinding } from './editor-check';
import { placeOfPath, type FindingPlace } from './editor-outline';
import { readAndValidateScenePack, type ScenePackRegistries } from './validate-pack';

/**
 * A story as a file (doc 90 §7, PS-10): what Export writes and Import reads.
 *
 * **Export** writes `<title>.pmdstory.json`: the contract's envelope
 * (`ScenePackFile`: `format`, `version`, `exportedAt`, `hash`, `pack`) as
 * canonical JSON, so the file is as small as the pack allows (a pack at the
 * 256 KiB ceiling still fits the file's, which leaves 1 KiB for the
 * envelope) and two exports of one pack differ only in their stamp.
 *
 * **Import** reads a picked file or a pasted text through one path: the
 * file's size before a byte of it is read, then the contract's reader and
 * the game's validator (`readAndValidateScenePack`, with our removed lines
 * kept as the pack's own words, §13.4). A refusal is one named reason, and
 * each problem behind it carries its place in the pack, as the editor's
 * Check does. Nothing here writes anything: the caller stores what it gets.
 *
 * Pure but for the hash (WebCrypto) and `Blob.text()`.
 */

/** What every exported story file ends with. */
export const STORY_FILE_EXTENSION = '.pmdstory.json';

/** The most of a title a file name keeps. */
export const STORY_FILE_NAME_CHARS = 60;

/** The name a story with no letters or digits in its title is saved under. */
const UNTITLED = 'pmd-online-story';

/** The file's name: the title, as a file system takes it, and the extension. */
export function storyFileName(title: string): string {
    return `${fileNameSlug(title, STORY_FILE_NAME_CHARS) || UNTITLED}${STORY_FILE_EXTENSION}`;
}

/** An export written, or why the contract would not write it. */
export type StoryFileWrite =
    | { readonly ok: true; readonly text: string; readonly name: string; readonly hash: string }
    | { readonly ok: false; readonly issues: readonly string[] };

/**
 * The file for `pack`, named for `title` (the pack's title in the reader's
 * words) and stamped `now`. A pack the contract refuses is never written: no
 * file leaves the game that the game itself would refuse to read.
 */
export async function writeStoryFile(pack: ScenePack, title: string, now: Date): Promise<StoryFileWrite> {
    const checked = checkScenePack(pack);
    if (!checked.ok) return { ok: false, issues: checked.issues };
    const hash = await scenePackHash(checked.pack);
    const file: ScenePackFile = {
        format: SCENE_PACK_FILE_FORMAT,
        version: SCENE_PACK_FILE_VERSION,
        exportedAt: now.toISOString(),
        hash,
        pack: checked.pack,
    };
    return { ok: true, text: canonicalJson(file), name: storyFileName(title), hash };
}

/**
 * Why a story file was refused, one name each (doc 90 §7): the contract's
 * six, the game's three headlines (a name the game lacks, a reference that
 * lands nowhere, unsafe text), and `unreadable`, a file the browser could
 * not hand over at all.
 */
export const STORY_FILE_REFUSALS = [...SCENE_PACK_REFUSALS, 'unknownName', 'brokenReference', 'unsafeText', 'unreadable'] as const;
export type StoryFileRefusal = (typeof STORY_FILE_REFUSALS)[number];

/** A story file read and checked, at today's version; or its refusal, never half a story. */
export type StoryFileRead =
    | (Extract<ScenePackRead, { ok: true }> & {
          /** Our renamed keys rewritten (doc 90 §13.4), as `path: from → to`. */
          readonly renamed: readonly string[];
          /** Our removed lines kept as the story's own words, as `path: key`. */
          readonly inlined: readonly string[];
      })
    | {
          readonly ok: false;
          readonly reason: StoryFileRefusal;
          /**
           * What is wrong, each with its place in the pack (the editor's own
           * finding shape and words). Empty when the reason says it all: a
           * file too large, not JSON, not a story, from a newer game or
           * altered after it was written.
           */
          readonly problems: readonly EditorFinding[];
      };

/**
 * Read a picked file: refused as `tooLarge` from its size alone, before it
 * is read (doc 90 §7 step 1), then as a pasted text is.
 */
export async function readStoryFile(file: Blob, registries: ScenePackRegistries): Promise<StoryFileRead> {
    if (file.size > SCENE_PACK_LIMITS.fileBytes) return { ok: false, reason: 'tooLarge', problems: [] };
    let text: string;
    try {
        text = await file.text();
    } catch {
        return { ok: false, reason: 'unreadable', problems: [] };
    }
    return readStoryText(text, registries);
}

/** Read a story file's text, or a bare pack's: the contract, then the game. */
export async function readStoryText(text: string, registries: ScenePackRegistries): Promise<StoryFileRead> {
    const read = await readAndValidateScenePack(text, registries, { keepRemovedLines: true });
    if (read.ok) return read;
    if (read.findings.length > 0) {
        return {
            ok: false,
            reason: read.reason,
            problems: read.findings.map(finding => ({ path: finding.path, place: placeOfPath(finding.path), code: finding.code, subject: finding.subject })),
        };
    }
    // The contract's refusal: only a shape problem has places worth naming.
    const problems = read.reason === 'invalid' ? read.issues.map(issue => contractFinding(issue)) : [];
    return { ok: false, reason: read.reason, problems };
}

/**
 * Where a problem in an imported story is, as a key under the importer's
 * `where` subtree and its numbers (counted from 1), for a story the player
 * has not opened yet: the story itself, a cast member, a picture, an act, a
 * scene, or a row of a scene (a nested row is named by the scene's row that holds it).
 */
export function storyFilePlace(place: FindingPlace): {
    readonly where: 'story' | 'cast' | 'picture' | 'act' | 'scene' | 'row';
    readonly params: Record<string, string>;
} {
    if (place.tab === 'pack') return { where: 'story', params: {} };
    if (place.tab === 'cast') return { where: 'cast', params: { n: String(place.member + 1) } };
    if (place.tab === 'pictures') return { where: 'picture', params: { n: String(place.slot + 1) } };
    const act = String(place.act + 1);
    if (place.scene === null) return { where: 'act', params: { act } };
    const scene = String(place.scene + 1);
    if (!place.ref) return { where: 'scene', params: { act, scene } };
    const outer = place.ref.list.nest[0]?.block ?? place.ref.index;
    return { where: 'row', params: { act, scene, row: String(outer + 1) } };
}

/** The same story under a new id: "Keep both" when an import meets a story of its id that differs. */
export function storyCopy(pack: ScenePack, id: string): ScenePack {
    return { ...pack, id };
}
