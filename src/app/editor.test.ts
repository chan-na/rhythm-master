// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { grid, gridOf } from '../content/author.ts';
import { PATTERNS } from '../content/index.ts';
import { tieContinuations } from '../schema/derive.ts';
import type { Pattern } from '../schema/types.ts';
import { validatePattern } from '../schema/validate.ts';
import { mountApp } from './app.ts';
import { openEditor } from './editor.ts';

const hitsOf = (p: Pattern) => {
  const cont = tieContinuations(p);
  return p.notes
    .filter((n, i) => !n.rest && n.part && !cont.has(i))
    .map((n) => `${n.tick}:${n.part}:${n.accent ?? ''}:${n.articulation ?? ''}`)
    .sort();
};

describe("'내 패턴' 그리드 에디터(6.5)", () => {
  it('드럼 코스 패턴을 그리드로 읽었다가 다시 만들면 치는 음이 같다(고치기 왕복)', () => {
    for (const p of PATTERNS.filter((x) => x.course === 'drum')) {
      const g = gridOf(p)!;
      expect({ id: p.id, ok: !!g }).toEqual({ id: p.id, ok: true });
      const again: Pattern = { ...p, notes: grid(g, p) };
      expect({ id: p.id, hits: hitsOf(again) }).toEqual({ id: p.id, hits: hitsOf(p) });
    }
  });

  it('칸을 눌러 8비트를 만들고 저장하면 검증을 통과한 custom 패턴이 된다', async () => {
    document.body.innerHTML = '<main id="app"></main>';
    const root = document.querySelector<HTMLElement>('#app')!;
    const save = vi.fn(async (_p: Pattern) => {});
    const practice = vi.fn();
    openEditor(root, { save, practice, back: () => {} });
    expect(root.querySelector('#e-msg')!.textContent).toContain('칸을 눌러');
    const click = (part: string, i: number, times = 1) => {
      for (let k = 0; k < times; k++) root.querySelector<HTMLButtonElement>(`#e-grid button[data-part="${part}"][data-i="${i}"]`)!.click();
    };
    // 16분 칸 4/4 1마디: 하이햇 8분, 스네어 2·4, 킥 1·3, 마지막 하이햇은 오픈
    for (let i = 0; i < 16; i += 2) click('hihat', i);
    click('hihat', 14); // x → o
    click('snare', 4);
    click('snare', 12, 2); // 강세
    click('kick', 0);
    click('kick', 8);
    expect(root.querySelector('#e-msg')!.textContent).toBe('');
    expect(root.querySelector('#e-score svg')).not.toBeNull();
    (root.querySelector('#e-title') as HTMLInputElement).value = '레슨 비트';
    root.querySelector('#e-title')!.dispatchEvent(new Event('input'));
    root.querySelector<HTMLButtonElement>('#e-practice')!.click();
    await vi.waitFor(() => expect(practice).toHaveBeenCalled());
    const p = save.mock.calls[0][0];
    expect(validatePattern(p).ok).toBe(true);
    expect(p).toMatchObject({ course: 'custom', title: '레슨 비트', timeSignature: '4/4', bars: 1 });
    expect(p.notes.find((n) => n.part === 'hihat' && n.tick === 1680)!.articulation).toBe('open');
    expect(p.notes.find((n) => n.part === 'snare' && n.tick === 1440)!.accent).toBe(2);
    expect(p.layering).toEqual([['hihat'], ['hihat', 'snare'], ['hihat', 'snare', 'kick']]);
  });

  it('셋잇단 칸은 8분 박자표에서 고를 수 없다', () => {
    document.body.innerHTML = '<main id="app"></main>';
    const root = document.querySelector<HTMLElement>('#app')!;
    openEditor(root, { save: async () => {}, practice: () => {}, back: () => {} });
    const sig = root.querySelector<HTMLSelectElement>('#e-sig')!;
    sig.value = '3'; // 6/8
    sig.dispatchEvent(new Event('change'));
    const step = root.querySelector<HTMLSelectElement>('#e-step')!;
    step.value = '160';
    step.dispatchEvent(new Event('change'));
    expect(step.value).toBe('120');
    expect(root.querySelector('#e-msg')!.textContent).toContain('셋잇단');
  });

  it('홈에서 새 패턴을 만들어 저장하면 내 패턴 목록에 나오고, 고치기·지우기가 된다', async () => {
    document.body.innerHTML = '<main id="app"></main>';
    const root = document.querySelector<HTMLElement>('#app')!;
    await mountApp(root);
    expect(root.textContent).toContain('내 패턴');
    root.querySelector<HTMLButtonElement>('#new-custom')!.click();
    root.querySelector<HTMLButtonElement>('#e-grid button[data-part="snare"][data-i="0"]')!.click();
    root.querySelector<HTMLButtonElement>('#e-save')!.click();
    await vi.waitFor(() => expect(root.querySelector('.custom-row')).not.toBeNull());
    expect(root.querySelector('.custom-row')!.textContent).toContain('내 패턴');
    root.querySelector<HTMLButtonElement>('.custom-row .pattern')!.click();
    expect(root.querySelector('.p-title')!.textContent).toContain('내 패턴');
    root.querySelector<HTMLButtonElement>('.back')!.click();
    await vi.waitFor(() => expect(root.querySelector('.custom-row')).not.toBeNull());
    vi.stubGlobal('confirm', () => true);
    root.querySelector<HTMLButtonElement>('.custom-row .del')!.click();
    await vi.waitFor(() => expect(root.querySelector('.custom-row')).toBeNull());
    vi.unstubAllGlobals();
  });
});
