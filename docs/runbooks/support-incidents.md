# Support & incident runbook

## Channels
- Discord community (front door): #general-support, #bug-reports,
  #feature-requests with pinned templates + Stone Credits rewards.
- In-product feedback: Settings -> Feedback triage (open/triaged/done)
  in the internal Stone AIO workspace. Discord items that matter get
  logged into Stone AIO the same day (dogfooding rule).
- Support/legal email: PENDING Jack supply. Until then Discord +
  in-product feedback are the honest support paths; do not publish
  an unmonitored address.

## Severity
- S1 (data loss, cross-workspace leak, billing wrong-charge, auth
  bypass, prod down): stop, fix/rollback first, tell Jack immediately,
  post in Discord #announcements once facts are known.
- S2 (core loop broken for many: capture/inbox/booking/AI down):
  same-day fix; workaround posted in #general-support.
- S3 (single workspace/feature degraded): triage within 2 business
  days; honest status reply in thread.
- S4 (cosmetic/idea): backlog, Stone Credits when shipped.

## Common operations
- Extend/revoke beta access: Settings -> Beta Access (Admin),
  extend 7/14/30 with reason (audited) or revoke grant/link.
- Failed Stripe webhook: check Stripe dashboard delivery + server
  logs by request-id; replay from Stripe (handler is idempotent);
  verify entitlement in Billing + workspace plan.
- Rotate a key: set new value in host secrets, restart, verify
  health + one real call, revoke old key at provider. Never rotate
  CHANNEL_ENCRYPTION_KEY casually — it orphans stored channel
  credentials (reconnect Gmail after).
- AI misbehaving/cost spike: AI_KILL_SWITCH=true + restart; check
  [AI-COST]/[AI-COST-ALERT] logs; daily caps per workspace.
- Email not sending: check Gmail connection state, REDIS_URL vs
  in-process queue warning at boot, campaign recipient statuses
  (deferred vs failed), suppression list.

## Status communication
Discord #announcements for S1/S2: what broke, who is affected,
workaround, next update time. No silent fixes for trust bugs —
close the loop in the original thread (Stone Credits promise).
