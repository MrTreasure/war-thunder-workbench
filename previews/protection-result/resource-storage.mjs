// Shared by both vehicle and garage loaders. Cleanup never visits other OPFS directories.
let revision = 0, queue = Promise.resolve();
export const cacheRevision = () => revision;
export const invalidateCacheWrites = () => { revision++; };
export function withResourceLock(operation) {
  const execute = () => globalThis.navigator?.locks?.request
    ? navigator.locks.request("wt-protection-resource-cache", operation) : operation();
  const result = queue.then(execute, execute);
  queue = result.catch(() => {});
  return result;
}
