import { useState } from "react";
import { GameSelect } from "./components/GameSelect";
import { GameButton } from "./components/GameButton";
import { Modal } from "./Modal";
import { VehicleTile, type VehicleTileUnit } from "./VehicleTile";
import training from "../data/cas-training.json";
import { TrainingDeploymentMap } from "./TrainingDeploymentMap";

export type TrainingOwnedAircraft = {
  id: string;
  name: string;
  countryKey: string;
  category?: "aviation" | "helicopters";
  rank?: string;
  countryFlag?: { id: string; url: string; name: string };
  unit: VehicleTileUnit;
  loadouts: { id: string; label: string; weaponPreset: string }[];
};
export type TrainingOwnedState = {
  status: "signed-out" | "loading" | "error" | "ready";
  aircraft: TrainingOwnedAircraft[];
  countries: { key: string; label: string; flag: string; count: number }[];
  bound: boolean;
  login: () => Promise<void>;
  openAccount: () => void;
  refreshedAt?: string;
  message?: string;
  reload: () => void;
};
export type TrainingDownloadSelection = {
  difficulty: string;
  aircraftId: string;
  loadoutId: string;
};
export function TrainingPlayerConfiguration({
  owned,
  country,
  onCountryChange,
  difficulty,
  difficultyLabel,
  download,
  onDifficultyChange,
  onAircraftSelect,
}: {
  onDifficultyChange: (difficulty: string) => void;
  onAircraftSelect?: (id: string) => void;
  owned: TrainingOwnedState;
  country: string;
  onCountryChange: (country: string) => void;
  difficulty: string;
  difficultyLabel: string;
  download: (selection: TrainingDownloadSelection) => Promise<void>;
}) {
  const [category, setCategory] = useState("");
  const [rank, setRank] = useState("");
  const [search, setSearch] = useState("");
  const [aircraftId, setAircraftId] = useState("");
  const [loadoutId, setLoadoutId] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const aircraft =
    owned.status === "ready" ? owned.aircraft.find((p) => p.id === aircraftId) : undefined;
  const loadout = aircraft?.loadouts.find((p) => p.id === loadoutId);
  const countryKeys = owned.countries.map((p) => p.key);
  const countries = Object.fromEntries(owned.countries.map((p) => [p.key, p.label]));
  const flags = Object.fromEntries(owned.countries.map((p) => [p.key, p.flag]));
  const countryOption = (key: string) =>
    key ? (
      <span className="wt-training-country-option">
        <img src={flags[key]} width={24} height={18} alt="" />
        {countries[key] || key}
      </span>
    ) : (
      "全部国家"
    );
  async function generate() {
    if (!aircraft || !loadout) return;
    setBusy(true);
    setError("");
    try {
      await download({ difficulty, aircraftId: aircraft.id, loadoutId: loadout.id });
      setConfirming(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成任务失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  const visible = owned.aircraft.filter(
    (p) =>
      (!country || p.countryKey === country) &&
      (!category || (p.category || "aviation") === category) &&
      (!rank || (p.rank || p.unit.rank) === rank) &&
      (!search.trim() ||
        `${p.name} ${p.unit.nameEn || ""} ${p.id}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())),
  );
  const ranks = [
    ...new Set(
      owned.aircraft.map((p) => p.rank || p.unit.rank).filter((r): r is string => Boolean(r)),
    ),
  ].sort((a, b) => {
    const order = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
    return order.indexOf(a) - order.indexOf(b) || a.localeCompare(b);
  });
  const task = training.tasks.find((item) => item.id === difficulty) || training.tasks[0];
  return (
    <section className="wt-cas-configurator" aria-label="配置CAS出击">
      <div className="wt-cas-config-toolbar">
        <label>
          训练强度
          <GameSelect value={difficulty} onValueChange={onDifficultyChange}>
            {training.tasks.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </GameSelect>
        </label>
        <label>
          军种
          <GameSelect value={category} onValueChange={setCategory}>
            <option value="">飞机与直升机</option>
            <option value="aviation">飞机</option>
            <option value="helicopters">直升机</option>
          </GameSelect>
        </label>
        <label>
          国家
          <GameSelect
            value={country}
            onValueChange={onCountryChange}
            renderOption={countryOption}
            renderValue={countryOption}
          >
            <option value="">全部国家</option>
            {countryKeys.map((key) => (
              <option key={key} value={key}>
                {countries[key]}
              </option>
            ))}
          </GameSelect>
        </label>
        <label>
          等级
          <GameSelect value={rank} onValueChange={setRank}>
            <option value="">全部等级</option>
            {ranks.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </GameSelect>
        </label>
        <label className="wt-cas-config-search">
          搜索
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="载具名称"
          />
        </label>
      </div>
      <div className="wt-cas-config-workspace">
        <section className="wt-cas-owned-pane" aria-labelledby="cas-player-title">
          <div className="wt-training-section-heading">
            <h3 id="cas-player-title">
              我的载具 <span className="wt-cas-hint">{visible.length}</span>
            </h3>
            <GameButton onClick={owned.reload} busy={owned.status === "loading"}>
              刷新车库
            </GameButton>
          </div>
          {owned.status === "signed-out" && (
            <GameButton onClick={() => void owned.login()}>登录账号</GameButton>
          )}
          {owned.status !== "signed-out" && !owned.bound && (
            <GameButton onClick={owned.openAccount}>绑定游戏账号</GameButton>
          )}
          {owned.message && (
            <p role={owned.status === "error" ? "alert" : undefined}>{owned.message}</p>
          )}
          {owned.status === "loading" && <output>正在读取车库…</output>}
          {owned.status === "ready" && !visible.length && (
            <p className="wt-cas-hint">
              {owned.aircraft.length ? "没有符合筛选的载具。" : "车库中暂无已拥有的飞机或直升机。"}
            </p>
          )}
          <ul className="wt-cas-owned-grid">
            {visible.map((p) => (
              <li key={p.id}>
                <VehicleTile
                  unit={p.unit}
                  country={p.countryKey}
                  countryFlag={p.countryFlag}
                  mode="rb"
                  owned
                  selected={p.id === aircraftId}
                  onSelect={() => {
                    setAircraftId(p.id);
                    setLoadoutId("");
                    onAircraftSelect?.(p.id);
                  }}
                  showRank
                  showAcquisition={false}
                  showPackPrice={false}
                />
              </li>
            ))}
          </ul>
        </section>
        <aside className="wt-cas-mission-pane" aria-label="出击配置与地图">
          <section className="wt-cas-loadout-pane">
            <h3>{aircraft?.name || "选择出击载具"}</h3>
            <p className="wt-cas-hint">敌方防空：{task.enemyDefense}</p>
            {aircraft && (
              <label>
                挂载
                <GameSelect
                  value={loadout?.id || ""}
                  disabled={!aircraft.loadouts.length}
                  onValueChange={setLoadoutId}
                >
                  <option value="">
                    {aircraft.loadouts.length ? "选择挂载" : "暂无已核对挂载"}
                  </option>
                  {aircraft.loadouts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </GameSelect>
              </label>
            )}
            <GameButton
              tone="primary"
              disabled={!aircraft || !loadout}
              onClick={() => {
                setError("");
                setConfirming(true);
              }}
            >
              确认配置并下载
            </GameButton>
          </section>
          <details className="wt-cas-map-disclosure" open>
            <summary>战场部署</summary>
            <TrainingDeploymentMap difficulty={difficulty} />
          </details>
        </aside>
      </div>
      {confirming && (
        <Modal
          title="确认本地单人任务"
          close={() => {
            if (!busy) setConfirming(false);
          }}
          closeDisabled={busy}
        >
          <div className="wt-training-confirm">
            <dl className="wt-cas-forces">
              <div>
                <dt>训练</dt>
                <dd>日本 · {difficultyLabel}</dd>
              </div>
              <div>
                <dt>飞机</dt>
                <dd>{aircraft?.name || "已选飞机不可用"}</dd>
              </div>
              <div>
                <dt>挂载</dt>
                <dd>{loadout?.label || "已选挂载不可用"}</dd>
              </div>
            </dl>
            <p>下载后放入游戏 UserMissions 文件夹，从用户任务启动。</p>
            {error && <p role="alert">{error}</p>}
            <GameButton
              tone="primary"
              busy={busy}
              disabled={!aircraft || !loadout}
              onClick={() => void generate()}
            >
              生成并下载 .blk
            </GameButton>
          </div>
        </Modal>
      )}
    </section>
  );
}
