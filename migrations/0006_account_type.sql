-- Cosmeo — D1 migration 0006: account type.
--
-- Members say what they are: an ordinary cosplayer (default), a costume maker
-- (makes costumes, wigs or props to order) or a studio (photo studio, wig or
-- craft shop). Makers and studios get a small badge next to their name. Later,
-- they are the members a paid "Shop plan" is for (not built yet).
ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'cosplayer'
  CHECK (account_type IN ('cosplayer', 'maker', 'studio'));
