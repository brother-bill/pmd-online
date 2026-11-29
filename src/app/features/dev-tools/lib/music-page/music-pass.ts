import VIBES from '../../../../shared/config/music-vibes.data.json';
import { parseMusicPass } from './music-notes';
import type { MusicPassRow } from './music-notes';

/**
 * The owner's listening pass (2026-11-28), parsed once: 300 rows (the
 * library's 298 and the owner's two originals of 2026-11-29), each with
 * the owner's number, tags, vibe and favorite, and the operator's scene
 * uses. Only the Music page reads it, and the page is a lazy chunk
 * (`openMusicPage`), so the 80 KB file never reaches the boot path
 * (`music-page-chunk.spec.ts`).
 */
export const MUSIC_PASS: readonly MusicPassRow[] = parseMusicPass(VIBES);
