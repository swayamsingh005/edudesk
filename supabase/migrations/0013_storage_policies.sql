-- =====================================================================
-- EduDesk 0013 — Private storage buckets and tenant-scoped policies
--
-- Two private buckets. Object paths always begin with the institute id:
--     institute-assets/<institute_id>/logo.png
--     student-docs/<institute_id>/<student_id>/<file>
-- so the first path segment is the tenant key every policy checks.
-- Nothing is public: files are served through short-lived signed URLs.
--
-- Wrapped in a guard so the migration is a no-op on a plain PostgreSQL
-- cluster (used by the automated security tests), where the Supabase
-- `storage` schema does not exist.
-- =====================================================================

do $outer$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'storage schema absent (non-Supabase target) — skipping storage policies';
    return;
  end if;

  -- Private buckets, created idempotently.
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values
    ('institute-assets', 'institute-assets', false, 5242880,
      array['image/png','image/jpeg','image/webp','image/svg+xml']),
    ('student-docs', 'student-docs', false, 10485760,
      array['image/png','image/jpeg','application/pdf'])
  on conflict (id) do update
    set public = false,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  execute $pol$
    drop policy if exists institute_assets_read on storage.objects;
    create policy institute_assets_read on storage.objects for select to authenticated
    using (
      bucket_id = 'institute-assets'
      and app.has_membership(nullif(split_part(name, '/', 1), '')::uuid)
    );

    drop policy if exists institute_assets_write on storage.objects;
    create policy institute_assets_write on storage.objects for insert to authenticated
    with check (
      bucket_id = 'institute-assets'
      and app.is_owner(nullif(split_part(name, '/', 1), '')::uuid)
      and app.has_permission(nullif(split_part(name, '/', 1), '')::uuid, 'institute.manage')
    );

    drop policy if exists institute_assets_update on storage.objects;
    create policy institute_assets_update on storage.objects for update to authenticated
    using (
      bucket_id = 'institute-assets'
      and app.is_owner(nullif(split_part(name, '/', 1), '')::uuid)
    );

    drop policy if exists institute_assets_delete on storage.objects;
    create policy institute_assets_delete on storage.objects for delete to authenticated
    using (
      bucket_id = 'institute-assets'
      and app.is_owner(nullif(split_part(name, '/', 1), '')::uuid)
    );

    -- Student documents: the owner of that institute, or a verified
    -- parent of the student named in the second path segment.
    drop policy if exists student_docs_read on storage.objects;
    create policy student_docs_read on storage.objects for select to authenticated
    using (
      bucket_id = 'student-docs'
      and (
        app.is_owner(nullif(split_part(name, '/', 1), '')::uuid)
        or app.is_parent_of(nullif(split_part(name, '/', 2), '')::uuid)
      )
    );

    drop policy if exists student_docs_write on storage.objects;
    create policy student_docs_write on storage.objects for insert to authenticated
    with check (
      bucket_id = 'student-docs'
      and app.is_owner(nullif(split_part(name, '/', 1), '')::uuid)
      and app.has_permission(nullif(split_part(name, '/', 1), '')::uuid, 'student.manage')
    );

    drop policy if exists student_docs_modify on storage.objects;
    create policy student_docs_modify on storage.objects for update to authenticated
    using (
      bucket_id = 'student-docs'
      and app.is_owner(nullif(split_part(name, '/', 1), '')::uuid)
    );

    drop policy if exists student_docs_delete on storage.objects;
    create policy student_docs_delete on storage.objects for delete to authenticated
    using (
      bucket_id = 'student-docs'
      and app.is_owner(nullif(split_part(name, '/', 1), '')::uuid)
    );
  $pol$;

  raise notice 'EduDesk storage buckets and policies applied';
end
$outer$;
