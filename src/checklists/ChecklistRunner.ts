import { ALL_CHECKLISTS, NORMAL_CHECKLISTS, type Checklist, type ChecklistContext } from './checklists';

/** What the checklist panel shows. */
export interface ChecklistSnapshot {
  activeId: string;
  /** Ticks of the active list, item by item. */
  checked: boolean[];
  /** Items ticked in each list, by id (for the list picker). */
  done: Record<string, number>;
  /** The normal checklist that follows the active one, or null (the last one, or an emergency). */
  nextId: string | null;
}

/** An automatic item ticks when its condition has held this long (passing through does not count). */
export const AUTO_HOLD_SECONDS = 1.5;

const byId = new Map(ALL_CHECKLISTS.map((c) => [c.id, c]));

export function checklistById(id: string): Checklist {
  const list = byId.get(id);
  if (!list) throw new Error(`Unknown checklist ${id}`);
  return list;
}

/**
 * Keeps the ticks of every checklist. Only the active list ticks itself from the sim state
 * (`update`), so an item such as "Throttle — IDLE" in the securing list is not ticked during the
 * run-up. Automatic ticks stay ticked; the pilot can tick or untick any item.
 */
export class ChecklistRunner {
  private activeId: string;
  private readonly checked = new Map<string, boolean[]>();
  /** How long each automatic item of the active list has been satisfied, s. */
  private held: number[] = [];
  /** Changes on every tick, so the UI knows when to redraw. */
  version = 0;

  constructor(activeId: string = NORMAL_CHECKLISTS[0].id) {
    this.activeId = checklistById(activeId).id;
  }

  get active(): Checklist {
    return checklistById(this.activeId);
  }

  select(id: string): void {
    this.activeId = checklistById(id).id;
    this.held = [];
    this.version++;
  }

  /** Ticks (or unticks) one item of the active list. */
  toggle(index: number): void {
    const ticks = this.ticks(this.activeId);
    if (index < 0 || index >= ticks.length) return;
    ticks[index] = !ticks[index];
    this.version++;
  }

  /** Ticks the first unticked item of the active list (the "check" key). */
  checkNext(): void {
    const ticks = this.ticks(this.activeId);
    const i = ticks.indexOf(false);
    if (i >= 0) {
      ticks[i] = true;
      this.version++;
    }
  }

  /** Unticks the active list, to run it again. */
  resetActive(): void {
    this.checked.delete(this.activeId);
    this.version++;
  }

  /** A new flight: every list unticked, starting at `activeId`. */
  resetAll(activeId: string): void {
    this.checked.clear();
    this.activeId = checklistById(activeId).id;
    this.held = [];
    this.version++;
  }

  /** Ticks the active list's automatic items that the sim state has satisfied for a moment. */
  update(context: ChecklistContext, dt: number): void {
    const ticks = this.ticks(this.activeId);
    this.active.items.forEach((item, i) => {
      if (ticks[i] || !item.done) return;
      this.held[i] = item.done(context, ticks) ? (this.held[i] ?? 0) + dt : 0;
      if (this.held[i] >= AUTO_HOLD_SECONDS) {
        ticks[i] = true;
        this.version++;
      }
    });
  }

  snapshot(): ChecklistSnapshot {
    const done: Record<string, number> = {};
    for (const [id, ticks] of this.checked) done[id] = ticks.filter(Boolean).length;
    const normal = NORMAL_CHECKLISTS.findIndex((c) => c.id === this.activeId);
    return {
      activeId: this.activeId,
      checked: [...this.ticks(this.activeId)],
      done,
      nextId: normal >= 0 && normal < NORMAL_CHECKLISTS.length - 1 ? NORMAL_CHECKLISTS[normal + 1].id : null,
    };
  }

  private ticks(id: string): boolean[] {
    let ticks = this.checked.get(id);
    if (!ticks) {
      ticks = checklistById(id).items.map(() => false);
      this.checked.set(id, ticks);
    }
    return ticks;
  }
}

/** The checklist that suits a start: parked → before engine start, lined up → before takeoff, in the air → cruise or landing. */
export function firstChecklist(start: { parked?: boolean; air?: { airspeed: number } }, onFinal: boolean): string {
  if (start.air) return onFinal ? 'before-landing' : 'cruise';
  return start.parked ? 'before-start' : 'before-takeoff';
}
