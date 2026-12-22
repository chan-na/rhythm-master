import './style.css';

const app = document.querySelector<HTMLElement>('#app');

if (app) {
  app.innerHTML = `
    <section class="card">
      <h1>RhythmMaster</h1>
      <p class="lead">드럼 악보를 읽고, 파트마다 정확한 박자에 쳐서 그루브를 익히는 연습 앱이에요.</p>
      <p class="status">지금은 준비 중이에요.</p>
      <p class="build">빌드 ${__BUILD_TIME__}</p>
    </section>
  `;
}
