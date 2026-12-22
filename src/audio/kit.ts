// 드럼 킷 샘플 — 코드로 직접 합성한 자체 제작 소리(11장 C1: 라이선스 문제 없음).
// 출처와 라이선스는 docs/audio-sources.md에 기록한다.
// 결과는 모노 Float32Array(−1~1). 같은 입력이면 늘 같은 소리(고정 시드 잡음).

export const KIT_SAMPLES = [
  'kick',
  'snare',
  'snare-cross-stick',
  'snare-rimshot',
  'hihat-closed',
  'hihat-open',
  'hihat-foot',
  'ride',
  'ride-bell',
  'crash',
  'tom-high',
  'tom-mid',
  'tom-floor',
  'click',
  'click-high',
  'woodblock',
  'fb-perfect',
  'fb-miss',
] as const;

export type KitSample = (typeof KIT_SAMPLES)[number];

/** 고정 시드 잡음(xorshift32) */
function noise(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return (x / 0xffffffff) * 2 - 1;
  };
}

/** 1차 고역 통과(잡음을 밝게) */
function highpass(buf: Float32Array, sr: number, hz: number): Float32Array {
  const rc = 1 / (2 * Math.PI * hz);
  const a = rc / (rc + 1 / sr);
  let prevIn = 0;
  let prevOut = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    prevOut = a * (prevOut + x - prevIn);
    prevIn = x;
    buf[i] = prevOut;
  }
  return buf;
}

/** 1차 저역 통과 */
function lowpass(buf: Float32Array, sr: number, hz: number): Float32Array {
  const dt = 1 / sr;
  const rc = 1 / (2 * Math.PI * hz);
  const a = dt / (rc + dt);
  let y = 0;
  for (let i = 0; i < buf.length; i++) {
    y += a * (buf[i] - y);
    buf[i] = y;
  }
  return buf;
}

function normalize(buf: Float32Array, peak = 0.9): Float32Array {
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  if (max > 0) for (let i = 0; i < buf.length; i++) buf[i] = (buf[i] / max) * peak;
  // 끝 2ms를 0으로 줄여 딸깍 소리를 막는다
  return buf;
}

function fadeTail(buf: Float32Array, sr: number, ms = 3): Float32Array {
  const n = Math.min(buf.length, Math.round((sr * ms) / 1000));
  for (let i = 0; i < n; i++) buf[buf.length - 1 - i] *= i / n;
  return buf;
}

const exp = (t: number, decay: number) => Math.exp(-t / decay);

/** 금속성 소리: 서로 어긋난 사각파 여섯 개(808식 심벌) + 고역 통과 */
function metal(sr: number, len: number, decay: number, base: number, hp: number, seed: number): Float32Array {
  const ratios = [1, 1.342, 1.2312, 1.6532, 1.9523, 2.1523];
  const out = new Float32Array(len);
  const rnd = noise(seed);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let v = 0;
    for (const r of ratios) v += Math.sign(Math.sin(2 * Math.PI * base * r * t));
    out[i] = (v / ratios.length * 0.7 + rnd() * 0.3) * exp(t, decay);
  }
  return highpass(out, sr, hp);
}

function tom(sr: number, f0: number, f1: number, decay: number, seed: number): Float32Array {
  const len = Math.round(sr * decay * 5);
  const out = new Float32Array(len);
  const rnd = noise(seed);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f = f1 + (f0 - f1) * exp(t, 0.04);
    phase += (2 * Math.PI * f) / sr;
    out[i] = Math.sin(phase) * exp(t, decay) + rnd() * 0.15 * exp(t, 0.01);
  }
  return out;
}

