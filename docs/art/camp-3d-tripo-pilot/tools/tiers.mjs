// node tiers.mjs <master.glb> <outdir> <id> [triScale=1] [onlyTier]  → <id>.high.glb, <id>.desktop.glb, <id>.phone.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, textureCompress, dedup, prune, quantize } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
const [,, inp, outDir, id, scaleArg = '1', only] = process.argv; const SCALE = Number(scaleArg);
// sharpen: unsharp-mask sigma applied after the downscale (0 = none). Tripo's
// textures are soft once halved, and a light unsharp mask restores the painted
// edges at no byte cost, so the desktop and phone tiers read crisp.
const TIERS = { high: { tris: 45000, tex: 2048, q: 88, sharpen: 0 }, desktop: { tris: 15000, tex: 1024, q: 88, sharpen: 0.7 }, phone: { tris: 4000, tex: 512, q: 82, sharpen: 0.55 } };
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
  await doc.transform(dedup(), prune());
  for (const tex of doc.getRoot().listTextures()) {          // downscale + unsharp mask, then encode once
    const img = tex.getImage(); if (!img) continue;
    let p = sharp(Buffer.from(img)).resize(t.tex, t.tex, { fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3' });
    if (t.sharpen > 0) p = p.sharpen({ sigma: t.sharpen, m1: 0.6, m2: 1.4 });
    tex.setImage(new Uint8Array(await p.png().toBuffer())).setMimeType('image/png');
  }
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: t.q }));
  const out = `${outDir}/${id}.${tier}.glb`; await io.write(out, doc);
  console.log(id, tier, `${before} → ${count(doc)} tris`, `${(fs.statSync(out).size / 1048576).toFixed(2)} MB`);
}
