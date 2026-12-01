ALTER TABLE `ticker_settings` ADD `break_set_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Keep whatever break is showing when this is applied; the first reset is the next 9 AM Pacific.
UPDATE `ticker_settings` SET `break_set_at` = CAST(strftime('%s', 'now') AS INTEGER) * 1000;
