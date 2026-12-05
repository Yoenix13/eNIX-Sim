import { checklistById, type ChecklistSnapshot } from '../checklists/ChecklistRunner';
import { EMERGENCY_CHECKLISTS, NORMAL_CHECKLISTS } from '../checklists/checklists';

type Command = { select: string } | { toggle: number } | 'next' | 'reset';

interface Props {
  snapshot: ChecklistSnapshot;
  onCommand: (cmd: Command) => void;
  onClose: () => void;
}

/**
 * The checklist panel (K): pick a list, read it challenge by challenge. Items with a small AUTO
 * mark tick themselves when the aircraft matches them; the pilot ticks the rest (click, or Space
 * for the next one). The next item to do is marked in amber.
 */
export function ChecklistPanel({ snapshot, onCommand, onClose }: Props) {
  const list = checklistById(snapshot.activeId);
  const next = snapshot.checked.indexOf(false);
  const done = snapshot.checked.filter(Boolean).length;
  const complete = next < 0;
  const emergency = list.kind === 'emergency';
  const nextId = snapshot.nextId;
  const progress = (id: string) => {
    const n = snapshot.done[id] ?? 0;
    const of = checklistById(id).items.length;
    return n === 0 ? '' : n === of ? '  ✓' : `  ${n}/${of}`;
  };
  return (
    <aside className={`checklist glass${emergency ? ' checklist--emergency' : ''}`} aria-label="Checklist">
      <div className="graphics__head">
        <span className="label">Checklist · C172</span>
        <button type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={onClose} aria-label="Close checklist">
          ✕
        </button>
      </div>
      <select
        className="checklist__select"
        value={snapshot.activeId}
        onChange={(e) => {
          onCommand({ select: e.target.value });
          e.target.blur(); // keys go back to the sim
        }}
        aria-label="Checklist"
      >
        <optgroup label="Normal procedures">
          {NORMAL_CHECKLISTS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title + progress(c.id)}
            </option>
          ))}
        </optgroup>
        <optgroup label="Emergency procedures">
          {EMERGENCY_CHECKLISTS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title + progress(c.id)}
            </option>
          ))}
        </optgroup>
      </select>
      <ol className="checklist__items">
        {list.items.map((item, i) => {
          const checked = snapshot.checked[i];
          return (
            <li key={`${item.challenge}-${i}`}>
              <button
                type="button"
                className={`checklist__item${checked ? ' checklist__item--done' : ''}${i === next ? ' checklist__item--next' : ''}`}
                aria-pressed={checked}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onCommand({ toggle: i })}
              >
                <span className="checklist__box" aria-hidden="true">
                  {checked ? '✓' : ''}
                </span>
                <span className="checklist__challenge">{item.challenge}</span>
                <span className="checklist__leader" aria-hidden="true" />
                <span className="checklist__response">
                  {item.response}
                  {item.done && !checked && (
                    <span className="checklist__auto" title="Ticks itself when the aircraft matches">
                      AUTO
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="checklist__foot">
        <span className={`checklist__count${complete ? ' checklist__count--done' : ''}`}>
          {complete ? `${list.title}: complete` : `${done} / ${list.items.length}`}
        </span>
        <div className="graphics__options">
          {!complete && (
            <button type="button" className="chip" title="Tick the next item (Space)" onMouseDown={(e) => e.preventDefault()} onClick={() => onCommand('next')}>
              Check
            </button>
          )}
          <button type="button" className="chip" title="Untick this list" onMouseDown={(e) => e.preventDefault()} onClick={() => onCommand('reset')}>
            Reset
          </button>
          {nextId && (
            <button
              type="button"
              className={`chip${complete ? ' chip--active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onCommand({ select: nextId })}
            >
              {`${checklistById(nextId).title} ›`}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
