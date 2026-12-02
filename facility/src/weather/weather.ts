import type { Ctx } from '../core/context';
import { clamp } from '../core/rng';
import type { WeatherKind } from '../core/types';
import { S } from '../ui/strings';

export const WEATHER_LABEL: Record<WeatherKind, string> = { clear: S.weather.clear, overcast: S.weather.overcast, rain: S.weather.rain };

/** Set weather manually (disables the automatic cycle) or switch to the automatic cycle. */
export function setWeather(ctx: Ctx, kind: WeatherKind | 'auto'): void {
  const w = ctx.state.weather;
  if (kind === 'auto') {
    w.auto = true;
    w.until = ctx.state.minutes + 60;
  } else {
    w.auto = false;
    w.kind = kind;
  }
  ctx.bus.emit('weather', undefined);
}

/** Cycle used by the HUD button: Clear -> Overcast -> Rain -> Auto -> Clear. */
export function cycleWeather(ctx: Ctx): void {
  const w = ctx.state.weather;
  if (w.auto) setWeather(ctx, 'clear');
  else if (w.kind === 'clear') setWeather(ctx, 'overcast');
  else if (w.kind === 'overcast') setWeather(ctx, 'rain');
  else setWeather(ctx, 'auto');
}

function pickNext(ctx: Ctx): void {
  const w = ctx.state.weather;
  const r = ctx.rand();
  const from = w.kind;
  let next: WeatherKind;
  if (from === 'clear') next = r < 0.6 ? 'clear' : r < 0.85 ? 'overcast' : 'rain';
  else if (from === 'overcast') next = r < 0.4 ? 'clear' : r < 0.65 ? 'overcast' : 'rain';
  else next = r < 0.45 ? 'overcast' : r < 0.75 ? 'rain' : 'clear';
  w.kind = next;
  w.until = ctx.state.minutes + (3 + ctx.rand() * 7) * 60;
  ctx.bus.emit('weather', undefined);
}

/** Smooth weather parameters, wetness and pasture health. */
export function updateWeather(ctx: Ctx, simMin: number): void {
  const st = ctx.state;
  const w = st.weather;
  if (w.auto && st.minutes >= w.until) pickNext(ctx);
  const tCloud = w.kind === 'clear' ? 0 : 1;
  const tRain = w.kind === 'rain' ? 1 : 0;
  const k = Math.min(1, simMin / 35);
  w.cloud += (tCloud - w.cloud) * k;
  w.rain += (tRain - w.rain) * k;
  if (w.rain > 0.05) w.wetness = clamp(w.wetness + w.rain * simMin / 70, 0, 1);
  else w.wetness = clamp(w.wetness - (simMin / 260) * (1 - w.cloud * 0.6), 0, 1);
  // rain waters the pastures; long dry spells slowly brown them
  st.pastureHealth = clamp(st.pastureHealth + w.rain * simMin * 0.035 - simMin * 0.0035, 0, 100);
}
