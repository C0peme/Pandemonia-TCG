import type { NodeKind, RunState } from '@adventure/schema';
import { lockedOf, reachableNodeIds } from '@adventure/run';
import { trialById } from '@adventure/trials';
import { powerById } from '@adventure/data/powers';
import { copyForNode } from '@adventure/data/copies';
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

/** The act map: an SVG of layered nodes, start at the bottom, boss on top. */
export function MapView({ run }: { run: RunState }) {
  const { layers, nodes } = run.map;
  const H = PAD * 2 + (layers.length - 1) * ROW_H;
  const pos = (id: string): { x: number; y: number } => {
    const n = nodes[id]!;
    const width = layers[n.layer]!.length;
    return { x: ((n.col + 1) / (width + 1)) * W, y: H - PAD - n.layer * ROW_H };
  };
  const reachable = new Set(reachableNodeIds(run));

  return (
    <div className="advmap">
      <svg viewBox={`0 0 ${W} ${H}`} className="advmap__svg">
        {/* Edges under the nodes. */}
        {Object.values(nodes).map((n) =>
          n.next.map((t) => {
            const a = pos(n.id);
            const b = pos(t);
            const lit = run.currentNodeId === n.id && reachable.has(t);
            return (
              <line
                key={`${n.id}->${t}`}
                x1={a.x} y1={a.y - 26} x2={b.x} y2={b.y + 26}
                className={`advmap__edge${lit ? ' advmap__edge--lit' : ''}`}
              />
            );
          }),
        )}
        {Object.values(nodes).map((n) => {
          const { x, y } = pos(n.id);
          const canGo = reachable.has(n.id);
          const isCurrent = run.currentNodeId === n.id;
          const twist = n.twistId ? trialById(n.twistId) : undefined;
          const boss = n.kind === 'boss' ? bossForAct(n.seed, run.act) : undefined;
          const tip = boss
            ? `${boss.name} — ${boss.gimmick}`
            : `${copyForNode(n, run.act, lockedOf(run, 'copy'))?.name ?? KIND_LABEL[n.kind]}${twist ? ` — ${twist.name}: ${twist.blurb}` : ''}${copyForNode(n, run.act, lockedOf(run, 'copy')) ? ` — ${copyForNode(n, run.act, lockedOf(run, 'copy'))!.ruleText}` : ''}`;
          const ichor = n.infection?.map((id) => powerById(id)?.name ?? id) ?? [];
          const fullTip = ichor.length ? `${tip} — infected with Black Ichor: ${ichor.join(', ')}` : tip;
          const cls = [
            'advmap__node',
            canGo ? 'advmap__node--go' : '',
            n.visited ? 'advmap__node--done' : '',
            isCurrent ? 'advmap__node--here' : '',
            n.kind === 'boss' ? 'advmap__node--boss' : '',
            n.kind === 'trial' ? 'advmap__node--trial' : '',
            n.kind === 'elite' ? 'advmap__node--elite' : '',
            ichor.length ? 'advmap__node--infected' : '',
          ].filter(Boolean).join(' ');
          return (
            <g key={n.id} className={cls} onClick={() => canGo && adv.pickNode(n.id)}>
              <title>{fullTip}</title>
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
      {overgrownNodeIds(run).map((id) => {
        const n = run.map.nodes[id]!;
        return (
          <div key={id} className="advmap__overgrown">
            <span>🌿 An overgrown path cuts across to {copyForNode(n, run.act, lockedOf(run, 'copy'))?.name ?? KIND_LABEL[n.kind]}.</span>
            <button disabled={run.hp <= ECON.OVERGROWN_HP} onClick={() => adv.pickNode(id, 'hp')}>Cut through · {ECON.OVERGROWN_HP} health</button>
            <button disabled={run.coins < ECON.OVERGROWN_COINS} onClick={() => adv.pickNode(id, 'coins')}>Cut through · ⊙ {ECON.OVERGROWN_COINS}</button>
          </div>
        );
      })}
      <p className="muted advmap__hint">
        {run.currentNodeId === null
          ? 'Choose where to begin — any node on the bottom row.'
          : 'Follow the paths upward. The boss waits at the top.'}
      </p>
      <CopperMechGate run={run} />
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
