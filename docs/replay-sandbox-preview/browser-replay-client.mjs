export function openBrowserReplay(config, { reviewNicknames, onProgress = () => {}, signal, createWorker }) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = createWorker ? createWorker() : new Worker(new URL('./browser-replay.worker.mjs', import.meta.url), { type: 'module' });
    const reviewController = new AbortController();
    let settled = false, askedForReview = false;
    const timer = setTimeout(() => finish(Error('本机复盘处理超时。')), 130000);
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reviewController.abort();
      worker.terminate();
      if (error) reject(error);
      else resolve(result);
    };
    const abort = () => finish(signal.reason || new DOMException('Aborted', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    worker.addEventListener('error', () => finish(Error('无法启动本机复盘解析。')));
    worker.addEventListener('messageerror', () => finish(Error('无法读取本机复盘数据。')));
    worker.addEventListener('message', async ({ data }) => {
      if (settled) return;
      switch (data?.type) {
        case 'progress':
          try {
            onProgress(data.progress);
          } catch (error) {
            finish(error);
          }
          break;
        case 'review': {
          if (askedForReview) {
            finish(Error('收到重复的昵称审核请求。'));
            break;
          }
          askedForReview = true;
          try {
            onProgress({ phase: 'reviewing' });
            const approvedSlots = await reviewNicknames(data.roster, reviewController.signal);
            if (!reviewController.signal.aborted) worker.postMessage({
              type: 'review-result', requestId: data.requestId, ok: true, approvedSlots,
            });
          } catch {
            if (!reviewController.signal.aborted) worker.postMessage({ type: 'review-result', requestId: data.requestId, ok: false });
          }
          break;
        }
        case 'ready': finish(null, { replay: data.replay, bytes: data.bytes, fromCache: data.fromCache }); break;
        case 'error': finish(Error(data.message)); break;
      }
    });
    try {
      worker.postMessage(config);
    } catch (error) {
      finish(error);
    }
  });
}
