/**
 * Stockfish 19 UCI wrapper.
 * Loads the lite single-threaded WASM build from the app base path.
 *
 * Difficulty → Skill Level + movetime mapping:
 * easy   → Skill Level  3,  movetime  150 ms
 * medium → Skill Level 12,  movetime  800 ms
 * hard   → Skill Level 20,  movetime 2000 ms
 *
 * Analysis (full strength, depth-based, multi-PV).
 */

import { withBaseUrl } from "./base-url.js";
import { getStockfishSettings } from "./settings.js";

const SKILL = { easy: 3, medium: 12, hard: 20 };
const MOVETIME = { easy: 150, medium: 800, hard: 2000 };
const INIT_TIMEOUT_MS = 90_000;
const MOVE_TIMEOUT_EXTRA_MS = 15_000;
const ANALYZE_TIMEOUT_MS = 180_000;

export class StockfishEngine {
  constructor() {
    this._worker = null;
    this._ready = false;
    this._initPromise = null;
    this._initTimeoutId = null;
    this._pending = null;
    this._appliedHashMb = null;
    this._appliedThreads = null;
    // Requests are strictly serialized: one UCI search at a time, so a
    // `bestmove` line can never be attributed to the wrong request.
    this._chain = Promise.resolve();
    this._destroyed = false;
  }

  _clearInitTimeout() {
    if (this._initTimeoutId) {
      clearTimeout(this._initTimeoutId);
      this._initTimeoutId = null;
    }
  }

  _resetInitState() {
    this._clearInitTimeout();
    if (this._worker) {
      this._worker.terminate();
      this._worker = null;
    }
    this._ready = false;
    this._initPromise = null;
    this._appliedHashMb = null;
    this._appliedThreads = null;
  }

  _buildEngineOptionCommands() {
    const { hashMb, threads } = getStockfishSettings();
    const cmds = [];
    if (hashMb !== this._appliedHashMb) {
      cmds.push(`setoption name Hash value ${hashMb}`);
      this._appliedHashMb = hashMb;
    }
    if (threads !== this._appliedThreads && threads > 1) {
      cmds.push(`setoption name Threads value ${threads}`);
      this._appliedThreads = threads;
    } else if (this._appliedThreads === null) {
      this._appliedThreads = threads;
    }
    return cmds;
  }

  // ── Lazy init ─────────────────────────────────────────────────────────────
  init() {
    if (this._initPromise) return this._initPromise;

    this._initPromise = new Promise((resolve, reject) => {
      try {
        const workerUrl = withBaseUrl("stockfish-19-lite-single.js");
        this._worker = new Worker(workerUrl);

        this._worker.onmessage = (e) => {
          const line = typeof e === "string" ? e : e.data;
          if (!line || typeof line !== "string") return;

          // Init handshake (handled before _ready is true)
          if (!this._ready) {
            if (line === "uciok") {
              for (const cmd of this._buildEngineOptionCommands()) {
                this._worker.postMessage(cmd);
              }
              this._worker.postMessage("isready");
              return;
            }
            if (line === "readyok") {
              this._ready = true;
              this._clearInitTimeout();
              resolve(this);
              return;
            }
          }

          this._dispatch(line);
        };

        this._worker.onerror = (error) => {
          console.error("Stockfish worker error:", error);
          this._resetInitState();
          if (this._pending) {
            const pending = this._pending;
            this._pending = null;
            pending.reject(error);
          }
          reject(error);
        };

        this._worker.postMessage("uci");

        this._initTimeoutId = setTimeout(() => {
          if (!this._ready) {
            this._resetInitState();
            reject(new Error("Stockfish init timed out"));
          }
        }, INIT_TIMEOUT_MS);
      } catch (error) {
        this._resetInitState();
        reject(error);
      }
    });

    return this._initPromise;
  }

  // ── Internal message dispatcher ───────────────────────────────────────────
  _dispatch(line) {
    if (!this._pending) return;
    const p = this._pending;

    if (p.type === "move") {
      if (line.startsWith("bestmove")) {
        this._pending = null;
        const uci = line.split(" ")[1];
        p.resolve(uci && uci !== "(none)" ? uci : null);
      }
    } else if (p.type === "analyze") {
      // Accumulate info lines (we want the last/deepest entry per multipv index)
      if (line.startsWith("info") && line.includes(" pv ")) {
        const pvIndexM = line.match(/multipv (\d+)/);
        const pvIndex = pvIndexM ? pvIndexM[1] : "1";
        const depthM = line.match(/depth (\d+)/);
        const cpM = line.match(/score cp (-?\d+)/);
        const mateM = line.match(/score mate (-?\d+)/);
        const pvM = line.match(/ pv (.+)$/);

        if (depthM && (cpM || mateM) && pvM) {
          p.infoLines[pvIndex] = {
            pvIdx: parseInt(pvIndex),
            depth: parseInt(depthM[1]),
            scoreCp: cpM ? parseInt(cpM[1]) : null,
            isMate: !!mateM,
            mateIn: mateM ? parseInt(mateM[1]) : null,
            pv: pvM[1].trim().split(" ").slice(0, 10),
          };
        }
      }

      if (line.startsWith("bestmove")) {
        this._pending = null;
        const bestUci = line.split(" ")[1];
        const lines = Object.values(p.infoLines).sort(
          (a, b) => a.pvIdx - b.pvIdx,
        );
        p.resolve({
          lines,
          bestMove: bestUci && bestUci !== "(none)" ? bestUci : null,
          scoreCp: lines[0]?.scoreCp ?? null,
          isMate: lines[0]?.isMate ?? false,
          mateIn: lines[0]?.mateIn ?? null,
          pv: lines[0]?.pv ?? [],
        });
      }
    }
  }

