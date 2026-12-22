// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { mountApp } from './app.ts';

it('첫 화면: 코스별 단계 목록과 기록 내보내기, 패턴을 누르면 연습 화면', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  const root = document.querySelector<HTMLElement>('#app')!;
  await mountApp(root);
  expect(root.textContent).toContain('드럼 코스');
  expect(root.textContent).toContain('박자 연습');
  expect(root.querySelector('#export')).not.toBeNull();
  root.querySelector<HTMLButtonElement>('.pattern[data-id="drum-02-03"]')!.click();
  expect(root.querySelector('#start')).not.toBeNull();
  expect(root.querySelectorAll('#parts input')).toHaveLength(3);
  expect(root.querySelector('#score svg')).not.toBeNull();
});
