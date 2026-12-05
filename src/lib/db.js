// ── IndexedDB service for chess game persistence, Blunder Vault & Game Stats ──

import {
  createInitialSrs,
  isDueForReview,
  reviewSrsCard,
  sortBlundersForReview,
} from "./srs.js";

const DB_NAME = "chess-games-db";
const DB_VERSION = 2;
const STORE_NAME = "games";
const BLUNDERS_STORE = "blunders";
const GAME_STATS_STORE = "gameStats";
const AUTOSAVE_ID = "autosave";

// One shared connection for the whole app. Opening a new connection per call
// (and never closing it) leaked connections and would block future schema
// upgrades; autosave now runs on every eval / chat update.
let databasePromise = null;

/** Test helper to reset cached IndexedDB connection between test cases. */
export const __resetDbConnectionForTests = () => {
  databasePromise = null;
};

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
      if (!database.objectStoreNames.contains(BLUNDERS_STORE)) {
        const blunders = database.createObjectStore(BLUNDERS_STORE, {
          keyPath: "id",
        });
        blunders.createIndex("nextReviewAt", "srs.nextReviewAt", {
          unique: false,
        });
        blunders.createIndex("primaryTheme", "primaryTheme", { unique: false });
        blunders.createIndex("phase", "phase", { unique: false });
        blunders.createIndex("eco", "eco", { unique: false });
        blunders.createIndex("createdAt", "createdAt", { unique: false });
      }
      if (!database.objectStoreNames.contains(GAME_STATS_STORE)) {
        const stats = database.createObjectStore(GAME_STATS_STORE, {
          keyPath: "id",
        });
        stats.createIndex("timestamp", "timestamp", { unique: false });
        stats.createIndex("result", "result", { unique: false });
        stats.createIndex("eco", "eco", { unique: false });
      }
    };
  });
  return databasePromise;
};

/**
 * Run one request in its own transaction. Resolves only when the transaction
 * has committed (`oncomplete`), not merely when the request succeeded.
 */
