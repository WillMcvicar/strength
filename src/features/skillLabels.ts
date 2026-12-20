// Plain-word names for the Skill Library's values (FR-1.1, FR-1.2, FR-1.8, DESIGN §7.13), in the
// order the editor and the filters list them.
import type { Equipment, LoadConvention, MuscleGroup, TrackingType } from '@/core/types';

export const MUSCLE_LABEL = {
  chest: 'Chest',
  upper_back: 'Upper back',
  lats: 'Lats',
  shoulders: 'Shoulders',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearms: 'Forearms',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  calves: 'Calves',
  abs: 'Abs',
  lower_back: 'Lower back',
  cardio: 'Cardio',
} as const satisfies Record<MuscleGroup, string>;

export const EQUIPMENT_LABEL = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  kettlebell: 'Kettlebell',
  machine: 'Machine',
  cable: 'Cable',
  bodyweight: 'Bodyweight',
  band: 'Band',
  cardio_machine: 'Cardio machine',
  other: 'Other',
} as const satisfies Record<Equipment, string>;

export const TRACKING_LABEL = {
  weight_reps: 'Weight and reps',
  reps_only: 'Reps only',
  bodyweight_plus_load: 'Bodyweight plus load',
  time: 'Time',
  completion_only: 'Done or not',
} as const satisfies Record<TrackingType, string>;

export const CONVENTION_LABEL = {
  total: 'Total',
  per_side: 'Per side',
} as const satisfies Record<LoadConvention, string>;

export const MUSCLE_GROUPS = Object.keys(MUSCLE_LABEL) as MuscleGroup[];
export const EQUIPMENT = Object.keys(EQUIPMENT_LABEL) as Equipment[];
export const TRACKING_TYPES = Object.keys(TRACKING_LABEL) as TrackingType[];
