/**
 * zod without its JIT, set before anything builds a schema (audit 2026-11
 * PMD-02).
 *
 * zod 4 compiles each object schema's parser with `new Function`, after
 * probing whether it may: `new F("")` in a try/catch. The site's CSP has no
 * `'unsafe-eval'`, so the probe throws and zod quietly uses its interpreted
 * parser — but the browser still files a CSP violation for the caught
 * attempt. That was every report in the "Blocked unsafe eval()" group (342 in
 * the first report week), noise that would hide a real eval in the same group.
 * `jitless` skips the probe and the compile: no `new Function` at all, and the
 * same parser the CSP already forced.
 *
 * zod reads the setting when a `z.object()` is *constructed*, not when it
 * parses, so it must be set before any module that declares a schema is
 * evaluated: this file is `main.ts`'s first import, and `zod-jitless.spec.ts`
 * keeps it there. It imports `config` by name, which is ~200 bytes of zod in
 * the first script; `z.config` would pull in all of it (~450 KB). zod keeps
 * the setting on `globalThis`, so every chunk's copy of zod sees it.
 */
import { config } from 'zod';

config({ jitless: true });
