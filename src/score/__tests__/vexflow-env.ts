// 테스트용: happy-dom에는 글자 폭을 재는 canvas가 없어 VexFlow가 음표·기호 폭을 0으로 잰다.
// @napi-rs/canvas에 VexFlow가 쓰는 글꼴을 등록해 실제 브라우저와 같은 폭으로 조판하게 한다.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { GlobalFonts, createCanvas } from '@napi-rs/canvas';
import { Element } from 'vexflow/bravura';

const require = createRequire(import.meta.url);
let ready = false;

export function setupVexflowMeasurement(): void {
  if (ready) return;
  const dir = require.resolve('vexflow').replace(/build\/cjs\/vexflow\.js$/, 'build/esm/src/fonts/');
  for (const [file, family] of [['bravura.js', 'Bravura'], ['academico.js', 'Academico']] as const) {
    const src = readFileSync(dir + file, 'utf8');
    const b64 = /base64,([A-Za-z0-9+/=]+)/.exec(src)?.[1];
    if (b64) GlobalFonts.register(Buffer.from(b64, 'base64'), family);
  }
  Element.setTextMeasurementCanvas(createCanvas(300, 150) as unknown as HTMLCanvasElement);
  ready = true;
}
