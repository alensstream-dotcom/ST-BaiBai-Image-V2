import { expect, it } from 'vitest';
import { V3_SINGLE_SYSTEM, V3_STAGE1_SYSTEM, V3_STAGE2_SYSTEM } from '@/v3/prompts';
import { buildRequestBody } from './client';

for (const [stage, content] of Object.entries({ single: V3_SINGLE_SYSTEM, stage1: V3_STAGE1_SYSTEM, stage2: V3_STAGE2_SYSTEM })) {
  for (const reasoningEffort of ['', 'high'] as const) {
    for (const stream of [false, true]) {
      it.each([false, true])(stage + ' effort=' + reasoningEffort + ' stream=' + stream + ' exclusions=%s', exclude => {
        const messages = [{ role: 'system' as const, content }, { role: 'user' as const, content: '正文\n"测试"' }];
        const serialized = JSON.stringify(messages);
        const channel = {
          id: 'test', name: 'test', model: 'm', key: 'k', url: 'https://example.org', timeoutSec: 60,
          stream, reasoningEffort, temperature: 0.7, maxTokens: 1024,
          excludeParams: exclude ? [' temperature ', 'frequency_penalty'] : [],
        };
        const prefix = reasoningEffort
          ? String.raw`{"chat_completion_source":"custom","custom_url":"proxy","custom_include_headers":"{\"Authorization\":\"Bearer k\"}","custom_include_body":"{\"reasoning_effort\":\"high\"}",`
          : '{"chat_completion_source":"openai","reverse_proxy":"proxy","proxy_password":"k",';
        const expected = prefix + '"model":"m","messages":' + serialized
          + (exclude ? '' : ',"temperature":0.7') + ',"max_tokens":1024,"stream":' + stream
          + ',"tool_choice":"none","presence_penalty":0' + (exclude ? '' : ',"frequency_penalty":0') + '}';
        expect(JSON.stringify(buildRequestBody(channel, messages, 'proxy', stream))).toBe(expected);
      });
    }
  }
}
