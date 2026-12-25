/** Run tasks with limited concurrency, starting nothing new after the deadline. Returns how many were not started. */
export async function runPool<T>(items: T[], concurrency: number, deadline: number, task: (item: T) => Promise<void>): Promise<number> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length && Date.now() < deadline) await task(items[next++]);
  }));
  return items.length - next;
}
