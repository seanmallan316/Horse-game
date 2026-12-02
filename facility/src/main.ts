import './ui/styles.css';
import { Game } from './game';

function boot(): void {
  const app = document.getElementById('app');
  if (!app) return;
  try {
    const game = new Game(app);
    game.start();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#24150c;color:#f4ecd9;font-family:Georgia,serif;text-align:center;padding:24px">
      <div><h1 style="color:#e3c178;font-weight:normal">Meadowbrook Equestrian</h1><p>This game needs WebGL, which is not available in this browser.</p></div></div>`;
  }
}

boot();
