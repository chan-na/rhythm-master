// 큐레이션 패턴 모음. content/patterns/**.json을 빌드 때 읽어 검증·추론까지 마친 패턴으로 내놓는다.
import { annotatePattern } from '../schema/infer.ts';
import type { Pattern } from '../schema/types.ts';
import { assertValidPattern } from '../schema/validate.ts';

const files = import.meta.glob<Pattern>('../../content/patterns/**/*.json', { eager: true, import: 'default' });

function load(): Pattern[] {
  const out: Pattern[] = [];
  for (const raw of Object.values(files)) {
    assertValidPattern(raw);
    out.push(annotatePattern(raw));
  }
  return out.sort((a, b) => (a.course ?? '').localeCompare(b.course ?? '') || (a.level ?? 0) - (b.level ?? 0) || a.id.localeCompare(b.id));
}

export const PATTERNS: Pattern[] = load();

export function patternById(id: string): Pattern | undefined {
  return PATTERNS.find((p) => p.id === id);
}
