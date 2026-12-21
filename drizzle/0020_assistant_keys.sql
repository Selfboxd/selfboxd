CREATE TABLE `assistant_keys` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token_hash` text NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`can_write` integer NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assistant_keys_token_hash_unique` ON `assistant_keys` (`token_hash`);--> statement-breakpoint
CREATE INDEX `assistant_keys_user_id_index` ON `assistant_keys` (`user_id`);