const runStoreRequest = (storeName, mode, makeRequest) =>
  openDB().then(
    (database) =>
      new Promise((resolve, reject) => {
        const tx = database.transaction(storeName, mode);
        const request = makeRequest(tx.objectStore(storeName));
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

const storePut = (storeName, record) =>
  runStoreRequest(storeName, "readwrite", (store) => store.put(record));

const storeGet = (storeName, id) =>
  runStoreRequest(storeName, "readonly", (store) => store.get(id)).then(
    (result) => result ?? null,
  );

const storeGetAll = (storeName) =>
  runStoreRequest(storeName, "readonly", (store) => store.getAll()).then(
    (result) => result ?? [],
  );

const storeDelete = (storeName, id) =>
  runStoreRequest(storeName, "readwrite", (store) => store.delete(id)).then(
    () => undefined,
  );

const storeClear = (storeName) =>
  runStoreRequest(storeName, "readwrite", (store) => store.clear()).then(
    () => undefined,
  );

// ── Saved Games API ──────────────────────────────────────────────────────────

/** Silently upsert the rolling auto-save record. */
export const autoSave = (gameData) =>
  storePut(STORE_NAME, {
    ...gameData,
    id: AUTOSAVE_ID,
    timestamp: Date.now(),
    isAutosave: true,
  });

/** Load the auto-save record (or null if none). */
export const loadAutoSave = () => storeGet(STORE_NAME, AUTOSAVE_ID);

/** Clear the rolling auto-save record (e.g. on New Game). */
export const clearAutoSave = () => storeDelete(STORE_NAME, AUTOSAVE_ID);

/**
 * Save the current game with a user-visible name.
 * Returns the generated id.
 */
export const saveGame = (gameData) => {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return storePut(STORE_NAME, {
    ...gameData,
    id,
    timestamp: Date.now(),
    isAutosave: false,
  }).then(() => id);
};

/** Upsert a saved game record directly (preserving its id, used by backup import). */
export const putGameRecord = (record) => {
  if (!record?.id || record.id === AUTOSAVE_ID) return Promise.resolve(null);
  return storePut(STORE_NAME, {
    ...record,
    isAutosave: false,
    timestamp: Number(record.timestamp) || Date.now(),
  });
};

/** List all manually saved games, newest first. */
export const listGames = () =>
  storeGetAll(STORE_NAME).then((all) =>
    all
      .filter((g) => g.id !== AUTOSAVE_ID)
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
  );

/** Delete a saved game by id. */
export const deleteGame = (id) => storeDelete(STORE_NAME, id);

/** Clear all manually saved games while keeping autosave intact. */
export const clearManualGames = async () => {
  const games = await listGames();
  for (const g of games) {
    await storeDelete(STORE_NAME, g.id);
  }
};

// ── Blunder Vault + SRS API ──────────────────────────────────────────────────

/**
 * Build a deterministic deduplication key from FEN piece placement + turn and played SAN.
 * Same mistake in the same position across different games maps to the same vault card.
 */
export const makeBlunderId = (preFen, san) => {
  const parts = String(preFen || "")
    .trim()
    .split(/\s+/);
  const positionKey = parts.length >= 2 ? `${parts[0]} ${parts[1]}` : String(preFen || "");
  return `${positionKey}|${String(san || "").trim()}`;
};

/**
 * Upsert one blunder into the Personal Blunder Vault.
 * If already present, preserves SRS progress & cached AI explanation and increments occurrences.
 */
export const upsertBlunder = async (blunder, now = Date.now()) => {
  if (!blunder?.preFen || !blunder?.san || !blunder?.bestSan) return null;
  const id = blunder.id || makeBlunderId(blunder.preFen, blunder.san);
  const existing = await storeGet(BLUNDERS_STORE, id);

  const record = existing
    ? {
        ...existing,
        ...blunder,
        id,
        createdAt: existing.createdAt || now,
        lastSeenAt: now,
        occurrences: (Number(existing.occurrences) || 1) + 1,
        srs: existing.srs || createInitialSrs(now),
        aiExplanation: existing.aiExplanation || blunder.aiExplanation || null,
      }
    : {
        ...blunder,
        id,
        createdAt: blunder.createdAt || now,
        lastSeenAt: now,
        occurrences: Number(blunder.occurrences) || 1,
        srs: blunder.srs || createInitialSrs(now),
        aiExplanation: blunder.aiExplanation || null,
      };

  await storePut(BLUNDERS_STORE, record);
  return record;
};

/** Upsert a batch of blunders (e.g., from one analyzed game). */
export const upsertBlunders = async (list = [], now = Date.now()) => {
  const saved = [];
  for (const item of list) {
    const rec = await upsertBlunder(item, now);
    if (rec) saved.push(rec);
  }
  return saved;
};

/** Raw upsert used by JSON backup import. */
export const putBlunderRaw = (record) => {
  if (!record?.id) return Promise.resolve(null);
  return storePut(BLUNDERS_STORE, record);
};

export const getBlunder = (id) => storeGet(BLUNDERS_STORE, id);

/** List all stored blunders, newest first. */
export const listBlunders = () =>
  storeGetAll(BLUNDERS_STORE).then((all) =>
    all.sort((a, b) => (b.lastSeenAt || b.createdAt || 0) - (a.lastSeenAt || a.createdAt || 0)),
  );

/** List blunders due for SRS review, ordered by priority. */
export const listDueBlunders = async (now = Date.now()) => {
  const all = await listBlunders();
  return sortBlundersForReview(
    all.filter((card) => isDueForReview(card, now)),
    now,
  );
};

/** Record an SM-2 drill outcome on an existing blunder card. */
export const updateBlunderSrs = async (id, quality, now = Date.now()) => {
  if (!id) return null;
  const existing = await storeGet(BLUNDERS_STORE, id);
  if (!existing) return null;
  const updated = {
    ...existing,
    srs: reviewSrsCard(existing.srs, quality, now),
    updatedAt: now,
  };
  await storePut(BLUNDERS_STORE, updated);
  return updated;
};

/** Cache an AI explanation on a blunder card so future views cost 0 tokens. */
export const saveBlunderAiExplanation = async (id, text) => {
  if (!id || !text) return null;
  const existing = await storeGet(BLUNDERS_STORE, id);
  if (!existing) return null;
  const updated = {
    ...existing,
    aiExplanation: text,
    updatedAt: Date.now(),
  };
  await storePut(BLUNDERS_STORE, updated);
  return updated;
};

export const deleteBlunder = (id) => storeDelete(BLUNDERS_STORE, id);
export const clearAllBlunders = () => storeClear(BLUNDERS_STORE);

// ── Game History & Stats API ─────────────────────────────────────────────────

/**
 * Save or enrich a game outcome/analytics record.
 * Merges with an existing record of the same id so immediate W/L/D logging
 * and subsequent full-game analysis update a single canonical row.
 */
export const saveGameStat = async (stat) => {
  if (!stat) return null;
  const now = Date.now();
  const id =
    stat.id || `game-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const existing = await storeGet(GAME_STATS_STORE, id);

  const merged = existing
    ? {
        ...existing,
        ...stat,
        id,
        timestamp: existing.timestamp || stat.timestamp || now,
        updatedAt: now,
      }
    : {
        ...stat,
        id,
        timestamp: stat.timestamp || now,
        updatedAt: now,
      };

  await storePut(GAME_STATS_STORE, merged);
  return merged;
};

export const getGameStat = (id) => storeGet(GAME_STATS_STORE, id);

/** List all recorded game stats, newest first. */
export const listGameStats = () =>
  storeGetAll(GAME_STATS_STORE).then((all) =>
    all.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
  );

export const deleteGameStat = (id) => storeDelete(GAME_STATS_STORE, id);
export const clearAllGameStats = () => storeClear(GAME_STATS_STORE);
