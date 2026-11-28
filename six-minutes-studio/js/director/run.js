// The director's executor: asks the step machine for the next move and runs it, one move at a time.
//
// kick() is debounced (debounceMs, 500 by default) and only acts while the director is on, not paused, and was
// started on this computer. A kick that comes while a move runs leads to exactly one more pass after it. A move that
// throws pauses the director with director.error; it is never tried again until carryOn() (or start()).
// A paid move's cost is added to director.spent before its op is called, so a failed paid job still counts.
//
// ops: one async function per Move.op (same names), each called with the move, plus approveMixStop, approveSheet
// and approveOnCam for the three stops. stop() only stops this executor kicking (the film was closed); the saved
// state stays as it is.
import { nextMove, startDirector } from "./plan.js";
import { addSpend, raise as raiseCeiling } from "./ceiling.js";

const STOP_OPS = { mix: "approveMixStop", sheet: "approveSheet", oncam: "approveOnCam" };
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeDirector({ store, ops, gatherView, computer, now = Date.now, log, sleep = defaultSleep, debounceMs = 500 }) {
  const say = log ?? ((text) => store.log(text));
  let stopped = false, running = false, wanted = false, loop = Promise.resolve();

  const ready = () => {
    const d = store.state.director;
    return !stopped && !!d?.on && !d.paused && d.runner === computer;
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
        do { wanted = false; await sleep(debounceMs); } while (wanted && !stopped);
        if (!ready()) break;
        if (await pass()) wanted = true; // a move ran: look for the next one
      }
    } finally {
      running = false;
    }
  }

  // One move. True when an op ran and the director should look again.
  async function pass() {
    let move = null;
    try {
      const view = await gatherView();
      if (!ready()) return false;
      move = nextMove(store.state, view);
      if (move.stop) {
        await store.update((s) => {
          s.director.stop = move.stop;
          s.director.raiseNeed = move.stop === "ceiling" ? (move.need ?? null) : null;
        });
        return false;
      }
      if (!move.op) return false; // wait, idle or done
      const op = ops[move.op];
      if (typeof op !== "function") throw new Error(`Claude doesn't know how to do the step "${move.op}".`);
      if (move.cost != null && move.cost !== 0) {
        await store.update((s) => { s.director = addSpend(s.director, move.cost); });
      }
      await op(move);
      return true;
    } catch (e) {
      const text = e?.message || String(e);
      await store.update((s) => {
        if (!s.director) return;
        s.director.paused = true;
        s.director.error = { move: move?.op ?? null, text, at: now() };
      });
      await say(`Claude paused the film: ${text}`);
      return false;
    }
  }

  async function start() {
    stopped = false;
    await store.update((s) => {
      if (s.director?.on) { s.director.paused = false; s.director.error = null; }
      else s.director = startDirector(s, { runner: computer, now: now() });
    });
    kick();
  }

  async function pause() {
    await store.update((s) => { if (s.director) s.director.paused = true; });
  }

  async function carryOn() {
    await store.update((s) => {
      const d = s.director;
      if (!d) return;
      d.paused = false;
      d.error = null;
      if (d.stop === "ceiling") d.stop = null;
    });
    kick();
  }

  // Jon raises the ceiling at a ceiling stop. A bad number throws and nothing is saved.
  async function raise(by) {
    await store.update((s) => {
      s.director = raiseCeiling(s.director, by);
      if (s.director.stop === "ceiling") s.director.stop = null;
    });
    kick();
  }

  async function approveStop(kind, opts) {
    const name = STOP_OPS[kind];
    if (!name) throw new Error(`There is no stop called "${kind}".`);
    await ops[name](opts);
    await store.update((s) => {
      s.director.done[kind] = now();
      s.director.stop = null;
    });
    kick();
  }

  function stop() {
    stopped = true;
    wanted = false;
  }

  return { start, pause, carryOn, kick, stop, approveStop, raise };
}
