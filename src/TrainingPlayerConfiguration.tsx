import { useState } from "react";
import { GameSelect } from "./components/GameSelect";
import { GameButton } from "./components/GameButton";
import { Modal } from "./Modal";
import { VehicleTile, type VehicleTileUnit } from "./VehicleTile";

export type TrainingOwnedAircraft = {
  id: string;
  name: string;
  countryKey: string;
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
}: {
  owned: TrainingOwnedState;
  country: string;
  onCountryChange: (country: string) => void;
  difficulty: string;
  difficultyLabel: string;
  download: (selection: TrainingDownloadSelection) => Promise<void>;
}) {
  const [aircraftId, setAircraftId] = useState("");
  const [loadoutId, setLoadoutId] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const aircraft =
    owned.status === "ready"
      ? owned.aircraft.find((p) => p.id === aircraftId && (!country || p.countryKey === country))
      : undefined;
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
      "选择国家"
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
  return (
    <section className="wt-cas-panel" aria-labelledby="cas-player-title">
      <div className="wt-training-section-heading">
        <h3 id="cas-player-title">出击载具</h3>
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
      <label className="wt-cas-country">
        国家
        <GameSelect
          value={country}
          onValueChange={(v) => {
            onCountryChange(v);
            setAircraftId("");
            setLoadoutId("");
          }}
          renderOption={countryOption}
          renderValue={countryOption}
        >
          <option value="">选择国家</option>
          {countryKeys.map((key) => (
            <option key={key} value={key}>
              {countries[key]}（{owned.countries.find((p) => p.key === key)?.count}）
            </option>
          ))}
        </GameSelect>
      </label>
      {owned.status !== "ready" ? (
        <p role={owned.status === "error" ? "alert" : "status"}>
          {owned.message ||
            {
              "signed-out": "登录并绑定游戏账号后，选择已拥有的飞机。",
              loading: "正在加载账号车库…",
              error: "车库加载失败，请重试。",
            }[owned.status]}
        </p>
      ) : (
        <>
          {!owned.aircraft.length ? (
            <p>
              {country ? "此国家没有可用于任务的已拥有飞机。" : "选择国家，加载该国已拥有的飞机。"}
            </p>
          ) : (
            <>
              <div className="wt-training-player-fields">
                <label>
                  已拥有飞机
                  <GameSelect
                    value={aircraft?.id || ""}
                    onValueChange={(v) => {
                      setAircraftId(v);
                      setLoadoutId("");
                    }}
                  >
                    <option value="">选择出击飞机</option>
                    {owned.aircraft
                      .filter((p) => !country || p.countryKey === country)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </GameSelect>
                </label>
                <label>
                  挂载
                  <GameSelect
                    value={loadout?.id || ""}
                    disabled={!aircraft?.loadouts.length}
                    onValueChange={setLoadoutId}
                  >
                    <option value="">
                      {aircraft && !aircraft.loadouts.length ? "暂无已核对挂载" : "选择挂载"}
                    </option>
                    {aircraft?.loadouts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </GameSelect>
                </label>
              </div>
              {aircraft && (
                <div className="wt-training-selected-aircraft">
                  <VehicleTile
                    unit={aircraft.unit}
                    country={aircraft.countryKey}
                    countryFlag={aircraft.countryFlag}
                    mode="rb"
                    owned
                    showRank
                    showAcquisition={false}
                    showPackPrice={false}
                  />
                </div>
              )}
            </>
          )}
        </>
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
