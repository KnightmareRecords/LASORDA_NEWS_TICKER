ALTER TABLE `ticker_settings` ADD `bar_height` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `ticker_settings` ADD `bar_width` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `ticker_settings` ADD `bar_position` text DEFAULT 'top' NOT NULL;