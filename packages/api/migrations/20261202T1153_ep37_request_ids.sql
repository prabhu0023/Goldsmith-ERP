-- 20261202T1153 Request ids on hand-overs (EP-37-S1 AC2, AC5).
--
--   * outbox_events.request_id and pending_jobs.request_id: the request id of the API request
--     (or job run, or consumer pass) that wrote the row, so the notification consumer, the live
--     publisher, the scheduler and the WhatsApp/email send log under the same id. Null for rows
--     written outside any request (they get their own id when handled). It is a random uuid
--     created by the api, never a browser value, and holds no personal data.
alter table outbox_events add column request_id text check (request_id is null or length(request_id) <= 64);
alter table pending_jobs add column request_id text check (request_id is null or length(request_id) <= 64);
