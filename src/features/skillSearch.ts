// The Skill picker's list (DESIGN §7.1 sheets, FR-1.4, FR-9.4): unarchived skills matching the
// query and filters, in name order. Archived skills are never offered (FR-1.5).
import { useSkillLibrary, type SkillFilter, type SkillRowView } from './skillLibrary';

export type SkillOption = SkillRowView;

export function useSkillSearch(
  query: string,
  filter: Pick<SkillFilter, 'muscle' | 'equipment'> = { muscle: null, equipment: null },
): SkillOption[] | null {
  const view = useSkillLibrary({ query, ...filter, showArchived: false });
  return view.status === 'ready' ? view.skills : null;
}
