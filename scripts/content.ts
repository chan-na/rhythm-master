// 큐레이션 패턴 JSON 만들기(구현 순서 8).
//   npm run content            src/content/defs/*.ts 정의로 content/patterns/**.json을 다시 쓴다
//   npm run content -- --check 파일이 정의와 같은지만 본다(다르면 실패)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDrum, buildGroove, buildMeter, toJson } from '../src/content/author.ts';
import { DRUM } from '../src/content/defs/drum.ts';
import { GROOVE } from '../src/content/defs/groove.ts';
import { METER } from '../src/content/defs/meter.ts';
import type { Pattern } from '../src/schema/types.ts';
import { validatePattern } from '../src/schema/validate.ts';

const check = process.argv.includes('--check');
let bad = 0;
const built: [string, Pattern][] = [];
const attempt = <D extends { id: string }>(dir: string, d: D, f: (d: D) => Pattern) => {
  try {
    built.push([dir, f(d)]);
  } catch (e) {
    bad++;
    console.log(`✗ ${d.id}: ${(e as Error).message}`);
  }
};
for (const d of METER) attempt('meter', d, buildMeter);
for (const d of DRUM) attempt('drum', d, buildDrum);
for (const d of GROOVE) attempt('groove', d, buildGroove);

let changed = 0;
const seen = new Set<string>();
for (const [dir, p] of built) {
  if (seen.has(p.id)) {
    console.log(`✗ ${p.id}: id가 겹쳐요.`);
    bad++;
  }
  seen.add(p.id);
  const r = validatePattern(p);
  if (!r.ok) {
    bad++;
    console.log(`✗ ${p.id} ${p.title}`);
    for (const e of r.errors) console.log(`    [${e.code}] ${e.message}`);
    continue;
  }
  const folder = join('content/patterns', dir);
  const file = join(folder, `${p.id}.json`);
  const text = toJson(p);
  const old = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (old === text) continue;
  changed++;
  if (check) {
    console.log(`✗ ${file}: 정의와 달라요. npm run content 로 다시 쓰세요.`);
    continue;
  }
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, text);
  console.log(`${old === null ? '+' : '~'} ${file}`);
}
console.log(`\n정의 ${built.length}개, ${check ? '다른 파일' : '쓴 파일'} ${changed}개, 오류 ${bad}개`);
process.exit(bad || (check && changed) ? 1 : 0);
