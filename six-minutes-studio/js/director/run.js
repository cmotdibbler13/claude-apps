// The director's executor: asks the step machine for the next move and runs it, one move at a time.
//
// kick() is debounced (debounceMs, 500 by default, but a pass runs at most maxWaitMs after the first kick however
// many follow) and only acts while the director is on, not paused, and was started on this computer. A kick that
// comes while a move runs leads to exactly one more pass after it. A move that throws pauses the director with
// director.error; it is never tried again until carryOn() (or start()). An op that resolves but changes nothing
// (the same move, the same state and the same view next time) pauses too, rather than run again and again.
// A paid move's cost is added to director.spent before its op is called, so a failed paid job still counts.
//
// ops: one async function per Move.op (same names), each called with the move, plus approveMixStop, approveSheet
// and approveOnCam for the three stops. stop() only stops this executor kicking (the film was closed); the saved
// state stays as it is. Jon's actions refuse on the other computer: only the computer that started it runs a film.
// takeOver() moves a film to this computer when it is paused, or its computer isn't seen (runnerSeen(name), from
// presence), so a film is never stranded on a computer that is off. An op that fails after stop() (the film was
// closed under it) doesn't pause the film: it carries on from its saved state when the film is opened again.
import { nextMove, startDirector } from "./plan.js";
import { addSpend, raise as raiseCeiling } from "./ceiling.js";

const STOP_OPS = { mix: "approveMixStop", sheet: "approveSheet", oncam: "approveOnCam" };
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const viewKey = (view) => JSON.stringify(view ?? {}, (k, v) => (v instanceof Set ? [...v].sort() : v));

