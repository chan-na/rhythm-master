// 패턴 검사 도구(6.5 내부 도구의 명령줄 판).
//   npm run patterns                 content/patterns 아래 모든 패턴 검사
//   npm run patterns -- 파일.json ...  지정한 파일만 검사
//   npm run patterns -- --show 파일.json   value·tags를 추론해 채운 패턴 출력
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { annotatePattern } from '../src/schema/infer.ts';
import { judgeableNotes } from '../src/schema/derive.ts';
import type { Pattern } from '../src/schema/types.ts';
import { validatePattern } from '../src/schema/validate.ts';

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (name.endsWith('.json')) out.push(path);
  }
  return out.sort();
}

const args = process.argv.slice(2);
const show = args[0] === '--show';
const files = (show ? args.slice(1) : args).length ? (show ? args.slice(1) : args) : walk('content/patterns');

let failed = 0;
const ids = new Map<string, string>();
for (const file of files) {
  const name = relative(process.cwd(), file);
  let p: Pattern;
  try {
    p = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    console.log(`✗ ${name}: JSON을 읽을 수 없어요 (${(e as Error).message})`);
    failed++;
    continue;
  }
  const r = validatePattern(p);
  if (p.id && ids.has(p.id)) {
    r.errors.push({ code: 'SCHEMA', message: `id "${p.id}"가 ${ids.get(p.id)}와 겹쳐요.` });
    r.ok = false;
  }
  if (p.id) ids.set(p.id, name);
  if (!r.ok) {
    failed++;
    console.log(`✗ ${name}`);
    for (const e of r.errors) console.log(`    [${e.code}] ${e.message}`);
  } else {
    const count = [...judgeableNotes(p).entries()].map(([k, l]) => (k === 'all' ? `${l.length}타` : `${k} ${l.length}`)).join(' · ');
    console.log(`✓ ${name}  (${p.timeSignature}, ${p.bars}마디, ${count})`);
  }
  for (const w of r.warnings) console.log(`    ! [${w.code}] ${w.message}`);
  if (show && r.ok) console.log(JSON.stringify(annotatePattern(p), null, 2));
}

console.log(`\n${files.length}개 중 ${files.length - failed}개 통과`);
process.exit(failed ? 1 : 0);
