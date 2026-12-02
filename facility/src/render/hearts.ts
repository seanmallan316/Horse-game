import * as THREE from 'three';

function heartTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ff5c8a';
  g.strokeStyle = '#4a2f1d';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(32, 56);
  g.bezierCurveTo(4, 38, 4, 12, 20, 10);
  g.bezierCurveTo(27, 9, 31, 14, 32, 19);
  g.bezierCurveTo(33, 14, 37, 9, 44, 10);
  g.bezierCurveTo(60, 12, 60, 38, 32, 56);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.7)';
  g.beginPath();
  g.ellipse(21, 21, 5, 3, -0.6, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A few cartoon hearts that float up from a happy horse (small pooled sprites). */
export class HeartPuffs {
  readonly group = new THREE.Group();
  private items: { s: THREE.Sprite; t: number; vx: number; vz: number; base: THREE.Vector3 }[] = [];

  constructor(count = 9) {
    const mat = new THREE.SpriteMaterial({ map: heartTexture(), transparent: true, depthWrite: false });
    for (let i = 0; i < count; i++) {
      const s = new THREE.Sprite(mat.clone());
      s.visible = false;
      s.renderOrder = 6;
      this.group.add(s);
      this.items.push({ s, t: 1, vx: 0, vz: 0, base: new THREE.Vector3() });
    }
  }

  emit(x: number, y: number, z: number, n = 3): void {
    let k = 0;
    for (const it of this.items) {
      if (it.t < 1 || k >= n) continue;
      it.t = -k * 0.18;
      it.base.set(x + (Math.random() - 0.5) * 0.5, y, z + (Math.random() - 0.5) * 0.5);
      it.vx = (Math.random() - 0.5) * 0.6;
      it.vz = (Math.random() - 0.5) * 0.6;
      k++;
    }
  }

  update(dt: number): void {
    for (const it of this.items) {
      if (it.t >= 1) {
        it.s.visible = false;
        continue;
      }
      it.t += dt / 1.6;
      const t = Math.max(0, it.t);
      it.s.visible = it.t > 0;
      it.s.position.set(it.base.x + it.vx * t + Math.sin(t * 9) * 0.08, it.base.y + t * 1.4, it.base.z + it.vz * t);
      const sc = 0.45 * Math.min(1, t * 5) * (1 - t * 0.3);
      it.s.scale.set(sc, sc, sc);
      (it.s.material as THREE.SpriteMaterial).opacity = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    }
  }
}
