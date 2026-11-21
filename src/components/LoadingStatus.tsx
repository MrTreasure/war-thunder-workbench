import "./loading-status.css";

export function LoadingStatus({ label, inline = false }: { label: string; inline?: boolean }) {
  return (
    <output className={inline ? "wt-loading-status-inline" : "wt-loading-status-page"}>
      <span className="wt-loading-status-ring" aria-hidden="true" />
      <span>{label}</span>
    </output>
  );
}
