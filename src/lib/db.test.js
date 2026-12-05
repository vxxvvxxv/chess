import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __resetDbConnectionForTests,
  deleteBlunder,
  deleteGameStat,
  getBlunder,
  getGameStat,
  listBlunders,
  listDueBlunders,
  listGameStats,
  makeBlunderId,
  saveBlunderAiExplanation,
  saveGameStat,
  updateBlunderSrs,
  upsertBlunder,
} from "./db.js";
import { DAY_MS, SRS_STATUS } from "./srs.js";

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

describe("db v2 (blunders & gameStats)", () => {
  beforeEach(() => {
    __resetDbConnectionForTests();
    vi.stubGlobal("indexedDB", createFakeIndexedDB());
  });

  afterEach(() => {
    __resetDbConnectionForTests();
    vi.unstubAllGlobals();
  });

  it("deduplicates blunders by normalized FEN+SAN while preserving SRS and AI cache", async () => {
    const preFen =
      "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const now = 1_700_000_000_000;
    const id = makeBlunderId(preFen, "f6");

    const first = await upsertBlunder(
      { preFen, san: "f6", bestSan: "e5", cpLost: 220, primaryTheme: "opening_mistake" },
      now,
    );
    expect(first.id).toBe(id);
    expect(first.occurrences).toBe(1);

    await saveBlunderAiExplanation(id, "f6 weakens the e8-h5 diagonal.");
    await updateBlunderSrs(id, 5, now);

    // Same mistake seen again in another game
    const second = await upsertBlunder(
      { preFen, san: "f6", bestSan: "e5", cpLost: 240, primaryTheme: "opening_mistake" },
      now + 10_000,
    );
    expect(second.occurrences).toBe(2);
    expect(second.aiExplanation).toBe("f6 weakens the e8-h5 diagonal.");
    expect(second.srs.reps).toBe(1);

    const dueNow = await listDueBlunders(now + 10_000);
    expect(dueNow).toHaveLength(0);
    const dueTomorrow = await listDueBlunders(now + DAY_MS + 1000);
    expect(dueTomorrow).toHaveLength(1);

    await deleteBlunder(id);
    expect(await getBlunder(id)).toBeNull();
    expect(await listBlunders()).toHaveLength(0);
  });

  it("merges gameStats updates on the same id without duplicating", async () => {
    const first = await saveGameStat({
      id: "g-1",
      result: "loss",
      playerColor: "w",
      movesCount: 24,
      timestamp: 1000,
    });
    expect(first.result).toBe("loss");
    expect(first.accuracy).toBeUndefined();

    const enriched = await saveGameStat({
      id: "g-1",
      accuracy: 74,
      estimatedElo: 1350,
    });
    expect(enriched.result).toBe("loss");
    expect(enriched.accuracy).toBe(74);
    expect(enriched.estimatedElo).toBe(1350);
    expect(enriched.timestamp).toBe(1000);

    const all = await listGameStats();
    expect(all).toHaveLength(1);
    expect((await getGameStat("g-1")).estimatedElo).toBe(1350);

    await deleteGameStat("g-1");
    expect(await listGameStats()).toHaveLength(0);
  });

  it("tracks SRS status transitions via updateBlunderSrs", async () => {
    const now = 1_700_000_000_000;
    const card = await upsertBlunder(
      { preFen: "8/8/8/8/8/8/4K3/4k3 w - - 0 1", san: "Kd1", bestSan: "Kd2" },
      now,
    );
    const after1 = await updateBlunderSrs(card.id, 5, now);
    expect(after1.srs.status).toBe(SRS_STATUS.LEARNING);
    const after2 = await updateBlunderSrs(card.id, 5, now + DAY_MS);
    expect(after2.srs.status).toBe(SRS_STATUS.REVIEW);
  });
});
