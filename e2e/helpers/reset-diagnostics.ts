// Mirror the browser's wire prefix without importing app dependencies into Playwright.
const PREFIX = '[resetLifecycle] ';
const CAP = 64;

/** Retained in Node as messages arrive, so a closed page needs no final CDP read. */
export class ResetDiagnostics {
    private entries: { message: string; receivedAt: string }[] = [];

    clear(): void { this.entries = []; }

    receive(message: string): void {
        if (!message.startsWith(PREFIX) || this.entries.length >= CAP) return;
        this.entries.push({ message: message.slice(PREFIX.length), receivedAt: new Date().toISOString() });
    }

    snapshot(): readonly { message: string; receivedAt: string }[] {
        return this.entries.map(entry => ({ ...entry }));
    }
}
