CREATE TABLE `attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`problem_id` text NOT NULL,
	`submission_text` text NOT NULL,
	`grade_json` text NOT NULL,
	`model` text NOT NULL,
	`trace_json` text NOT NULL,
	`usage_json` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `attempts_owner_created` ON `attempts` (`owner`,`created_at`);