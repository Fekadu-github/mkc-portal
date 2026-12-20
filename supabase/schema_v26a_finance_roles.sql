-- MKC Portal v26a: new roles for the Finance department.
-- RUN THIS FILE FIRST, ALONE, in the Supabase SQL editor. Then run schema_v26_finance.sql.
-- (PostgreSQL cannot use a new enum value in the same run that creates it.)
alter type public.app_role add value if not exists 'treasurer';
alter type public.app_role add value if not exists 'elder';
