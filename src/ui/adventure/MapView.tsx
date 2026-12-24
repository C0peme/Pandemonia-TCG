import type { NodeKind, RunState } from '@adventure/schema';
import { reachableNodeIds } from '@adventure/run';
import { useState } from 'react';
import { useContent } from '@ui/useContent';
import { extendPlan, placeInfo, planLine, planTotals, validPlan, type PlaceInfo } from '@adventure/placeCard';
import { overgrownNodeIds } from '@adventure/run';
import { ECON } from '@adventure/economy';
import { bossForAct } from '@adventure/data/bosses';
import { COPPER_MECH_HP, COPPER_MECH_ICON, COPPER_MECH_NAME } from '@adventure/data/copperMech';
import * as adv from '@adventure/store';

const KIND_ICON: Record<NodeKind, string> = {
  combat: '⚔',
  store: '⌸',
  enhance: '✧',
  trial: '⌂',
  boss: '♛',
  elite: '☠',
  rest: '☾',
  event: '?',
};
const KIND_LABEL: Record<NodeKind, string> = {
  combat: 'Battle',
  store: 'Store',
  enhance: 'Enhancement',
  trial: 'Trial',
  boss: 'BOSS',
  elite: 'Elite',
  rest: 'Rest Site',
  event: 'Event',
};

const W = 700;
const ROW_H = 92;
const PAD = 56;

const PLAN_KEY = 'pandemonia.adventure.plan.v1';

/** The planned route for this act, kept between visits to the map. */
const usePlan = (run: RunState): [string[], (p: string[]) => void] => {
  const key = `${run.seed}:${run.act}`;
  const [plan, setPlanState] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PLAN_KEY) ?? '{}') as { key?: string; path?: string[] };
      return saved.key === key && Array.isArray(saved.path) ? saved.path : [];
    } catch {
      return [];
    }
  });
  const setPlan = (path: string[]): void => {
    setPlanState(path);
    try {
      localStorage.setItem(PLAN_KEY, JSON.stringify({ key, path }));
    } catch {
      /* storage unavailable: the plan lasts this visit */
    }
  };
  // Walking the plan uses it up: drop the places already reached, and drop a plan the
  // run has left (another branch taken, or a new act).
  let live = plan;
  const here = live.indexOf(run.currentNodeId ?? '');
  if (here >= 0) live = live.slice(here + 1);
  if (!validPlan(run, live)) live = [];
  return [live, setPlan];
};

