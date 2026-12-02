import type { Ctx } from './context';
import type { Horse, Staff, Structure, StructureKind } from './types';

/** Read-only helpers shared by systems (no mutation). */
export function structureById(ctx: Ctx, id: number): Structure | undefined {
  return ctx.state.structures.find((s) => s.id === id);
}

export function structuresOf(ctx: Ctx, kind: StructureKind): Structure[] {
  return ctx.state.structures.filter((s) => s.kind === kind);
}

export function hasKind(ctx: Ctx, kind: StructureKind): boolean {
  return ctx.state.structures.some((s) => s.kind === kind);
}

export function horseInStall(ctx: Ctx, structureId: number, stall: number): Horse | undefined {
  return ctx.state.horses.find((h) => h.stableId === structureId && h.stall === stall);
}

/** Trainer currently coaching at a venue (highest skill wins). */
export function trainerAt(ctx: Ctx, venueId: number): Staff | undefined {
  let best: Staff | undefined;
  for (const s of ctx.state.staff) {
    if (s.role === 'trainer' && s.task === 'working' && s.job?.kind === 'coach' && s.job.targetId === venueId) {
      if (!best || s.skill > best.skill) best = s;
    }
  }
  return best;
}

export function bestSkill(ctx: Ctx, role: Staff['role']): number {
  return ctx.state.staff.reduce((m, s) => (s.role === role ? Math.max(m, s.skill) : m), 0);
}

export function isPregnant(ctx: Ctx, h: Horse): boolean {
  return ctx.state.pregnancies.some((p) => p.mareId === h.id);
}
