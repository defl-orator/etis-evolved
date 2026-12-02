import type { ISubjectMarks } from './models/index.ts';

export interface GradeTarget {
  label: string;
  threshold: number;
  pointsNeeded: number;
  achieved: boolean;
}

/**
 * Расчёт баллов до следующей оценки/зачёта (идея из etis-reborn).
 */
export function getPointsToNextGrades(subject: ISubjectMarks): GradeTarget[] {
  const thresholds = subject.isCredit
    ? [{ label: 'Зачёт', threshold: 41 }]
    : [
        { label: '3 (Удовл.)', threshold: 41 },
        { label: '4 (Хорошо)', threshold: 61 },
        { label: '5 (Отлично)', threshold: 81 },
      ];

  return thresholds.map(({ label, threshold }) => ({
    label,
    threshold,
    pointsNeeded: Math.max(0, Math.round((threshold - subject.totalPoints) * 10) / 10),
    achieved: subject.totalPoints >= threshold,
  }));
}

/**
 * Расчёт примерного GPA по 5-балльной шкале на основе текущих баллов.
 */
export function calculateEstimatedGpa(subjects: ISubjectMarks[]): number {
  const graded = subjects.filter((s) => !s.isCredit);
  if (graded.length === 0) return 0;

  const sum = graded.reduce((acc, s) => {
    if (s.totalPoints >= 81) return acc + 5;
    if (s.totalPoints >= 61) return acc + 4;
    if (s.totalPoints >= 41) return acc + 3;
    return acc + 2;
  }, 0);

  return Math.round((sum / graded.length) * 100) / 100;
}
