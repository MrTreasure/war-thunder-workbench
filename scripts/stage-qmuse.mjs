import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { preflightImport } from "@qmuse/qmuse-cli/dist/import/preflight.js";

// QMuse doesn't support the remote replay decoder or the embedded weakpoint UI.
// Keep these tools on the international site; only public resource IDs go into links.
const replay = `import {useParams} from "@tanstack/react-router";
import {isReplayRoomId} from "./components/ReplayMapLink";
export function ReplayMapDetail(){
  const {roomId}=useParams({from:"/_workbench/replays_/$roomId"});
  if(!isReplayRoomId(roomId))return <p>对局编号无效</p>;
  return <section className="wt-more-page"><h2>地图回放</h2><div>
    <a href={"https://wt.mrtreasure.cc/zh/#/replays/"+roomId} rel="noreferrer" target="_blank">打开对局回放 ↗<span>在国际站中文版登录工作台账号后观看</span></a>
  </div></section>;
}`;
const weakpoints = `import {useSearch} from "@tanstack/react-router";
export function TankWeakpoints(){
  const {vehicle,video}=useSearch({from:"/_workbench/weakpoints"});
  const search=new URLSearchParams();
  if(vehicle)search.set("vehicle",vehicle);
  if(video)search.set("video",video);
  return <section className="wt-more-page"><h2>坦克弱点</h2><div>
    <a href={"https://wt.mrtreasure.cc/zh/#/weakpoints"+(search.size?"?"+search.toString():"")} rel="noreferrer" target="_blank">打开坦克弱点 ↗<span>在国际站中文版登录工作台账号后查看</span></a>
  </div></section>;
}`;

export async function stageQMuse(root) {
  const inputs = await preflightImport(root);
  const folder = resolve(root, "artifacts");
  await mkdir(folder, { recursive: true });
  const stage = await mkdtemp(resolve(folder, "qmuse-app-"));
  try {
    for (const { relativePath: file } of inputs.files) {
      if (
        /^(src\/runtime\/replay\/|src\/generated\/weakpoint-shell\/|src\/(weakpoint-shell|replay-map-api)\.ts$|src\/replay-browser-release\.mjs$)/.test(
          file,
        ) ||
        /\.(test|spec)\.[cm]?[jt]sx?$/.test(file)
      )
        continue;
      const dest = resolve(stage, file);
      await mkdir(dirname(dest), { recursive: true });
      if (file === "src/ReplayMapDetail.tsx") await writeFile(dest, replay);
      else if (file === "src/TankWeakpoints.tsx") await writeFile(dest, weakpoints);
      else await copyFile(resolve(root, file), dest);
    }
    // CLI manages the existing binding and credentials outside the upload inventory.
    await writeFile(resolve(stage, ".gitignore"), "/.qmuse\n/node_modules\n/artifacts/\n/dist/\n");
    await mkdir(resolve(stage, ".qmuse"), { mode: 0o700 });
    await copyFile(resolve(root, ".qmuse/project.json"), resolve(stage, ".qmuse/project.json"));
    await symlink(resolve(root, "node_modules"), resolve(stage, "node_modules"), "dir");
    const checked = await preflightImport(stage);
    if (
      checked.files.some(({ relativePath: p }) =>
        /^(?:\.qmuse\/|node_modules\/|\.npmrc$|package-lock\.json$)/.test(p),
      )
    )
      throw Error("Unexpected project metadata");
    return stage;
  } catch (e) {
    await rm(stage, { recursive: true, force: true });
    throw e;
  }
}
