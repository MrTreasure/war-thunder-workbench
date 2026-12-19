import {useLocale} from "./i18n/react";
import {t} from "./i18n/core";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import boosterAssets from "../data/battle-booster-assets.json";
import { StatsError, statsRequest } from "./player-stats-api";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { Modal } from "./Modal";
import { useNavigate } from "@tanstack/react-router";
import { vehicleStore } from "./vehicle-store";
import {
  addSilverCrateRecord,
  clearSilverCrateRecords,
  toggleSilverCrateRecord,
  createSilverCrateDemo,
  drawSilverCrate,
  formatSilverCrateEventTime,
  gameSkinImage,
  readSilverCrateOpening,
  readSilverCrateLedger,
  readSilverCratePool,
  silverCrateArtworkSources,
  silverCrateDemoPrizes,
  silverCrateDistribution,
  silverCrateLedgerKey,
  silverCratePoolCacheKey,
  silverCratePoolPath,
  silverCrateProbability,
  silverCrateRecordArtwork,
  silverCrateVehicle,
  silverCrateVisibleRecords,
  type SilverCrateLedger,
  type SilverCrateDraw,
  type SilverCratePool,
  type SilverCratePrize,
  silverCrateReelTimings,
} from "./silver-crate-demo";
import { createSilverCrateAudio } from "./silver-crate-audio";

import "./silver-crate-demo.css";

const artworkRoot =
  "https://assets.mrtreasure.cc/war-thunder/github/gszabi99/War-Thunder-Datamine/9dcc96c2c6b7a541c95904a609d299e3e9dd26ff/images.vromfs.bin_u/images";
function CrateCountdown({ end }: { end: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = Math.ceil((Date.parse(end) - now) / 60000);
  if (minutes <= 0) return null;
  return (
    <time dateTime={end}>
      {minutes >= 1440
        ? t("{0}天{1}时", [Math.floor(minutes / 1440),Math.floor(minutes / 60) % 24])
        : t("{0}时{1}分", [Math.floor(minutes / 60),minutes % 60])}
    </time>
  );
}

const rayIndices = Array.from({ length: 16 }, (_, index) => index);
function Rays({ opening = false }: { opening?: boolean }) {
  return (
    <span className="wt-chest-rays" data-opening={opening} aria-hidden="true">
      {rayIndices.map((index) => (
        <i
          key={index}
          style={{
            transform: `rotate(${index * 22.5}deg)`,
            animationDelay: `${opening ? 250 + index * 15 : index * 2}ms`,
          }}
        />
      ))}
    </span>
  );
}

const reelTransform = (slots: number) => `translateX(calc(var(--wt-silver-slot) * ${slots}))`;
const reelSkin = ["lr_frame_bg.png", "horizontal_fade.png", "roulette_arrow.png"];
const drawTime = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const detailTabs = [
  { id: "history", label: "中奖记录" },
  { id: "pool", label: "奖池" },
] as const;
type DetailTab = (typeof detailTabs)[number]["id"];
function loadPool() {
  try {
    return readSilverCratePool(JSON.parse(localStorage.getItem(silverCratePoolCacheKey) ?? "null"));
  } catch {
    return undefined;
  }
}

let currentPool: SilverCratePool | undefined = loadPool();
let lastPoolCheck = 0;
let poolRequest: Promise<SilverCratePool | undefined> | undefined;

function refreshPool() {
  if (poolRequest) return poolRequest;
  if (Date.now() - lastPoolCheck < 60_000) return Promise.resolve(currentPool);
  lastPoolCheck = Date.now();
  return (poolRequest = statsRequest<unknown>(silverCratePoolPath)
    .then((data) => {
      const updated = readSilverCratePool(data);
      if (updated) {
        currentPool = updated;
        try {
          localStorage.setItem(silverCratePoolCacheKey, JSON.stringify(updated));
        } catch {
          return currentPool;
        }
      }
      return currentPool;
    })
    .catch(() => currentPool)
    .finally(() => {
      poolRequest = undefined;
    }));
}

function loadLedger(key: string) {
  try {
    return readSilverCrateLedger(localStorage.getItem(key));
  } catch {
    return readSilverCrateLedger(null);
  }
}

function drawNetworkFailure(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof StatsError &&
      ["NETWORK_UNAVAILABLE", "REQUEST_FAILED", "REQUEST_TIMEOUT"].includes(error.code))
  );
}

