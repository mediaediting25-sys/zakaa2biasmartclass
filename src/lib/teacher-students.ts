import { queryOptions } from "@tanstack/react-query";

import { untyped } from "@/lib/center-catalog";

export type TeacherStudentCount = { teacher_id: string; students: number };

/**
 * Students per teacher for every card on a page, in one call.
 * The number comes from public.teacher_student_counts (migration 0051): distinct students enrolled in the
 * teacher's courses, so a student in two of his courses counts once. A teacher with no enrollments has no row
 * and is treated as zero by the caller.
 */
export function teacherStudentCountsOptions(teacherIds: string[]) {
  return queryOptions({
    queryKey: ["teacher-student-counts", teacherIds],
    enabled: teacherIds.length > 0,
    staleTime: 60_000,
    queryFn: async (): Promise<Map<string, number>> => {
      const { data, error } = await untyped.rpc("teacher_student_counts", { _teacher_ids: teacherIds });
      if (error) throw error;
      const rows = (data ?? []) as TeacherStudentCount[];
      return new Map(rows.map((r) => [r.teacher_id, Number(r.students) || 0]));
    },
  });
}
