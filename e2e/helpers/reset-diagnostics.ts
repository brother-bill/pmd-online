// Mirror the browser's wire prefix without importing app dependencies into Playwright.
const PREFIX = '[resetLifecycle] ';
const CAP = 64;

/** Retained in Node as messages arrive, so a closed page needs no final CDP read. */
export class ResetDiagnostics {
    private entries: { message: string; receivedAt: string }[] = [];

    private discarded = 0;
    private closed = false;

    pageClosed(): void { this.closed = true; }

    clear(): void { this.entries = []; this.discarded = 0; this.closed = false; }

    receive(message: string): void {
        if (!message.startsWith(PREFIX)) return;
        // Keep entry evidence plus the newest transitions, including settlement exit.
        if (this.entries.length >= CAP) {
            this.entries.splice(1, 1);
            this.discarded++;
        }
        this.entries.push({ message: message.slice(PREFIX.length), receivedAt: new Date().toISOString() });
    }

    snapshot(): readonly { message: string; receivedAt: string; discarded: number; pageClosed: boolean }[] {
        return this.entries.map(entry => ({ ...entry, discarded: this.discarded, pageClosed: this.closed }));
    }
}
