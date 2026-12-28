import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 单楼图片数量由单一 maxImages 升级为 minImages～maxImages。
 * 存量用户不能因为升级被突然强制每楼出图，因此缺少 minImages 必须迁移为 0；
 * 脏范围也要在 hydrate 时归一，避免提示词与解析器收到 min > max。
 */
const mocks = vi.hoisted(() => ({
  context: null as Record<string, any> | null,
}));

vi.mock('@/st/context', () => ({
  getContext: () => mocks.context,
}));

async function hydrateWithAutoTag(autoTag: Record<string, unknown> | undefined) {
  mocks.context = {
    extensionSettings: { baibai_image: autoTag === undefined ? {} : { autoTag } },
    saveSettingsDebounced: vi.fn(),
  };
  const { hydrateSettings, settings } = await import('@/state/settings');
  await hydrateSettings();
  return settings.autoTag;
}

describe('自动 tag 图片数量范围迁移', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('toastr', { info: vi.fn(), success: vi.fn(), error: vi.fn() });
    vi.stubGlobal('window', { addEventListener: vi.fn(), dispatchEvent: vi.fn() });
  });

  it('旧配置只有 maxImages 时补 minImages=0,保留允许无图的行为', async () => {
    const autoTag = await hydrateWithAutoTag({ maxImages: 5 });
    expect(autoTag.minImages).toBe(0);
    expect(autoTag.maxImages).toBe(5);
  });

  it('新装默认范围为 0～2 且默认 V3 单次分工', async () => {
    const autoTag = await hydrateWithAutoTag(undefined);
    expect(autoTag.v3CallMode).toBe('single');
    expect(autoTag.minImages).toBe(0);
    expect(autoTag.maxImages).toBe(2);
    expect(autoTag.prompts.v3SingleSystem).toBe('');
    expect(autoTag.prompts.v3Stage1System).toBe('');
    expect(autoTag.prompts.v3Stage2System).toBe('');
    expect(autoTag.prompts.v3DirectorExemplars).toBe('');
  });

  it('旧配置残留的 pipelineVersion=v2 迁移后平滑忽略，保留用户自定义 V3 提示词', async () => {
    const autoTag = await hydrateWithAutoTag({
      pipelineVersion: 'v2',
      prompts: { v3SingleSystem: '自定义单次规范', v3DirectorExemplars: '自定义范例' },
    });
    expect(autoTag.v3CallMode).toBe('single');
    expect(autoTag.prompts.v3SingleSystem).toBe('自定义单次规范');
    expect(autoTag.prompts.v3DirectorExemplars).toBe('自定义范例');
  });

  it.each([[undefined, 'single'], ['old', 'single'], ['single', 'single'], ['deep', 'deep']])(
    'V3 调用策略从 %s 迁移到 %s', async (v3CallMode, expected) => {
      const autoTag = await hydrateWithAutoTag({ v3CallMode });
      expect(autoTag.v3CallMode).toBe(expected);
    },
  );

  it('把下限夹进 0～上限,并保证上限至少为 1', async () => {
    const tooHigh = await hydrateWithAutoTag({ minImages: 9, maxImages: 3 });
    expect(tooHigh.minImages).toBe(3);
    expect(tooHigh.maxImages).toBe(3);

    vi.resetModules();
    const negative = await hydrateWithAutoTag({ minImages: -4, maxImages: 0 });
    expect(negative.minImages).toBe(0);
    expect(negative.maxImages).toBe(1);
  });
});
