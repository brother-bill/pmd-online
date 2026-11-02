// node tiers.mjs <master.glb> <outdir> <id> [triScale=1] [onlyTier]  → <id>.high.glb, <id>.desktop.glb, <id>.phone.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, textureCompress, dedup, prune, quantize } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
const [,, inp, outDir, id, scaleArg = '1', only] = process.argv; const SCALE = Number(scaleArg);
const TIERS = { high: { tris: 45000, tex: 2048, q: 88 }, desktop: { tris: 15000, tex: 1024, q: 85 }, phone: { tris: 4000, tex: 512, q: 80 } };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
const count = (doc) => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);
for (const [tier, t] of Object.entries(TIERS)) {
  if (only && only !== tier) continue;
  const doc = await io.read(inp);
  const before = count(doc);
  await doc.transform(weld({}));
  const target = Math.round(t.tris * SCALE);
  for (const err of [0.002, 0.006, 0.02, 0.06]) {
    if (count(doc) <= target * 1.15) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, target / count(doc)), error: err, lockBorder: false }));
  }
  await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: t.q, resize: [t.tex, t.tex] }));
  const out = `${outDir}/${id}.${tier}.glb`; await io.write(out, doc);
  console.log(id, tier, `${before} → ${count(doc)} tris`, `${(fs.statSync(out).size / 1048576).toFixed(2)} MB`);
}
