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
      <span>{countries[key]}</span>
    </span>
  ) : (
    "全部国家"
  );
}

export function TrainingAircraft({ mode }: { mode: "cas" | "air" }) {
  const [country, setCountry] = useState("");
  const aircraft = presentation.aircraft.filter((item) => !country || item.countryKey === country);

  return (
    <section className="wt-cas-panel" aria-labelledby={`${mode}-aircraft-title`}>
      <div className="wt-cas-aircraft-heading">
        <div>
          <h3 id={`${mode}-aircraft-title`}>机型参考</h3>
          <p>{mode === "cas" ? "陆战历史" : "空战历史"}</p>
        </div>
        <label className="wt-cas-country">
          国家
          <GameSelect
            value={country}
            onValueChange={setCountry}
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
                footerLabel={item.acquisitionLabel}
              />
              {mode === "cas" && item.casLoadoutCondition && (
                <p className="wt-training-loadout-condition">{item.casLoadoutCondition}</p>
              )}
              {mode === "cas" && recommendation?.weapons && (
                <details className="wt-training-weapons">
                  <summary>挂载参考</summary>
                  <p>{recommendation.weapons}</p>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
