import { useMemo, useState } from 'react';
import { useContent } from '@ui/useContent';
import { MiniCard, type Detail } from '@ui/App';
import type { RunState } from '@adventure/schema';
import { canApply } from '@adventure/enhance';
import { enhanceOffers } from '@adventure/run';
import { canEnhanceMore, mostEnhanced } from '@adventure/roads';
import { ownedCardDef } from '@adventure/runRegistry';
import { attuneCost } from '@adventure/economy';
import { MAX_DEEPEN } from '@adventure/hero';
import { aggregateMods } from '@adventure/relics';
import type { Element } from '@engine/constants';
import * as adv from '@adventure/store';

/** An index into the place's three offers, or Deepen. */
type Choice = number | 'attune';

/** Enhance node: pick one of three offers and buff one owned card, OR Deepen (+1 bank capacity, at most twice a run) instead. One purchase per visit. */
export function EnhanceView({ run, nodeId, onDetail }: { run: RunState; nodeId: string; onDetail: (d: Detail) => void }) {
  const { registry } = useContent();
  const [choice, setChoice] = useState<Choice>(0);
  const node = run.map.nodes[nodeId];
  const offers = useMemo(() => (node ? enhanceOffers(run, nodeId) : []), [node, run, nodeId]);
  const offer = typeof choice === 'number' ? offers[choice] : undefined;
  if (!node || offers.length === 0) return null;
  const used = node.enhanceUsed === true;
  const discount = aggregateMods(run.relics).enhanceDiscount;
  // The offer that builds on your most enhanced card is tagged as on your road (One card).
  const top = mostEnhanced(run.deck);
  const topBase = top ? registry.cards.get(top.cardId) : undefined;
  const tagged = top && topBase ? offers.findIndex((o) => canApply(o, topBase)) : -1;
  const priceOf = (o: (typeof offers)[number]): number => Math.round(o.price * discount);
  const buffPrice = offer ? priceOf(offer) : 0;
  const deepened = run.heroUpgrades.filter((u) => u.kind === 'attune').length;
  const canDeepen = deepened < MAX_DEEPEN;
  const aCost = Math.round(attuneCost(deepened) * discount);

  return (
    <div className="advpanel">
      <h2>✧ Enhancement</h2>
      {used ? (
        <p className="muted">The altar's power is spent. Continue on your way.</p>
      ) : (
        <>
          <div className="advrest__tabs">
            {offers.map((o, i) => (
              <button key={i} className={choice === i ? 'advrest__tab advrest__tab--on' : 'advrest__tab'} onClick={() => setChoice(i)}>
                ✧ {o.label} · ⊙ {priceOf(o)}{i === tagged ? ' · on your road' : ''}
              </button>
            ))}
            {canDeepen && (
              <button className={choice === 'attune' ? 'advrest__tab advrest__tab--on' : 'advrest__tab'} onClick={() => setChoice('attune')}>
                ↯ Deepen · ⊙ {aCost}
              </button>
            )}
          </div>

          {offer && typeof choice === 'number' ? (
            <>
              <p className="muted">
                {run.coins >= buffPrice
                  ? 'Choose a card to receive this permanent upgrade.'
                  : 'You cannot afford this enhancement.'}
              </p>
              <div className="advpanel__grid">
                {run.deck.map((owned) => {
                  const def = ownedCardDef(registry, owned);
                  const base = registry.cards.get(owned.cardId);
                  if (!def || !base) return null;
                  const eligible = canApply(offer, base) && canEnhanceMore(run, owned);
                  return (
                    <div key={owned.uid} className={`advshop__slot${eligible ? '' : ' advshop__slot--sold'}`}>
                      <MiniCard card={def} onClick={() => onDetail({ kind: 'card', card: def })} />
                      <button
                        className="advshop__buy"
                        disabled={!eligible || run.coins < buffPrice}
                        onClick={() => adv.applyEnhancement(registry, owned.uid, choice)}
                      >
                        {eligible ? `Enhance · ⊙ ${buffPrice}` : 'Not eligible'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <p className="muted">
                Permanently raise your bank's capacity by 1 (at most twice a run).
                {run.coins < aCost && ' — you cannot afford this.'}
              </p>
              <div className="advpanel__grid">
                {(() => {
                  const leader = registry.leaders.get(run.leaderId);
                  const el = (leader?.element ?? 'fire') as Element;
                  const owned = run.heroUpgrades.filter((u) => u.kind === 'attune').length;
                  const cap = (leader?.bank.capacity ?? 0) + owned;
                  return (
                    <div className="advshop__slot">
                      <div className="advtrain__opt">
                        <span className="advtrain__icon">⛁</span>
                        <span className="advtrain__label">Deepen</span>
                        <span className="advtrain__desc muted">Bank capacity {cap} → {cap + 1}.</span>
                      </div>
                      <button className="advshop__buy" disabled={run.coins < aCost} onClick={() => adv.enhanceAttune(el)}>
                        Deepen · ⊙ {aCost}
                      </button>
                    </div>
                  );
                })()}
              </div>
            </>
          )}
        </>
      )}
      <div className="advpanel__actions">
        <button className="btn-end" onClick={() => adv.leaveNode()}>{used ? 'Continue →' : 'Skip →'}</button>
      </div>
    </div>
  );
}
