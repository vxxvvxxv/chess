// ── IndexedDB service for chess game persistence ─────────────────────────────

const DB_NAME = "chess-games-db";
const DB_VERSION = 1;
const STORE_NAME = "games";
const AUTOSAVE_ID = "autosave";

// One shared connection for the whole app. Opening a new connection per call
// (and never closing it) leaked connections and would block future schema
// upgrades; autosave now runs on every eval / chat update.
let databasePromise = null;

const openDB = () => {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => {
      databasePromise = null;
      reject(request.error);
    };
    request.onblocked = () => {
      console.warn("IndexedDB upgrade is blocked by another open tab.");
    };
    request.onsuccess = () => {
      const database = request.result;
      // Another tab wants to upgrade the schema: let it, reopen lazily.
      database.onversionchange = () => {
        database.close();
        databasePromise = null;
      };
      database.onclose = () => {
        databasePromise = null;
      };
      resolve(database);
    };
    request.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("timestamp", "timestamp", { unique: false });
      }
    };
  });
  return databasePromise;
};

/**
 * Run one request in its own transaction. Resolves only when the transaction
 * has committed (`oncomplete`), not merely when the request succeeded.
 */
const runRequest = (mode, makeRequest) =>
  openDB().then(
    (database) =>
      new Promise((resolve, reject) => {
        const tx = database.transaction(STORE_NAME, mode);
        const request = makeRequest(tx.objectStore(STORE_NAME));
        let result;
        request.onsuccess = () => {
          result = request.result;
        };
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error || request.error);
        tx.onabort = () =>
          reject(tx.error || new Error("IndexedDB transaction aborted"));
      }),
  );

const databasePut = (record) =>
  runRequest("readwrite", (store) => store.put(record));

const databaseGet = (id) =>
  runRequest("readonly", (store) => store.get(id)).then(
    (result) => result ?? null,
  );

const databaseGetAll = () =>
  runRequest("readonly", (store) => store.getAll());

const databaseDelete = (id) =>
  runRequest("readwrite", (store) => store.delete(id)).then(() => undefined);

// ── Public API ─────────────────────────────────────────────────────────────

/** Silently upsert the rolling auto-save record. */
export const autoSave = (gameData) =>
  databasePut({
    ...gameData,
    id: AUTOSAVE_ID,
    timestamp: Date.now(),
    isAutosave: true,
  });

/** Load the auto-save record (or null if none). */
export const loadAutoSave = () => databaseGet(AUTOSAVE_ID);

/** Clear the rolling auto-save record (e.g. on New Game). */
export const clearAutoSave = () => databaseDelete(AUTOSAVE_ID);

/**
 * Save the current game with a user-visible name.
 * Returns the generated id.
 */
export const saveGame = (gameData) => {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return databasePut({
    ...gameData,
    id,
    timestamp: Date.now(),
    isAutosave: false,
  }).then(() => id);
};

/** List all manually saved games, newest first. */
export const listGames = () =>
  databaseGetAll().then((all) =>
    all
      .filter((g) => g.id !== AUTOSAVE_ID)
      .sort((a, b) => b.timestamp - a.timestamp),
  );

/** Delete a saved game by id. */
export const deleteGame = (id) => databaseDelete(id);
