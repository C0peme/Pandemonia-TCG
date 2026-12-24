import type { Card } from '@cards/schema';
import { roadById, roadOfCard, type RoadId } from '@adventure/data/roads';

/** A small tag naming the road a card, power, relic or enhancement builds. */
export function RoadTag({ road }: { road: RoadId | undefined }) {
  const r = road ? roadById(road) : undefined;
  if (!r) return null;
  return <span className={`advroad advroad--${r.id}`} title={`${r.name}: ${r.start}`}>{r.icon} {r.name}</span>;
}

/** The road tag for a card. */
export function CardRoadTag({ card }: { card: Card }) {
  return <RoadTag road={roadOfCard(card)} />;
}
