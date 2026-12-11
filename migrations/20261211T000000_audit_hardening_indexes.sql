-- Indexes for event table retention sweeps / weekly reporting and living-treemap queries.
CREATE INDEX IF NOT EXISTS idx_analytics_events_occurred ON analytics_events(occurred_at);
CREATE INDEX IF NOT EXISTS idx_mcp_events_occurred ON mcp_events(occurred_at);
CREATE INDEX IF NOT EXISTS idx_enrichment_profiles_living ON name_enrichment_profiles(total_living_est DESC);
CREATE INDEX IF NOT EXISTS idx_enrichment_profiles_sex_living ON name_enrichment_profiles(sex, total_living_est DESC);
