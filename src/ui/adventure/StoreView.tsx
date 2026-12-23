import { useState } from 'react';
import { useContent } from '@ui/useContent';
import { MiniCard, type Detail } from '@ui/App';
import type { RunState } from '@adventure/schema';
import { sellPrice, headPrice, rerollPrice, ECON } from '@adventure/economy';
import { ownedCardDef } from '@adventure/runRegistry';
import * as adv from '@adventure/store';
import { storePowers, storeStock } from '@adventure/run';
import { powerPrice } from '@adventure/economy';
import { MAX_POWERS, powerById } from '@adventure/data/powers';
import { POWER_ROAD } from '@adventure/data/roads';
import { CardRoadTag, RoadTag } from '@ui/adventure/RoadTag';

export function StoreView({ run, nodeId, onDetail }: { run: RunState; nodeId: string; onDetail: (d: Detail) => void }) {
  const { registry } = useContent();
  const [list, setList] = useState<'sell' | 'feed' | null>(null);
  const node = run.map.nodes[nodeId];
  const leader = registry.leaders.get(run.leaderId);
  if (!node || !leader) return null;
  const stock = storeStock(run, registry, nodeId);
  const bought = node.bought ?? [];
  const atFloor = run.deck.length <= ECON.DECK_FLOOR;
  const reroll = rerollPrice(node.rerolls ?? 0);
  const feed = headPrice(run.headEaten);

  return (
    <div className="advpanel">
      <h2>⌸ Store</h2>
      <p className="muted">
        Cards of your element ({leader.element}) are cheaper. One card is on sale and one comes enhanced. You may sell one card per visit.
      </p>
      {node.interest ? <p className="advshop__interest">Your coins earned ⊙ {node.interest} interest on the way in.</p> : null}
      <div className="advpanel__grid">
        {stock.map((slot, idx) => {
          const base = registry.cards.get(slot.cardId);
          if (!base) return null;
          const card = slot.enhancement
            ? ownedCardDef(registry, { uid: 'preview', cardId: slot.cardId, enhancements: [slot.enhancement.enhancement] }) ?? base
            : base;
          const price = slot.price;
          const sold = bought.includes(idx);
          return (
            <div key={`${node.rerolls ?? 0}-${idx}`} className={`advshop__slot${sold ? ' advshop__slot--sold' : ''}`}>
              {slot.sale && <span className="advshop__tag">Half price</span>}
              {slot.enhancement && <span className="advshop__tag">{slot.enhancement.label}</span>}
              <MiniCard card={card} onClick={() => onDetail({ kind: 'card', card })} />
              <CardRoadTag card={base} />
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
        “Hold out your arm. It only bites once.” The Dragon Head bites and leaves a Mark, and the power comes with it. You hold at most {MAX_POWERS}.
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
                <RoadTag road={POWER_ROAD} />
              </div>
              <button className="advshop__buy" disabled={taken || full || run.coins < price} onClick={() => adv.buyPower(registry, id)}>
                {taken ? 'Taken' : full ? 'No room' : `Make the deal · ⊙ ${price}`}
              </button>
            </div>
          );
        })}
      </div>

      <div className="advpanel__actions">
        <button onClick={() => adv.rerollStore()} disabled={run.coins < reroll}>↻ Reroll · ⊙ {reroll}</button>
        <button onClick={() => setList((l) => (l === 'sell' ? null : 'sell'))} disabled={node.soldThisVisit || atFloor}>
          {node.soldThisVisit ? '✓ Sold this visit' : list === 'sell' ? 'Hide sell list' : '⊙ Sell a card…'}
        </button>
        <button onClick={() => setList((l) => (l === 'feed' ? null : 'feed'))} disabled={node.headFed || atFloor || run.coins < feed}>
          {node.headFed ? '✓ The Head has eaten' : list === 'feed' ? 'Hide' : `🐉 Feed the Head · ⊙ ${feed}`}
        </button>
        <button className="btn-end" onClick={() => adv.leaveNode()}>Leave store →</button>
      </div>

      {atFloor && <p className="muted">Your deck is at {ECON.DECK_FLOOR} cards, the least it can hold.</p>}
      {list === 'feed' && !node.headFed && !atFloor && (
        <div className="advpanel__grid">
          {run.deck.map((owned) => {
            const def = ownedCardDef(registry, owned);
            if (!def) return null;
            return (
              <div key={owned.uid} className="advshop__slot">
                <MiniCard card={def} onClick={() => onDetail({ kind: 'card', card: def })} />
                <button className="advshop__buy" disabled={run.coins < feed} onClick={() => { adv.feedHead(owned.uid); setList(null); }}>
                  Feed · ⊙ {feed}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {list === 'sell' && !node.soldThisVisit && !atFloor && (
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
                  disabled={atFloor}
                  onClick={() => { adv.sellCard(registry, owned.uid); setList(null); }}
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
