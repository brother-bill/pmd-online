import { DOCUMENT, Injectable, inject } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { DatabaseService } from '../../../core/services/database/database.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import {
    SAVE_FILE_MAX_BYTES,
    downloadTextFile,
    parseSaveFile,
    saveFileName,
    serializeSaveFile,
    type SaveFileRead,
} from '../lib/save-file';
import { SaveSlotsService, type SaveSlotSwitchBlock } from './save-slots.service';

/**
 * Settings → Save slots, the file half (ticket 5418): Download save writes
 * the slot in use to a file, and a picked file is read back as a save
 * (`../lib/save-file.ts` is the format). Loading what was read is
 * `SaveSlotsService.loadFile`, beside the switch and the reset it is refused
 * alongside.
 */
@Injectable({ providedIn: 'root' })
export class SaveFileService {
    private readonly sync = inject(SyncService);
    private readonly db = inject(DatabaseService);
    private readonly slots = inject(SaveSlotsService);
    private readonly document = inject(DOCUMENT);

    /**
     * Why Download save cannot happen right now, or null. Every reason a
     * switch is refused but a dungeon run: the save on disk during a run is a
     * whole save, and only the run itself is left out of it. The story
     * browser and a map preview each hold a stand-in save, which is not the
     * player's to download.
     */
    downloadBlock(): SaveSlotSwitchBlock | null {
        const block = this.slots.switchBlock();
        return block === 'inRun' ? null : block;
    }

    /**
     * Write the slot in use to a file the browser downloads, once every
     * queued write has landed. Resolves the file's name; rejects when the
     * save cannot be assembled (the caller says so).
     */
    async download(now: Date = new Date()): Promise<string> {
        await this.db.saveSettled();
        const blob = await this.sync.buildSaveBlob();
        const name = saveFileName(blob.profile.teamName, now);
        downloadTextFile(this.document, serializeSaveFile(blob, now), name, BALANCE.saveFileUrlRevokeMs);
        return name;
    }

    /** Read a picked file as a save. Never rejects: every failure is a refusal. */
    async read(file: Blob): Promise<SaveFileRead> {
        if (file.size > SAVE_FILE_MAX_BYTES) return { ok: false, reason: 'tooLarge' };
        let text: string;
        try {
            text = await file.text();
        } catch {
            return { ok: false, reason: 'unreadable' };
        }
        return parseSaveFile(text);
    }
}
