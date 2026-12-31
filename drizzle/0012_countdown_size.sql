ALTER TABLE `ticker_settings` ADD `countdown_width` integer DEFAULT 600 NOT NULL;--> statement-breakpoint
ALTER TABLE `ticker_settings` ADD `countdown_height` integer DEFAULT 150 NOT NULL;--> statement-breakpoint
ALTER TABLE `ticker_settings` ADD `countdown_position` text DEFAULT 'middle' NOT NULL;