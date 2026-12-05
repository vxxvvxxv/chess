// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BACKUP_SCHEMA,
  BACKUP_VERSION,
  exportCoachBackup,
  importCoachBackup,
  parseBackupJsonText,
  validateCoachBackup,
} from "./coach-backup.js";
import {
  __resetDbConnectionForTests,
  listBlunders,
  listGames,
  listGameStats,
  saveGame,
  saveGameStat,
  upsertBlunder,
} from "./db.js";
import { getAllProgress, markSolved, TYPE_PUZZLE } from "./progress.js";

const createFakeIndexedDB = () => {
  const dbs = new Map();
  return {
    open: vi.fn((name) => {
      const req = {
        result: null,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
      };
      if (!dbs.has(name)) dbs.set(name, new Map());
      const stores = dbs.get(name);
      const getStore = (storeName) => {
        if (!stores.has(storeName)) stores.set(storeName, new Map());
        return stores.get(storeName);
      };
      const database = {
        objectStoreNames: { contains: (s) => stores.has(s) },
        createObjectStore: (s) => {
          getStore(s);
          return { createIndex: vi.fn() };
        },
        close: vi.fn(),
        transaction: (storeName) => {
          const map = getStore(storeName);
          const tx = { oncomplete: null, onerror: null, onabort: null };
          const finish = (r, val) => {
            queueMicrotask(() => {
              r.result = val;
              r.onsuccess?.();
              tx.oncomplete?.();
            });
          };
          tx.objectStore = () => ({
            put: (record) => {
              const r = {};
              map.set(record.id, structuredClone(record));
              finish(r, record.id);
              return r;
            },
            get: (id) => {
              const r = {};
              finish(r, map.has(id) ? structuredClone(map.get(id)) : undefined);
              return r;
            },
            getAll: () => {
              const r = {};
              finish(
                r,
                [...map.values()].map((v) => structuredClone(v)),
              );
              return r;
            },
            delete: (id) => {
              const r = {};
              map.delete(id);
              finish(r, undefined);
              return r;
            },
            clear: () => {
              const r = {};
              map.clear();
              finish(r, undefined);
              return r;
            },
          });
          return tx;
        },
      };
      queueMicrotask(() => {
        req.result = database;
        req.onupgradeneeded?.({ target: { result: database } });
        req.onsuccess?.();
      });
      return req;
    }),
  };
};

const createFakeStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(String(k)),
    clear: () => map.clear(),
  };
};

describe("coach-backup export/import", () => {
  beforeEach(() => {
    __resetDbConnectionForTests();
    vi.stubGlobal("indexedDB", createFakeIndexedDB());
    vi.stubGlobal("localStorage", createFakeStorage());
  });

  afterEach(() => {
    __resetDbConnectionForTests();
    vi.unstubAllGlobals();
  });

  it("exports all coach data while strictly excluding API keys", async () => {
    localStorage.setItem("chess-coach-api-key", "sk-secret-openai");
    localStorage.setItem("chess-google-api-key", "AIza-secret-google");
    localStorage.setItem("chess-claude-api-key", "sk-ant-secret-claude");
    localStorage.setItem("chess-coach-elo", "1450");
    localStorage.setItem(
      "chess-opening-stats",
      JSON.stringify({
        C50: { eco: "C50", name: "Italian Game", wins: 3, losses: 1, draws: 0, lastPlayed: 100 },
      }),
    );

    await saveGame({ name: "My Game", pgn: "1. e4 e5" });
    await saveGameStat({ id: "stat-1", result: "win", playerColor: "w", accuracy: 82, estimatedElo: 1500 });
    await upsertBlunder({
      preFen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
      san: "f6",
      bestSan: "e5",
      cpLost: 210,
    });
    await markSolved("p1", TYPE_PUZZLE);

    const backup = await exportCoachBackup();
    const serialized = JSON.stringify(backup);

    expect(backup.schema).toBe(BACKUP_SCHEMA);
    expect(backup.version).toBe(BACKUP_VERSION);
    expect(backup.data.games).toHaveLength(1);
    expect(backup.data.gameStats).toHaveLength(1);
    expect(backup.data.blunders).toHaveLength(1);
    expect(backup.data.progress).toHaveLength(1);
    expect(backup.data.openingStats.C50.wins).toBe(3);
    expect(backup.data.preferences.elo).toBe(1450);

    // Security invariant: ZERO API keys in serialized backup!
    expect(serialized).not.toContain("sk-secret-openai");
    expect(serialized).not.toContain("AIza-secret-google");
    expect(serialized).not.toContain("sk-ant-secret-claude");
  });

  it("validates and rejects malformed payloads", () => {
    expect(validateCoachBackup(null).ok).toBe(false);
    expect(validateCoachBackup({ schema: "other", version: 1, data: {} }).ok).toBe(false);
    expect(validateCoachBackup({ schema: BACKUP_SCHEMA, version: 99, data: {} }).ok).toBe(false);
    expect(parseBackupJsonText("{broken json").ok).toBe(false);
  });

  it("supports merge and replace import modes cleanly", async () => {
    await saveGameStat({ id: "local-1", result: "loss", playerColor: "b", timestamp: 500 });

    const incoming = {
      schema: BACKUP_SCHEMA,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      data: {
        games: [{ id: "g-remote", name: "Remote Game", pgn: "1. d4 d5", timestamp: 2000 }],
        gameStats: [{ id: "remote-1", result: "win", playerColor: "w", accuracy: 91, estimatedElo: 1800, timestamp: 2000 }],
        blunders: [
          {
            id: "b-1",
            preFen: "8/8/8/8/8/8/4K3/4k3 w - - 0 1",
            san: "Kd1",
            bestSan: "Kd2",
            cpLost: 200,
            updatedAt: 2000,
          },
        ],
        progress: [{ id: "puzzle_p9", type: "puzzle", itemId: "p9", solved: true, solvedAt: 2000 }],
        openingStats: {
          B20: { eco: "B20", name: "Sicilian", wins: 2, losses: 0, draws: 1, lastPlayed: 2000 },
        },
        preferences: { elo: 1600, apiKey: "should-be-stripped" },
      },
    };

    // Merge mode keeps local-1 AND adds remote-1
    const merged = await importCoachBackup(incoming, { mode: "merge" });
    expect(merged.ok).toBe(true);
    expect(merged.counts.gameStats).toBe(1);
    expect((await listGameStats()).map((s) => s.id).sort()).toEqual(["local-1", "remote-1"]);
    expect(await listGames()).toHaveLength(1);
    expect(await listBlunders()).toHaveLength(1);
    expect(await getAllProgress()).toHaveLength(1);
    expect(localStorage.getItem("chess-coach-elo")).toBe("1600");

    // Replace mode clears local-1 and leaves only remote-1
    const replaced = await importCoachBackup(incoming, { mode: "replace" });
    expect(replaced.ok).toBe(true);
    expect((await listGameStats()).map((s) => s.id)).toEqual(["remote-1"]);
  });
});
