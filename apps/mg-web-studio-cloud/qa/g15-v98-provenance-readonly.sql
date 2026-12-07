-- G15 V98 provenance preflight; READ-ONLY; fixed project selection is an
-- operator/connectored responsibility: MG WEB STUDIO AUTH QA tbfhiqkivsoeuudlpkgi.
-- Counts only. Never select identities, raw JWT, session IDs, secrets,
-- factor IDs, email addresses, codes, challenge payloads, or receipts.
-- This is a historical snapshot, NOT a V98 trusted assurance adapter.
SELECT
  current_database() AS database_name,
  pg_is_in_recovery() AS replica,
  (SELECT count(*) FROM auth.users) AS auth_user_count,
  (SELECT count(*) FROM auth.mfa_factors
   WHERE factor_type = 'totp' AND status = 'verified') AS verified_totp_factor_count,
  (SELECT count(*) FROM auth.mfa_factors
   WHERE factor_type = 'totp' AND status = 'unverified') AS pending_totp_factor_count,
  (SELECT count(*) FROM auth.mfa_challenges c
   JOIN auth.mfa_factors f ON f.id = c.factor_id
   WHERE c.verified_at IS NOT NULL
     AND f.factor_type = 'totp' AND f.status = 'verified') AS verified_challenge_count,
  (SELECT count(*) FROM auth.sessions) AS primary_session_row_count,
  (SELECT count(*) FROM auth.sessions WHERE aal='aal2') AS aal2_session_row_count,
  (SELECT count(*) FROM auth.mfa_amr_claims) AS amr_claim_row_count;
