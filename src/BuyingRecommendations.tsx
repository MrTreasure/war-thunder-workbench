import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import { buyingTreeLink, displayDate, type Row } from "./buying-board-model";
import {
  hasRecommendationPreview,
  RecommendationInputError,
  requestRecommendationPreview,
} from "./buying-recommendation-preview";
import { StatsError, statsRequest } from "./player-stats-api";
import { RedTicketAmount } from "./QueryPointsBalance";
import { VehicleTile } from "./VehicleTile";
import { useVehicleCatalog } from "./vehicle-catalog";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { useAccountWorkspace } from "./workspace-context";

const route = "buying-board/recommendations";
const states = {
  queued: "排队中",
  running: "分析中",
  done: "已完成",
  clarify: "需要补充",
  refused: "未回答",
  failed: "分析失败",
};
type Summary = {
  id: string;
  question: string;
  state: keyof typeof states;
  requested_at: string;
  resumable?: boolean;
};
type Card = { id: string; name: string; country: string; category: string; rank: string };
type Result = Summary & {
  thread_id?: string;
  markdown: string | null;
  draft?: string | null;
  vehicles: Card[] | null;
  charged: number;
};
type History = { items: Summary[] | null; enabled: boolean };
type ThreadPage = { items: Result[] | null; before: string };
const active = (state?: Summary["state"]) => state === "queued" || state === "running";
const failureText = (failure: unknown) =>
  failure instanceof Error ? failure.message : "购买建议暂不可用";

type PreviewProps = { rows?: readonly Row[]; countryNames: Record<string, string> };
const introduction = "想练哪国、哪个军种？告诉我你的开线目标和预算，我可以帮你对比载具。";

export function BuyingRecommendations(props: PreviewProps) {
  useLocale();
  return hasRecommendationPreview() ? <PreviewConversation {...props} /> : <AccountConversation />;
}

function AccountConversation() {
  const { user, initializing, login, refreshSession, identityVersion } = useWorkbenchAccount();
  const workspace = useAccountWorkspace();
  if (initializing) return <output>{t("正在读取登录状态…")}</output>;
  if (!user)
    return (
      <section className="wt-buying-chat" aria-label={t("智能推荐")}>
        <div className="wt-buying-chat-log">
          <ChatBubble>
            <p>{introduction}</p>
          </ChatBubble>
        </div>
        <div className="wt-buying-composer">
          <textarea
            aria-label={t("登录后可输入购买问题")}
            rows={2}
            disabled
            placeholder={t("登录后可输入你的购买问题")}
          />
          <button type="button" onClick={() => void login()}>
            {t("登录后提问")}
          </button>
        </div>
      </section>
    );
  return (
    <RecommendationForm
      key={`${identityVersion}:${user.id}:${workspace?.binding?.uid ?? ""}:${workspace?.binding?.linkedAt ?? ""}`}
      owner={`user:${user.id}`}
      bound={!!workspace?.binding && workspace.consented}
      openBinding={workspace?.open}
      refreshBalance={refreshSession}
    />
  );
}

