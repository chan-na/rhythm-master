// @vitest-environment happy-dom
import { expect, it } from 'vitest';

it('패턴 도구 화면이 첫 예시를 불러와 검사 결과와 격자를 보여준다', async () => {
  document.body.innerHTML = '<main id="tool"></main>';
  await import('./pattern.ts');
  expect(document.querySelector('#result')!.textContent).toContain('통과');
  expect(document.querySelectorAll('#grid td.hit').length).toBeGreaterThan(0);

  const src = document.querySelector<HTMLTextAreaElement>('#src')!;
  const p = JSON.parse(src.value);
  p.notes[0].dur = 7;
  src.value = JSON.stringify(p);
  document.querySelector<HTMLButtonElement>('#check')!.click();
  expect(document.querySelector('#result')!.textContent).toContain('오류');
});
