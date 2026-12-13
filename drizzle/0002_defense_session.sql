CREATE TABLE `defense_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`kind` text NOT NULL,
	`state` text NOT NULL,
	`deadline` integer NOT NULL,
	`envelope` text,
	`result` text,
	FOREIGN KEY (`session_id`) REFERENCES `defense_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `defense_parts` (
	`job_id` text NOT NULL,
	`seq` integer NOT NULL,
	`bytes` text NOT NULL,
	PRIMARY KEY(`job_id`, `seq`),
	FOREIGN KEY (`job_id`) REFERENCES `defense_jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `defense_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`invite_hash` text NOT NULL,
	`public_key` text NOT NULL,
	`owner` text,
	`expires` integer NOT NULL,
	`seen` integer NOT NULL,
	`used` integer DEFAULT 0 NOT NULL
);
