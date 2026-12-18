export const workbenchPage = (pathname: string) =>
  pathname === "/training" || pathname.startsWith("/training/")
    ? "training"
    : pathname === "/red-tickets"
      ? "home"
      : pathname === "/buying"
        ? "buying"
        : pathname === "/more" || pathname === "/silver-crate"
          ? "more"
          : pathname === "/home" || pathname === "/"
            ? "home"
            : pathname === "/weakpoints" || pathname.startsWith("/weakpoints/")
              ? "weakpoints"
              : pathname === "/loadouts" || pathname.startsWith("/loadouts/")
                ? "loadouts"
                : pathname === "/disclaimer"
                  ? "disclaimer"
                  : pathname === "/decals" || pathname === "/collection"
                    ? "collection"
                    : pathname === "/maps" || pathname.startsWith("/maps/")
                      ? "maps"
                      : pathname === "/sales"
                        ? "sales"
                        : pathname === "/stats" ||
                            pathname.startsWith("/stats/") ||
                            pathname === "/valuation-leaderboard" ||
                            pathname.startsWith("/valuation-leaderboard/")
                          ? "stats"
                          : pathname === "/lineups" || pathname.startsWith("/lineups/")
                            ? "lineups"
                            : pathname === "/replays" || pathname.startsWith("/replays/")
                              ? "replays"
                              : "tree";