export function makeDirector({ store, ops, gatherView, computer, now = Date.now, log, sleep = defaultSleep, debounceMs = 500, maxWaitMs = 2000, runnerSeen = () => true }) {
  const say = async (text) => {
    try { await (log ?? ((t) => store.log(t)))(text); } catch { /* the log is best effort */ }
  };
  const maxSleeps = Math.max(1, Math.floor(maxWaitMs / debounceMs));
  let stopped = false, running = false, wanted = false, loop = Promise.resolve();
  let lastRun = null; // { move, view, state } as JSON: the last op that resolved, and the state just before it ran

  const ready = () => {
    const d = store.state.director;
    return !stopped && !!d?.on && !d.paused && d.runner === computer;
  };

  // Jon's actions: refused when another computer runs this film. Called inside store.update, so nothing is saved.
  const mine = (s) => {
    const runner = s.director?.runner;
    if (runner && runner !== computer) throw new Error(`Claude is running this film on ${runner}.`);
  };

  function kick() {
    if (!ready()) return running ? loop : Promise.resolve();
    wanted = true;
    if (!running) { running = true; loop = run(); }
    return loop;
  }

  async function run() {
    try {
      while (wanted && !stopped) {
        let sleeps = 0;
        do { wanted = false; await sleep(debounceMs); sleeps++; } while (wanted && !stopped && sleeps < maxSleeps);
        wanted = false;
        if (!ready()) break;
        if (await pass()) wanted = true; // a move ran: look for the next one
      }
    } catch (e) {
      await say(`Claude stopped working on the film: ${e?.message || String(e)}`);
    } finally {
      running = false;
    }
  }

  const pauseWith = async (op, text) => {
    lastRun = null;
    await store.update((s) => {
      if (!s.director) return;
      s.director.paused = true;
      s.director.error = { move: op ?? null, text, at: now() };
    });
    await say(`Claude paused the film: ${text}`);
  };

  // One move. True when an op ran and the director should look again.
  async function pass() {
    let move = null;
    try {
      const view = await gatherView();
      if (!ready()) return false;
      move = nextMove(store.state, view);
      if (move.stop) {
        const need = move.stop === "ceiling" ? (move.need ?? null) : null;
        const d = store.state.director;
        if (d.stop === move.stop && (d.raiseNeed ?? null) === need) return false; // already saved: a save would kick again
        await store.update((s) => {
          s.director.stop = move.stop;
          s.director.raiseNeed = need;
        });
        return false;
      }
      if (!move.op) return false; // wait, idle or done
      const op = ops[move.op];
      if (typeof op !== "function") throw new Error(`Claude doesn't know how to do the step "${move.op}".`);
      const key = { move: JSON.stringify(move), view: viewKey(view) };
      if (lastRun && lastRun.move === key.move && lastRun.view === key.view && lastRun.state === JSON.stringify(store.state)) {
        await pauseWith(move.op, `Claude did "${move.op}" but nothing changed, so it stopped rather than try again.`);
        return false;
      }
      const cost = move.cost != null && move.cost !== 0 ? move.cost : null;
      if (cost != null) {
        await store.update((s) => { s.director = addSpend(s.director, cost); });
        if (!ready()) { // paused or stopped while the spend was saved: the op never fires, so give the spend back
          await store.update((s) => { s.director = addSpend(s.director, -cost); });
          return false;
        }
      }
      const before = JSON.stringify(store.state); // with the spend: the next pass compares against this
      await op(move);
      lastRun = { ...key, state: before };
      return true;
    } catch (e) {
      if (stopped) return false; // the film was closed under the op
      await pauseWith(move?.op, e?.message || String(e));
      return false;
    }
  }

  // Internal kicks never reject (run() logs its own failures); this only guards against the unexpected.
  const carryOnKicking = () => { kick().catch((e) => say(`Claude stopped working on the film: ${e?.message || String(e)}`)); };

  async function start() {
    stopped = false;
    lastRun = null;
    await store.update((s) => {
      mine(s);
      if (s.director?.on) { s.director.paused = false; s.director.error = null; }
      else s.director = startDirector(s, { runner: computer, now: now() });
    });
    carryOnKicking();
  }

  async function pause() {
    await store.update((s) => { if (s.director) s.director.paused = true; });
  }

  async function carryOn() {
    lastRun = null;
    await store.update((s) => {
      mine(s);
      const d = s.director;
      if (!d) return;
      d.paused = false;
      d.error = null;
      if (d.stop === "ceiling") { d.stop = null; d.raiseNeed = null; }
    });
    carryOnKicking();
  }

  // Jon raises the ceiling at a ceiling stop. A bad number throws and nothing is saved.
  async function raise(by) {
    await store.update((s) => {
      mine(s);
      s.director = raiseCeiling(s.director, by);
      if (s.director.stop === "ceiling") s.director.stop = null;
    });
    carryOnKicking();
  }

  async function approveStop(kind, opts) {
    const d = store.state.director;
    if (!d) throw new Error("Claude isn't making this film.");
    mine(store.state);
    const name = STOP_OPS[kind];
    if (!name) throw new Error(`There is no stop called "${kind}".`);
    if (d.stop !== kind) throw new Error("Claude isn't waiting at that stop.");
    if (typeof ops[name] !== "function") throw new Error(`Claude doesn't know how to do the step "${name}".`);
    await ops[name](opts);
    await store.update((s) => {
      s.director.done[kind] = now();
      s.director.stop = null;
    });
    carryOnKicking();
  }

  // The film runs on this computer from now on: allowed while it is paused, or when its computer isn't seen.
  async function takeOver() {
    if (!store.state.director?.on) throw new Error("Claude isn't making this film.");
    const allowed = (d) => d.runner === computer || d.paused || !runnerSeen(d.runner);
    if (!allowed(store.state.director)) throw new Error(`Claude is running this film on ${store.state.director.runner}.`);
    await store.update((s) => {
      const d = s.director;
      if (!d?.on) throw new Error("Claude isn't making this film.");
      if (!allowed(d)) throw new Error(`Claude is running this film on ${d.runner}.`);
      d.runner = computer;
    });
    stopped = false; // only once the film is this computer's: a refusal changes nothing
    lastRun = null;
    carryOnKicking();
  }

  // Stops this executor; resolves once a move that is running has finished.
  function stop() {
    stopped = true;
    wanted = false;
    return running ? loop : Promise.resolve();
  }

  return { start, pause, carryOn, kick, stop, approveStop, raise, takeOver };
}

// The director of the one open film. make(store, isCurrent) -> { d, ...extras } builds a director whose ops check
// isCurrent() (this director is still the open one, not only the same store: the session keeps one store per film,
// so A, then B, then A again gives the same store). A new director doesn't kick until every older one has stopped,
// and stop() waits for a move that is running, so two directors never run moves on one film at once.
export function makeDirectorSlot(make) {
  let cur = null, stopping = Promise.resolve();
  const retire = () => {
    const prev = cur;
    cur = null;
    if (prev) stopping = Promise.all([stopping, Promise.resolve(prev.d.stop()).catch(() => {})]).then(() => {});
    return stopping;
  };
  return {
    get current() { return cur; },
    open(store) {
      retire();
      const entry = { store, ready: false };
      const isCurrent = () => cur === entry;
      Object.assign(entry, make(store, isCurrent));
      cur = entry;
      entry.started = stopping.then(() => {
        if (!isCurrent()) return;
        entry.ready = true;
        return entry.d.kick();
      }).catch(() => {});
      return entry;
    },
    close: retire,
    kick() {
      if (!cur?.ready) return Promise.resolve();
      return cur.d.kick();
    },
  };
}
