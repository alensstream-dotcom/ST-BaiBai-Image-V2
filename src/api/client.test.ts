import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiChannel } from '@/state/settings';
import {
  ApiError,
  buildRequestBody,
  extractContent,
  isContentFilterError,
  readSseContent,
  requestCompletion,
} from './client';

/** 历史层全部 mock 掉:这里要断的正是「什么时候记成功/失败」 */
const h = vi.hoisted(() => ({
  beginLlm: vi.fn(() => 1),
  finishLlm: vi.fn(),
  failLlm: vi.fn(),
  patchLlmTokens: vi.fn(),
}));

vi.mock('@/state/history', () => ({
  FOLLOW_MAIN_API: '跟随主 API',
  beginLlm: h.beginLlm,
  finishLlm: h.finishLlm,
  failLlm: h.failLlm,
  patchLlmTokens: h.patchLlmTokens,
  // 与真实实现同语义:吞异常返回 null
  safeHistory: (fn: () => unknown) => {
    try {
      return fn();
    } catch {
      return null;
    }
  },
}));

vi.mock('@/st/context', () => ({
  getContext: () => ({ getRequestHeaders: () => ({}) }),
}));

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

const channel: ApiChannel = {
  id: 'ch1',
  name: '测试渠道',
  url: 'https://api.example.com',
  key: 'k',
  model: 'm',
  temperature: 1,
  maxTokens: 1024,
  timeoutSec: 60,
  stream: false,
  excludeParams: [],
  reasoningEffort: '',
};
const messages = [{ role: 'user' as const, content: 'hi' }];
/** 带 usage 的响应:避免触发 token 估算分支(那需要主界面分词器) */
const okPayload = {
  choices: [{ message: { role: 'assistant', content: '  答案文本  ' } }],
  usage: { prompt_tokens: 5, completion_tokens: 7 },
};

/** 造一个最小 Response,可读出给定 SSE 文本 */
function sseResponse(text: string): Response {
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

describe('buildRequestBody:思考强度与两条源分支', () => {
  const msgs = [{ role: 'user' as const, content: 'hi' }];
  const build = (over: Partial<typeof channel> = {}) =>
    buildRequestBody({ ...channel, ...over }, msgs, 'https://api.example.com/v1', false);

  it('未设思考强度 → 走 openai 源(除新增的 tool_choice 外,请求体与加功能前一致)', () => {
    expect(build()).toEqual({
      chat_completion_source: 'openai',
      reverse_proxy: 'https://api.example.com/v1',
      proxy_password: 'k',
      model: 'm',
      messages: msgs,
      temperature: 1,
      max_tokens: 1024,
      stream: false,
      tool_choice: 'none',
      presence_penalty: 0,
      frequency_penalty: 0,
    });
  });

  it('两条源分支都带 tool_choice:none(给防截断类 fetch 拦截器的放行握手)', () => {
    // Kemini 等预设脚本拦截所有 /generate 请求,看到调用方自带 tool_choice 就放行,
    // 不再注入合成工具 + 控制消息(否则生图 tag 会被拖慢甚至逼出重试)。
    expect(build().tool_choice).toBe('none');
    expect(build({ reasoningEffort: 'high' }).tool_choice).toBe('none');
    // 若用户真想让第三方改写,可用 excludeParams 删掉它
    expect(build({ excludeParams: ['tool_choice'] }).tool_choice).toBeUndefined();
  });

  it('设了思考强度 → 切 custom 源,并经 custom_include_body 透传', () => {
    const body = build({ reasoningEffort: 'high' });
    expect(body.chat_completion_source).toBe('custom');
    expect(body.custom_url).toBe('https://api.example.com/v1');
    // 顶层不发 reasoning_effort:openai/custom 源都卡模型名白名单,
    // 模型名恰好命中时会覆盖掉我们真正想发的值
    expect(body.reasoning_effort).toBeUndefined();
    expect(JSON.parse(body.custom_include_body as string)).toEqual({ reasoning_effort: 'high' });
  });

  it('custom 源必须靠 header 带 key:proxy_password 在该源下不被读取', () => {
    const body = build({ reasoningEffort: 'high' });
    expect(body.proxy_password).toBeUndefined();
    expect(JSON.parse(body.custom_include_headers as string)).toEqual({
      Authorization: 'Bearer k',
    });
  });

  it('key 含 YAML 元字符时仍能安全注入(靠 JSON.stringify 转义)', () => {
    // 手拼 YAML 会在这类 key 上解析失败;而 ST 的 mergeObjectWithYaml 是静默忽略,
    // header 注入失败 → 退回读 ST 自己的 Custom 密钥 → 可能把别家的 key 发到本端点。
    const nasty = 'sk-a:b#c{d}e*f "g"';
    const body = build({ reasoningEffort: 'high', key: nasty });
    expect(JSON.parse(body.custom_include_headers as string).Authorization).toBe(`Bearer ${nasty}`);
  });

  it('空白字符串视同未设(不误切 custom 源)', () => {
    expect(build({ reasoningEffort: '   ' }).chat_completion_source).toBe('openai');
  });

  it('取值不做白名单:非常规值原样透传', () => {
    const body = build({ reasoningEffort: '我自己的档位' });
    expect(JSON.parse(body.custom_include_body as string).reasoning_effort).toBe('我自己的档位');
  });

  it('excludeParams 在两条分支下都照常生效', () => {
    expect(build({ excludeParams: ['temperature'] }).temperature).toBeUndefined();
    expect(
      build({ excludeParams: ['temperature'], reasoningEffort: 'high' }).temperature,
    ).toBeUndefined();
  });
});

describe('extractContent:标准响应', () => {
  it('message.content 正常提取', () => {
    const data = { choices: [{ message: { role: 'assistant', content: 'hello' } }] };
    expect(extractContent(data)).toBe('hello');
  });

  it('兼容 choices[0].text 与顶层 content', () => {
    expect(extractContent({ choices: [{ text: 'legacy' }] })).toBe('legacy');
    expect(extractContent({ content: 'top-level' })).toBe('top-level');
  });

  it('content 为 content-parts 数组时拼接各段 text', () => {
    const data = { choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }] };
    expect(extractContent(data)).toBe('ab');
  });

  it('content 为 null 时返回空串而非抛错', () => {
    const data = { choices: [{ message: { role: 'assistant', content: null, refusal: null } }] };
    expect(extractContent(data)).toBe('');
  });
});

