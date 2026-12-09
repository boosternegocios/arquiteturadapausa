BEGIN;

ALTER TABLE public.notebook_assets
  ADD COLUMN storage_path text,
  ADD COLUMN file_name text,
  ADD COLUMN file_size bigint,
  ADD CONSTRAINT notebook_pdf_source CHECK (
    (storage_path IS NULL AND file_name IS NULL AND file_size IS NULL)
    OR (storage_path IS NOT NULL AND asset_url IS NULL
      AND storage_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.pdf$')
      AND file_name IS NOT NULL AND file_size IS NOT NULL AND file_size BETWEEN 1 AND 20971520)
  );
GRANT UPDATE(storage_path, file_name, file_size) ON public.notebook_assets TO authenticated;

INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('notebook-files', 'notebook-files', false, 20971520, ARRAY['application/pdf'])
ON CONFLICT(id) DO UPDATE SET public=false, file_size_limit=20971520, allowed_mime_types=ARRAY['application/pdf'];

CREATE FUNCTION public.can_read_notebook_file(p_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM notebook_assets a
    JOIN plan_enrollments e ON (e.plan_snapshot->'notebook_rules'->'crisis') @> to_jsonb(ARRAY[a.id])
    JOIN payment_orders o ON o.id=e.order_id
    WHERE a.storage_path=p_path AND e.user_id=auth.uid()
      AND e.status='active' AND o.status='approved' AND (e.ends_at IS NULL OR e.ends_at>now())
  );
$$;
REVOKE ALL ON FUNCTION public.can_read_notebook_file(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_notebook_file(text) TO authenticated;

CREATE POLICY notebook_files_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id='notebook-files' AND (
  EXISTS (SELECT 1 FROM public.admins WHERE email=auth.jwt()->>'email')
  OR public.can_read_notebook_file(name)
));
CREATE POLICY notebook_files_upload ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id='notebook-files'
  AND EXISTS (SELECT 1 FROM public.admins WHERE email=auth.jwt()->>'email')
  AND EXISTS (SELECT 1 FROM public.notebook_assets a WHERE name ~ ('^' || a.id::text || '/[0-9a-f-]{36}\.pdf$'))
);
-- Cleanup is limited to uploads that have not been attached to any notebook.
CREATE POLICY notebook_files_cleanup ON storage.objects FOR DELETE TO authenticated
USING (bucket_id='notebook-files'
  AND EXISTS (SELECT 1 FROM public.admins WHERE email=auth.jwt()->>'email')
  AND NOT EXISTS (SELECT 1 FROM public.notebook_assets WHERE storage_path=name)
);

CREATE FUNCTION public.validate_notebook_pdf_reference() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.storage_path IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM storage.objects WHERE bucket_id='notebook-files' AND name=NEW.storage_path
  ) THEN RAISE EXCEPTION 'Envie o PDF antes de vinculá-lo ao caderno.'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_notebook_pdf_reference BEFORE INSERT OR UPDATE OF storage_path
ON public.notebook_assets FOR EACH ROW EXECUTE FUNCTION public.validate_notebook_pdf_reference();

DROP FUNCTION public.get_crisis_notebooks(uuid);
CREATE FUNCTION public.get_crisis_notebooks(p_enrollment_id uuid)
RETURNS TABLE(id integer, title text, asset_url text, storage_path text, file_name text, file_size bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT a.id,a.title,a.asset_url,a.storage_path,a.file_name,a.file_size
  FROM plan_enrollments e
  JOIN payment_orders o ON o.id=e.order_id
  JOIN notebook_assets a ON (e.plan_snapshot->'notebook_rules'->'crisis') @> to_jsonb(ARRAY[a.id])
  WHERE e.id=p_enrollment_id AND e.user_id=auth.uid() AND e.status='active' AND o.status='approved'
    AND (e.ends_at IS NULL OR e.ends_at>now())
  ORDER BY a.id;
$$;
REVOKE ALL ON FUNCTION public.get_crisis_notebooks(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_crisis_notebooks(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
