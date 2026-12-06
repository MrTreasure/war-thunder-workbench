import { t } from "./i18n/core";
const phrases: Record<string, readonly [string, string, string]> = {
  "地图回放": ["Map replay", "Повтор на карте", "マップリプレイ"],
  "‹ 返回战绩": ["‹ Back to stats", "‹ К статистике", "‹ 戦績に戻る"],
  "‹ 最近对局": ["‹ Recent battles", "‹ Недавние бои", "‹ 最近の戦闘"],
  "最近对局": ["Recent battles", "Недавние бои", "最近の戦闘"],
  "官方录像": ["Official replay", "Официальный повтор", "公式リプレイ"],
  "打开战雷官方录像": ["Open official War Thunder replay", "Открыть официальный повтор War Thunder", "War Thunder の公式リプレイを開く"],
  "正在检查登录状态…": ["Checking sign-in…", "Проверка входа…", "ログイン状態を確認中…"],
  "正在确认地图回放…": ["Confirming map replay…", "Подтверждение повтора…", "マップリプレイを確認中…"],
  "登录账号后查看有权限的对局。": ["Sign in to view eligible battles.", "Войдите, чтобы просмотреть доступные бои.", "ログインして閲覧可能な戦闘を確認してください。"],
  "登录账号": ["Sign in", "Войти", "ログイン"],
  "重试": ["Try again", "Повторить", "再試行"],
  "官方录像 ID 无效。": ["Invalid official replay ID.", "Некорректный ID официального повтора.", "公式リプレイ ID が無効です。"],
  "正在下载官方录像 {0}/{1}…": ["Downloading official replay {0}/{1}…", "Загрузка официального повтора {0}/{1}…", "公式リプレイをダウンロード中 {0}/{1}…"],
  "正在浏览器内解析录像…": ["Decoding replay in this browser…", "Разбор повтора в браузере…", "ブラウザーでリプレイを解析中…"],
  "正在审核本局昵称…": ["Checking player names…", "Проверка имён игроков…", "プレイヤー名を確認中…"],
  "正在获取官方录像…": ["Fetching official replay…", "Получение официального повтора…", "公式リプレイを取得中…"],
  "正在打开录像…": ["Opening replay…", "Открытие повтора…", "リプレイを開いています…"],
  "这场对局还没有可用的地图回放，可先查看官方录像。": ["Map replay is not available for this battle. You can still open the official replay.", "Повтор на карте недоступен. Можно открыть официальный повтор.", "この戦闘のマップリプレイはまだありません。公式リプレイは表示できます。"],
  "地图回放暂不可用，可先查看官方录像。": ["Map replay is unavailable. You can still open the official replay.", "Повтор на карте недоступен. Можно открыть официальный повтор.", "マップリプレイは現在利用できません。公式リプレイは表示できます。"],
  "无法连接地图回放服务，可先查看官方录像。": ["Cannot connect to the replay service. You can still open the official replay.", "Не удалось связаться со службой повторов. Можно открыть официальный повтор.", "リプレイサービスに接続できません。公式リプレイは表示できます。"],
  "地图回放暂时无法打开。": ["Cannot open this map replay right now.", "Не удаётся открыть повтор на карте.", "現在このマップリプレイを開けません。"],
  "浏览器无法初始化回放地图。": ["This browser could not initialize the replay map.", "Браузеру не удалось открыть карту повтора.", "このブラウザーではリプレイマップを初期化できません。"],
  "红票不足，首次打开本场地图回放需要 2 张红票": ["Not enough Red Tickets. Opening this replay for the first time costs 2 Red Tickets.", "Недостаточно красных билетов. Первый просмотр повтора стоит 2 билета.", "赤チケットが不足しています。このリプレイの初回再生には赤チケットが2枚必要です。"],
  "对局回放": ["Battle replay", "Повтор боя", "戦闘リプレイ"],
  "对局地图": ["Battle map", "Карта боя", "戦闘マップ"],
  "解码器源码": ["Decoder source code", "Исходный код декодера", "デコーダーのソースコード"],
  "图标": ["Icons", "Значки", "アイコン"],
  "名称": ["Names", "Названия", "名称"],
  "地图载具显示": ["Map unit display", "Отображение техники", "車両の表示"],
  "战场态势": ["Battlefield overview", "Обстановка на поле боя", "戦況"],
  "全图": ["Full map", "Вся карта", "マップ全体"],
  "战绩表": ["Scoreboard", "Таблица результатов", "スコアボード"],
  "地图缩放": ["Map zoom", "Масштаб карты", "マップの拡大縮小"],
  "缩小地图": ["Zoom out", "Уменьшить", "縮小"],
  "放大地图": ["Zoom in", "Увеличить", "拡大"],
  "重置地图缩放": ["Reset zoom", "Сбросить масштаб", "倍率をリセット"],
  "在地图上滚轮或双指捏合缩放；点击重置": ["Scroll or pinch to zoom; click to reset", "Колесо или жест для масштабирования; нажмите для сброса", "スクロールまたはピンチで拡大縮小。クリックでリセット"],
  "播放": ["Play", "Воспроизвести", "再生"],
  "暂停": ["Pause", "Пауза", "一時停止"],
  "回到首车进场": ["Return to first spawn", "К первому появлению техники", "最初の出撃に戻る"],
  "播放倍速": ["Playback speed", "Скорость воспроизведения", "再生速度"],
  "倍速": ["Speed", "Скорость", "速度"],
  "降低播放倍速": ["Slow down playback", "Замедлить воспроизведение", "再生速度を下げる"],
  "提高播放倍速": ["Speed up playback", "Ускорить воспроизведение", "再生速度を上げる"],
  "图层": ["Layers", "Слои", "レイヤー"],
  "地图图层": ["Map layers", "Слои карты", "マップレイヤー"],
  "录像进度": ["Replay timeline", "Шкала повтора", "リプレイの進行状況"],
  "载具轨迹": ["Vehicle trails", "Маршруты техники", "車両の軌跡"],
  "完整轨迹": ["Full trails", "Полные маршруты", "全軌跡"],
  "击毁标记": ["Destruction markers", "Метки уничтожения", "撃破マーカー"],
  "侦测标记": ["Spotting markers", "Метки обнаружения", "索敵マーカー"],
  "开火位置": ["Firing positions", "Позиции выстрелов", "発射位置"],
  "受击位置": ["Impact positions", "Позиции попаданий", "着弾位置"],
  "弹道": ["Projectiles", "Траектории снарядов", "弾道"],
  "击伤连线": ["Damage links", "Линии попаданий", "ダメージの接続線"],
  "跟踪玩家": ["Tracked player", "Отслеживаемый игрок", "追跡中のプレイヤー"],
  "侦测事件": ["Spotting event", "Обнаружение", "索敵イベント"],
  "其他弹道": ["Other projectiles", "Прочие снаряды", "その他の弾道"],
  "射出弹道": ["Outgoing projectiles", "Исходящие снаряды", "発射弾道"],
  "命中本车": ["Hits on this vehicle", "Попадания по этой машине", "この車両への命中"],
  "来弹近掠": ["Near misses", "Близкие пролёты", "至近を通過した弾"],
  "导弹／火箭": ["Missiles / rockets", "Управляемые и неуправляемые ракеты", "ミサイル／ロケット"],
  "任务完成": ["Mission complete", "Задание завершено", "ミッション完了"],
  "这局的最终战绩未能核验，仅展示玩家与出击载具，不显示排名或分数。": ["Final results could not be verified. Players and vehicles are shown without scores or rankings.", "Итоговые результаты не подтверждены. Показаны только игроки и техника, без очков и рейтинга.", "最終結果を確認できませんでした。順位と得点を除き、プレイヤーと使用車両を表示します。"],
  "关闭战绩表": ["Close scoreboard", "Закрыть результаты", "スコアボードを閉じる"],
  "返回全场": ["Stop following", "Прекратить слежение", "追跡を解除"],
  "本局出击载具": ["Vehicles used", "Использованная техника", "使用車両"],
  "当前时间暂无对战记录": ["No battle events at this time", "В этот момент нет событий", "この時点に戦闘イベントはありません"],
  "时长": ["Duration", "Длительность", "所要時間"],
  "查询已绑定游戏账号的最近对局。已结束的对局可打开地图回放。": ["Find recent battles for your linked game account. Map replay is available for completed battles.", "Найдите недавние бои привязанного аккаунта. Повторы на карте доступны для завершённых боёв.", "連携したゲームアカウントの最近の戦闘を検索できます。終了した戦闘はマップで再生できます。"],
  "正在读取登录状态…": ["Checking sign-in…", "Проверка входа…", "ログイン状態を確認中…"],
  "登录后查询": ["Sign in to search", "Войти для поиска", "ログインして検索"],
  "请先登录工作台，再查询已绑定账号的对局。": ["Sign in to find your linked account’s battles.", "Войдите, чтобы найти бои привязанного аккаунта.", "ログインすると、連携したアカウントの戦闘を検索できます。"],
  "登录工作台": ["Sign in to Workbench", "Войти в Workbench", "Workbench にログイン"],
  "重新登录": ["Sign in again", "Войти снова", "再ログイン"],
  "刷新列表": ["Refresh list", "Обновить список", "一覧を更新"],
  "查询最近对局": ["Find recent battles", "Найти недавние бои", "最近の戦闘を検索"],
  "正在读取第 {0} 页…": ["Loading page {0}…", "Загрузка страницы {0}…", "{0} ページ目を読み込み中…"],
  "前往战绩查询绑定游戏账号": ["Link your game account in Player stats", "Привязать игровой аккаунт в разделе статистики", "戦績検索でゲームアカウントを連携"],
  "查询全部模式的最近对局。": ["Search recent battles across all modes.", "Поиск недавних боёв во всех режимах.", "すべてのモードで最近の戦闘を検索します。"],
  "暂时显示上次查询的对局。": ["Showing the previous results for now.", "Пока показаны предыдущие результаты.", "現在、前回の検索結果を表示しています。"],
  "地图名称待核验": ["Unknown map", "Неизвестная карта", "マップ名不明"],
  "模式待核验": ["Unknown mode", "Неизвестный режим", "モード不明"],
  "时间未知": ["Unknown time", "Время неизвестно", "時刻不明"],
  "北京时间": ["Beijing time", "Пекинское время", "北京時間"],
  "已结束": ["Completed", "Завершён", "終了"],
  "尚未结束": ["In progress", "Ещё идёт", "進行中"],
  "暂无最近对局。": ["No recent battles found.", "Недавние бои не найдены.", "最近の戦闘はありません。"],
  "本页暂无对局。": ["No battles on this page.", "На этой странице нет боёв.", "このページに戦闘はありません。"],
  "地图回放对局分页": ["Replay pages", "Страницы повторов", "リプレイ一覧のページ"],
  "上一页": ["Previous", "Назад", "前へ"],
  "下一页": ["Next", "Далее", "次へ"],
  "第 {0} 页": ["Page {0}", "Страница {0}", "{0} ページ"],
  "请重新登录后查询最近对局。": ["Sign in again to search recent battles.", "Войдите снова, чтобы найти недавние бои.", "最近の戦闘を検索するには再ログインしてください。"],
  "当前尚未绑定游戏账号。": ["No game account is linked.", "Игровой аккаунт не привязан.", "ゲームアカウントが連携されていません。"],
  "官方录像暂不可用，请稍后重试。": ["Official replays are unavailable. Try again later.", "Официальные повторы недоступны. Повторите попытку позже.", "公式リプレイは現在利用できません。しばらくしてから再試行してください。"],
  "无法连接对局服务，请稍后重试。": ["Could not connect to the battle service. Try again later.", "Не удалось подключиться к службе боёв. Повторите попытку позже.", "戦闘サービスに接続できません。しばらくしてから再試行してください。"],
  "读取对局超时，请重试。": ["The battle request timed out. Try again.", "Время ожидания запроса истекло. Повторите попытку.", "戦闘データの取得がタイムアウトしました。再試行してください。"],
  "最近对局读取失败，请重试。": ["Could not load recent battles. Try again.", "Не удалось загрузить недавние бои. Повторите попытку.", "最近の戦闘を読み込めませんでした。再試行してください。"],
  "对局列表数据不完整，请重试。": ["The battle list is incomplete. Try again.", "Список боёв неполный. Повторите попытку.", "戦闘一覧のデータが不完全です。再試行してください。"],
};

export function replayLocale() {
  const lang = typeof document === "undefined" ? "" : document.documentElement.lang.toLowerCase();
  return lang === "en" || lang === "ru" || lang === "ja" ? lang : "zh";
}

export function replayText(source: string, ...values: (number | string)[]) {
  const locale = replayLocale();
  const entry = Object.hasOwn(phrases, source) ? phrases[source] : undefined;
  const message = (locale === "zh" ? source : entry?.[["en", "ru", "ja"].indexOf(locale)]) ?? t(source);
  return message.replace(/\{(\d+)\}/gu, (token, index: string) => String(values[Number(index)] ?? token));
}

export function translateReplaySurface(surface: HTMLElement) {
  if (replayLocale() === "zh") return;
  const tree = surface.ownerDocument.createTreeWalker(surface, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = tree.nextNode(); node; node = tree.nextNode()) {
    if (node instanceof Text) {
      const source = node.data.trim();
      if (source) node.data = node.data.replace(source, () => replayText(source));
    } else if (node instanceof Element) {
      for (const attribute of ["title", "aria-label"]) {
        const source = node.getAttribute(attribute);
        if (source) node.setAttribute(attribute, replayText(source));
      }
    }
  }
}
