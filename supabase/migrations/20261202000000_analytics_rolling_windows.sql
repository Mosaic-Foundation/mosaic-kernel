-- The console's rolling windows, stored (ADR-016; 2026-12-02).
--
-- The console's Activity card shows the last 7, 30, 90 and 365 days ending
-- today in each hub's time zone. Counting them live on every load timed the
-- section out on dev (26 hubs), so the hourly analytics job stores each
-- hub's current windows beside its calendar periods, one row set per kind
-- (the job deletes a kind's older window when the day moves on).
--
-- Additive: widens the period_kind check. Nothing else changes.

ALTER TABLE analytics_period DROP CONSTRAINT IF EXISTS analytics_period_period_kind_check;
ALTER TABLE analytics_period ADD CONSTRAINT analytics_period_period_kind_check
  CHECK (period_kind IN ('week', 'month', 'quarter', 'all', 'past_week', 'past_month', 'past_quarter', 'past_year'));

COMMENT ON TABLE analytics_period IS
  'Counts of distinct residents per hub and period (ADR-016): calendar periods, and the console''s rolling windows (past_week, past_month, past_quarter, past_year; the current one only). Active, by type, across types, returning, new, and the funder measures. Counts only; recomputed by the analytics job, never exported.';
