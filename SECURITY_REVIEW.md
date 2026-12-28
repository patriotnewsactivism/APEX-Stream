# Security Review

This is a working checklist of the current APEX-Stream security posture. It is **not** an approval, certification, or sign-off. Live Cloud Run, Identity Platform, Cloud KMS, and GCS retention have not been verified from this repository's CI.

## Status

| Area | Status | Notes |
|---|---|---|
| Cloud Run deploy target | Fail-closed | Release requires `APEX_STREAM_DEPLOY_ENABLED=true` and a dedicated `APEX_STREAM_CLOUD_RUN_SERVICE`. Service name `apex` is refused. |
| Operator authentication | Implemented, live-unverified | Identity Platform / Firebase `verifyIdToken()`. Roles come from custom claims. |
| Authorisation | Implemented | Deny-wins RBAC. Nobody holds `evidence:delete`. |
| CORS | Fail-closed | Credentialed CORS requires explicit `DASHBOARD_ORIGIN` values. `*` is rejected and does not reflect arbitrary origins. |
| Rate limiting | Implemented | General API default 300 rpm per IP. `/api/beast*` uses a stricter bucket (default 10 rpm). Rate limiting runs before authentication so unauthenticated floods are counted. |
| Boolean env parsing | Fixed | `DATABASE_CA_REQUIRED=false` is parsed as false. Shared `parseEnvBoolean` is used by orchestrator config, Postgres executor creation, and Warden. |
| Sentinel concurrency | Implemented | `SentinelLauncher.launch()` serialises launches and caps concurrent watches at 2, including list-after-write lag. |
| Evidence immutability | Implemented, live-unverified | API refuses deletion and writes an audit event. Storage retention lock still needs live GCS verification. |
| Audit chain | Implemented | Append-only hash chain; `GET /api/audit/verify` recomputes it. |
| Secrets in logs | Implemented | Logger redacts keys matching secret/token/credential patterns. |
| Apex event feed | Implemented, optional | One-way HMAC-SHA256 POST of `anomaly.detected` and `comment.flagged` to `APEX_INGEST_WEBHOOK_URL`. Unset URL is a no-op. Delivery failure does not block the local event/evidence record. |
| Dependency / workflow secrets | Unchanged | Disabled deploy workflows and repository secrets were not modified. |

## Checklist

- [x] Fail closed when `DASHBOARD_ORIGIN` is missing or `*` while credentials are enabled
- [x] Parse boolean environment variables without treating the string `"false"` as true
- [x] Enforce a stricter Beast-mode rate limit than general API traffic
- [x] Cap concurrent Sentinel launches at 2 under concurrency
- [x] Keep evidence deletion denied at the API
- [x] Keep Cloud Run deployment gated and forbidden from targeting service `apex`
- [x] Emit Apex ingest events only over a signed request, and only when configured
- [ ] Verify Identity Platform tokens and custom role claims against a live project
- [ ] Verify GCS Object Retention Lock on the evidence bucket
- [ ] Verify Cloud Run Jobs execution naming for Sentinel
- [ ] Provision a dedicated APEX-Stream Cloud Run service before enabling deploy
- [ ] Provision a rotatable `APEX_INGEST_WEBHOOK_SECRET` shared only with Apex ingest

## Out of scope for this review

This document does not claim production readiness of the full agent fleet. `/health` still proves orchestrator/database reachability only. See `docs/PRODUCTION_OPERATIONS.md` for the remaining live-verification items.
