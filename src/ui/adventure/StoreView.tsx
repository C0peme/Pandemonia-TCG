import { useMemo, useState } from 'react';
import { useContent } from '@ui/useContent';
import { MiniCard, type Detail } from '@ui/App';
import type { RunState } from '@adventure/schema';
import { rollStoreOffer, buyPrice, sellPrice } from '@adventure/economy';
import { ownedCardDef } from '@adventure/runRegistry';
import * as adv from '@adventure/store';
import { storePowers } from '@adventure/run';
import { powerPrice } from '@adventure/economy';
import { MAX_POWERS, powerById } from '@adventure/data/powers';

export function StoreView({ run, nodeId, onDetail }: { run: RunState; nodeId: string; onDetail: (d: Detail) => void }) {
  const { registry } = useContent();
  const [selling, setSelling] = useState(false);
  const node = run.map.nodes[nodeId];
  const leader = registry.leaders.get(run.leaderId);
  const offer = useMemo(
    () => (node && leader ? rollStoreOffer(registry, node.seed, leader.element) : []),
    [registry, node, leader],
  );
  if (!node || !leader) return null;
  const bought = node.bought ?? [];

  return (
    <div className="advpanel">
      <h2>⌸ Store</h2>
      <p className="muted">Cards of your element ({leader.element}) are cheaper. You may sell one card per visit.</p>
      <div className="advpanel__grid">
        {offer.map((cardId, idx) => {
          const card = registry.cards.get(cardId);
          if (!card) return null;
          const price = buyPrice(card, leader.element);
          const sold = bought.includes(idx);
          return (
            <div key={idx} className={`advshop__slot${sold ? ' advshop__slot--sold' : ''}`}>
              <MiniCard card={card} onClick={() => onDetail({ kind: 'card', card })} />
              <button
                className="advshop__buy"
                disabled={sold || run.coins < price}
                onClick={() => adv.buyCard(registry, idx)}
              >
                {sold ? 'Sold out' : `Buy · ⊙ ${price}`}
              </button>
            </div>
          );
        })}
      </div>

      <h3>Copper Mech's deals</h3>
      <p className="muted">
        The Dragon Head bites and leaves a Mark, and the power comes with it. You hold at most {MAX_POWERS}.
        Lose a fight while holding one and he takes the newest back in place of the run.
      </p>
      <div className="advpanel__grid">
        {storePowers(run, registry, nodeId).map((id) => {
          const power = powerById(id);
          if (!power) return null;
          const price = powerPrice(run.act);
          const taken = (node.powersBought ?? []).includes(id) || run.powers.includes(id);
          const full = run.powers.length >= MAX_POWERS;
          return (
            <div key={id} className={`advshop__slot${taken ? ' advshop__slot--sold' : ''}`}>
              <div className="advtrain__opt">
                <span className="advtrain__icon">🐉</span>
                <span className="advtrain__label">{power.name}</span>
                <span className="advtrain__desc muted">{power.text} Bites {power.bite}.</span>
              </div>
              <button className="advshop__buy" disabled={taken || full || run.coins < price} onClick={() => adv.buyPower(registry, id)}>
                {taken ? 'Taken' : full ? 'No room' : `Make the deal · ⊙ ${price}`}
              </button>
            </div>
          );
        })}
      </div>

      <div className="advpanel__actions">
        <button onClick={() => setSelling((s) => !s)} disabled={node.soldThisVisit}>
          {node.soldThisVisit ? '✓ Sold this visit' : selling ? 'Hide sell list' : '⊙ Sell a card…'}
        </button>
        <button className="btn-end" onClick={() => adv.leaveNode()}>Leave store →</button>
      </div>

      {selling && !node.soldThisVisit && (
        <div className="advpanel__grid">
          {run.deck.map((owned) => {
            const def = ownedCardDef(registry, owned);
            const base = registry.cards.get(owned.cardId);
            if (!def || !base) return null;
            const price = sellPrice(base, owned, leader.element);
            return (
              <div key={owned.uid} className="advshop__slot">
                <MiniCard card={def} onClick={() => onDetail({ kind: 'card', card: def })} />
                <button
                  className="advshop__buy"
                  disabled={run.deck.length <= 1}
                  onClick={() => { adv.sellCard(registry, owned.uid); setSelling(false); }}
                >
                  Sell · ⊙ {price}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
