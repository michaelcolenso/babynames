-- Indexes targeting the top hot-query D1 scans from Dec 2026 production telemetry:
-- 1. state_year_rankings LEFT JOIN name_rankings_by_year & single-name rank lookup (~408M rows/9d)
CREATE INDEX IF NOT EXISTS name_rankings_year_sex_name
  ON name_rankings_by_year(year, sex, name, rank);

-- 2. Batched status lookups: WHERE sex = ? AND name IN (...) (~252M rows/9d)
CREATE INDEX IF NOT EXISTS names_sex_name_status
  ON names(sex, name, status, latest_count);

-- 3. Distinct state data years: SELECT DISTINCT year FROM state_year_totals ORDER BY year (~58.6M rows/9d)
CREATE INDEX IF NOT EXISTS state_year_totals_year
  ON state_year_totals(year);
