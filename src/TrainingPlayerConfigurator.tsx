import { useLocale } from "./i18n/react";
import { t as trainingText } from "./i18n/core";
import { useEffect, useRef, useState } from "react";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { useAccountWorkspace } from "./workspace-context";
import { readTrainingPreferences, saveTrainingPreferences } from "./training-preferences";
import { useTrainingOwnedAircraft } from "./training-owned";
import { buildCasTraining, downloadTrainingArtifact } from "./training-builder";
import {
  TrainingPlayerConfiguration,
  type TrainingDownloadSelection,
} from "./TrainingPlayerConfiguration";

export function TrainingPlayerConfigurator(props: {
  difficulty: string;
  difficultyLabel: string;
  onDifficultyChange: (value: string) => void;
}) {
  useLocale();
  const { user, identityVersion } = useWorkbenchAccount();
  const workspace = useAccountWorkspace();
  const binding = workspace?.userId === user?.id ? workspace?.binding?.uid : "";
  return (
    <Configuration
      key={`${user?.id || "anonymous"}:${identityVersion}:${binding || ""}`}
      {...props}
    />
  );
}
function Configuration({
  difficulty,
  difficultyLabel,
  onDifficultyChange,
}: {
  difficulty: string;
  difficultyLabel: string;
  onDifficultyChange: (value: string) => void;
}) {
  const [country, setCountry] = useState(() => readTrainingPreferences().country);
  useEffect(() => { saveTrainingPreferences({country}); }, [country]);
  const [selectedAircraftId, setSelectedAircraftId] = useState("");
  const owned = useTrainingOwnedAircraft(country, selectedAircraftId),
    account = useWorkbenchAccount(),
    workspace = useAccountWorkspace();
  const identity = useRef({ userId: account.user?.id, workspace });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    identity.current = { userId: account.user?.id, workspace };
  }, [account.user?.id, workspace]);
  async function download(selection: TrainingDownloadSelection) {
    const owner = account.user?.id;
    if (!owner || workspace?.userId !== owner || !workspace.binding || !workspace.consented)
      throw Error(trainingText("请先登录并绑定游戏账号。"));
    const ownedIds = new Set(
      workspace.binding.vehicles
        .filter((unit) => ["aviation", "helicopters"].includes(unit.category))
        .map((unit) => unit.id),
    );
    const artifact = await buildCasTraining(selection, ownedIds);
    const latest = identity.current;
    if (
      !mounted.current ||
      latest.userId !== owner ||
      latest.workspace?.userId !== owner ||
      !latest.workspace?.consented ||
      !latest.workspace.binding?.vehicles.some(
        (unit) =>
          unit.id === selection.aircraftId && ["aviation", "helicopters"].includes(unit.category),
      )
    )
      throw Error(trainingText("账号或拥有记录已变化，请重新确认配置。"));
    downloadTrainingArtifact(artifact);
  }
  return (
    <TrainingPlayerConfiguration
      owned={owned}
      country={country}
      onCountryChange={setCountry}
      onAircraftSelect={setSelectedAircraftId}
      difficulty={difficulty}
      difficultyLabel={difficultyLabel}
      onDifficultyChange={onDifficultyChange}
      download={download}
    />
  );
}
