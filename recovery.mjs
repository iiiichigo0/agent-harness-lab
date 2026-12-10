import { setTimeout as sleep } from 'node:timers/promises';
import { digestEntry, ModelHttpError, SummaryFormatError } from './digest.mjs';

const transientStatuses = new Set([429, 502, 503, 504]);
const maxDelayMs = 5_000;
const defaultDelayMs = 250;
const correction = 'The previous response failed format validation. Return one line of 15 to 280 characters without a URL or HTML.';

export const faultCases = new Map([
  ['rate-limit', { marker: 'HTTP 429', error: /HTTP 429/, recoveryEvent: 'WAIT', sourceId: 'source-evals' }],
  ['output-repair', { marker: 'short summary', error: /Invalid summary/, recoveryEvent: 'REPAIR', sourceId: 'source-evals' }],
]);

function delayFromHeader(header, now) {
  if (!header) return defaultDelayMs;
  // Retry-After can be a nonnegative number of seconds or an HTTP date.
  if (/^\d+$/u.test(header)) return Number(header) * 1_000;
  const timestamp = Date.parse(header);
  return Number.isNaN(timestamp) ? defaultDelayMs : Math.max(0, timestamp - now);
}

export async function summarizeSource(source, backend, { recover, log, wait = sleep, now = Date.now }) {
  const request = async (feedback) => {
    log(`MODEL  ${source.id}`);
    return digestEntry(source, await backend.summarize(source, feedback));
  };

  try {
    return await request();
  } catch (error) {
    if (!recover) throw error;

    if (error instanceof SummaryFormatError) {
      log(`REPAIR ${source.id}  invalid summary`);
      return request(correction);
    }

    if (error instanceof ModelHttpError && transientStatuses.has(error.status)) {
      const milliseconds = delayFromHeader(error.retryAfter, now());
      if (milliseconds > maxDelayMs) {
        throw new Error(`${error.message} Retry-After exceeds the ${maxDelayMs} ms wait budget.`);
      }
      log(`WAIT   ${source.id}  HTTP ${error.status} for ${milliseconds} ms`);
      await wait(milliseconds);
      return request();
    }

    throw error;
  }
}

export function injectFault(backend, name, log, sourceId) {
  const fault = faultCases.get(name);
  if (!fault) throw new Error(`Unknown fault: ${name}.`);
  if (backend.identity !== 'offline-stub') throw new Error('--fault requires the offline backend.');

  let pending = true;
  return {
    ...backend,
    summarize(source, feedback) {
      if (!pending || source.id !== (sourceId ?? fault.sourceId)) return backend.summarize(source, feedback);

      pending = false;
      log(`FAULT  ${source.id}  ${fault.marker}`);
      if (name === 'rate-limit') throw new ModelHttpError(429, source.id, '1');
      return 'TBD';
    },
  };
}
