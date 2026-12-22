-- MKC Portal v30a: new "member" role for self-service sign-in.
-- RUN THIS FILE FIRST, ALONE, in the Supabase SQL editor. Then run schema_v30_members_checkin.sql.
alter type public.app_role add value if not exists 'member';