function RecommendationForm({
  owner,
  bound,
  openBinding,
  refreshBalance,
}: {
  owner: string;
  bound: boolean;
  openBinding?: () => void;
  refreshBalance: () => Promise<unknown>;
}) {
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<History>();
  const [thread, setThread] = useState<Pick<Summary, "id" | "resumable">>();
  const [before, setBefore] = useState("");
  const [turns, setTurns] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [pollError, setPollError] = useState("");
  const [revision, reload] = useState(0);
  const [pollRevision, restartPoll] = useState(0);
  const action = useRef<AbortController>(null);
  const retry = useRef<{ question: string; parent?: string; key: string }>(null);
  const log = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const prepend = useRef<{ height: number; top: number }>(null);
  const current = turns.at(-1);
  const currentId = current?.id;
  const waiting = active(current?.state);
  const trackedElsewhere = !!history?.items?.some(
    (item) => item.id !== thread?.id && active(item.state),
  );
  const canSubmit =
    !!history?.enabled &&
    bound &&
    thread?.resumable !== false &&
    !busy &&
    !waiting &&
    !trackedElsewhere &&
    validQuestion(question);
  const facts = useVehicleCatalog(
    turns.flatMap((turn) => turn.vehicles?.map((card) => card.country) ?? []),
  );

  useEffect(() => () => action.current?.abort(), []);
  useLayoutEffect(() => {
    const view = log.current;
    if (!view) return;
    if (prepend.current) {
      view.scrollTop = prepend.current.top + view.scrollHeight - prepend.current.height;
      prepend.current = null;
    } else if (followLatest.current) {
      view.scrollTop = view.scrollHeight;
    }
  }, [turns]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const data = await statsRequest<History>(`${route}/threads`, undefined, controller.signal);
        if (controller.signal.aborted) return;
        setHistory(data);
        setHistoryError("");
        if (data.items?.some((item) => active(item.state))) timer = setTimeout(read, 6000);
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (failure instanceof StatsError && failure.code === "NOT_FOUND") {
          setHistory({ items: [], enabled: false });
        } else {
          setHistoryError(failureText(failure));
        }
      }
    }
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [revision]);

  useEffect(() => {
    if (!currentId || !waiting) return;
    const id = currentId;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    async function read() {
      try {
        const row = await statsRequest<Result>(
          `${route}/${encodeURIComponent(id)}`,
          undefined,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        failures = 0;
        setTurns((previous) => previous.map((turn) => (turn.id === row.id ? row : turn)));
        if (active(row.state)) timer = setTimeout(read, 1200);
        else {
          reload((value) => value + 1);
          void refreshBalance().catch(() => {});
        }
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (++failures < 3) timer = setTimeout(read, 2600);
        else setPollError(failureText(failure));
      }
    }
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [currentId, waiting, pollRevision, refreshBalance]);

  async function run(work: (signal: AbortSignal) => Promise<void>, report = setError) {
    if (action.current) return;
    const controller = new AbortController();
    action.current = controller;
    report("");
    setBusy(true);
    try {
      await work(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) report(failureText(failure));
    } finally {
      action.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function open(item: Pick<Summary, "id" | "resumable">, cursor = "") {
    void run(
      async (signal) => {
        const itemPath = `${route}/threads/${encodeURIComponent(item.id)}`;
        const page = await statsRequest<ThreadPage>(
          cursor ? `${itemPath}?before=${encodeURIComponent(cursor)}` : itemPath,
          undefined,
          signal,
        );
        if (signal.aborted) return;
        setBefore(page.before);
        const rows = page.items ?? [];
        if (cursor) {
          if (rows.length) {
            const view = log.current;
            if (view) prepend.current = { top: view.scrollTop, height: view.scrollHeight };
            setTurns((previous) => [...rows, ...previous]);
          }
        } else {
          followLatest.current = true;
          setPollError("");
          setError("");
          setThread(item);
          setTurns(rows);
          setQuestion("");
          retry.current = null;
          restartPoll((value) => value + 1);
        }
      },
      cursor ? setError : setHistoryError,
    );
  }

  function start() {
    if (action.current) return;
    retry.current = null;
    followLatest.current = true;
    setThread(undefined);
    setBefore("");
    setTurns([]);
    setQuestion("");
    setError("");
    setPollError("");
  }

  function submit() {
    if (!canSubmit || action.current) return;
    const text = question.trim();
    const parent = current?.id;
    if (retry.current?.question !== text || retry.current.parent !== parent) {
      retry.current = { question: text, parent, key: conversationId() };
    }
    const key = retry.current.key;
    void run(async (signal) => {
      try {
        const row = await statsRequest<Result>(
          route,
          {
            ownerKey: owner,
            question: text,
            requestKey: key,
            ...(parent ? { parentId: parent } : {}),
          },
          signal,
        );
        if (signal.aborted) return;
        followLatest.current = true;
        retry.current = null;
        setQuestion((value) => (value.trim() === text ? "" : value));
        setTurns((previous) => mergeTurn(previous, row));
        setThread({ id: row.thread_id ?? row.id, resumable: true });
        reload((value) => value + 1);
        if (!active(row.state) && row.charged) void refreshBalance().catch(() => {});
      } catch (failure) {
        if (signal.aborted) return;
        if (failure instanceof StatsError && failure.code === "RECOMMENDATION_INPUT_REJECTED") {
          retry.current = null;
          setQuestion((value) => (value.trim() === text ? "" : value));
          void refreshBalance().catch(() => {});
        } else if (failure instanceof StatsError && failure.code === "QUOTA_EXCEEDED") {
          throw new Error("红票余额不足，请先获取更多红票。");
        } else if (failure instanceof StatsError && failure.code === "RECOMMENDATION_INFLIGHT") {
          reload((value) => value + 1);
        }
        throw failure;
      }
    });
  }

  function remove(item: Summary) {
    if (action.current || active(item.state) || !window.confirm("确定删除整段对话？")) return;
    void run(async (signal) => {
      await statsRequest(
        `${route}/threads/${encodeURIComponent(item.id)}/delete`,
        { ownerKey: owner },
        signal,
      );
      if (signal.aborted) return;
      if (thread?.id === item.id) {
        retry.current = null;
        setThread(undefined);
        setTurns([]);
        setBefore("");
        setQuestion("");
        setPollError("");
        setError("");
      }
      reload((value) => value + 1);
    }, setHistoryError);
  }

  return (
    <section className="wt-buying-chat-layout" aria-label={t("智能推荐")}>
      <div className="wt-buying-chat">
        <div
          className="wt-buying-chat-log"
          role="log"
          aria-label={t("推荐对话")}
          aria-live="off"
          ref={log}
          onScroll={(event) => {
            followLatest.current = nearBottom(event.currentTarget);
          }}
        >
          {!turns.length && (
            <ChatBubble>
              <p>{introduction}</p>
            </ChatBubble>
          )}
          {before && thread && (
            <button
              type="button"
              className="wt-buying-older"
              disabled={busy}
              onClick={() => open(thread, before)}
            >
              {t("加载较早消息")}
            </button>
          )}
          {turns.map((item) => (
            <div className="wt-buying-chat-turn" key={item.id}>
              <ChatBubble user>
                <p>{displayQuestion(item.question)}</p>
              </ChatBubble>
              <ChatBubble>
                <p className="wt-buying-chat-status">
                  {states[item.state]}
                  {item.charged > 0 ? (
                    <>
                      {" "}
                      {t("· 已扣")}
                      <RedTicketAmount value={item.charged} />
                    </>
                  ) : !active(item.state) ? (
                    t(" · 未扣红票")
                  ) : (
                    ""
                  )}
                </p>
                <RecommendationCopy text={item.markdown ?? item.draft} />
                <RecommendationCards cards={item.vehicles} facts={facts} />
              </ChatBubble>
            </div>
          ))}
        </div>
        <form
          className="wt-buying-composer"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <QuestionInput
            value={question}
            onChange={setQuestion}
            disabled={!history?.enabled || !bound || thread?.resumable === false}
          />
          <button type="submit" disabled={!canSubmit}>
            {busy ? t("处理中…") : t("发送")}
          </button>
          <div className="wt-buying-composer-status">
            {history?.enabled && (
              <span>
                {t("正常回答或补充提问扣")}
                <RedTicketAmount value={5} />
              </span>
            )}
            {!history && !historyError && <output>{t("正在读取服务状态…")}</output>}
            {history?.enabled === false && <span>{t("网页版暂未开放智能推荐。")}</span>}
            {history?.enabled &&
              !bound &&
              (openBinding ? (
                <button type="button" onClick={openBinding}>
                  {t("关联游戏账号")}
                </button>
              ) : (
                <span>{t("请先关联游戏账号")}</span>
              ))}
            {thread?.resumable === false && (
              <span>{t("游戏账号绑定已变更，此对话仅可查看。")}</span>
            )}
            {(waiting || trackedElsewhere) && <output>{t("已有推荐正在处理")}</output>}
            <button type="button" disabled={busy || (!thread && !question)} onClick={start}>
              {t("新对话")}
            </button>
            {error && <p role="alert">{error}</p>}
            {pollError && (
              <p role="alert">
                {pollError}{" "}
                <button
                  type="button"
                  onClick={() => {
                    setPollError("");
                    restartPoll((value) => value + 1);
                  }}
                >
                  {t("重新读取回答")}
                </button>
              </p>
            )}
          </div>
        </form>
      </div>
      {(!!history?.items?.length || historyError) && (
        <HistoryPanel
          items={history?.items ?? []}
          selected={thread?.id}
          disabled={busy}
          onOpen={open}
          onRemove={remove}
          feedback={
            historyError ? (
              <p role="alert">
                {historyError}{" "}
                <button type="button" onClick={() => reload((value) => value + 1)}>
                  {t("刷新")}
                </button>
              </p>
            ) : undefined
          }
        />
      )}
    </section>
  );
}

type PreviewTurn = {
  id: string;
  question: string;
  text?: string;
  cards?: Card[] | null;
  status?: string;
};
type PreviewThread = { id: string; updated: string; turns: PreviewTurn[] };
const previewThreads = new Map<string, PreviewThread>();
const conversationId = () => crypto.randomUUID().replaceAll("-", "");
const validQuestion = (value: string) => {
  const length = [...value.trim()].length;
  return length >= 2 && length <= 240;
};
const nearBottom = (view: HTMLDivElement) =>
  view.scrollHeight - view.scrollTop - view.clientHeight < 72;
const displayQuestion = (value: string) => value.replace(/https?:\/\/\S+/giu, "");

function PreviewConversation({ rows = [], countryNames }: PreviewProps) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<PreviewTurn[]>([]);
  const [thread, setThread] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController>(null);
  const log = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const facts = useVehicleCatalog(
    turns.flatMap((turn) => turn.cards?.map((card) => card.country) ?? []),
  );
  const canSubmit = !busy && validQuestion(question);
  const history: Summary[] = [...previewThreads.values()].reverse().map((item) => ({
    id: item.id,
    question: item.turns[0].question,
    requested_at: item.updated,
    state: "done",
  }));
  useEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => {
    if (followLatest.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns]);

  function open(id = "") {
    if (request.current) return;
    followLatest.current = true;
    setThread(id);
    setTurns(previewThreads.get(id)?.turns ?? []);
    setQuestion("");
    setError("");
  }

  async function submit() {
    if (!canSubmit || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const text = question.trim();
    const threadId = thread || conversationId();
    const id = conversationId();
    const previous = previewThreads.get(threadId)?.turns ?? [];
    const update = (patch: Partial<PreviewTurn>) => {
      setTurns((items) => items.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)));
    };
    followLatest.current = true;
    setBusy(true);
    setError("");
    try {
      await requestRecommendationPreview<Card>(
        text,
        rows,
        countryNames,
        controller.signal,
        threadId,
        previous.at(-1)?.question,
        (event) => {
          if (controller.signal.aborted) return;
          if (event.type === "accepted") {
            setThread(threadId);
            setQuestion((value) => (value.trim() === text ? "" : value));
            setTurns((items) => [...items, { id, question: text, status: "分析中" }]);
          } else if (event.type === "tool") {
            update({ status: "载具资料已核对" });
          } else if (event.type === "draft") {
            update({ status: "生成中", text: event.markdown });
          } else if (event.type === "done") {
            const answer = { id, question: text, text: event.markdown, cards: event.vehicles };
            previewThreads.delete(threadId);
            previewThreads.set(threadId, {
              id: threadId,
              updated: new Date().toISOString(),
              turns: [...previous, answer],
            });
            if (previewThreads.size > 30) {
              const oldest = previewThreads.keys().next().value;
              if (oldest) previewThreads.delete(oldest);
            }
            update({ ...answer, status: undefined });
          }
        },
      );
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof RecommendationInputError) {
          setQuestion((value) => (value.trim() === text ? "" : value));
        }
        update({ status: "分析失败", text: undefined });
        setError(failureText(failure));
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section className="wt-buying-chat-layout" aria-label={t("智能推荐预览")}>
      <div className="wt-buying-chat">
        <div
          className="wt-buying-chat-log"
          role="log"
          aria-label={t("推荐对话")}
          aria-live="off"
          ref={log}
          onScroll={(event) => {
            followLatest.current = nearBottom(event.currentTarget);
          }}
        >
          {!turns.length && (
            <ChatBubble>
              <p>{introduction}</p>
            </ChatBubble>
          )}
          {turns.map((turn) => (
            <div className="wt-buying-chat-turn" key={turn.id}>
              <ChatBubble user>
                <p>{displayQuestion(turn.question)}</p>
              </ChatBubble>
              <ChatBubble>
                {turn.status && <p className="wt-buying-chat-status">{turn.status}</p>}
                <RecommendationCopy text={turn.text} />
                <RecommendationCards cards={turn.cards} facts={facts} />
              </ChatBubble>
            </div>
          ))}
        </div>
        <form
          className="wt-buying-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <QuestionInput value={question} onChange={setQuestion} />
          <button type="submit" disabled={!canSubmit}>
            {busy ? t("分析中…") : t("发送")}
          </button>
          <div className="wt-buying-composer-status">
            <span>{t("独立预览 · 不扣红票，不读取账号资料")}</span>
            <button type="button" disabled={busy || (!thread && !question)} onClick={() => open()}>
              {t("新对话")}
            </button>
            {error && <p role="alert">{error}</p>}
          </div>
        </form>
      </div>
      {!!history.length && (
        <HistoryPanel
          items={history}
          selected={thread}
          disabled={busy}
          onOpen={(item) => open(item.id)}
        />
      )}
    </section>
  );
}

function QuestionInput({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <textarea
      aria-label={t("输入你的购买问题")}
      rows={2}
      maxLength={240}
      enterKeyHint="send"
      value={value}
      disabled={disabled}
      placeholder={t("输入国家、想练的科技线或正在考虑的载具")}
      onChange={(event) => onChange(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (
          event.key !== "Enter" ||
          event.shiftKey ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229
        )
          return;
        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
      }}
    />
  );
}

function HistoryPanel({
  items,
  selected,
  disabled,
  onOpen,
  onRemove,
  feedback,
}: {
  items: Summary[];
  selected?: string;
  disabled: boolean;
  onOpen: (item: Summary) => void;
  onRemove?: (item: Summary) => void;
  feedback?: ReactNode;
}) {
  return (
    <aside className="wt-buying-records" aria-label={t("历史对话")}>
      <h3>{t("历史对话")}</h3>
      {feedback}
      <ol>
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              aria-pressed={selected === item.id}
              disabled={disabled}
              onClick={() => onOpen(item)}
            >
              {displayQuestion(item.question)}
              <small>
                {states[item.state]} · {displayDate(item.requested_at)}
              </small>
            </button>
            {onRemove && !active(item.state) && (
              <button type="button" disabled={disabled} onClick={() => onRemove(item)}>
                {t("删除")}
              </button>
            )}
          </li>
        ))}
      </ol>
    </aside>
  );
}

