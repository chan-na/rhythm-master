// 학습 기능 화면 조각(구현 순서 9): 오늘의 연습(복습 큐·하루 5분), 내 리듬 습관(약점 진단), 결과 "자세히", 내 패턴 목록.
import type { AttemptRecord } from '../game/record.ts';
import { type Diagnosis, type Stat, MIN_ATTEMPTS, attemptStats } from '../learn/diagnose.ts';
import type { PlanItem } from '../learn/review.ts';
import type { Pattern } from '../schema/types.ts';

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

const COURSE_SHORT: Record<string, string> = { drum: '드럼', meter: '박자', groove: '리듬', custom: '내 패턴' };
const KIND_LABEL: Record<PlanItem['kind'], string> = { review: '복습', new: '새 패턴', sight: '초견' };

const signed = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.round(Math.abs(x))}`;

/** 오늘의 연습: 복습 2 + 신규 1 + 초견 1, 출석 스트릭 */
export function dailyCard(plan: PlanItem[], streak: number, byId: (id: string) => Pattern | undefined): string {
  const items = plan
    .map((it) => {
      const p = byId(it.patternId);
      if (!p) return '';
      return `<li><button type="button" class="plan" data-id="${esc(p.id)}" data-kind="${it.kind}"><span class="kind ${it.kind}">${KIND_LABEL[it.kind]}</span> <span class="ttl">${esc(COURSE_SHORT[p.course ?? 'custom'])} ${p.level ?? ''}단계 · ${esc(p.title ?? p.id)}</span></button></li>`;
    })
    .join('');
  if (!items) return '';
  return `<section class="card today">
    <h2>오늘의 연습 <span class="streak">${streak > 0 ? `${streak}일째 연습 중` : ''}</span></h2>
    <p class="note">하루 5분: 복습 → 새 패턴 → 초견 순서로 쳐 보세요. 초견은 처음 보는 패턴을 힌트 없이 한 번에 치는 연습이에요.</p>
    <ol class="plan-list">${items}</ol>
  </section>`;
}

function histogramSvg(h: Diagnosis['histogram']): string {
  const max = Math.max(1, ...h.map((b) => b.count));
  const w = 6;
  const bars = h
    .map((b, i) => {
      const bh = Math.round((b.count / max) * 40);
      const cls = b.from + 10 <= -20 ? 'early' : b.from >= 20 ? 'late' : 'ok';
      return `<rect class="${cls}" x="${i * w}" y="${44 - bh}" width="${w - 1}" height="${bh}"></rect>`;
    })
    .join('');
  return `<svg class="hist" viewBox="0 0 ${h.length * w} 58" role="img" aria-label="오차 분포: 가운데가 정확, 왼쪽이 빠름, 오른쪽이 늦음">${bars}<line x1="${15 * w + 2.5}" y1="0" x2="${15 * w + 2.5}" y2="46"></line><text x="0" y="56">빠름</text><text x="${h.length * w}" y="56" text-anchor="end">늦음</text></svg>`;
}

function statRows(stats: Stat[]): string {
  return stats
    .map((s) => `<tr><th scope="row">${esc(s.label)}</th><td>${signed(s.mean)}ms</td><td>±${Math.round(s.sd)}ms</td><td>${s.n}${s.miss ? ` (놓침 ${s.miss})` : ''}</td></tr>`)
    .join('');
}

/** 내 리듬 습관(4.3) */
export function habitCard(d: Diagnosis): string {
  if (!d.enough) {
    return `<section class="card habit"><h2>내 리듬 습관</h2><p class="note">몇 번 더 치면 습관이 보여요. 연습을 ${Math.max(d.remaining, 1)}번쯤 더 해 보세요(지금 ${d.attempts}번, ${MIN_ATTEMPTS}번부터 봐요).</p></section>`;
  }
  const finds = d.findings.slice(0, 3);
  const list = finds.length
    ? `<ul class="findings">${finds
        .map((f, i) => `<li><span>${esc(f.text)}</span>${f.drill ? ` <button type="button" class="drill" data-finding="${i}">연습하기</button>` : ''}</li>`)
        .join('')}</ul>`
    : '<p>뚜렷하게 치우친 곳이 없어요. 박을 고르게 잡고 있어요.</p>';
  const o = d.overall;
  return `<section class="card habit">
    <h2>내 리듬 습관</h2>
    ${list}
    <details><summary>자세히</summary>
      ${o ? `<p class="note">최근 ${d.attempts}번 시도의 전체 평균 ${signed(o.mean)}ms, 편차 ±${Math.round(o.sd)}ms. 평균은 치우침, 편차는 고르기예요. 늘 같은 만큼 늦으면 캘리브레이션으로 고치고, 편차가 크면 느린 템포로 박을 먼저 잡아요.</p>` : ''}
      ${histogramSvg(d.histogram)}
      ${d.stats.length || d.partStats.length ? `<table class="stats"><thead><tr><th>유형</th><th>평균</th><th>편차</th><th>음표 수</th></tr></thead><tbody>${statRows([...d.partStats, ...d.stats].slice(0, 14))}</tbody></table>` : ''}
    </details>
  </section>`;
}

/** 결과 화면 "자세히": 이번 시도의 유형별 오차 + 누적 습관 한두 줄 */
export function resultDetail(rec: AttemptRecord, d: Diagnosis | null): string {
  const st = attemptStats(rec).filter((s) => s.n >= 2);
  const habit = d?.enough && d.findings.length ? `<p class="note">지금까지의 습관: ${esc(d.findings[0].text)}</p>` : '';
  return `<details class="detail"><summary>자세히</summary>
    ${st.length ? `<table class="stats"><thead><tr><th>유형</th><th>평균</th><th>편차</th><th>음표 수</th></tr></thead><tbody>${statRows(st)}</tbody></table><p class="note">평균이 − 이면 서두름, + 이면 늦음이에요.</p>` : '<p class="note">유형별로 볼 만큼 친 음표가 없어요.</p>'}
    ${habit}
  </details>`;
}

/** 내 패턴 목록 */
export function customSection(list: Pattern[]): string {
  const items = list
    .map(
      (p) => `<li class="custom-row"><button type="button" class="pattern" data-id="${esc(p.id)}"><span class="ttl">${esc(p.title ?? p.id)}</span> <span class="meta">${esc(p.timeSignature)} · ${p.bars}마디 · ♩=${p.recommendedBpm}</span></button>
        <button type="button" class="quiet edit" data-id="${esc(p.id)}">고치기</button> <button type="button" class="quiet del" data-id="${esc(p.id)}">지우기</button></li>`,
    )
    .join('');
  return `<section class="course custom">
    <h2>내 패턴</h2>
    <p class="note">레슨에서 받은 비트나 곡의 한 구간을 직접 적어 연습해요. 이 기기에만 저장되고 별점·진도에는 들어가지 않아요.</p>
    ${items ? `<ol class="levels custom-list">${items}</ol>` : ''}
    <button type="button" id="new-custom">새 패턴 만들기</button>
  </section>`;
}
