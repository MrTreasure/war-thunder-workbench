import { useEffect, useRef, useState } from "react";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { useAccountWorkspace } from "./workspace-context";
import { useTrainingOwnedAircraft } from "./training-owned";
import { buildCasTraining, downloadTrainingArtifact } from "./training-builder";
import {
  TrainingPlayerConfiguration,
  type TrainingDownloadSelection,
} from "./TrainingPlayerConfiguration";

export function TrainingPlayerConfigurator(props: { difficulty: string; difficultyLabel: string }) {
  const { user, identityVersion } = useWorkbenchAccount();
  const workspace = useAccountWorkspace();
  const binding = workspace?.userId === user?.id ? workspace?.binding?.uid : "";
  return <Configuration key={`${user?.id || "anonymous"}:${identityVersion}:${binding || ""}`} {...props} />;
}
function Configuration({
  difficulty,
  difficultyLabel,
}: {
  difficulty: string;
  difficultyLabel: string;
}) {
  const [country, setCountry] = useState("");
  const owned = useTrainingOwnedAircraft(country),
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
      throw Error("请先登录并绑定游戏账号。");
    const ownedIds = new Set(
      workspace.binding.vehicles
        .filter((unit) => unit.category === "aviation")
        .map((unit) => unit.id),
    );
    const artifact = await buildCasTraining(selection, ownedIds);
    const latest = identity.current;
    if (
      !mounted.current ||
      latest.userId !== owner ||
      latest.workspace?.userId !== owner ||
      !latest.workspace.binding?.vehicles.some(
        (unit) => unit.id === selection.aircraftId && unit.category === "aviation",
      )
    )
      throw Error("账号或拥有记录已变化，请重新确认配置。");
    downloadTrainingArtifact(artifact);
  }
  return (
    <TrainingPlayerConfiguration
      owned={owned}
      country={country}
      onCountryChange={setCountry}
      difficulty={difficulty}
      difficultyLabel={difficultyLabel}
      download={download}
    />
  );
}
