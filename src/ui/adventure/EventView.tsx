import { useContent } from '@ui/useContent';
import type { RunState } from '@adventure/schema';
import { eventStep, oddsLabel } from '@adventure/data/events';
import { eventAt, eventChoiceOpen } from '@adventure/run';
import * as adv from '@adventure/store';

/**
 * Event ('?') node: a copied place with up to two steps. A chance shows its odds on the
 * button; once resolved, the result line stays until the player moves on.
 */
export function EventView({ run, nodeId }: { run: RunState; nodeId: string }) {
  const { registry } = useContent();
  const node = run.map.nodes[nodeId];
  const event = eventAt(run, nodeId);
  if (!node || !event) return null;
  const step = eventStep(event, node.eventPath ?? []);
  const done = node.eventResult !== undefined;

  return (
    <div className="advpanel advevent">
      <h2>{event.icon} {event.title}</h2>
      <p className="muted">A copy of {event.place}</p>
      {done ? (
        <>
          <p className="advevent__body">{node.eventResult}</p>
          <div className="advpanel__actions">
            <button className="btn-end" onClick={() => adv.leaveNode()}>Back to the map →</button>
          </div>
        </>
      ) : (
        <>
          <p className="advevent__body">{step.body}</p>
          <div className="advevent__choices">
            {step.choices.map((choice, idx) => {
              const open = eventChoiceOpen(run, choice);
              const tooPoor = choice.cost !== undefined && run.coins < choice.cost;
              const note = open ? '' : tooPoor ? ' (not enough coins)' : choice.requiresEnhanced ? ' (no enhanced card)' : ' (deck too small)';
              return (
                <button key={idx} className="advevent__choice" disabled={!open} onClick={() => adv.chooseEventOption(registry, idx)}>
                  <span>
                    {choice.label}
                    {choice.cost ? ` · ⊙ ${choice.cost}` : ''}
                    {choice.chance ? ` · ${oddsLabel(choice.chance)}` : ''}
                  </span>
                  {note && <span className="advevent__note">{note}</span>}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