/** The act map: an SVG of layered places, start at the bottom, boss on top, with a place card and a planned route. */
export function MapView({ run }: { run: RunState }) {
  const { registry } = useContent();
  const { layers, nodes } = run.map;
  const H = PAD * 2 + (layers.length - 1) * ROW_H;
  const pos = (id: string): { x: number; y: number } => {
    const n = nodes[id]!;
    const width = layers[n.layer]!.length;
    return { x: ((n.col + 1) / (width + 1)) * W, y: H - PAD - n.layer * ROW_H };
  };
  const reachable = new Set(reachableNodeIds(run));
  const [plan, setPlan] = usePlan(run);
  const planned = new Set(plan);
  const planEdges = new Set(plan.map((id, i) => `${i === 0 ? run.currentNodeId ?? '' : plan[i - 1]}->${id}`));
  const [selected, setSelected] = useState<string | null>(null);
  const focus = selected ?? plan[0] ?? null;
  const info = focus ? placeInfo(registry, run, focus) : undefined;
  const totals = planTotals(registry, run, plan);

  return (
    <div className="advmap advmap--forest">
      <div className="advmap__body">
        <svg viewBox={`0 0 ${W} ${H}`} className="advmap__svg">
          {/* Edges under the nodes. */}
          {Object.values(nodes).map((n) =>
            n.next.map((t) => {
              const a = pos(n.id);
              const b = pos(t);
              const lit = run.currentNodeId === n.id && reachable.has(t);
              const inPlan = planEdges.has(`${n.id}->${t}`);
              return (
                <line
                  key={`${n.id}->${t}`}
                  x1={a.x} y1={a.y - 26} x2={b.x} y2={b.y + 26}
                  className={`advmap__edge${lit ? ' advmap__edge--lit' : ''}${inPlan ? ' advmap__edge--plan' : ''}`}
                />
              );
            }),
          )}
          {Object.values(nodes).map((n) => {
            const { x, y } = pos(n.id);
            const canGo = reachable.has(n.id);
            const isCurrent = run.currentNodeId === n.id;
            const boss = n.kind === 'boss' ? bossForAct(n.seed, run.act) : undefined;
            const ichor = n.infection?.length ?? 0;
            const cls = [
              'advmap__node',
              canGo ? 'advmap__node--go' : '',
              n.visited ? 'advmap__node--done' : '',
              isCurrent ? 'advmap__node--here' : '',
              n.kind === 'boss' ? 'advmap__node--boss' : '',
              n.kind === 'trial' ? 'advmap__node--trial' : '',
              n.kind === 'elite' ? 'advmap__node--elite' : '',
              ichor ? 'advmap__node--infected' : '',
              planned.has(n.id) ? 'advmap__node--plan' : '',
              focus === n.id ? 'advmap__node--sel' : '',
            ].filter(Boolean).join(' ');
            return (
              <g key={n.id} className={cls} onClick={() => setSelected(n.id)}>
                <title>{placeInfo(registry, run, n.id)?.title ?? KIND_LABEL[n.kind]}</title>
                <circle cx={x} cy={y} r={n.kind === 'boss' ? 30 : 24} />
                <text x={x} y={y + 1} textAnchor="middle" dominantBaseline="middle" className="advmap__icon">
                  {n.kind === 'boss' && boss ? boss.icon : KIND_ICON[n.kind]}
                </text>
                <text x={x} y={y + (n.kind === 'boss' ? 46 : 40)} textAnchor="middle" className="advmap__label">
                  {n.visited ? '✓' : n.kind === 'boss' && boss ? boss.name : KIND_LABEL[n.kind]}
                </text>
              </g>
            );
          })}
        </svg>
        {info && focus && (
          <PlaceCardPanel
            info={info}
            canGo={reachable.has(focus)}
            inPlan={planned.has(focus)}
            onGo={() => { adv.pickNode(focus); setSelected(null); }}
            onPlan={() => setPlan(extendPlan(run, plan, focus))}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
      <div className="advplan">
        <div className="advplan__title">Your plan{plan.length ? ` to ${KIND_LABEL[nodes[plan.at(-1)!]!.kind].toLowerCase()}` : ''}</div>
        <div className="advplan__line">{planLine(totals)}</div>
        {plan.length > 0 && <button className="advplan__clear" onClick={() => setPlan([])}>Clear the plan</button>}
      </div>
      {overgrownNodeIds(run).map((id) => {
        const n = run.map.nodes[id]!;
        return (
          <div key={id} className="advmap__overgrown">
            <span>🌿 An overgrown path cuts across to {placeInfo(registry, run, id)?.title ?? KIND_LABEL[n.kind]}.</span>
            <button disabled={run.hp <= ECON.OVERGROWN_HP} onClick={() => adv.pickNode(id, 'hp')}>Cut through · {ECON.OVERGROWN_HP} health</button>
            <button disabled={run.coins < ECON.OVERGROWN_COINS} onClick={() => adv.pickNode(id, 'coins')}>Cut through · ⊙ {ECON.OVERGROWN_COINS}</button>
          </div>
        );
      })}
      <p className="muted advmap__hint">
        {run.currentNodeId === null
          ? 'Tap a place to read its card. Begin on any place in the bottom row, and add places to your plan to see the whole route.'
          : 'Tap a place to read its card, and add the places ahead to your plan. The boss waits at the top.'}
      </p>
      <CopperMechGate run={run} />
    </div>
  );
}

/** A place's full card: what it holds, its danger and what it pays, and the two actions. */
function PlaceCardPanel({ info, canGo, inPlan, onGo, onPlan, onClose }: {
  info: PlaceInfo;
  canGo: boolean;
  inPlan: boolean;
  onGo: () => void;
  onPlan: () => void;
  onClose: () => void;
}) {
  return (
    <div className={`advplace${info.infected ? ' advplace--infected' : ''}`}>
      <div className="advplace__top">
        <span className="advplace__tag">{info.tag}</span>
        {info.fight && (
          <span className="advplace__danger" title={`Danger ${info.danger} of 3`}>
            {[0, 1, 2].map((i) => <span key={i} className={i < info.danger ? 'advplace__pip advplace__pip--on' : 'advplace__pip'} />)}
          </span>
        )}
        <button className="advplace__x" onClick={onClose} aria-label="Close">×</button>
      </div>
      <div className="advplace__title">{info.title}</div>
      {info.blurb && <div className="advplace__blurb">{info.blurb}</div>}
      {info.lines.length > 0 && (
        <div className="advplace__lines">
          {info.lines.map((l, i) => (
            <div key={i} className="advplace__line"><span className="advplace__label">{l.label}</span><span>{l.text}</span></div>
          ))}
        </div>
      )}
      <div className="advplace__actions">
        {canGo && <button className="advbtn advbtn--gold" onClick={onGo}>Go here</button>}
        <button className="advbtn" onClick={onPlan}>{inPlan ? 'Drop from your plan' : 'Add to your plan'}</button>
      </div>
    </div>
  );
}

/**
 * The always-available endgame challenge, anchored below the map rather than placed on
 * it: the Copper Mech is not a node and belongs to no act, and it is reachable from the
 * map at any time no matter where you stand.
 */
function CopperMechGate({ run }: { run: RunState }) {
  const best = run.copperBest;
  const pct = Math.round((best / COPPER_MECH_HP) * 100);
  return (
    <div className={run.adventureWon ? 'advcopper advcopper--won' : 'advcopper'}>
      <div className="advcopper__head">
        <span className="advcopper__icon">{COPPER_MECH_ICON}</span>
        <div className="advcopper__title">
          <strong>{COPPER_MECH_NAME}</strong>
          <span className="muted">
            {run.adventureWon
              ? 'Destroyed. The Adventure is won — but it still stands, if you want a cleaner run.'
              : `${COPPER_MECH_HP} HP · every element capped · the whole card pool · a new signature every round.`}
          </span>
        </div>
      </div>
      <p className="muted advcopper__blurb">
        It is not a fair fight, and it is not meant to be. Deal as much damage as you can —
        losing costs you nothing but the attempt, and your best score is kept. Destroy it and
        you win the Adventure.
      </p>
      <div className="advcopper__foot">
        {best > 0 ? (
          <span className="advcopper__best" title={`${best} of ${COPPER_MECH_HP} damage`}>
            ★ Best: {best} / {COPPER_MECH_HP} ({pct}%)
            <span className="advcopper__bar"><span className="advcopper__fill" style={{ width: `${pct}%` }} /></span>
          </span>
        ) : (
          <span className="muted">No attempt yet.</span>
        )}
        <button className="btn-end advcopper__go" onClick={() => adv.startCopperMech()}>
          {COPPER_MECH_ICON} {best > 0 ? 'Challenge it again' : 'Challenge the Copper Mech'} →
        </button>
      </div>
    </div>
  );
}
