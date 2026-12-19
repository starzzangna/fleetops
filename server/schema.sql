PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS meta(epoch TEXT PRIMARY KEY, size INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events(
 seq INTEGER PRIMARY KEY, id TEXT NOT NULL, at INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('position','change','alert','ack')),
 payload TEXT NOT NULL CHECK(json_valid(payload))
);
DROP INDEX IF EXISTS by_vehicle_time;
CREATE INDEX IF NOT EXISTS by_vehicle_period ON events(id,at DESC,seq DESC,kind);
CREATE INDEX IF NOT EXISTS by_kind ON events(kind,seq DESC);
CREATE INDEX IF NOT EXISTS by_vehicle_seq ON events(id,seq DESC);
CREATE TABLE IF NOT EXISTS vehicles(
 id TEXT PRIMARY KEY, latest INTEGER REFERENCES events(seq) NOT NULL
);
CREATE TABLE IF NOT EXISTS positions(
 seq INTEGER PRIMARY KEY REFERENCES events(seq), x REAL NOT NULL,y REAL NOT NULL,speed INTEGER NOT NULL,fuel INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS transitions(
 seq INTEGER PRIMARY KEY REFERENCES events(seq), previous TEXT NOT NULL, state TEXT NOT NULL, CHECK(previous<>state)
);
CREATE TABLE IF NOT EXISTS alarms(
 seq INTEGER PRIMARY KEY REFERENCES events(seq), reason TEXT NOT NULL, closed INTEGER REFERENCES events(seq)
);
CREATE TABLE IF NOT EXISTS confirmations(
 alarm INTEGER PRIMARY KEY REFERENCES alarms(seq), seq INTEGER UNIQUE NOT NULL REFERENCES events(seq), operator TEXT NOT NULL
);
