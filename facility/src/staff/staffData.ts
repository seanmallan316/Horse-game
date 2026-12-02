import type { StaffRole, StaffSpec } from '../core/types';
import { S } from '../ui/strings';

const FIRST = ['Ellie', 'Tom', 'Priya', 'Callum', 'Rosa', 'Hamish', 'Nia', 'Dev', 'Maeve', 'Owen', 'Freya', 'Luca', 'Imogen', 'Sam', 'Aisha', 'Rory', 'Beatrix', 'Kofi', 'Isla', 'Mateo'];
const LAST = ['Hart', 'Doyle', 'Patel', 'McLeod', 'Alvarez', 'Brennan', 'Okoye', 'Fraser', 'Lund', 'Price', 'Kerr', 'Moreno', 'Walsh', 'Byrne', 'Novak', 'Quinn'];

export const ROLE_INFO: Record<StaffRole, { title: string; plural: string; blurb: string }> = S.roles;

export function wageFor(role: StaffRole, skill: number): number {
  if (role === 'groom') return 70 + skill * 22;
  if (role === 'trainer') return 120 + skill * 40;
  return 170 + skill * 55;
}

/** Work-speed / effect multiplier for a skill level 1..5 (0.7 .. 1.3). */
export const effectiveness = (skill: number): number => 0.55 + skill * 0.15;

export function staffCandidates(rand: () => number, week: number): StaffSpec[] {
  const out: StaffSpec[] = [];
  const roles: StaffRole[] = ['groom', 'groom', 'trainer', 'trainer', 'vet', 'vet'];
  for (const role of roles) {
    const skill = Math.max(1, Math.min(5, Math.round(1 + rand() * 3.2 + Math.min(1, week * 0.1) * rand())));
    out.push({
      name: `${FIRST[Math.floor(rand() * FIRST.length)]} ${LAST[Math.floor(rand() * LAST.length)]}`,
      role,
      skill,
      wage: wageFor(role, skill),
    });
  }
  return out;
}
