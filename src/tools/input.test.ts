// @vitest-environment happy-dom
import { expect, it } from 'vitest';

it('입력 확인 화면: 시작 버튼만 보이고 본문은 소리를 켠 뒤 열린다', async () => {
  document.body.innerHTML = '<main id="tool"></main>';
  await import('./input.ts');
  expect(document.querySelector('#start')).not.toBeNull();
  expect((document.querySelector('#main') as HTMLElement).hidden).toBe(true);
});
