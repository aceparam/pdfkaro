import type { EngineSignal, Progress } from '../../src/engines/types';

/** An engine's signals as the page is shown them: the worker never posts `kept` as progress (bound-stream-unpacking). */
export function shownProgress(signals: EngineSignal[]): Progress[] {
  return signals.filter((signal): signal is Progress => signal.stage !== 'kept');
}
