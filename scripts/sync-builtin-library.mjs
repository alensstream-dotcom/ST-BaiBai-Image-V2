import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wbDir = path.join(root, 'worldbooks');
const outFile = path.join(root, 'src', 'autoTag', 'builtinVisualLibraryData.json');

function loadCompact(filename, group) {
  const full = JSON.parse(fs.readFileSync(path.join(wbDir, filename), 'utf8'));
  const entries = Object.values(full.entries ?? {});
  const out = [];
  for (const e of entries) {
    if (!e || e.disable) continue;
    const keys = Array.isArray(e.key) ? e.key.filter(k => typeof k === 'string' && k.trim()) : [];
    const content = typeof e.content === 'string' ? e.content.trim() : '';
    if (!keys.length || !content) continue;
    out.push({
      g: group,
      c: typeof e.comment === 'string' ? e.comment.trim() : '',
      k: keys,
      t: content,
    });
  }
  return out;
}

const wardrobe = loadCompact('NAI服装库-W6.json', 'w');
const scene = loadCompact('NAI场景与光影-E4.json', 'e');
const payload = {
  version: 'W6+E4',
  entries: [...wardrobe, ...scene],
};

fs.writeFileSync(outFile, JSON.stringify(payload), 'utf8');
const stat = fs.statSync(outFile);
console.log(
  `Synced builtin visual library: ${wardrobe.length} W6 + ${scene.length} E4 = ${payload.entries.length} entries (${stat.size.toLocaleString()} B) -> ${path.relative(root, outFile)}`,
);
