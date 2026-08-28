CREATE TABLE `buildings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` integer NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`floor_plan_url` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `buildings_owner_idx` ON `buildings` (`owner_id`);--> statement-breakpoint
CREATE TABLE `event_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`building_id` integer NOT NULL,
	`zone_id` integer,
	`sensor_id` text,
	`event_type` text NOT NULL,
	`payload_json` text,
	`source` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` integer,
	FOREIGN KEY (`building_id`) REFERENCES `buildings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sensor_id`) REFERENCES `sensors`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `event_log_building_time_idx` ON `event_log` (`building_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `event_log_zone_idx` ON `event_log` (`zone_id`);--> statement-breakpoint
CREATE INDEX `event_log_type_idx` ON `event_log` (`event_type`);--> statement-breakpoint
CREATE TABLE `incidents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`building_id` integer NOT NULL,
	`zone_id` integer NOT NULL,
	`type` text DEFAULT 'possible_presence' NOT NULL,
	`severity` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`confidence` real NOT NULL,
	`first_detected_at` integer NOT NULL,
	`last_detected_at` integer NOT NULL,
	`acknowledged_by` integer,
	`acknowledged_at` integer,
	`notes` text,
	FOREIGN KEY (`building_id`) REFERENCES `buildings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`acknowledged_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `incidents_building_status_idx` ON `incidents` (`building_id`,`status`);--> statement-breakpoint
CREATE INDEX `incidents_zone_idx` ON `incidents` (`zone_id`);--> statement-breakpoint
CREATE TABLE `sensor_readings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sensor_id` text NOT NULL,
	`zone_id` integer NOT NULL,
	`received_at` integer NOT NULL,
	`observed_at` integer NOT NULL,
	`signal_quality` real NOT NULL,
	`motion_score` real NOT NULL,
	`presence_score` real NOT NULL,
	`raw_metadata_json` text,
	`mode` text NOT NULL,
	`sequence` integer,
	FOREIGN KEY (`sensor_id`) REFERENCES `sensors`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `readings_zone_time_idx` ON `sensor_readings` (`zone_id`,`received_at`);--> statement-breakpoint
CREATE INDEX `readings_sensor_time_idx` ON `sensor_readings` (`sensor_id`,`received_at`);--> statement-breakpoint
CREATE TABLE `sensors` (
	`id` text PRIMARY KEY NOT NULL,
	`building_id` integer NOT NULL,
	`zone_id` integer NOT NULL,
	`name` text NOT NULL,
	`source_type` text DEFAULT 'simulated' NOT NULL,
	`device_key_hash` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`last_seen_at` integer,
	`last_sequence` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`building_id`) REFERENCES `buildings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sensors_building_idx` ON `sensors` (`building_id`);--> statement-breakpoint
CREATE INDEX `sensors_zone_idx` ON `sensors` (`zone_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`display_name` text NOT NULL,
	`role` text DEFAULT 'commander' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);--> statement-breakpoint
CREATE TABLE `zones` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`building_id` integer NOT NULL,
	`name` text NOT NULL,
	`label` text,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`width` real NOT NULL,
	`height` real NOT NULL,
	`priority` integer DEFAULT 3 NOT NULL,
	`current_state` text DEFAULT 'unknown' NOT NULL,
	`state_confidence` real DEFAULT 0 NOT NULL,
	`state_source` text,
	`state_changed_at` integer,
	`last_reading_at` integer,
	`possible_streak` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`building_id`) REFERENCES `buildings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `zones_building_idx` ON `zones` (`building_id`);