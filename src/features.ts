export const workbenchPage = (pathname: string) =>
  pathname === "/more"
    ? "more"
    : pathname === "/home" || pathname === "/"
      ? "home"
      : pathname === "/weakpoints" || pathname.startsWith("/weakpoints/")
        ? "weakpoints"
        : pathname === "/loadouts" || pathname.startsWith("/loadouts/")
          ? "loadouts"
          : pathname === "/disclaimer"
            ? "disclaimer"
            : pathname === "/decals"
              ? "decals"
              : pathname === "/maps" || pathname.startsWith("/maps/")
                ? "maps"
                : pathname === "/sales"
                  ? "sales"
                  : pathname === "/stats" || pathname.startsWith("/stats/")
                    ? "stats"
                    : pathname === "/lineups" || pathname.startsWith("/lineups/")
                      ? "lineups"
                      : "tree";
