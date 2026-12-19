import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useState } from "react";
import training from "../data/cas-training.json";
import presentation from "../data/training-aircraft-presentation.json";
import bootstrap from "./generated/bootstrap.json";
import { GameSelect } from "./components/GameSelect";
import { VehicleTile, type VehicleTileUnit } from "./VehicleTile";
import { rating } from "./vehicle-labels";
import "./cas-training.css";

const countries = bootstrap.countries as Record<string, string>;
const flags = bootstrap.flags as Record<string, string>;
const countryKeys = [...new Set(presentation.aircraft.map((item) => item.countryKey))];

function countryOption(key: string) {
  return key ? (
    <span className="wt-training-country-option">
      <img src={flags[key]} alt="" width={24} height={18} />
      <span>{t(countries[key])}</span>
    </span>
  ) : (
    t("全部国家")
  );
}

export function TrainingAircraft({ mode }: { mode: "cas" | "air" }) {
  useLocale();
  const [country, setCountry] = useState("");
  const aircraft = presentation.aircraft.filter((item) => !country || item.countryKey === country);

  return (
    <section className="wt-cas-panel" aria-labelledby={`${mode}-aircraft-title`}>
      <div className="wt-cas-aircraft-heading">
        <div>
          <h3 id={`${mode}-aircraft-title`}>{t("机型参考")}</h3>
          <p>{mode === "cas" ? t("陆战历史") : t("空战历史")}</p>
        </div>
        <label className="wt-cas-country">
          {t("国家")}
          <GameSelect
            value={country}
            onValueChange={setCountry}
            renderOption={(option) => countryOption(option.value)}
            renderValue={countryOption}
          >
            <option value="">{t("全部国家")}</option>
            {countryKeys.map((key) => (
              <option key={key} value={key}>
                {t(countries[key])}
              </option>
            ))}
          </GameSelect>
        </label>
      </div>
      <ul className="wt-training-aircraft-grid">
        {aircraft.map((item) => {
          const recommendation = training.aircraft.find((row) => row.unitClass === item.unit.id);
          const unit = item.unit as VehicleTileUnit;
          return (
            <li key={unit.id} className="wt-training-aircraft-item">
              <VehicleTile
                unit={unit}
                country={item.countryKey}
                countryFlag={item.countryFlag}
                href={recommendation?.wikiURL}
                mode="rb"
                modeRating={rating(unit, mode === "cas" ? "trb" : "rb")}
                showAcquisition={false}
                showPackPrice={false}
                showRank
                footerLabel={t(item.acquisitionLabel)}
              />
              {mode === "cas" && item.casLoadoutCondition && (
                <p className="wt-training-loadout-condition">{t(item.casLoadoutCondition)}</p>
              )}
              {mode === "cas" && recommendation?.weapons && (
                <details className="wt-training-weapons">
                  <summary>{t("挂载参考")}</summary>
                  <p>{t(recommendation.weapons)}</p>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