/** 샘플 하나를 합성한다. */
export function synthesize(name: KitSample, sr: number): Float32Array {
  const rnd = noise(name.length * 7919 + name.charCodeAt(0));
  const make = (sec: number) => new Float32Array(Math.round(sr * sec));
  let out: Float32Array;
  switch (name) {
    case 'kick': {
      out = make(0.45);
      let phase = 0;
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        const f = 48 + 110 * exp(t, 0.035);
        phase += (2 * Math.PI * f) / sr;
        out[i] = Math.sin(phase) * exp(t, 0.16) + rnd() * 0.25 * exp(t, 0.004);
      }
      break;
    }
    case 'snare':
    case 'snare-rimshot': {
      out = make(0.3);
      const nz = new Float32Array(out.length);
      for (let i = 0; i < nz.length; i++) nz[i] = rnd();
      highpass(nz, sr, 1500);
      let phase = 0;
      const rim = name === 'snare-rimshot';
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        phase += (2 * Math.PI * (rim ? 330 : 190)) / sr;
        out[i] = Math.sin(phase) * (rim ? 0.8 : 0.5) * exp(t, rim ? 0.03 : 0.05) + nz[i] * exp(t, rim ? 0.07 : 0.09) * (rim ? 1.2 : 1);
      }
      break;
    }
    case 'snare-cross-stick': {
      out = make(0.12);
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        out[i] = (Math.sin(2 * Math.PI * 1650 * t) * 0.6 + Math.sin(2 * Math.PI * 520 * t) * 0.4) * exp(t, 0.018) + rnd() * 0.3 * exp(t, 0.004);
      }
      break;
    }
    case 'hihat-closed':
      out = metal(sr, Math.round(sr * 0.09), 0.025, 410, 6500, 11);
      break;
    case 'hihat-open':
      out = metal(sr, Math.round(sr * 0.6), 0.22, 410, 6000, 12);
      break;
    case 'hihat-foot':
      out = metal(sr, Math.round(sr * 0.1), 0.03, 380, 5000, 13);
      for (let i = 0; i < out.length; i++) out[i] *= 1 - exp(i / sr, 0.006); // 부드러운 시작
      break;
    case 'ride': {
      out = metal(sr, Math.round(sr * 1.2), 0.45, 520, 4500, 14);
      lowpass(out, sr, 9000);
      break;
    }
    case 'ride-bell': {
      out = make(1.0);
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        out[i] = (Math.sin(2 * Math.PI * 1180 * t) + 0.6 * Math.sin(2 * Math.PI * 1771 * t) + 0.3 * Math.sin(2 * Math.PI * 2950 * t)) * exp(t, 0.35);
      }
      break;
    }
    case 'crash':
      out = metal(sr, Math.round(sr * 1.6), 0.6, 330, 3500, 15);
      break;
    case 'tom-high':
      out = tom(sr, 340, 230, 0.12, 21);
      break;
    case 'tom-mid':
      out = tom(sr, 260, 170, 0.14, 22);
      break;
    case 'tom-floor':
      out = tom(sr, 190, 110, 0.18, 23);
      break;
    case 'click':
    case 'click-high': {
      out = make(0.05);
      const f = name === 'click-high' ? 2000 : 1400;
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        out[i] = Math.sin(2 * Math.PI * f * t) * exp(t, 0.008);
      }
      break;
    }
    // 판정 피드백음(3.3): Perfect는 맑고 높은 두 음, Miss는 둔탁하고 낮은 음. 드럼 소리와 겹치지 않게 짧고 작다.
    case 'fb-perfect': {
      out = make(0.09);
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        out[i] = (Math.sin(2 * Math.PI * 2637 * t) + 0.6 * Math.sin(2 * Math.PI * 3520 * t)) * exp(t, 0.02);
      }
      break;
    }
    case 'fb-miss': {
      out = make(0.12);
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        out[i] = (Math.sin(2 * Math.PI * 130 * t) + 0.4 * Math.sin(2 * Math.PI * 185 * t)) * exp(t, 0.035);
      }
      break;
    }
    case 'woodblock': {
      out = make(0.12);
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        out[i] = (Math.sin(2 * Math.PI * 900 * t) + 0.5 * Math.sin(2 * Math.PI * 2430 * t)) * exp(t, 0.025);
      }
      break;
    }
  }
  return fadeTail(normalize(out), sr);
}
