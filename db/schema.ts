import {
  sqliteTable,
  text,
  index,
  integer,
  primaryKey,
} from "drizzle-orm/sqlite-core";
export const providerCredentials = sqliteTable("provider_credentials", {
  owner: text("owner").primaryKey(),
  provider: text("provider").notNull(),
  sealedKey: text("sealed_key").notNull(),
  createdAt: text("created_at").notNull(),
});
export const attempts = sqliteTable(
  "attempts",
  {
    id: text("id").primaryKey(),
    owner: text("owner").notNull(),
    problemId: text("problem_id").notNull(),
    text: text("submission_text").notNull(),
    gradeJson: text("grade_json").notNull(),
    model: text("model").notNull(),
    traceJson: text("trace_json").notNull(),
    usageJson: text("usage_json").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("attempts_owner_created").on(t.owner, t.createdAt)],
);

export const defenseSessions = sqliteTable("defense_sessions", {
  id: text("id").primaryKey(),
  inviteHash: text("invite_hash").notNull(),
  publicKey: text("public_key").notNull(),
  owner: text("owner"),
  expires: integer("expires").notNull(),
  seen: integer("seen").notNull(),
  used: integer("used").notNull().default(0),
});
export const defenseJobs = sqliteTable("defense_jobs", {
  id: text("id").primaryKey(),
  sessionId: text("session_id")
    .notNull()
    .references(() => defenseSessions.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  state: text("state").notNull(),
  deadline: integer("deadline").notNull(),
  envelope: text("envelope"),
  result: text("result"),
});
export const defenseParts = sqliteTable(
  "defense_parts",
  {
    jobId: text("job_id")
      .notNull()
      .references(() => defenseJobs.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    bytes: text("bytes").notNull(),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.seq] })],
);
