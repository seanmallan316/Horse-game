import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '@fontsource/fredoka/latin-600.css';
import './ui/styles.css';
import { S } from './ui/strings';
import { Game } from './game';
import { assets } from './assets/assets';

async function boot(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;
  const loading = document.createElement('div');
  loading.className = 'loading-screen';
  loading.innerHTML = `<div class="loading-card"><div class="loading-horse"></div><h1>${S.gameTitle}</h1><p data-k="msg">Getting the ponies ready...</p><div class="loading-bar"><i></i></div></div>`;
  app.appendChild(loading);
  const bar = loading.querySelector('.loading-bar > i') as HTMLElement;
  await assets.load('./models/', (done, total) => {
    bar.style.width = `${total ? (done / total) * 100 : 100}%`;
  });
  try {
    const game = new Game(app);
    game.start();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="loading-screen"><div class="loading-card"><h1>${S.gameTitle}</h1><p>Oh no! This game needs WebGL, and this browser can't do it.</p></div></div>`;
    return;
  }
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 600);
}

void boot();
