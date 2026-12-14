import editions from "../data/calendar-game-events.json";
import { VehicleTile, type VehicleTileUnit } from "./VehicleTile";
import type { SaleEvent } from "./sale-calendar-model";
const events = editions as Record<
  string,
  { cover: string; notes: string; rewards?: { country: string; unit: VehicleTileUnit }[] }
>;
export function CalendarRewards({ event }: { event: SaleEvent }) {
  const edition = events[event.id];
  if (event.phase !== "game-event" || !edition) return null;
  return (
    <div className="wt-calendar-rewards">
      <img src={edition.cover} loading="lazy" alt="" />
      {!event.taskDetails && !event.notes && <p>{edition.notes}</p>}
      {edition.rewards?.map(({ country, unit }) => (
        <VehicleTile key={unit.id} unit={unit} country={country} showRank />
      ))}
    </div>
  );
}
