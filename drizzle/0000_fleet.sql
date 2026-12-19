CREATE TABLE fleet (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 epoch TEXT NOT NULL,
 revision INTEGER NOT NULL,
 payload TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE signals (
 seq INTEGER PRIMARY KEY,
 id TEXT NOT NULL,
 at INTEGER NOT NULL,
 kind TEXT NOT NULL,
 alarm INTEGER NOT NULL,
 previous TEXT,
 vehicle TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX signals_vehicle_seq ON signals(id,seq DESC);
--> statement-breakpoint
CREATE INDEX signals_vehicle_time ON signals(id,at DESC,seq DESC,kind);
--> statement-breakpoint
CREATE INDEX signals_kind ON signals(kind,seq DESC);
--> statement-breakpoint
CREATE UNIQUE INDEX one_confirmation ON signals(alarm) WHERE kind='ack';
