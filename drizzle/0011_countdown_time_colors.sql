ALTER TABLE `ticker_settings` ADD `countdown_start_minutes` integer DEFAULT 960 NOT NULL;--> statement-breakpoint
ALTER TABLE `ticker_settings` ADD `countdown_colors` text;--> statement-breakpoint
ALTER TABLE `ticker_settings` ADD `countdown_opacity` integer DEFAULT 100 NOT NULL;