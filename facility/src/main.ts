import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '@fontsource/fredoka/latin-600.css';
import './ui/styles.css';
import { S } from './ui/strings';
import { ICONS } from './ui/icons';
import type { Game } from './game';
import { assets } from './assets/assets';

async function boot(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;
  const loading = document.createElement('div');
  loading.className = 'loading-screen';
  loading.innerHTML = `<div class="loading-card"><div class="loading-horse">${ICONS.horse}</div><h1>${S.gameTitle}</h1><p data-k="msg">${S.loading.tips[0]}</p><div class="loading-bar"><i></i></div><b class="loading-pct" data-k="pct">0%</b></div>`;
  app.appendChild(loading);
  const bar = loading.querySelector('.loading-bar > i') as HTMLElement;
  const sounds = soundPreload();
  const pct = loading.querySelector('[data-k="pct"]') as HTMLElement;
  const tip = loading.querySelector('[data-k="msg"]') as HTMLElement;
  const tips = S.loading.tips;
  let tipI = 0;
  const tipTimer = window.setInterval(() => (tip.textContent = tips[++tipI % tips.length]), 1800);
  // the game code (a separate chunk) and the 3D models download side by side
  let codeDone = 0;
  let modelDone = 0;
  const show = (): void => {
    const p = Math.round(codeDone * 30 + modelDone * 70);
    bar.style.width = `${p}%`;
    pct.textContent = `${p}%`;
  };
  const code = import('./game').then((m) => {
    codeDone = 1;
    show();
    return m;
  });
  await assets.load('./models/', (done, total) => {
    modelDone = total ? done / total : 1;
    show();
  });
  const { Game } = await code;
  window.clearInterval(tipTimer);
  try {
    const game = new Game(app);
    void sounds.then((fn) => fn(game));
    game.start();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="loading-screen"><div class="loading-card"><h1>${S.gameTitle}</h1><p>Oh no! This game needs WebGL, and this browser can't do it.</p></div></div>`;
    return;
  }
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 600);
}

/** Fetch the sample files while models load; hand them to the game's audio engine afterwards. */
function soundPreload(): Promise<(g: Game) => void> {
  return Promise.resolve((g: Game) => void g.audio.preload('./audio/'));
}

void boot();
