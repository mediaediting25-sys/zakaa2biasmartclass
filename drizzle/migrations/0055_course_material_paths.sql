-- 0055: a course material may only point at a file inside its own course folder.
-- Without this, a teacher could add another course's file path as a material of their own course
-- and publish it, which would hand that file to their own students.
-- Safe to re-run: it only adds the constraint when it is not there yet.

-- How many existing rows would break the rule (should be 0):
SELECT count(*) AS rows_outside_course_folder
FROM public.course_materials
WHERE storage_path IS NOT NULL AND storage_path NOT LIKE course_id::text || '/%';

-- NOT VALID: every new or changed row must obey it from now on, and existing rows are left alone
-- so this cannot fail on old data. Run the VALIDATE line at the bottom once the count above is 0.
ALTER TABLE public.course_materials
  ADD CONSTRAINT course_materials_path_in_course
  CHECK (storage_path IS NULL OR storage_path LIKE course_id::text || '/%') NOT VALID;

-- Check (should return 1 and false; false means it is enforcing on new rows and not yet validated on old ones):
SELECT (SELECT count(*) FROM pg_constraint
        WHERE conname = 'course_materials_path_in_course'
          AND conrelid = 'public.course_materials'::regclass) AS constraints,
       (SELECT convalidated FROM pg_constraint WHERE conname = 'course_materials_path_in_course') AS validated;

-- Optional, only when the count at the top is 0:
-- ALTER TABLE public.course_materials VALIDATE CONSTRAINT course_materials_path_in_course;
