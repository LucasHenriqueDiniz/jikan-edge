-- The About's HTML, served as `aboutHtml` next to the plain-text `about` (issue #20). `users` keeps
-- one column per profile field rather than a JSON payload, so a new field is a new column.
--
-- Apply this to both databases BEFORE the code that writes it is pushed: a push to main deploys,
-- and an INSERT naming a column that does not exist fails every profile refresh. The old code
-- names its columns one by one, so it ignores this one and runs unchanged after the ALTER.
--
-- Existing rows get NULL, and the `user-html-v6` bump makes the next request for each profile
-- refetch it, so no row serves the NULL for longer than one request.
ALTER TABLE users ADD COLUMN about_html TEXT;
