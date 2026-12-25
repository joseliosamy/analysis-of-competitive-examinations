export function isPerfDebugEnabled(): boolean {
  return process.env.PERF_DEBUG === '1' || process.env.NODE_ENV === 'development';
}

export async function measureServerOp<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (!isPerfDebugEnabled()) {
    return fn();
  }

  const startedAt = performance.now();
  try {
    return await fn();
  } finally {
    const durationMs = performance.now() - startedAt;
    console.warn(`[perf] ${name} ${durationMs.toFixed(1)}ms`);
  }
}