  // ── Serialized request scheduler ──────────────────────────────────────────
  /**
   * Queue a UCI search. A newer request preempts the running search with
   * `stop`: the running request still resolves (with the engine's best result
   * so far) and only then does the next one start. Requests are never
   * orphaned and never receive another request's `bestmove`.
   */
  _schedule(type, commands, timeoutMs) {
    if (this._destroyed) {
      return Promise.reject(new Error("Engine destroyed"));
    }
    if (this._pending && this._worker) {
      this._worker.postMessage("stop");
    }

    const task = this._chain.then(async () => {
      if (this._destroyed) throw new Error("Engine destroyed");
      await this.init();
      if (this._destroyed) throw new Error("Engine destroyed");

      return new Promise((resolve, reject) => {
        let timeoutId = null;
        const pending = {
          type,
          infoLines: {},
          resolve: (value) => {
            clearTimeout(timeoutId);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timeoutId);
            reject(error);
          },
        };
        timeoutId = setTimeout(() => {
          if (this._pending !== pending) return;
          this._pending = null;
          // A hung worker cannot be trusted any more — restart it lazily.
          this._resetInitState();
          reject(new Error("Stockfish request timed out"));
        }, timeoutMs);

        this._pending = pending;
        for (const command of commands) this._worker.postMessage(command);
      });
    });

    this._chain = task.catch(() => {});
    return task;
  }

  // ── Get best move (game mode) ─────────────────────────────────────────────
  /**
   * @param {string} fen fen string representing the position
   * @param {'easy'|'medium'|'hard'} difficulty controls skill level and movetime
   * @returns {Promise<string|null>} UCI move like "e2e4"
   */
  getMove(fen, difficulty = "medium") {
    const skill = SKILL[difficulty] ?? 12;
    const movetime = MOVETIME[difficulty] ?? 800;

    return this._schedule(
      "move",
      [
        ...this._buildEngineOptionCommands(),
        "setoption name MultiPV value 1",
        `setoption name Skill Level value ${skill}`,
        `position fen ${fen}`,
        `go movetime ${movetime}`,
      ],
      movetime + MOVE_TIMEOUT_EXTRA_MS,
    );
  }

  // ── Analyze position (coach mode) ────────────────────────────────────────
  /**
   * @param {string} fen fen string representing the position
   * @param {number} [depth] search depth
   * @param {number} [multiPV]   number of top lines to return
   * @returns {Promise<{ lines, bestMove, scoreCp, isMate, mateIn, pv }>} analysis result with multiple lines and best move
   */
  analyze(fen, depth, multiPV, { clearHash = false } = {}) {
    const cfg = getStockfishSettings();
    const resolvedDepth = depth ?? cfg.analysisDepth;
    const resolvedMultiPV = multiPV ?? cfg.multiPV;
    return this._schedule(
      "analyze",
      [
        ...this._buildEngineOptionCommands(),
        ...(clearHash ? ["ucinewgame"] : []),
        `setoption name MultiPV value ${resolvedMultiPV}`,
        "setoption name Skill Level value 20", // full strength for analysis
        `position fen ${fen}`,
        `go depth ${resolvedDepth}`,
      ],
      ANALYZE_TIMEOUT_MS,
    );
  }

  // ── Convert UCI move string → chess.js move object ────────────────────────
  static uciToMove(uci) {
    if (!uci || uci.length < 4) return null;
    return {
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length === 5 ? uci[4] : undefined,
    };
  }

  // ── Cleanup ───────────────────────────────────────────────────────────────
  destroy() {
    this._destroyed = true;
    this._clearInitTimeout();
    if (this._pending) {
      this._pending.reject(new Error("Engine destroyed"));
      this._pending = null;
    }
    if (this._worker) {
      this._worker.terminate();
      this._worker = null;
    }
    this._ready = false;
    this._initPromise = null;
    this._appliedHashMb = null;
    this._appliedThreads = null;
  }
}

// ── Singleton helpers ─────────────────────────────────────────────────────────
let _instance = null;

/**
 *
 */
export const getStockfishEngine = () => {
  if (!_instance) _instance = new StockfishEngine();
  return _instance;
};

/**
 *
 */
export const destroyStockfishEngine = () => {
  if (_instance) {
    _instance.destroy();
    _instance = null;
  }
};