describe('extractContent:推理模型把答案塞进 reasoning', () => {
  it('content 为空时回退 reasoning', () => {
    const data = {
      choices: [{
        message: {
          role: 'assistant',
          content: null,
          reasoning: '思考过程…\n\n{"images":[],"changes":[]}',
        },
      }],
    };
    expect(extractContent(data)).toContain('"images"');
  });

  it('content 为空时回退 reasoning_content(DeepSeek 标准字段)', () => {
    const data = {
      choices: [{
        message: { role: 'assistant', content: null, reasoning_content: '答案在里' },
      }],
    };
    expect(extractContent(data)).toBe('答案在里');
  });

  it('content 为空时回退 thinking', () => {
    const data = { choices: [{ message: { content: null, thinking: 'via thinking' } }] };
    expect(extractContent(data)).toBe('via thinking');
  });

  it('content 非空时绝不混入 reasoning', () => {
    const data = {
      choices: [{
        message: { role: 'assistant', content: 'final answer', reasoning: 'chain of thought' },
      }],
    };
    expect(extractContent(data)).toBe('final answer');
  });
});

describe('readSseContent:流式', () => {
  it('拼接 delta.content', async () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"Hel"}}]}',
      'data: {"choices":[{"delta":{"content":"lo"}}]}',
      'data: [DONE]',
      '',
    ].join('\n');
    await expect(readSseContent(sseResponse(sse))).resolves.toBe('Hello');
  });

  it('content 全空时回退拼接 reasoning 增量', async () => {
    const sse = [
      'data: {"choices":[{"delta":{"reasoning":"思考"}}]}',
      'data: {"choices":[{"delta":{"reasoning_content":"…{\\"images\\":[]}"}}]}',
      'data: {"choices":[{"delta":{}}]}',
      'data: [DONE]',
      '',
    ].join('\n');
    await expect(readSseContent(sseResponse(sse))).resolves.toContain('"images"');
  });

  it('content 出现后忽略 reasoning,不拼接', async () => {
    const sse = [
      'data: {"choices":[{"delta":{"reasoning":"先想"}}]}',
      'data: {"choices":[{"delta":{"content":"答案"}}]}',
      'data: {"choices":[{"delta":{"content":"!"}}]}',
      'data: [DONE]',
      '',
    ].join('\n');
    await expect(readSseContent(sseResponse(sse))).resolves.toBe('答案!');
  });

  it('上游忽略 stream:true 直接返回非流式 JSON 时自动回退提取 content', async () => {
    const payload = {
      id: 'chatcmpl-nonstream',
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content: '{"images":[],"changes":[]}' }, finish_reason: 'stop' }],
    };
    await expect(readSseContent(jsonResponse(payload))).resolves.toBe('{"images":[],"changes":[]}');
    // 透传时无 Content-Type 头且末尾无换行也能正常回退
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const bareResp = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
    );
    await expect(readSseContent(bareResp)).resolves.toBe('{"images":[],"changes":[]}');
  });

  it('上游忽略 stream:true 但返回非流式 error JSON 时抛出具体错误信息', async () => {
    await expect(
      readSseContent(jsonResponse({ error: { message: '模型过载' } })),
    ).rejects.toThrow('模型过载');
  });

  it('SSE 返回 HTTP 200 + finish_reason=content_filter / PROHIBITED_CONTENT 时抛 CONTENT_FILTER 并保留原始返回', async () => {
    const blockedMsg =
      'blockReason: PROHIBITED_CONTENT\nblockReasonMessage: The prompt could not be submitted.';
    const sse = `data: ${JSON.stringify({
      choices: [{ delta: { content: blockedMsg }, finish_reason: 'content_filter' }],
    })}\n\ndata: [DONE]\n\n`;
    let caught: unknown;
    try {
      await readSseContent(
        new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
      );
    } catch (e) {
      caught = e;
    }
    expect(isContentFilterError(caught)).toBe(true);
    expect((caught as ApiError).message).toContain('PROHIBITED_CONTENT');
    expect((caught as ApiError).rawResponse).toContain('blockReason: PROHIBITED_CONTENT');
  });
});

