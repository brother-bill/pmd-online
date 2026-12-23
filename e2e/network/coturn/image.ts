import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/**
 * A container image as a directory: its layers pulled from the registry, each
 * checked against its digest, and unpacked in order. No docker, no root: a
 * topology's namespaces belong to an unprivileged user namespace, which no
 * docker daemon can start a container in, so coturn runs from this directory
 * with `chroot` instead (`coturn.ts`).
 *
 * Kept in `~/.cache/pmd-coturn/<digest>` (`PMD_COTURN_CACHE`), so a box pulls
 * an image once. Only for images anyone may pull.
 */

const ACCEPT = [
    'application/vnd.oci.image.index.v1+json',
    'application/vnd.docker.distribution.manifest.list.v2+json',
    'application/vnd.oci.image.manifest.v1+json',
    'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

interface Descriptor { digest: string; platform?: { os: string; architecture: string } }
interface Manifest { manifests?: Descriptor[]; layers?: Descriptor[] }

/** `registry/repository[:tag]@sha256:...`; the digest is required, as the chart requires it. */
function parseReference(reference: string): { registry: string; repository: string; digest: string } {
    const match = /^([^/]+\.[^/]+)\/([^:@]+)(?::[^@]+)?@(sha256:[0-9a-f]{64})$/.exec(reference);
    if (!match) throw new Error(`not a registry image pinned by digest: ${reference}`);
    return { registry: match[1], repository: match[2], digest: match[3] };
}

/** A blob or manifest by digest, its bytes checked against it. */
async function fetchByDigest(url: string, digest: string, token: string): Promise<Buffer> {
    const answer = await fetch(url, { headers: { accept: ACCEPT, authorization: `Bearer ${token}` } });
    if (!answer.ok) throw new Error(`${url}: ${answer.status} ${answer.statusText}`);
    const bytes = Buffer.from(await answer.arrayBuffer());
    const got = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
    if (got !== digest) throw new Error(`${url}: the bytes are ${got}, not ${digest}`);
    return bytes;
}

async function anonymousToken(registry: string, repository: string): Promise<string> {
    const answer = await fetch(`https://${registry}/token?scope=repository:${repository}:pull`);
    if (!answer.ok) throw new Error(`${registry} gives no anonymous pull token for ${repository}: ${answer.status}`);
    return ((await answer.json()) as { token: string }).token;
}

/** Unpack one layer over the ones below it, honoring its whiteouts (`.wh.<name>` deletes `<name>`). */
async function unpack(layer: string, into: string): Promise<void> {
    const { stdout } = await run('tar', ['-tzf', layer], { maxBuffer: 64 << 20 });
    for (const entry of stdout.split('\n')) {
        const name = path.posix.basename(entry);
        if (!name.startsWith('.wh.')) continue;
        const parent = path.join(into, path.posix.dirname(entry));
        if (name === '.wh..wh..opq') {
            await rm(parent, { recursive: true, force: true });
            await mkdir(parent, { recursive: true });
        } else {
            await rm(path.join(parent, name.slice('.wh.'.length)), { recursive: true, force: true });
        }
    }
    await run('tar', ['-xzf', layer, '-C', into, '--no-same-owner', '--exclude=.wh.*', '--exclude=dev/*']);
}

/** The image's root filesystem on this box, pulled on first use. */
export async function imageRoot(reference: string): Promise<string> {
    const { registry, repository, digest } = parseReference(reference);
    const cache = process.env['PMD_COTURN_CACHE'] ?? path.join(homedir(), '.cache', 'pmd-coturn');
    const root = path.join(cache, digest.replace('sha256:', ''));
    if (existsSync(root)) return root;

    const at = `https://${registry}/v2/${repository}`;
    const token = await anonymousToken(registry, repository);
    const manifestAt = async (d: string) =>
        JSON.parse((await fetchByDigest(`${at}/manifests/${d}`, d, token)).toString()) as Manifest;
    let manifest = await manifestAt(digest);
    if (manifest.manifests) {
        const architecture = process.arch === 'x64' ? 'amd64' : process.arch;
        const own = manifest.manifests.find(m => m.platform?.os === 'linux' && m.platform.architecture === architecture);
        if (!own) throw new Error(`${reference} has no linux/${architecture} image`);
        manifest = await manifestAt(own.digest);
    }

    await mkdir(cache, { recursive: true });
    const work = await mkdtemp(path.join(cache, 'pull-'));
    try {
        const unpacked = path.join(work, 'root');
        await mkdir(unpacked);
        const layers = await Promise.all((manifest.layers ?? []).map(async (layer, i) => {
            const file = path.join(work, `${i}.tgz`);
            await writeFile(file, await fetchByDigest(`${at}/blobs/${layer.digest}`, layer.digest, token));
            return file;
        }));
        for (const layer of layers) await unpack(layer, unpacked);
        // Two workers may pull at once: the first rename wins, the other's copy is dropped.
        await rename(unpacked, root).catch(error => {
            if (!existsSync(root)) throw error;
        });
    } finally {
        await rm(work, { recursive: true, force: true });
    }
    return root;
}
