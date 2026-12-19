/**
 * Returns a function that runs async tasks one at a time, in call order.
 * Used to keep read-modify-write sections of a storage key from interleaving.
 * Do not hold it across network calls.
 */
export function createSerialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function run<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task, task);
    tail = result.catch(() => {});
    return result;
  };
}
