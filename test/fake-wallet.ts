/**
 * TEST DOUBLE, never shipped to the page by the server. It answers the wallet methods the SDK calls with
 * fixed data, so the UI states run without an extension or a provider. It proves nothing about AI Wallet.
 */
export function fakeWallet(behaviour: 'approve' | 'decline' | 'fail'): void {
  let turn = 0;
  (window as unknown as { aiwallet: unknown }).aiwallet = {
    isAIWallet: true,
    onLink: () => () => {},
    async request(method: string) {
      if (method === 'status') return { connected: false };
      if (method === 'connect') {
        if (behaviour === 'decline') throw Object.assign(new Error('declined'), { reason: 'declined', status: 401 });
        return { connected: true, providerName: 'Test double', model: 'scripted' };
      }
      if (method !== 'chat') return null;
      if (behaviour === 'fail') throw Object.assign(new Error('Simulated provider outage'), { status: 502, code: 'provider_down' });
      const usage = { inputTokens: 11, outputTokens: 7, cachedInputTokens: 0 };
      return turn++ === 0
        ? { model: 'scripted', finishReason: 'toolCalls', usage, message: { role: 'assistant', content: '',
            toolCalls: [{ id: 'c1', name: 'search_notes', arguments: { query: 'checkout latency' } }] } }
        : { model: 'scripted', finishReason: 'stop', usage, message: { role: 'assistant',
            content: 'Facts\nPool timeouts were logged [EV-001].\nMissing evidence\nThe cause is not demonstrated [EV-999].' } };
    },
  };
}
