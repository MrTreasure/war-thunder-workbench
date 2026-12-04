import { useLocale } from "./i18n/react";
import { t as trainingText } from "./i18n/core";
import { useEffect, useState } from "react";
import { GameSelect } from "./components/GameSelect";
import { GameButton } from "./components/GameButton";
import { Modal } from "./Modal";
import { VehicleTile, type VehicleTileUnit } from "./VehicleTile";
import { compareTrainingAircraft, readTrainingPreferences, saveTrainingPreferences, trainingBattleRating, trainingRanks } from "./training-preferences";
import "./training-configuration.css";
import training from "../data/cas-training.json";
import { TrainingLoadoutPicker, type TrainingLoadoutSelection } from "./TrainingLoadoutPicker";
import { resolveTrainingLoadout } from "./training-loadout-export";
import { checkLoadout } from "./loadouts";
import { vehicleMedia } from "./vehicle-media";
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
  respawnLocation?: "air" | "airfield";
  loadoutSelection?: TrainingLoadoutSelection;
};
function TrainingInstallInstructions() {
  return (
    <section className="wt-training-install" aria-label={trainingText("任务安装与使用")}>
      <h4>{trainingText("下载后怎么用")}</h4>
      <ol>
        <li>{trainingText("将下载的")}<code>.blk</code>{trainingText("文件放入游戏安装目录下的")}<code>UserMissions</code>{trainingText("文件夹；没有该文件夹就新建。")}</li>
        <li>{trainingText("进入游戏「菜单 → 用户任务」，选择下载的任务标题并启动。列表未更新时，重新进入用户任务。")}</li>
      </ol>
      <p>{trainingText("Steam：库中右键「战争雷霆」→ 管理 → 浏览本地文件，即可找到安装目录。保留文件的")}<code>.blk</code>{trainingText("扩展名。")}</p>
    </section>
  );
}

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
  useLocale();
  const [preferences] = useState(readTrainingPreferences);
  const [category, setCategory] = useState(preferences.category);
  const [selectedRanks, setSelectedRanks] = useState(preferences.ranks);
  const [sort, setSort] = useState(preferences.sort);
  const [search, setSearch] = useState(preferences.search);
  const [respawnLocation, setRespawnLocation] = useState(preferences.respawnLocation);
  useEffect(() => { saveTrainingPreferences({category, ranks: selectedRanks, sort, search, respawnLocation}); }, [category, selectedRanks, sort, search, respawnLocation]);
  const [aircraftId, setAircraftId] = useState("");
  const [loadoutId, setLoadoutId] = useState("");
  const [customLoadout, setCustomLoadout] = useState<TrainingLoadoutSelection | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const aircraft =
    owned.status === "ready" ? owned.aircraft.find((p) => p.id === aircraftId) : undefined;
  const loadout = aircraft?.loadouts.find((p) => p.id === loadoutId);
  const custom = customLoadout?.plan.vehicleId === aircraftId ? customLoadout : null;
  const customExport = custom ? resolveTrainingLoadout(aircraftId, custom.plan, custom.snapshot) : null;
  const canDownload = Boolean(aircraft && (custom ? customExport?.status === "exact-native-preset" : loadout));
  const selectedLoadoutLabel = custom ? checkLoadout(custom.snapshot, custom.plan.mounts, custom.plan.preset).weapons.map(weapon => `${weapon.count} × ${weapon.name}`).join("、") : loadout?.label;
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
      trainingText("全部国家")
    );
  async function generate() {
    if (!aircraft || !canDownload) return;
    setBusy(true);
    setError("");
    try {
      await download({ difficulty, aircraftId: aircraft.id, loadoutId: loadout?.id || "", loadoutSelection: custom || undefined, respawnLocation });
      setConfirming(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : trainingText("生成任务失败，请重试。"));
    } finally {
      setBusy(false);
    }
  }
  const visible = owned.aircraft.filter(
    (p) =>
      (!country || p.countryKey === country) &&
      (!category || (p.category || "aviation") === category) &&
      selectedRanks.includes(p.rank || p.unit.rank || "") &&
      (!search.trim() ||
        `${p.name} ${p.unit.nameEn || ""} ${p.id}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())),
  ).sort((a, b) => compareTrainingAircraft(a, b, sort));
  const task = training.tasks.find((item) => item.id === difficulty) || training.tasks[0];
  return (
    <section className="wt-cas-configurator" aria-label={trainingText("配置CAS出击")}>
      <div className="wt-cas-config-toolbar">
        <label>{trainingText("训练强度")}<GameSelect value={difficulty} onValueChange={onDifficultyChange}>
            {training.tasks.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </GameSelect>
        </label>
        <label>{trainingText("军种")}<GameSelect value={category} onValueChange={setCategory}>
            <option value="">{trainingText("飞机与直升机")}</option>
            <option value="aviation">{trainingText("飞机")}</option>
            <option value="helicopters">{trainingText("直升机")}</option>
          </GameSelect>
        </label>
        <label>{trainingText("国家")}<GameSelect
            value={country}
            onValueChange={onCountryChange}
            renderOption={(option) => countryOption(option.value)}
            renderValue={countryOption}
          >
            <option value="">{trainingText("全部国家")}</option>
            {countryKeys.map((key) => (
              <option key={key} value={key}>
                {countries[key]}
              </option>
            ))}
          </GameSelect>
        </label>
        <label>{trainingText("排序")}<GameSelect value={sort} onValueChange={value => setSort(value as typeof sort)}>
            <option value="br-desc">{trainingText("权重从高到低")}</option>
            <option value="br-asc">{trainingText("权重从低到高")}</option>
            <option value="name">{trainingText("载具名称")}</option>
          </GameSelect>
        </label>
        <label className="wt-cas-config-search">{trainingText("搜索")}<input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={trainingText("载具名称")}
          />
        </label>
      </div>
      <fieldset className="wt-training-ranks">
        <legend>{trainingText("等级")}</legend>
        {trainingRanks.map(rank => <label key={rank}>
          <input type="checkbox" checked={selectedRanks.includes(rank)} onChange={() => setSelectedRanks(old => old.includes(rank) ? old.filter(value => value !== rank) : [...old, rank])} />
          <span>{rank}</span>
        </label>)}
      </fieldset>
      <div className="wt-cas-config-workspace">
        <section className="wt-cas-owned-pane" aria-labelledby="cas-player-title">
          <div className="wt-training-section-heading">
            <h3 id="cas-player-title">{trainingText("我的载具")}<span className="wt-cas-hint">{visible.length}</span>
            </h3>
            <GameButton onClick={owned.reload} busy={owned.status === "loading"}>{trainingText("刷新车库")}</GameButton>
          </div>
          {owned.status === "signed-out" && (
            <GameButton onClick={() => void owned.login()}>{trainingText("登录账号")}</GameButton>
          )}
          {owned.status !== "signed-out" && !owned.bound && (
            <GameButton onClick={owned.openAccount}>{trainingText("绑定游戏账号")}</GameButton>
          )}
          {owned.message && (
            <p role={owned.status === "error" ? "alert" : undefined}>{owned.message}</p>
          )}
          {owned.status === "loading" && <output>{trainingText("正在读取车库…")}</output>}
          {owned.status === "ready" && !visible.length && (
            <p className="wt-cas-hint">
              {owned.aircraft.length ? trainingText("没有符合筛选的载具。") : trainingText("车库中暂无已拥有的飞机或直升机。")}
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
                  modeRating={trainingBattleRating(p)?.toFixed(1) || "—"}
                  owned
                  selected={p.id === aircraftId}
                  onSelect={() => {
                    setAircraftId(p.id);
                    setLoadoutId("");
                    setCustomLoadout(null);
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
        <aside className="wt-cas-mission-pane" aria-label={trainingText("出击配置与地图")}>
          <section className="wt-cas-loadout-pane">
            <h3>{aircraft?.name || trainingText("选择出击载具")}</h3>
            <p className="wt-cas-hint">{trainingText("敌方防空：")}{task.enemyDefense}</p>
            {aircraft && (
              <label>{trainingText("挂载")}<GameSelect
                  value={loadout?.id || ""}
                  disabled={!aircraft.loadouts.length}
                  onValueChange={value => {setLoadoutId(value); setCustomLoadout(null);}}
                >
                  <option value="">
                    {aircraft.loadouts.length ? trainingText("选择挂载") : trainingText("暂无已核对挂载")}
                  </option>
                  {aircraft.loadouts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </GameSelect>
              </label>
            )}
            {aircraft && <TrainingLoadoutPicker key={aircraft.id} country={aircraft.countryKey} vehicleId={aircraft.id} value={custom} onChange={value => {setCustomLoadout(value); setLoadoutId("");}} />}
            {customExport?.status === "unsupported" && <output className="wt-cas-hint">{customExport.reason}</output>}
            <label>{trainingText("复活位置")}<GameSelect value={respawnLocation} onValueChange={value => setRespawnLocation(value as typeof respawnLocation)}>
                <option value="air">{trainingText("空中")}</option><option value="airfield">{trainingText("机场")}</option>
              </GameSelect>
            </label>
            <p className="wt-cas-hint">{trainingText("死亡后等待5秒复活")}</p>
            <GameButton
              tone="primary"
              disabled={!canDownload}
              onClick={() => {
                setError("");
                setConfirming(true);
              }}
            >{trainingText("确认配置并下载")}</GameButton>
            <TrainingInstallInstructions />
          </section>
          <details className="wt-cas-map-disclosure" open>
            <summary>{trainingText("战场部署")}</summary>
            <TrainingDeploymentMap difficulty={difficulty} />
          </details>
        </aside>
      </div>
      {confirming && (
        <Modal
          title={trainingText("确认出击")}
          className="wt-training-confirm-modal"
          close={() => {
            if (!busy) setConfirming(false);
          }}
          closeDisabled={busy}
        >
          <div className="wt-training-confirm">
            {aircraft && <img className="wt-training-aircraft-image" src={vehicleMedia(aircraft.id, aircraft.unit.imageUrl || aircraft.unit.image).imageUrl} alt={aircraft.name} />}
            <dl className="wt-cas-forces">
              <div>
                <dt>{trainingText("训练")}</dt>
                <dd>{trainingText("日本 ·")}{difficultyLabel}</dd>
              </div>
              <div>
                <dt>{trainingText("飞机")}</dt>
                <dd>{aircraft?.name || trainingText("已选飞机不可用")}</dd>
              </div>
              <div><dt>{trainingText("复活")}</dt><dd>{trainingText("等待5秒 ·")}{respawnLocation === "air" ? trainingText("空中") : trainingText("机场")}</dd></div>
              <div>
                <dt>{trainingText("挂载")}</dt>
                <dd>{selectedLoadoutLabel || trainingText("已选挂载不可用")}</dd>
              </div>
            </dl>
            <TrainingInstallInstructions />
            {error && <p role="alert">{error}</p>}
            <GameButton
              tone="primary"
              busy={busy}
              disabled={!canDownload}
              onClick={() => void generate()}
            >{trainingText("生成并下载 .blk")}</GameButton>
          </div>
        </Modal>
      )}
    </section>
  );
}
