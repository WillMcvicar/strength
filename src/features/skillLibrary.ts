// The Skill Library list and the Skill picker's search (FR-1.4, FR-1.5, DESIGN §7.13, D-49):
// search by name, filter by muscle (primary or secondary) and equipment, and show archived
// skills only when asked, which pickers never do.
import { useState } from 'react';

import type { Equipment, MuscleGroup, Skill } from '@/core/types';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { EQUIPMENT_LABEL, MUSCLE_LABEL } from './skillLabels';
import { useLiveQuery } from './useLiveQuery';

export interface SkillFilter {
  query: string;
  muscle: MuscleGroup | null;
  equipment: Equipment | null;
  showArchived?: boolean;
}

export interface SkillRowView {
  id: string;
  name: string;
  /** "Quads · Barbell". */
  detail: string;
  custom: boolean;
  archived: boolean;
  /** "Zercher squat, Quads, Barbell, Custom". */
  spoken: string;
}

export type SkillLibraryView =
  | { status: 'loading' }
  | { status: 'failed'; error: Error }
  | { status: 'ready'; skills: SkillRowView[] };

const row = (s: Skill): SkillRowView => {
  const parts = [MUSCLE_LABEL[s.muscleGroup], EQUIPMENT_LABEL[s.equipment]];
  const tags = [s.isCustom ? 'Custom' : null, s.isArchived ? 'Archived' : null].filter(
    (t): t is string => t !== null,
  );
  return {
    id: s.id,
    name: s.name,
    detail: parts.join(' · '),
    custom: s.isCustom,
    archived: s.isArchived,
    spoken: [s.name, ...parts, ...tags].join(', '),
  };
};

export async function readSkillLibrary(db: Db, filter: SkillFilter): Promise<SkillRowView[]> {
  const skills = await repositories(db).skills.search({
    query: filter.query,
    ...(filter.muscle ? { muscleGroup: filter.muscle } : {}),
    ...(filter.equipment ? { equipment: filter.equipment } : {}),
    includeArchived: filter.showArchived ?? false,
  });
  return skills.map(row);
}

/**
 * A new search or filter is a new read, so the list would blank on every keystroke. Instead the
 * last rows stay on screen until the new ones arrive.
 */
export function useSkillLibrary(filter: SkillFilter): SkillLibraryView {
  const { query, muscle, equipment, showArchived = false } = filter;
  const view = useLiveQuery(
    (db) => readSkillLibrary(db, { query, muscle, equipment, showArchived }),
    [query, muscle, equipment, showArchived],
  );
  // The last rows read (set during render: React's "adjust state when a prop changes" pattern).
  const [shown, setShown] = useState<SkillRowView[] | null>(null);
  if (view.status === 'ready' && view.data !== shown) setShown(view.data);
  if (view.status === 'ready') return { status: 'ready', skills: view.data };
  if (view.status === 'loading' && shown) return { status: 'ready', skills: shown };
  return view;
}
