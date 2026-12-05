/**
 * In-process rate limiter for sensitive server actions: sign-in,
 * password reset, invitation redemption, public enquiry submission.
 *
 * Scope and honesty about it: this counter lives in one server
 * instance's memory. On Vercel, where several serverless instances may
 * serve requests concurrently, the effective limit is per instance, and
 * it resets on cold start. That makes it a real brake on casual abuse
 * from one address, not a guarantee against a distributed attack.
 *
 * It is used because the budget rules out a paid edge store, and it is
 * layered on top of protections that do not depend on it: Supabase Auth
 * applies its own sign-in throttling, invitation tokens are single-use
 * and expiring, and every data path is gated by RLS. When the platform
 * can afford it, swap this module for a shared store (Vercel KV, Upstash
 * or a Postgres counter table) — the call sites do not change.
 *
 * See docs/SECURITY.md, "Known limitations".
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 10_000;

function sweep(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryInSeconds: number;
}

export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();

  if (buckets.size > MAX_KEYS) sweep(now);

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryInSeconds: 0 };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryInSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true, remaining: limit - existing.count, retryInSeconds: 0 };
}
