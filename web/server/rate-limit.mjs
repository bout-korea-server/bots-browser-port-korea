import { isLoopbackAddress } from './origin-policy.mjs';

function lastForwardedValue(headerValue) {
  if (headerValue === undefined || headerValue === null) return '';
  const raw = Array.isArray(headerValue) ? headerValue.join(',') : String(headerValue);
  const values = raw.split(',').map(s => s.trim()).filter(Boolean);
  return values.length ? values[values.length - 1] : '';
}

export function resolveClientIp(req, originPolicy = null) {
  const direct = String(req?.socket?.remoteAddress ?? req?.connection?.remoteAddress ?? '').trim() || 'unknown';
  if (originPolicy?.trustProxy && isLoopbackAddress(direct)) {
    for (const headerName of ['cf-connecting-ip', 'x-real-ip', 'x-forwarded-for']) {
      const value = lastForwardedValue(req?.headers?.[headerName]);
      if (value) return value;
    }
  }
  return direct;
}

export function createRateLimiter({
  windowMs = 60_000,
  max = 30,
  maxBuckets = 4096,
  now = () => Date.now(),
} = {}) {
  const buckets = new Map();
  const limit = Number(max);
  const windowDuration = Math.max(1, Number(windowMs) || 60_000);
  const cap = Math.max(1, Number(maxBuckets) || 4096);

  function pruneExpired(cutoff) {
    for (const [key, timestamps] of buckets) {
      while (timestamps.length && timestamps[0] <= cutoff) timestamps.shift();
      if (!timestamps.length) buckets.delete(key);
    }
  }

  function consume(rawKey) {
    if (!Number.isFinite(limit) || limit <= 0) {
      return { allowed: true, remaining: Infinity, retryAfterSec: 0 };
    }
    const key = String(rawKey ?? 'unknown');
    const t = now();
    const cutoff = t - windowDuration;

    let timestamps = buckets.get(key);
    if (timestamps) {
      while (timestamps.length && timestamps[0] <= cutoff) timestamps.shift();
      buckets.delete(key);
    } else {
      timestamps = [];
      if (buckets.size >= cap) {
        pruneExpired(cutoff);
        while (buckets.size >= cap) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey === undefined) break;
          buckets.delete(oldestKey);
        }
      }
    }

    if (timestamps.length >= limit) {
      buckets.set(key, timestamps);
      const retryAfterMs = Math.max(1, timestamps[0] + windowDuration - t);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
      };
    }

    timestamps.push(t);
    buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, limit - timestamps.length),
      retryAfterSec: 0,
    };
  }

  return {
    consume,
    size: () => buckets.size,
    clear: () => buckets.clear(),
  };
}
