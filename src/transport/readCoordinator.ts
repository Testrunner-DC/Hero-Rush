const inFlight = new Map<string, Promise<unknown>>();

export interface ReadPolicyV1 {
  timeoutMs?: number;
  retries?: number;
}

export function coordinateReadV1<T>(
  key: string,
  operation: () => Promise<T>,
  policy: ReadPolicyV1 = {},
): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const timeoutMs = policy.timeoutMs ?? 8_000;
  const retries = Math.max(0, Math.min(policy.retries ?? 1, 2));
  const run = async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await withTimeout(operation(), timeoutMs);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  };
  const promise = run().finally(() => { if (inFlight.get(key) === promise) inFlight.delete(key); });
  inFlight.set(key, promise);
  return promise;
}

function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`READ_TIMEOUT:${timeoutMs}`)), timeoutMs);
    operation.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

export function resetReadCoordinatorForTests(): void {
  inFlight.clear();
}
