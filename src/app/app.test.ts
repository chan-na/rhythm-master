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

it('마감(7.2·PWA): 박 표시 점, 판정음 선택, 홈 화면 추가 안내와 닫기', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  const root = document.querySelector<HTMLElement>('#app')!;
  await mountApp(root);
  const hint = root.querySelector('.install-hint');
  expect(hint).not.toBeNull();
  root.querySelector<HTMLButtonElement>('#install-close')!.click();
  expect(root.querySelector('.install-hint')).toBeNull();
  root.querySelector<HTMLButtonElement>('.pattern[data-id="meter-11-01"]')!.click();
  expect(root.querySelectorAll('#beats .beat')).toHaveLength(3); // 3/4
  expect(root.querySelector('#fbsound')).not.toBeNull();
});

it('리듬 연습: 첫 화면에 계열 역사·감상 링크, 연습 화면에 함께 치기/혼자 치기', async () => {
  document.body.innerHTML = '<main id="app"></main>';
  const root = document.querySelector<HTMLElement>('#app')!;
  await mountApp(root);
  const groove = root.querySelector('[data-course="groove"]')!;
  expect(groove.textContent).toContain('리듬 연습');
  expect(groove.querySelectorAll('.listening a[target="_blank"]').length).toBeGreaterThan(10);
  root.querySelector<HTMLButtonElement>('.pattern[data-id="groove-06-01"]')!.click();
  expect(root.querySelector('#playmode')).not.toBeNull();
  expect(root.querySelector('[data-hint="straight"]')).not.toBeNull();
});
