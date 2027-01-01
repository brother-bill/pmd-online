import { DOCUMENT, Injectable, inject } from '@angular/core';
import { PmdSaveBlobSchema } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { downloadTextFile } from '../../../shared/lib/page/download-text-file';
import { AppUpdateService } from '../../../core/services/app-update/app-update.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { noteEndedTold } from '../../../core/services/save/ended-here';
import { runsOverNames } from '../../../core/services/save/runs-over';
import { SyncService } from '../../../core/services/sync/sync.service';
import { readSetAsideSave } from '../../../core/services/sync/save-owner';
import {
    SAVE_FILE_MAX_BYTES,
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
    private readonly updates = inject(AppUpdateService);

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
     * queued write has landed. Resolves the file's name and which kind of
     * file it is; rejects when the save cannot be assembled (the caller says
     * so).
     *
     * Signed in and online, the file is the one api-time signs
     * (`SyncService.exportSignedSave`, parent #5690). Otherwise (a guest,
     * offline, the server refusing or not answering, or a save the server's
     * copy is not) it is written from this device's own copy, unsigned, as
     * before, its lineage stamp (`verifiedBase`) inside the save either way.
     */
    async download(now: Date = new Date()): Promise<SaveFileDownload> {
        await this.db.saveSettled();
        const signed = await this.sync.exportSignedSave().catch(() => null);
        if (signed) {
            const name = saveFileName(signed.teamName, now);
            downloadTextFile(this.document, signed.text, name, BALANCE.saveFileUrlRevokeMs);
            return { name, signed: true };
        }
        const blob = await this.sync.buildSaveBlob();
        // A file can be loaded on another device, whose save goes up from there
        noteEndedTold(runsOverNames(blob.profile.settings));
        const name = saveFileName(blob.profile.teamName, now);
        downloadTextFile(this.document, serializeSaveFile(blob, now), name, BALANCE.saveFileUrlRevokeMs);
        return { name, signed: false };
    }

    /**
     * This device's own save as it was put aside in the slot in use, when
     * another save replaced it here (`SET_ASIDE_SAVE_KEY`): the cloud save
     * restored over a new game, or "Use the cloud save" answered in the
     * "Which save do you want?" dialog, which promises this copy. Null when
     * there is none, or what is there no longer reads as a save.
     */
    setAside(): SetAsideCopy | null {
        const stored = readSetAsideSave();
        if (!stored) return null;
        const parsed = PmdSaveBlobSchema.safeParse(stored.blob);
        if (!parsed.success) return null;
        return { blob: parsed.data, setAsideAt: stored.setAsideAt, teamName: parsed.data.profile.teamName };
    }

    /**
     * Write the set-aside save (`setAside`) to a file the browser downloads,
     * in the same format as Download save, so Load save file takes it back.
     * Resolves the file's name; rejects when there is none to write.
     */
    downloadSetAside(now: Date = new Date()): Promise<string> {
        const copy = this.setAside();
        if (!copy) return Promise.reject(new Error('No set-aside save in this slot'));
        noteEndedTold(runsOverNames(copy.blob.profile.settings));
        const name = saveFileName(copy.teamName, now);
        downloadTextFile(this.document, serializeSaveFile(copy.blob, now), name, BALANCE.saveFileUrlRevokeMs);
        return Promise.resolve(name);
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
        const read = parseSaveFile(text);
        // The refusal says to reload for the update; the prompt has the button.
        if (!read.ok && read.reason === 'newer') void this.updates.offerIfStale();
        return read;
    }
}

/**
 * A Download save, written (`SaveFileService.download`): the file's name, and
 * whether api-time signed it (true) or it was written from this device's copy.
 */
export interface SaveFileDownload {
    readonly name: string;
    readonly signed: boolean;
}

/** A save put aside in the slot in use (`SaveFileService.setAside`). */
export interface SetAsideCopy {
    readonly blob: PmdSaveBlob;
    /** When it was put aside (ISO), '' when unknown. */
    readonly setAsideAt: string;
    readonly teamName: string;
}
