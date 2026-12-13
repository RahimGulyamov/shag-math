CREATE TABLE `provider_credentials` (
	`owner` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`sealed_key` text NOT NULL,
	`created_at` text NOT NULL
);