function RecommendationCopy({ text }: { text?: string | null }) {
  return text ? (
    <div className="wt-buying-recommendation-copy">
      <Markdown
        skipHtml
        components={{ a: ({ children }) => <span>{children}</span>, img: () => null }}
      >
        {text}
      </Markdown>
    </div>
  ) : null;
}

function RecommendationCards({
  cards,
  facts,
}: {
  cards?: Card[] | null;
  facts: ReturnType<typeof useVehicleCatalog>;
}) {
  if (!cards?.length) return null;
  return (
    <div className="wt-buying-cards">
      {cards.map((card) => (
        <VehicleTile
          key={card.id}
          unit={{ ...card, ...facts.get(card.id) }}
          country={card.country}
          href={buyingTreeLink(card)}
          showRank
        />
      ))}
    </div>
  );
}

function mergeTurn(turns: Result[], result: Result) {
  return turns.some((item) => item.id === result.id)
    ? turns.map((item) => (item.id === result.id ? result : item))
    : [...turns, result];
}

function ChatBubble({ user = false, children }: { user?: boolean; children: React.ReactNode }) {
  return (
    <article className={`wt-buying-chat-bubble${user ? " is-user" : ""}`}>
      <strong>{user ? t("你") : t("智能推荐")}</strong>
      {children}
    </article>
  );
}
