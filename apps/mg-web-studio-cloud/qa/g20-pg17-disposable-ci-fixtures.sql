-- CI-ONLY fixtures. Everything here is synthetic in the disposable container.
-- No actual users, passwords or owner permissions are created in Supabase QA.
ALTER ROLE mg_qa_owner_reader WITH PASSWORD 'g20-ci-synthetic-reader-only';

INSERT INTO mg_qa_owner_permissions.site_owner_bindings
 (subject,organization_id,site_id,"role",allowed_actions,active,not_before,not_after,revoked_at)
VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'OWNER',ARRAY['publish','members'],true,now()-interval '1 day',now()+interval '1 day',null),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'OWNER',ARRAY['billing'],true,now()-interval '1 day',now()+interval '1 day',null),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  'OWNER',ARRAY['publish'],false,now()-interval '2 days',null,now()-interval '1 day'),
 ('11111111-1111-4111-8111-111111111111',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'OWNER',ARRAY['publish'],true,now()+interval '1 day',null,null),
 ('22222222-2222-4222-8222-222222222222',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'OWNER',ARRAY['publish'],true,now()-interval '3 days',now()-interval '1 day',null);