describe('validate:历史「成功」= 调用方验收通过', () => {
  beforeEach(() => {
    h.beginLlm.mockClear();
    h.finishLlm.mockClear();
    h.failLlm.mockClear();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(okPayload)));
  });

  it('把真实记录 ID 交给本轮，回调异常不影响请求', async () => {
    h.beginLlm.mockReturnValueOnce(118);
    const onHistoryId = vi.fn(() => { throw new Error('history unavailable'); });
    await expect(requestCompletion(channel, messages, { onHistoryId })).resolves.toBe('答案文本');
    expect(onHistoryId).toHaveBeenCalledWith(118);
    expect(h.finishLlm).toHaveBeenCalledWith(118, expect.anything());
  });

  it('验收通过 → 返回文本,历史记成功', async () => {
    const seen: string[] = [];
    const text = await requestCompletion(channel, messages, {
      validate: raw => seen.push(raw),
    });
    expect(text).toBe('答案文本');
    expect(seen).toEqual(['答案文本']); // validate 拿到的是提取后的正文
    expect(h.finishLlm).toHaveBeenCalledTimes(1);
    expect(h.failLlm).not.toHaveBeenCalled();
  });

  it('不传 validate → 维持旧行为:拿到文本即记成功', async () => {
    await expect(requestCompletion(channel, messages)).resolves.toBe('答案文本');
    expect(h.finishLlm).toHaveBeenCalledTimes(1);
  });

  it('验收抛错 → 请求按失败抛出,历史记失败并保留模型原始返回', async () => {
    // 这是「HTTP 成功但协议解析不过」的场景:必须 failLlm 并带上原始回复,
    // 否则历史面板看不到「返回」正文,无法排查是外审拦截还是格式错误。
    await expect(
      requestCompletion(channel, messages, {
        validate: () => {
          throw new Error('协议不合法');
        },
      }),
    ).rejects.toThrow('协议不合法');
    expect(h.finishLlm).not.toHaveBeenCalled();
    expect(h.failLlm).toHaveBeenCalledWith(1, '协议不合法', false, '答案文本');
  });

  it('非流式 HTTP 200 返回 content_filter / PROHIBITED_CONTENT 时记失败并保留拦截原文', async () => {
    const blockedText =
      'blockReason: PROHIBITED_CONTENT\nblockReasonMessage: The prompt could not be submitted.';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          choices: [{ message: { content: blockedText }, finish_reason: 'content_filter' }],
        }),
      ),
    );
    const validate = vi.fn();
    let caught: unknown;
    try {
      await requestCompletion(channel, messages, { validate });
    } catch (e) {
      caught = e;
    }
    expect(isContentFilterError(caught)).toBe(true);
    expect(validate).not.toHaveBeenCalled();
    expect(h.failLlm).toHaveBeenCalledWith(1, '上游内容审核拦截 (PROHIBITED_CONTENT)', false, blockedText);
  });

  it('HTTP 失败时 validate 根本不该被调用', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('boom', { status: 500 })),
    );
    const validate = vi.fn();
    await expect(requestCompletion(channel, messages, { validate })).rejects.toThrow('500');
    expect(validate).not.toHaveBeenCalled();
    expect(h.failLlm).toHaveBeenCalledTimes(1);
  });

  it('同渠道端点并发请求自动串行排队,排队中可被 AbortSignal 立即取消且不阻塞后续请求', async () => {
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>(r => {
      releaseFirst = r;
    });
    let callIdx = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init) => {
        const idx = ++callIdx;
        order.push(`start-${idx}`);
        const parsed = JSON.parse(String(init?.body ?? '{}'));
        if (idx === 1) {
          await firstGate;
        }
        order.push(`end-${idx}(max=${parsed.max_tokens})`);
        return jsonResponse(okPayload);
      }),
    );

    const p1 = requestCompletion(channel, messages, { source: 'r1' });
    const ac = new AbortController();
    const p2 = requestCompletion(channel, messages, { source: 'r2', signal: ac.signal });
    const p3 = requestCompletion(channel, messages, { source: 'r3', maxTokens: 512 });

    // 等微任务冲刷后只有第 1 个请求发出 fetch
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(['start-1']);

    // 取消排队中的第 2 个请求,不应发起 fetch 且立即 reject AbortError
    ac.abort();
    await expect(p2).rejects.toMatchObject({ name: 'AbortError' });
    expect(order).toEqual(['start-1']);

    // 放行第 1 个后第 3 个立即依次执行,并应用单次 maxTokens 覆盖
    releaseFirst();
    await expect(p1).resolves.toBe('答案文本');
    await expect(p3).resolves.toBe('答案文本');
    expect(order).toEqual(['start-1', 'end-1(max=1024)', 'start-2', 'end-2(max=512)']);
  });
});
