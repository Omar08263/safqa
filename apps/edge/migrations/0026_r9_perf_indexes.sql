-- Round 9 D1 read-economy indexes (eliminates full table scans on mizan cron,
-- moderation log, smartTick, Telegram drops, chat counts, coupons, and admin stats).
CREATE INDEX IF NOT EXISTS posts_status_at ON posts(status, created_at);
CREATE INDEX IF NOT EXISTS comments_status_at ON comments(status, created_at);
CREATE INDEX IF NOT EXISTS messages_status_at ON messages(status, created_at);
CREATE INDEX IF NOT EXISTS messages_room_at ON messages(room_id, created_at);
CREATE INDEX IF NOT EXISTS penalties_created_at ON penalties(created_at DESC);
CREATE INDEX IF NOT EXISTS notif_prefs_optin ON notif_prefs(opted_in, mode);
CREATE INDEX IF NOT EXISTS tg_links_sub ON tg_links(subscribed);
CREATE INDEX IF NOT EXISTS users_last_seen ON users(last_seen);
CREATE INDEX IF NOT EXISTS coupons_status_expires ON coupons(status, expires);
CREATE INDEX IF NOT EXISTS payments_created_at ON payments(created_at DESC);
