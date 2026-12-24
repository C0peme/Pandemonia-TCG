import { useState } from 'react';
import { bankRuleLines, bankSummary } from '@engine/bankAbilities';
import { useContent } from '@ui/useContent';
import { MiniCard, type Detail } from '@ui/App';
import { ELEMENT_SYMBOL } from '@ui/ElementRune';
import { ADVENTURE_STARTERS } from '@adventure/data/starters';
import * as adv from '@adventure/store';
import { useProfile } from '@ui/adventure/useAdventure';
import { MILESTONES, leaderRecord } from '@adventure/profile';
import { MAX_MIST_LEVEL, MIST_RULES } from '@adventure/data/mist';
import { COPPER_MECH_HP } from '@adventure/data/copperMech';

/** Run start: pick a leader, preview their hero power and starting cards. */
export function LeaderPicker({ onDetail }: { onDetail: (d: Detail) => void }) {
  const { registry } = useContent();
  const leaders = [...registry.leaders.values()].filter((l) => ADVENTURE_STARTERS[l.id]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = selectedId ? registry.leaders.get(selectedId) : undefined;
  const starter = selected ? (ADVENTURE_STARTERS[selected.id] ?? []) : [];
  const profile = useProfile();
  const record = selected ? leaderRecord(profile, selected.id) : undefined;
  const [mistLevel, setMistLevel] = useState(0);
  const [seedText, setSeedText] = useState('');
  const level = Math.min(mistLevel, record?.mistOpen ?? 0);
  const seed = (): number => {
    const n = Number.parseInt(seedText, 10);
    return Number.isFinite(n) && n >= 0 ? n >>> 0 : Date.now() & 0xffff;
  };

  return (
    <div className="advpicker">
      <h2>✦ Adventure</h2>
      <p className="muted">
        Pick a leader and set out into the Wandering Forest with a small deck. Fight through each
        act, grow your deck at stores and altars, and beat the boss at the top. The acts never end,
        and from act 4 the Deep Mist adds a rule each act. Lose a fight without a deal from Copper
        Mech to spend and the run is over.
      </p>
      <div className="advpicker__grid">
        {leaders.map((l) => (
          <button
            key={l.id}
            className={`advpicker__leader chip--${l.element}${selectedId === l.id ? ' advpicker__leader--sel' : ''}`}
            onClick={() => setSelectedId(l.id)}
          >
            <span className="advpicker__name">{ELEMENT_SYMBOL[l.element]} {l.name}</span>
            <span className="muted">❤ {l.hp} HP</span>
            <span className="advpicker__power">⛁ {l.heroPower?.name ?? bankSummary(l.bank)}</span>
          </button>
        ))}
      </div>
      {selected && (
        <div className="advpicker__preview">
          <h3>{ELEMENT_SYMBOL[selected.element]} {selected.name}</h3>
          <p className="muted">
            ⛁ <strong>{bankSummary(selected.bank)}</strong>
            {bankRuleLines(selected.bank).map((line) => <span key={line}><br />{line}</span>)}
            {selected.heroPower && <><br />↯ <strong>{selected.heroPower.name}</strong>{selected.heroPower.text ? ` — ${selected.heroPower.text}` : ''}</>}
          </p>
          <div className="advpicker__starter">
            {starter.map((cardId, i) => {
              const card = registry.cards.get(cardId);
              return card ? <MiniCard key={`${cardId}-${i}`} card={card} onClick={() => onDetail({ kind: 'card', card })} /> : null;
            })}
          </div>
          {record && (record.deepestAct > 0 || record.copperBest > 0) && (
            <p className="muted">
              Best with {selected.name}: act {record.deepestAct}, {record.copperBest} of {COPPER_MECH_HP} on Copper Mech
              {record.wins ? `, ${record.wins} win${record.wins > 1 ? 's' : ''}` : ''}.
            </p>
          )}
          <div className="advpicker__options">
            <label>
              🌫 Deep Mist level{' '}
              <select value={level} onChange={(e) => setMistLevel(Number(e.target.value))}>
                {Array.from({ length: Math.min(MAX_MIST_LEVEL, record?.mistOpen ?? 0) + 1 }, (_, i) => (
                  <option key={i} value={i}>{i === 0 ? '0 (no rules from the start)' : `${i} (${i} rule${i > 1 ? 's' : ''} from act 1)`}</option>
                ))}
              </select>
            </label>
            <label>
              # Seed{' '}
              <input value={seedText} onChange={(e) => setSeedText(e.target.value.replace(/[^0-9]/g, ''))} placeholder="random" size={10} />
            </label>
          </div>
          {(record?.mistOpen ?? 0) === 0 && (
            <p className="muted">Beat Copper Mech with {selected.name} to open Deep Mist level 1. Each win opens the next level, up to {MAX_MIST_LEVEL}.</p>
          )}
          <button className="btn-end advpicker__start" onClick={() => adv.startRun(selected.id, seed(), registry, level)}>
            ⚔ Begin the adventure
          </button>
        </div>
      )}
      {profile.history.length > 0 && (
        <div className="advpicker__history">
          <h3>Past runs</h3>
          <ul>
            {profile.history.slice(0, 8).map((r, i) => (
              <li key={`${r.at}-${i}`}>
                {registry.leaders.get(r.leaderId)?.name ?? r.leaderId}: {r.end === 'won' ? 'beat Copper Mech' : r.end === 'fell' ? `fell in act ${r.actReached}` : `left in act ${r.actReached}`}
                {r.copperBest ? `, ${r.copperBest} on Copper Mech` : ''}
                {r.mistLevel ? `, Deep Mist ${r.mistLevel}` : ''}. <span className="muted"># {r.seed}</span>{' '}
                <button className="advpicker__again" onClick={() => adv.startRun(r.leaderId, r.seed, registry, Math.min(r.mistLevel, leaderRecord(profile, r.leaderId).mistOpen))}>Run again</button>
              </li>
            ))}
          </ul>
          <p className="muted">
            The forest grows as you see more of it:{' '}
            {MILESTONES.map((m) => `${profile.milestones.includes(m.id) ? '✓' : '○'} ${m.text}`).join('  ')}
          </p>
          <p className="muted">The Deep Mist's {MIST_RULES.length} rules: {MIST_RULES.map((r) => r.name).join(', ')}.</p>
        </div>
      )}
    </div>
  );
}
