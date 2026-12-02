# Email delivery worker

The API saves email requests in PostgreSQL; a separate Nest application context delivers them over SMTP. Run the migration before starting either process, then run **both** processes with the same database, SMTP settings, and link URLs. The API does not send email itself.

- Development: run `npm run dev` for the API and `npm run worker:dev` in a second terminal. Both scripts compile TypeScript and restart their own process after successful builds. The worker runs compiled JavaScript, not the `.ts` entry point: this NodeNext ESM project uses `.js` import specifiers that do not resolve against uncompiled source files.
- Production: run `npm run build`, then run `npm start` and `npm run worker` as separately supervised processes. `npm run worker` does not rebuild or watch for changes.

## Events and responses

| Event | Job | HTTP behavior |
| --- | --- | --- |
| `POST /auth/register` | `verification` | Creates the user and queues mail; returns 201 once queued. A queue write failure returns 503 and leaves the user unverified. SMTP failure occurs later and cannot change the response. |
| `POST /auth/resend-verification` | `resend` | Returns the same acknowledgment for unknown or known addresses; the worker applies the existing verified-user check, 60-second cooldown, and five-per-day limit. |
| `POST /auth/forgot-password` | `password_reset` | Returns 202 after queueing. The worker checks whether the account is verified, then applies its cooldown and daily cap before sending. Existing IP rate limiting remains on the HTTP route. |

`POST /auth/reset-password` and `POST /auth/change-password` do not send additional notifications. Their existing session and token invalidation behavior is unchanged.

## Delivery and failure behavior

`email_jobs` contains the job kind, destination address, optional user ID, timestamps, attempt count, and status. It **never contains a link or raw token**. The worker issues a fresh token immediately before SMTP delivery. If SMTP rejects a message, the worker invalidates that token. Permanent SMTP errors (5xx) fail the job; other failures retry at most twice, after 2 and 4 seconds. Reset-token issuance attempts, including failed deliveries, still count toward the daily limit. A worker restart does not lose pending jobs.

Workers atomically claim one job using `FOR UPDATE SKIP LOCKED`. A processing job whose 60-second lease expires can be reclaimed after a worker crash. Sending is **at least once**, not exactly once: a crash after SMTP accepts a message but before job completion may result in another email with a different link. Single-use token checks still apply. If SMTP is down or no worker is running, requests can succeed while email remains pending; monitor the queue rather than interpreting HTTP success as delivery.

The worker drains claimed work before exiting on SIGTERM/SIGINT. SMTP timeouts are configured in `EmailService` and should stay shorter than the job lease. When changing delivery timeouts, adjust the lease accordingly. Run multiple worker processes if needed; each polls every 250 ms when idle.

## Operations

Inspect status without exposing addresses or tokens:

```sql
SELECT kind, status, count(*) FROM email_jobs GROUP BY kind, status ORDER BY kind, status;
SELECT id, kind, attempts, created_at, finished_at FROM email_jobs WHERE status = 'failed' ORDER BY id DESC LIMIT 20;
```

Investigate failed jobs and SMTP configuration before manually requeueing. A resend or forgot-password request can also create a new job, subject to rate limits. Periodically prune old terminal jobs (retain as long as needed for incident investigation):

```sql
DELETE FROM email_jobs WHERE status IN ('completed', 'failed') AND finished_at < now() - interval '7 days';
```

The queue contains email addresses, so restrict database access and retention. Logs include job IDs and attempt counts, but should never include addresses, raw tokens, SMTP message bodies, or full exception objects from delivery failures.

Run `npm run lint` and `npm test` to verify migrations, async email delivery, and authentication behavior against a local PostgreSQL instance and test SMTP server.
