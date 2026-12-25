-- No statement ever looked a list entry up by `mal_id` alone, and every entry stored wrote a row for it. The
-- other index of the table, on the title, is the order the lists are answered in, and stays.
--
-- No code depends on it, before or after. To go back:
--   CREATE INDEX idx_user_media_entries_mal_id ON user_media_list_entries(mal_id);
DROP INDEX IF EXISTS idx_user_media_entries_mal_id;
