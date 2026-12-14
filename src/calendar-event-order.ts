import { saleActivity, type SaleEvent } from "./sale-calendar-model.ts";

export type CalendarEventType = "discount" | "game" | "long-running";

export const calendarEventTypes: Record<CalendarEventType, string> = {
  discount: "折扣活动",
  game: "游戏活动",
  "long-running": "长期活动",
};

export function calendarEventType(event: SaleEvent): CalendarEventType {
  if (event.phase !== "game-event") return "discount";
  const duration = Date.parse(event.endAt) - Date.parse(event.startAt);
  return duration >= 60 * 86_400_000 ? "long-running" : "game";
}

export function groupCalendarEvents(events: SaleEvent[], now: number) {
  const open: SaleEvent[] = [];
  const ended: SaleEvent[] = [];
  for (const event of events) {
    (saleActivity(event, now).state === "ended" ? ended : open).push(event);
  }
  return { open, ended };
}
