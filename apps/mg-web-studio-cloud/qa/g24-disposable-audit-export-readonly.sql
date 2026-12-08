-- G24 SELECT-only disposable QA fixture export. Never run in hosted Supabase.
-- Source rows remain local to the throwaway PG17 process; fixture UUID only.
SELECT COALESCE(json_agg(json_build_object(
    'changeId', change_id::text,
    'subject', subject::text,
    'organizationId', organization_id::text,
    'siteId', site_id::text,
    'actor', database_actor::text,
    'operation', operation::text,
    'previousSubject', old_subject::text,
    'previousOrganizationId', old_organization_id::text,
    'previousSiteId', old_site_id::text,
    'previousActive', old_active,
    'currentActive', new_active,
    'previousActions', old_allowed_actions,
    'currentActions', new_allowed_actions,
    'previousNotBeforeUs', CASE WHEN old_not_before IS NULL THEN NULL ELSE round(extract(epoch FROM old_not_before)*1000000)::bigint::text END,
    'currentNotBeforeUs', CASE WHEN new_not_before IS NULL THEN NULL ELSE round(extract(epoch FROM new_not_before)*1000000)::bigint::text END,
    'previousNotAfterUs', CASE WHEN old_not_after IS NULL THEN NULL ELSE round(extract(epoch FROM old_not_after)*1000000)::bigint::text END,
    'currentNotAfterUs', CASE WHEN new_not_after IS NULL THEN NULL ELSE round(extract(epoch FROM new_not_after)*1000000)::bigint::text END,
    'previousRevokedUs', CASE WHEN old_revoked_at IS NULL THEN NULL ELSE round(extract(epoch FROM old_revoked_at)*1000000)::bigint::text END,
    'currentRevokedUs', CASE WHEN new_revoked_at IS NULL THEN NULL ELSE round(extract(epoch FROM new_revoked_at)*1000000)::bigint::text END,
    'observedAtUs', round(extract(epoch FROM recorded_at)*1000000)::bigint::text
) ORDER BY change_id), '[]'::json)::text
FROM mg_qa_owner_permissions.owner_change_audit
WHERE subject='77777777-7777-4777-8777-777777777777'::uuid;
