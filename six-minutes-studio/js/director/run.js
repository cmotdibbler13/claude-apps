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
// state stays as it is. The user's actions refuse on the other computer: only the computer that started it runs a film.
// takeOver() moves a film to this computer only when its computer isn't seen (runnerSeen(name), from presence), so a
// film is never stranded on a computer that is off, and never taken from one that is working on it (R13). Each pass,
// takeOver and each of the user's presses (start, carryOn, skip, raise, approveStop) first reads the film again from disk
// (store.reload): a film the other computer took over (or started since this copy was read) is left alone, with
// nothing saved (R16). An op that fails after stop() (the film was closed under it) doesn't pause the film: it
// carries on from its saved state when the film is opened again.
// A saved stop that the plan has moved on from (the user redid a shot at Stop 2, so Claude waits for the new take) is
// cleared; the ceiling stop holds until Raise, Carry on or Skip this one.
import { nextMove, startDirector, moveLabel } from "./plan.js";
import { addSpend, raise as raiseCeiling } from "./ceiling.js";

const STOP_OPS = { mix: "approveMixStop", sheet: "approveSheet", oncam: "approveOnCam" };
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const viewKey = (view) => JSON.stringify(view ?? {}, (k, v) => (v instanceof Set ? [...v].sort() : v));

const readAgain = async (store) => { if (typeof store.reload === "function") await store.reload(); };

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

  // The user's actions: refused when another computer runs this film. Called inside store.update, so nothing is saved.
  const mine = (s) => {
    const runner = s.director?.runner;
    if (runner && runner !== computer) throw new Error(`Claude is running this film on ${runner}.`);
  };
  // Each press reads the film again first: a computer that was briefly unseen and taken over (or a copy read before
  // the other computer pressed start) refuses instead of writing from its old copy (R16).
  const freshMine = async () => { await readAgain(store); mine(store.state); };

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
      await readAgain(store); // the other computer may have taken the film over: then nothing is saved here
      if (!ready()) return false;
      const view = await gatherView();
      if (!ready()) return false;
      move = nextMove(store.state, view);
      if (move.stop) {
        const need = move.stop === "ceiling" ? (move.need ?? null) : null;
        const forId = move.stop === "ceiling" && need == null ? move.id ?? null : null;
        const d = store.state.director;
        if (d.stop === move.stop && (d.raiseNeed ?? null) === need && (d.raiseFor ?? null) === forId) return false; // already saved: a save would kick again
        await store.update((s) => {
          s.director.stop = move.stop;
          s.director.raiseNeed = need;
          s.director.raiseFor = forId;
        });
        return false;
      }
      const held = store.state.director.stop;
      if (held && held !== "ceiling") {
        await store.update((s) => { if (s.director?.stop === held) s.director.stop = null; });
      }
      if (!move.op) return false; // wait, idle or done
      const op = ops[move.op];
      if (typeof op !== "function") throw new Error(`Claude doesn't know how to do the step "${moveLabel(move)}".`);
      const key = { move: JSON.stringify(move), view: viewKey(view) };
      if (lastRun && lastRun.move === key.move && lastRun.view === key.view && lastRun.state === JSON.stringify(store.state)) {
        await pauseWith(move.op, `Claude tried the step "${moveLabel(move)}" but nothing changed, so it stopped rather than try again.`);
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
    await freshMine();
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

  // At an unknown cost (raiseFor), Carry on asks that cost again: its estimate is cleared so the plan re-prices it.
  async function carryOn() {
    await freshMine();
    lastRun = null;
    let forId = null;
    await store.update((s) => {
      mine(s);
      const d = s.director;
      if (!d) return;
      d.paused = false;
      d.error = null;
      if (d.stop === "ceiling") {
        forId = d.raiseFor ?? null;
        if (forId && d.estimates) {
          for (const k of ["shots", "clips"]) {
            if (d.estimates[k] && forId in d.estimates[k]) { const { [forId]: _, ...rest } = d.estimates[k]; d.estimates[k] = rest; }
          }
        }
        d.stop = null; d.raiseNeed = null; d.raiseFor = null;
      }
    });
    if (forId) { try { ops.forgetEstimate?.(forId); } catch { /* best effort: the plan asks again anyway */ } }
    carryOnKicking();
  }

  // At an unknown cost: leave that shot, clip or cue for Stop 2 (director.skipped) and carry on.
  async function skip() {
    await freshMine();
    await store.update((s) => {
      mine(s);
      const d = s.director;
      if (!d || d.stop !== "ceiling" || !d.raiseFor) throw new Error("Claude isn't waiting on a cost.");
      d.skipped = { ...(d.skipped ?? {}), [d.raiseFor]: now() };
      d.stop = null; d.raiseNeed = null; d.raiseFor = null;
      d.paused = false; d.error = null;
    });
    lastRun = null;
    carryOnKicking();
  }

  // The user raises the ceiling at a ceiling stop. A bad number throws and nothing is saved.
  async function raise(by) {
    await freshMine();
    await store.update((s) => {
      mine(s);
      s.director = raiseCeiling(s.director, by);
      if (s.director.stop === "ceiling") { s.director.stop = null; s.director.raiseFor = null; }
    });
    carryOnKicking();
  }

  async function approveStop(kind, opts) {
    await readAgain(store);
    const d = store.state.director;
    if (!d) throw new Error("Claude isn't making this film.");
    mine(store.state);
    const name = STOP_OPS[kind];
    if (!name) throw new Error(`There is no stop called "${kind}".`);
    if (d.stop !== kind) throw new Error("Claude isn't waiting at that stop.");
    if (typeof ops[name] !== "function") throw new Error(`Claude doesn't know how to do the step "${moveLabel(name)}".`);
    // The plan must still be at that stop (a redo started since means Claude waits for its new take first).
    if (nextMove(store.state, await gatherView()).stop !== kind) throw new Error("Claude isn't waiting at that stop.");
    await ops[name](opts);
    await store.update((s) => {
      s.director.done[kind] = now();
      s.director.stop = null;
    });
    carryOnKicking();
  }

  // The film runs on this computer from now on: allowed only when its computer isn't seen (R13). The film is read
  // again first, so the other computer's takes, picks and spend are kept, not overwritten from an old copy.
  async function takeOver() {
    await readAgain(store);
    if (!store.state.director?.on) throw new Error("Claude isn't making this film.");
    const allowed = (d) => d.runner === computer || !runnerSeen(d.runner);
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

  return { start, pause, carryOn, skip, kick, stop, approveStop, raise, takeOver };
}

// The read-only panel on the computer that isn't running the film: every `every` ms (30 s) the film is read again
// while another computer runs it, or while no director runs it (so a director started on the other computer shows
// here, read-only, and this computer never offers a second start from its old copy), and onChange() is called when
// something changed (the app renders). Not while this computer runs it (each pass reads it). Returns stop().
export function watchReadOnly({ store, computer, onChange, every = 30000, setTimer = setInterval, clearTimer = clearInterval }) {
  const tick = async () => {
    const d = store.state?.director;
    // Read while another computer runs the film, and while no director runs it (the other computer may press start).
    if (d?.on && d.runner === computer) return;
    const before = JSON.stringify(store.state);
    try { await store.reload(); } catch { return; }
    if (JSON.stringify(store.state) !== before) onChange();
  };
  const id = setTimer(() => tick().catch(() => {}), every);
  return () => clearTimer(id);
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
