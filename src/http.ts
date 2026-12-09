import axios, { AxiosError } from "axios";

import { logger } from "./util";

export interface FetchOptions {
  /** Retries after the first attempt. */
  retries?: number;
  /** Per-request timeout in milliseconds. */
  timeoutMs?: number;
  /** Base delay for exponential backoff, in milliseconds. */
  baseDelayMs?: number;
  /** Upper bound for any single wait (including Retry-After), in milliseconds. */
  maxDelayMs?: number;
}

const DEFAULTS: Required<FetchOptions> = {
  retries: 5,
  timeoutMs: 30_000,
  baseDelayMs: 2_000,
  maxDelayMs: 120_000,
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 429, 5xx and network/timeout errors are worth retrying. Other 4xx are not. */
export const isRetryable = (error: unknown): boolean => {
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  if (status === undefined) return true; // network error, timeout, reset
  return status === 429 || status >= 500;
};

/** Parses Retry-After as seconds or as an HTTP date. */
export const parseRetryAfter = (
  value: string | undefined,
  now = Date.now(),
): number | undefined => {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  if (!isNaN(date)) return Math.max(0, date - now);
  return undefined;
};

const backoffDelay = (
  attempt: number,
  error: unknown,
  opts: Required<FetchOptions>,
): number => {
  const retryAfter = axios.isAxiosError(error)
    ? parseRetryAfter(
        (error as AxiosError).response?.headers?.["retry-after"] as
          | string
          | undefined,
      )
    : undefined;
  // Full jitter on exponential backoff, unless the server told us how long to wait
  const exponential = opts.baseDelayMs * 2 ** (attempt - 1);
  const delay =
    retryAfter ?? exponential / 2 + Math.random() * (exponential / 2);
  return Math.min(delay, opts.maxDelayMs);
};

const describe = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    return error.response
      ? `status ${error.response.status}`
      : `${error.code ?? "network error"}: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
};

/**
 * GETs a URL as text, with a hard timeout and retries with backoff.
 *
 * axios always consumes (or aborts) the response, so a failed request can't
 * leave a socket open and keep the Node process alive after the work is done.
 */
export const fetchText = async (
  url: string,
  options: FetchOptions = {},
): Promise<string> => {
  const opts = { ...DEFAULTS, ...options };
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await axios.get<string>(url, {
        responseType: "text",
        timeout: opts.timeoutMs,
        signal: AbortSignal.timeout(opts.timeoutMs + 5_000),
        maxRedirects: 5,
      });
      return response.data;
    } catch (error) {
      if (!isRetryable(error) || attempt > opts.retries) throw error;
      const delay = backoffDelay(attempt, error, opts);
      logger.warn(
        `Request to ${url} failed (${describe(error)}). Retrying in ${Math.round(
          delay / 1000,
        )}s (attempt ${attempt}/${opts.retries + 1})`,
      );
      await sleep(delay);
    }
  }
};
