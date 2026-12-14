import { Link } from "@tanstack/react-router";
import type { RecentMatch, RecentMatchMode } from "../player-recent-matches-api";
import { replayText } from "../replay-ui-language";

export type ReplayStatsReturn = {
  snapshot: string;
  uid: string;
  view: "recent";
  recentMode: RecentMatchMode;
  recentPage: number;
};

export function isReplayRoomId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[1-9][0-9]{0,19}$/u.test(value) &&
    (value.length < 20 || value <= "18446744073709551615")
  );
}

export function ReplayMapLink({ match, statsReturn }: {
  match: Pick<RecentMatch, "isCompleted" | "roomId">;
  statsReturn?: ReplayStatsReturn;
}) {
  if (match.isCompleted !== true || !isReplayRoomId(match.roomId)) return null;
  return (
    <Link
      className="wt-recent-text-button"
      to="/replays/$roomId"
      params={{ roomId: match.roomId }}
      state={(prior) => ({ ...prior, replayStatsReturn: statsReturn })}
      preload={false}
    >
      {replayText("地图回放")}
    </Link>
  );
}