function PublishedPrizeArtwork({
  image,
  variant,
  lazy,
}: {
  image: string;
  variant: SilverCratePrize["variant"];
  lazy: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const source = silverCrateArtworkSources(image, variant)[attempt];
  if (!source) return null;
  return (
    <img
      key={source}
      className="wt-silver-art-published"
      src={source}
      alt=""
      loading={lazy ? "lazy" : undefined}
      onError={() => setAttempt(attempt + 1)}
    />
  );
}

// Match published layers by filename; historical demo percentages are not prizes.
const prizeLayers = Object.values<SilverCratePrize>(silverCrateDemoPrizes).filter(
  (item) => item.overlay,
);
function prizeLayersFor(prize: SilverCratePrize) {
  if (prize.variant === "coins" || prize.variant === "bars") {
    return {
      ...prize,
      image: undefined,
      art: "wp_coin.png",
      overlay: undefined,
      number: undefined,
    };
  }
  if (!prize.image) return prize;
  const layer = prizeLayers.find(
    ({ variant, art, overlay }) =>
      variant === prize.variant &&
      (prize.image?.endsWith("/" + art) || prize.image?.endsWith("/" + overlay)),
  );
  return layer ? { ...prize, image: undefined, art: layer.art, overlay: layer.overlay } : prize;
}

function PrizeArtwork({
  prize: original,
  reveal = false,
  lazy = false,
  inspect,
}: {
  prize: SilverCratePrize;
  reveal?: boolean;
  lazy?: boolean;
  inspect?: (prize: SilverCratePrize) => void;
}) {
  if (
    inspect &&
    (silverCrateVehicle(original) || (original.image && original.imageKind === "prize"))
  ) {
    return (
      <button
        type="button"
        className="wt-crate-inspect"
        aria-label={original.name}
        onClick={() => inspect(original)}
      >
        <PrizeArtwork prize={original} lazy={lazy} />
      </button>
    );
  }
  const prize = prizeLayersFor(original);
  if (prize.image)
    return (
      <span
        className="wt-silver-prize-art"
        data-variant={prize.variant}
        data-image-kind={prize.imageKind}
      >
        <PublishedPrizeArtwork
          key={prize.image}
          image={prize.image}
          variant={prize.variant}
          lazy={lazy}
        />
      </span>
    );
  if (reveal && prize.vehicle) {
    return (
      <img
        className="wt-silver-revealed-vehicle"
        src={`https://static.encyclopedia.warthunder.com/images/${prize.vehicle}.png`}
        alt=""
      />
    );
  }
  return (
    <span className="wt-silver-prize-art" data-variant={prize.variant}>
      {prize.art ? (
        <img className="wt-silver-art-base" src={gameSkinImage(prize.art)} alt="" />
      ) : null}
      {prize.variant === "wager" && (
        <img
          className="wt-silver-wager-reward"
          src={
            "https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/ea96f3af75afe1d858f80ac13f212db218bc69ca/atlases.vromfs.bin_u/gameuiskin/item_type_warpoints.svg"
          }
          alt=""
        />
      )}
      {prize.variant === "booster" && prize.number && (
        <span className="wt-crate-rate" aria-label={prize.number}>
          {[...prize.number].map((char, i) => (
            <img
              key={i}
              data-symbol={char}
              alt=""
              style={{ top: `${53 - i * 1.7}%` }}
              src={boosterAssets.glyphs[char as keyof typeof boosterAssets.glyphs].url}
            />
          ))}
        </span>
      )}
      {prize.overlay ? (
        <img className="wt-silver-art-overlay" src={gameSkinImage(prize.overlay)} alt="" />
      ) : null}
    </span>
  );
}

export default function SilverCratePage() {
 useLocale();
  const { user, login } = useWorkbenchAccount();
  return <SilverCrateDemo key={user?.id ?? "guest"} owner={user?.id ?? null} login={login} />;
}
function SilverCrateDemo({ owner, login }: { owner: string | null; login: () => Promise<void> }) {
  const recordKey = owner
    ? `${silverCrateLedgerKey}:${encodeURIComponent(owner)}`
    : silverCrateLedgerKey;
  const [amount, setAmount] = useState(10);
  const navigate = useNavigate();
  const [enlarged, setEnlarged] = useState<SilverCratePrize>();
  const selection = useRef(0);
  useEffect(
    () => () => {
      selection.current++;
    },
    [],
  );
  function inspectPrize(prize: SilverCratePrize) {
    const vehicle = silverCrateVehicle(prize);
    const request = ++selection.current;
    if (vehicle) {
      void vehicleStore
        .ensure(vehicle.country)
        .then(() => {
          if (request !== selection.current) return;
          const category = vehicleStore.getFacts().get(vehicle.id)?.category;
          if (category) {
            void navigate({
              to: "/tree",
              search: { country: vehicle.country, category, target: vehicle.id },
            });
            return;
          }
          setEnlarged(prize);
        })
        .catch(() => {
          if (request === selection.current) setEnlarged(prize);
        });
    } else if (prize.imageKind === "prize") {
      setEnlarged(prize);
    }
  }
  const [run, setRun] = useState(0);
  const [phase, setPhase] = useState<"ready" | "rolling" | "skipping" | "revealed">("ready");
  const [ledger, setLedger] = useState(() => loadLedger(recordKey));
  const [pool, setPool] = useState(() => currentPool);
  const [outcome, setOutcome] = useState<SilverCratePrize>();
  const [failure, setFailure] = useState<StatsError>();
  const [hiddenRecords, setHiddenRecords] = useState(0);
  const [batch, setBatch] = useState<SilverCratePrize[]>();
  const [skipped, setSkipped] = useState(false);
  const [lit, setLit] = useState(0);
  const openedAt = useRef(0);
  const batchGrid = useRef<HTMLDivElement>(null);
  const [recordError, setRecordError] = useState(false);
  const [showAllRecords, setShowAllRecords] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>("history");
  const ledgerRef = useRef(ledger);
  const locked = useRef(false);
  const settledDraw = useRef<SilverCrateDraw | undefined>(undefined);
  const reelFinished = useRef(false);
  const drawRequest = useRef<AbortController | undefined>(undefined);
  const details = useRef<HTMLDivElement>(null);
  const distributionDialog = useRef<HTMLDialogElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const player = useRef<Animation | null>(null);
  const audio = useRef<ReturnType<typeof createSilverCrateAudio> | null>(null);
  const [rollPool, setRollPool] = useState<SilverCratePool>();
  const demo = useMemo(
    () => createSilverCrateDemo(run, outcome, rollPool),
    [run, outcome, rollPool],
  );
  const { centerPosition, edgeOffset, duration, rollTime } = demo;
  const distribution = useMemo(() => (pool ? silverCrateDistribution(pool) : []), [pool]);
  const active = phase === "rolling" || phase === "skipping";
  const history = ledger.records.slice(hiddenRecords);

  function focusTab(tab: DetailTab) {
    setDetailTab(tab);
    details.current
      ?.querySelector<HTMLElement>(`#wt-silver-tab-${tab}`)
      ?.focus({ preventScroll: true });
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const { key } = event;
    if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
    event.preventDefault();
    focusTab(
      key === "Home"
        ? "history"
        : key === "End"
          ? "pool"
          : detailTab === "history"
            ? "pool"
            : "history",
    );
  }

  useEffect(() => {
    const files = new Set([...reelSkin, "wp_coin.png"]);
    for (const { art, overlay } of prizeLayers) {
      if (art) files.add(art);
      if (overlay) files.add(overlay);
    }
    const urls = [...files]
      .map(gameSkinImage)
      .concat(Object.values(boosterAssets.glyphs).map((glyph) => glyph.url));
    const preloads = urls.map((url) => {
      const image = new Image();
      image.src = url;
      return image;
    });
    return () => {
      drawRequest.current?.abort();
      audio.current?.dispose();
      preloads.length = 0;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const sync = () => {
      if (!document.hidden)
        void refreshPool().then((data) => {
          if (mounted && data) setPool(data);
        });
    };
    sync();
    const timer = window.setInterval(sync, 60_000);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  const storeLedger = useCallback(
    (nextLedger: SilverCrateLedger, isDraw = false) => {
      try {
        localStorage.setItem(recordKey, JSON.stringify(nextLedger));
        setRecordError(false);
      } catch {
        setRecordError(true);
        if (!isDraw) return;
      }
      ledgerRef.current = nextLedger;
      setLedger(nextLedger);
    },
    [recordKey],
  );

  const revealDraw = useCallback(() => {
    if (!reelFinished.current || !settledDraw.current) return;
    settledDraw.current = undefined;
    locked.current = false;
    setHiddenRecords(0);
    setPhase("revealed");
  }, []);

  useEffect(() => {
    if (!batch?.length || !active) return;
    let timer: number;
    let disposed = false;
    const finish = () => {
      setLit(batch.length);
      reelFinished.current = true;
      revealDraw();
    };
    if (phase === "skipping" || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      timer = window.setTimeout(finish, 0);
    } else {
      const step = (index: number) => {
        setLit(index);
        audio.current?.revealPrize();
        timer = window.setTimeout(index === batch.length ? finish : () => step(index + 1), 1000);
      };
      const images = Array.from(batchGrid.current?.querySelectorAll("img") ?? []);
      const elapsed = performance.now() - openedAt.current;
      const wait = (ms: number) =>
        new Promise<void>((resolve) => {
          timer = window.setTimeout(resolve, Math.max(0, ms));
        });
      // Start the sequence only after the opening and the silhouette entrance.
      void Promise.all([
        wait(Math.max(2000 - elapsed, 1000)),
        Promise.race([
          Promise.allSettled(images.map((img) => img.decode?.())),
          new Promise((resolve) => window.setTimeout(resolve, 2200)),
        ]),
      ]).then(() => {
        if (!disposed) step(1);
      });
    }
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [active, batch, phase, revealDraw]);

  useLayoutEffect(() => {
    const element = track.current;
    if (!run || !element) return;
    const center = reelTransform(centerPosition);
    const reveal = () => {
      element.style.transform = center;
      reelFinished.current = true;
      revealDraw();
    };
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches || !element.animate) {
      reveal();
      return;
    }

    const animation = element.animate(
      [
        { transform: reelTransform(0), offset: 0, easing: "cubic-bezier(.16,0,0,1)" },
        {
          transform: reelTransform(centerPosition + edgeOffset),
          offset: rollTime / duration,
          easing: "cubic-bezier(.55,0,.32,1.42)",
        },
        { transform: center, offset: 1 },
      ],
      { duration, fill: "both" },
    );
    player.current = animation;
    animation.onfinish = () => {
      reveal();
      animation.cancel();
      player.current = null;
    };
    return () => {
      if (!player.current) return;
      player.current.onfinish = null;
      player.current.cancel();
      player.current = null;
    };
  }, [centerPosition, duration, edgeOffset, revealDraw, rollTime, run]);

  function clearRecords() {
    if (locked.current) return;
    storeLedger(clearSilverCrateRecords(ledgerRef.current));
    setShowAllRecords(false);
  }

  async function openKit(count: number) {
    if (locked.current || !pool) return;
    const controller = new AbortController();
    drawRequest.current = controller;
    locked.current = true;
    reelFinished.current = false;
    settledDraw.current = undefined;
    setOutcome(undefined);
    openedAt.current = performance.now();
    setBatch(count > 1 ? [] : undefined);
    setSkipped(false);
    setLit(0);
    setFailure(undefined);
    const nextRun = run + 1;
    const instant =
      !Element.prototype.animate ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    setRollPool(pool);
    setRun(nextRun);
    setPhase("rolling");
    const sound = (audio.current ??= createSilverCrateAudio());
    if (count > 1) sound.openChest();
    else sound.play(createSilverCrateDemo(nextRun).rollTime, instant);
    const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    try {
      let result;
      try {
        if (navigator.onLine === false) throw new StatsError(t("网络不可用"), "NETWORK_UNAVAILABLE");
        const body = count > 1 ? { requestId, count } : { requestId };
        result = readSilverCrateOpening(
          await statsRequest<unknown>("silver-crate/draw", body, controller.signal),
          count,
        );
        if (!result)
          throw new StatsError(t("服务器返回的数据无效，请稍后重试。"), "INVALID_NETWORK_RESPONSE");
      } catch (error) {
        if (!drawNetworkFailure(error) || controller.signal.aborted) throw error;
        const draws: SilverCrateDraw[] = [];
        for (let i = 0; i < count; i++) {
          const draw = drawSilverCrate(pool);
          if (!draw) throw error;
          draws.push(draw);
        }
        result = { draws, permit: undefined };
      }
      if (controller.signal.aborted) return;
      if (count === 1) setOutcome(silverCrateRecordArtwork(result.draws[0]));
      if (result.permit && navigator.onLine !== false) {
        try {
          await statsRequest(
            "silver-crate/settle",
            { requestId, permit: result.permit },
            controller.signal,
          );
        } catch (error) {
          if (!drawNetworkFailure(error)) throw error;
        }
      }
      if (controller.signal.aborted) return;
      settledDraw.current = result.draws[0];
      if (count > 1) setBatch(result.draws.map((draw) => draw.artwork!));
      setHiddenRecords(count);
      storeLedger(result.draws.reduce(addSilverCrateRecord, ledgerRef.current), true);
      revealDraw();
    } catch (error) {
      if (controller.signal.aborted) return;
      if (player.current) {
        player.current.onfinish = null;
        player.current.cancel();
        player.current = null;
      }
      audio.current?.skip();
      locked.current = false;
      setBatch(undefined);
      setPhase("ready");
      setFailure(
        error instanceof StatsError
          ? error
          : new StatsError(t("开箱失败，请稍后重试。"), "DRAW_ERROR"),
      );
    } finally {
      if (drawRequest.current === controller) drawRequest.current = undefined;
    }
  }

  function skip() {
    if (batch) {
      setSkipped(true);
      audio.current?.skip();
      setPhase("skipping");
      return;
    }
    const element = track.current;
    const previous = player.current;
    if (!element || !previous || phase !== "rolling") return;
    const currentTransform = getComputedStyle(element).transform;
    const center = reelTransform(demo.centerPosition);
    previous.onfinish = null;
    previous.cancel();
    audio.current?.skip();
    setPhase("skipping");
    const animation = element.animate([{ transform: currentTransform }, { transform: center }], {
      duration: silverCrateReelTimings.skip,
      easing: "cubic-bezier(.33,.66,.66,1)",
      fill: "both",
    });
    player.current = animation;
    animation.onfinish = () => {
      element.style.transform = center;
      player.current = null;
      animation.cancel();
      reelFinished.current = true;
      revealDraw();
    };
  }

  const shownPool = active ? rollPool : pool;
  const winter = shownPool?.theme?.image.includes("/snowman_");
  const scene =
    shownPool?.theme?.background ??
    `${artworkRoot}/chests_wnd/${winter ? "silver_winter_image" : "silver_common_image"}.png`;
  const ribbon =
    shownPool?.theme?.ribbon ??
    `${artworkRoot}/chests_wnd/${winter ? "golden_new_year_header" : "silver_common_header"}.png`;
  return (
    <div className="wt-silver-crate" data-phase={phase}>
      <section className="wt-silver-window" data-batch={!!batch} aria-labelledby="wt-silver-title">
        <header className="wt-silver-header">
          <div>
            <h1 id="wt-silver-title" style={{ backgroundImage: `url(${ribbon})` }}>
              <span>{shownPool?.theme?.title ?? t("小试一手")}</span>
              {winter && shownPool?.event && <CrateCountdown end={shownPool.event.endsAt} />}
            </h1>
            {pool?.event ? (
              <div className="wt-silver-event-time" title={t("北京时间")}>
                <span>
                  {t("开始")}{" "}
                  <time dateTime={pool.event.startsAt}>
                    {formatSilverCrateEventTime(pool.event.startsAt)}
                  </time>
                </span>
                <span>
                  {t("结束")}{" "}
                  <time dateTime={pool.event.endsAt}>
                    {formatSilverCrateEventTime(pool.event.endsAt)}
                  </time>
                </span>
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className="wt-silver-secondary"
            aria-haspopup="dialog"
            disabled={!distribution.length}
            onClick={() => distributionDialog.current?.showModal()}
          >
            {t("概率分布")}</button>
        </header>
        <dialog
          ref={distributionDialog}
          className="wt-silver-distribution"
          aria-labelledby="wt-silver-distribution-title"
        >
          <header>
            <h2 id="wt-silver-distribution-title">{t("模拟概率分布")}</h2>
            <button type="button" onClick={() => distributionDialog.current?.close()}>
              {t("关闭")}</button>
          </header>
          <dl>
            {distribution.map(({ id, label, weight }) => (
              <div key={id}>
                <dt>{t(label)}</dt>
                <dd>{silverCrateProbability(weight)}</dd>
              </div>
            ))}
          </dl>
        </dialog>
        <div className="wt-silver-content" style={{ backgroundImage: `url(${scene})` }}>
          {batch && active && phase !== "skipping" && lit === 0 && (
            <div key={`opening-${run}`} className="wt-chest-opening" aria-hidden="true">
              <Rays opening />
              {shownPool?.theme && <img src={shownPool.theme.image} alt="" />}
              <i />
              <i />
              <i />
            </div>
          )}
          {batch?.length ? (
            <div
              className="wt-silver-grid"
              data-skip={skipped}
              key={run}
              ref={batchGrid}
              aria-live="polite"
            >
              {batch.map((prize, index) => (
                <div
                  className="wt-silver-drop"
                  key={index}
                  data-lit={index < lit}
                  data-kind={prize.variant}
                >
                  <div className="wt-chest-icon">
                    {index < lit && <Rays />}
                    <PrizeArtwork prize={prize} inspect={index < lit ? inspectPrize : undefined} />
                  </div>
                  {index < lit && (
                    <span title={prize.name}>
                      {
                        prize.name
                          .replace(/^作战物资箱 \((.+)\)$/, "$1")
                          .replace("随机规格", "")
                          .split("（")[0]
                      }
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : !batch && phase !== "ready" ? (
            <div
              className="wt-silver-reel"
              key={run}
              aria-hidden="true"
              style={{ animationDuration: `${silverCrateReelTimings.fade}ms` }}
            >
              <img className="wt-silver-reel-frame" src={gameSkinImage("lr_frame_bg.png")} alt="" />
              <div className="wt-silver-reel-window">
                <div className="wt-silver-reel-clip">
                  <div className="wt-silver-track" ref={track}>
                    {demo.reel.map((prize, index) => (
                      <div className="wt-silver-slot" key={index}>
                        <PrizeArtwork prize={prize} />
                      </div>
                    ))}
                  </div>
                  <img
                    className="wt-silver-fade wt-silver-fade-left"
                    src={gameSkinImage("horizontal_fade.png")}
                    alt=""
                  />
                  <img
                    className="wt-silver-fade wt-silver-fade-right"
                    src={gameSkinImage("horizontal_fade.png")}
                    alt=""
                  />
                </div>
                <img
                  className="wt-silver-pointer wt-silver-pointer-top"
                  src={gameSkinImage("roulette_arrow.png")}
                  alt=""
                />
                <img
                  className="wt-silver-pointer wt-silver-pointer-bottom"
                  src={gameSkinImage("roulette_arrow.png")}
                  alt=""
                />
              </div>
            </div>
          ) : null}
          <div className="wt-silver-contents" aria-live="polite">
            {phase === "ready" ? (
              pool?.theme ? (
                <div className="wt-chest-stand">
                  <img className="wt-silver-kit" src={pool.theme.image} alt="" />
                </div>
              ) : null
            ) : phase === "revealed" && demo.result ? (
              <div className="wt-silver-award">
                <PrizeArtwork prize={demo.result} reveal inspect={inspectPrize} />
                <div className="wt-silver-award-label">
                  <span>{t("你获得了")}</span>
                  <strong>{demo.result.name}</strong>
                </div>
              </div>
            ) : null}
          </div>
        </div>
        <p className="wt-crate-cost">
          {t("模拟开箱，不发放游戏道具。每天免费 10 次，之后每次 1 红票，连抽计 1 次。")}</p>
        <footer className="wt-silver-actions">
          {active ? (
            <button
              type="button"
              className="wt-silver-skip"
              onClick={skip}
              disabled={phase === "skipping"}
            >
              {phase === "skipping" ? t("开启中") : t("跳过动画")}
            </button>
          ) : (
            <>
              <div className="wt-crate-range">
                <button
                  type="button"
                  aria-label={t("减少抽数")}
                  disabled={amount === 1}
                  onClick={() => setAmount(amount - 1)}
                >
                  −
                </button>
                <input
                  type="range"
                  aria-label={t("抽奖次数")}
                  min={1}
                  max={10}
                  step={1}
                  value={amount}
                  onChange={(event) => setAmount(event.currentTarget.valueAsNumber)}
                />
                <output>{amount}</output>
                <button
                  type="button"
                  aria-label={t("增加抽数")}
                  disabled={amount === 10}
                  onClick={() => setAmount(amount + 1)}
                >
                  +
                </button>
              </div>
              <button
                className="wt-silver-ten"
                type="button"
                onClick={() => void (owner ? openKit(amount) : login())}
                disabled={!pool}
              >
                {owner ? t("开启 ×{0}", [amount]) : t("登录后开启")}
              </button>
            </>
          )}
          {!active && failure ? (
            <output className="wt-silver-balance-warning">
              {failure.code === "SILVER_CRATE_TICKETS_REQUIRED" ? t("红票不足") : failure.message}
            </output>
          ) : null}
        </footer>
      </section>

      {enlarged && (
        <Modal title={enlarged.name} close={() => setEnlarged(undefined)}>
          <div className="wt-crate-zoom">
            <PrizeArtwork prize={enlarged} />
          </div>
        </Modal>
      )}
      <div className="wt-silver-panel" ref={details}>
        <div className="wt-silver-tabs" role="tablist" aria-label={t("开箱详情")}>
          {detailTabs.map(({ id, label }) => (
            <button
              key={id}
              id={`wt-silver-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={id === detailTab}
              tabIndex={id === detailTab ? 0 : -1}
              aria-controls={`wt-silver-panel-${id}`}
              onClick={() => setDetailTab(id)}
              onKeyDown={handleTabKey}
            >
              {t(label)}
              {id === "history" && history.length > 0 ? <span>{history.length}</span> : null}
            </button>
          ))}
        </div>
        <section
          hidden={detailTab !== "history"}
          role="tabpanel"
          id="wt-silver-panel-history"
          aria-labelledby="wt-silver-tab-history"
          tabIndex={0}
        >
          {recordError && <output role="alert">{t("本地记录保存失败。")}</output>}
          {history.length ? (
            <div className="wt-silver-record-controls">
              {history.length > silverCrateVisibleRecords ? (
                <button
                  className="wt-silver-secondary"
                  type="button"
                  aria-expanded={showAllRecords}
                  onClick={() => setShowAllRecords(!showAllRecords)}
                >
                  {showAllRecords ? t("收起") : t("查看全部")}
                </button>
              ) : null}
              <button
                className="wt-silver-secondary wt-silver-clear"
                type="button"
                disabled={active || history.every((record) => record.saved)}
                onClick={clearRecords}
              >
                {t("清理未保存")}</button>
            </div>
          ) : null}
          {history.length ? (
            <ol className="wt-silver-records">
              {(showAllRecords ? history : history.slice(0, silverCrateVisibleRecords)).map(
                (record, index) => {
                  const prize = silverCrateRecordArtwork(record);
                  if (!prize) return null;
                  return (
                    <li key={`${history.length - index}-${record.openedAt}`}>
                      <span className="wt-silver-record-prize">
                        <PrizeArtwork prize={prize} inspect={inspectPrize} />
                        <strong>{prize.name}</strong>
                      </span>
                      <time dateTime={new Date(record.openedAt).toISOString()}>
                        {drawTime.format(record.openedAt)}
                      </time>
                      <button
                        type="button"
                        className="wt-silver-secondary"
                        disabled={active}
                        aria-pressed={!!record.saved}
                        onClick={() =>
                          storeLedger(
                            toggleSilverCrateRecord(ledgerRef.current, index + hiddenRecords),
                          )
                        }
                      >
                        {record.saved ? t("取消保存") : t("保存")}
                      </button>
                    </li>
                  );
                },
              )}
            </ol>
          ) : (
            <p className="wt-silver-empty">{t("暂无中奖记录")}</p>
          )}
        </section>
        <section
          hidden={detailTab !== "pool"}
          role="tabpanel"
          id="wt-silver-panel-pool"
          aria-labelledby="wt-silver-tab-pool"
          tabIndex={0}
        >
          <div className="wt-silver-catalog">
            {pool?.groups.map(({ id, label, items }) => (
              <details key={id} className="wt-silver-category">
                <summary>
                  <strong>{t(label)}</strong>
                  <span>{items.length} {t("项")}</span>
                </summary>
                <table className="wt-silver-odds">
                  <thead>
                    <tr>
                      <th scope="col">{t("奖品")}</th>
                      <th scope="col">{t("模拟概率")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((prize) => (
                      <tr key={prize.id}>
                        <th scope="row">
                          <span className="wt-silver-record-prize">
                            <PrizeArtwork prize={prize} lazy inspect={inspectPrize} />
                            {prize.name}
                          </span>
                        </th>
                        <td>{silverCrateProbability(prize.weight)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
