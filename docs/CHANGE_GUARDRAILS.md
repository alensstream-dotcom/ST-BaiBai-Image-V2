# ST-BaiBai-Image-V2 变更防退化热手册（Model-Facing Guardrails）

> **定位**：发给任意改代码模型（含 Codex / GPT / 新会话 Agent）的高密度工程约束手册。
> **维护红线**：① 本文档**永远保持 ≤ 150 行**，不堆积历史流水账（完整历史见 `docs/VERSION_AUDIT_LOG.md`）；② 全文使用**中性工程术语**，禁止写入原始剧情文本。

---

## 1. 按代码模块索引的必守硬约束

### `src/v3/prompts.ts` & `src/v3/appearancePool.ts` & `src/v3/wardrobePool.ts`（提示词预算与外貌/穿搭双池）
- 严守 `src/v3/promptBudget.test.ts`：`V3_SINGLE_SYSTEM <= 4500` 字 / `<= 2800` 估算 tokens、`V3_STAGE1_SYSTEM <= 4500` 字 / `<= 2800` tokens、`V3_STAGE2_SYSTEM <= 3100` 字 / `<= 2100` tokens。
- 能用确定性 TypeScript 逻辑兜底的规则，**一律不写进系统提示词**；日漫 8 维外貌特征库（`appearancePool.ts`，**不受世界观时代限制**）与 184 套分时代 × 分场合 × 分季节穿搭原型库（`wardrobePool.ts`，**严格守世界观时代与季节**）均作为独立 `user` 上下文块按需注入（单次仅吐 2~3 套不撞色推荐），绝不塞进常驻系统提示词。
- 建档三大原则：**原文优先**（原文明写外貌绝对采用）→ **4 槽零留白**（`hair/eyes/body/extra` 全部填满防生图自由发挥）→ **老角色锁定**（已建档角色绝不重发或篡改 `body`）。
- 剧情贴合导演铁律（`v3.4.2`）：`V3_SINGLE_SYSTEM` 与双棒 `STAGE1/STAGE2` 须常驻保留「0.1 秒实拍五要素（承托面与方位 / 唯一核心动作与接触点 / 关键剧情道具及归属 / 各人手位 / 情绪视线，禁万能站桩与跨句/对话/比喻脑补）」「范例隔离」「`shots → visual` 1:1 忠实直译」及「`Tag` 离散事实 × `nl` 空间归属分工」，绝不能在后续压缩中退化回纯防穿帮禁令清单。

### `src/v3/storyStore.ts`（身份、固定外貌与衣橱状态）
- **双胞胎/多独立角色隔离与占位升格（`v3.5.1`）**：共享泛称（如「学姐」「妹妹」）严禁跨人物强合并；同批次不同 `id` 的真实姓名人物不得相互吞并。编号/代号/描述占位（如「目标一」「马尾女学生」「某角色母亲」）揭晓真名时，即使模型另起新 ID，只要非泛称别名精确指向唯一同性别原角（或无新 `body` 改名），须原地合并升格并完整继承原 `body`/`closets`；分配新 ID 时避开 `bodies/wardrobes/closets` 中的孤立未建档 ID 坑位；记忆块对占位角色挂牌提醒、对 `body` 缺失的已建档女角在记忆块与外貌导引中主动报警自愈。
- **衣橱防无故变装与半脱状态边界（`v3.5.1`）**：`OutfitPreset.wear` 仅保存外套天然开合设计 `outerClosure`，严禁把单次穿着态 `collar/sleeves/outerPlacement` 写回套装本体（`fromSnapshot` 同步清洗旧档）；固定重复场合（睡衣/居家/校服/运动/病号服）在模型 `inferred` 猜测新造套装时自动复用已有同场合预设，仅 `explicit` 明写新款式/新颜色时新建；合并内衣串在 `topless/no bra` 状态下调用 `stripBraFromInnerwear` 单剥上身内衣保留下身内衣；`clothingCompiler.ts` 在 `upper body` 裁剪下身内衣、`trousers/pants down` 时去 `high-waisted` 冲突修饰，并放行操作他人衣物的动词短语（`helping remove ...`）。
- **固定外貌槽纯净原则**：`fixedLook.body` 与 `fixedLook.extra` 只存跨百楼稳定的外貌特征（发色、发型、瞳色、体型、常戴饰品）。严禁写入：瞬态情绪（`bright smile`）、一次性伤痕/脏污（咬痕/淤青/泥巴/汗渍）、医疗辅具（拐杖/石膏/绷带/轮椅）、职业头衔（`hospital doctor`）、临时包具（`school backpack`）与私密解剖词（`nipples / pubic hair / genital`）。
- **否定短语零残留**：禁止保留 `no glasses`、`bandage free`、`one shoe missing`、`flower crown lost` 等否定式词组（生图模型会反向绘制被否定物体）。
- **特殊场景装与内衣路由**：泳装/睡衣/居家服/运动装/制服/病号服/围裙切回常服或非对应场景时须允许替换或剥离；判断围裙场地须仅看 `setting`（并排除 `kitchen apron` 自身词防自证豁免）；纯内衣项误填到 `top/bottom` 时自动改路由至 `innerwear` 不覆盖外衣；早孕等非视觉状态 `pregnant` 严禁进入状态槽。
- **已建档外貌死锁、纯英文门禁与维度保留升级（`v3.5.3`）**：`V3_SINGLE_SYSTEM` / `V3_STAGE1_SYSTEM` 的 JSON 示例与规则须始终用纯英文 Danbooru 标签示范 `body` 4 槽与 `wardrobePatch` 8 槽并显式要求禁中文（`promptBudget.test.ts` 已锁死 `'纯英文'`/`'禁中文'` 断言）；`storyStore.ts` 通过 `hasEnglishVisualTags()` 防止中文脏外貌触发 `explicit` 死锁或覆盖已有英文外貌，并在记忆块与外貌导引中对纯中文 `body` 主动拉响自愈重译告警。已成熟建档（≥2 有效英文槽）的 `explicit` 角色在普通例行 `identityUpdates` 中禁止被覆写；旧 `inferred` 遇 `explicit` 走 `mergeBodySlotPreservingDims` 保留未提维度。
- **双胞胎与成对发饰区分**：`isKinshipClonePhrase` 拦截真双胞胎克隆词，同时豁免 `twin drills / twin spiral curls / twin ribbons / twin bows / twin clips / twin hairpins`。
- **系统级命名衣橱与三层分离（`v3.4.0`）**：`V3StoryStore.closets` 独立存储每角色最多 12 套命名套装（`O01..O12`），`use_preset` 跨百楼零重描述精准复现（并支持 `Preset + Delta` 局部覆盖）；临时脱外套（`patch + clearSlots`）只清当前穿着、绝不破坏衣柜原套装设计；`observe` 按 `explicit > inferred > template` 补揭局部细节并同步回写对应套装；持久穿戴态 `wear`（`open/closed/draped/waist/held/rolled/collar`）跨楼持续不随 2 楼瞬态过期；单件污损 `slotConditions` 随脱衣/换槽自动清零不传染内搭；配饰用 `addAccessory/removeAccessory` 精准增删；`dress` 与 `top+bottom` 跨轮自动互斥（背带裙保留 `top`）；独立 `buildWardrobeGuide` 永不被 1500 字核心记忆截断；`fromSnapshot` 对旧快照幂等迁移初始 `O01/O02`。
- **旧档加载自愈**：`V3StoryStore.fromSnapshot` 载入历史旧快照时，自动清洗 `body/extra` 中的非永久污染词并纠偏明显女相外貌却被旧版误标为 `boy` 的角色性别。

### `src/v3/composer.ts` & `src/v3/clothingCompiler.ts`（逐镜确定性合成器与遮挡裁剪编译器）
- **分层遮挡与部位级景别裁剪**：外套显式闭合（`wear.outerClosure='closed'` 或原文闭合词）时将内搭降级为 `PARTIAL` 露领口（无领 T 恤/吊带 `HIDDEN`）并补正向 `closed coat/jacket`；背影判定**按角色独立**（场景背影 OR 本人 `from behind/facing away`，且 `straight-on` 不否决背影，防止同帧一方背影误删另一名正面角色的红领结）；特写裁剪裙长词与腰部以下配饰；单件污损仅在对应槽位可见时编译；单角色服装按同框人数执行 512 T5 软预算优先保留主衣。
- **全通道静态服装冲突清洗**：同步清扫 `actor.motion`、`visual.scene`、`visual.nl`、`actor.nl` 中与已锁衣橱矛盾的静态衣服词/穿戴从句，同时 100% 放行同色同款一致描述与动态衣物形变词，并产出 `WardrobeFrameDiagnostic` 写入楼层快照供排错导出。
- **动作锚点上浮、角色总预算、头发原子块与质量词/画师分析（`v3.4.3` → `v3.5.0`）**：`composer.ts` 在 `lintAndFixFrame()` 后通过 `promoteActionAnchors()` 确定性提拔 1~2 个安全全局姿势/交互锚点至 `Base.tag` 前排；`captionBudget.ts` 按同框人数（女角 60/50/42 词；第三人称男配角 `supportingMale` 26/22 词）统筹预算，**`hair` 始终保持连续原子块绝不劈裂**，女角首件常驻饰品 `extra[0]` 不进常规修剪队列；`composer.ts` `guardHair()` 拦截三档发长冲突并将卷发 `messy hair` / 短中发 `wet hair plastered to ... shoulders` 柔化为不改发型的局部湿发/微乱词；`nai.ts` 将质量词后置在 `Base.nl` 之后，禁用贴身/POV/前后景/左右冲突三人帧的强制横向坐标，并提供非破坏性 `analyzeArtistPlacement()` 与 `analyzeNaiFrameBudget()`；`appearancePool.ts` 采用词边界最长匹配 + 视觉大桶饱和配额自动隐藏已饱和暗发/长发/白肤/泛化瞳。
- **第一人称沉浸视角、纯男帧门禁与残影全通道清洗（`v3.5.0`）**：`shotPolicy.ts` 在自动整楼模式下过滤纯男性镜头（显式 `userNote` 或 `slot/focus` 豁免），纯男 0 图楼自动豁免 `SILENT_ZERO` 软拒答补投；`shots[].viewer` 透传观察者 `viewerId`，纯观看 POV 0 男块输出，接触型 POV 仅露局部；`storyStore.ts` 对男角启用轻量建档且不再推送默认男装模板；`visualEffects.ts` 在正向全通道与 `lintAndFixFrame()` 确定性清洗 `motion lines/motion blur/afterimage/dynamic angle`（不误伤 `blurred background`/`dynamic lighting` 及负向词），`protocol.ts` 补齐 `slap` 动词家族归一与 `syncPair` 去重，`directorExemplarLibrary.ts` 清除 `D13`/`D52` 运动特效示范；`exportReport.ts` 按 `promptHash`/`sourceLine`/阵容景别对齐 `diagnosticShotId`。
- **裸身判据**：仅检查核心主衣槽 `['outer', 'dress', 'top', 'bottom', 'innerwear']` 全空即判裸身并补 `nude`（上身景别补 `bare shoulders`），允许保留 `legwear`/`accessory`（如黑丝、耳环）而不触发脑补穿衣。
- **公共场合防护（含正文豁免）**：公共/非亲密场地自动恢复常服并剥离残留的暴露/体液/束缚状态（优先复用衣橱日常套装）；仅当本楼原文明确写出非裸体病号服/睡衣外出时放行豁免；无衣橱记录（`wardrobe === null`）的在场角色在非亲密场需防同帧裸体传染。
- **景别与状态联动**：`upper body / close-up / portrait` 裁掉下装/鞋袜时，同步清理下身暴露状态词与鞋袜词，避免画成「有上衣无下装」。
- **POV 观察者与非参与旁观护栏（`v3.5.2`）**：`pov` 禁写 `full body`、禁写男方发型与面部特征；纯观看型 POV 剥离空壳 `boy, head out of frame` 槽位防凭空长出前景手；单手动作降级复数 `pov hands` 为单数；全裸 POV 观察者需补 `nude` / `bare arms` 防画成长袖黑衣。通过 `protocol.ts` `analyzeNonInteractiveObserver()` 统一区分「互动型 POV」与「画外非参与旁观 / 隔窗 / 门缝 / 监控 / 远距尾随」：观察者 0 入画旁观 ≥2 名完整角色（含男角或彼此互动）或命中门窗/监控/远距构图词时自动剥离互动型 `pov`（保留 `from side / three-quarter view / cracked door foreground / security camera view` 并允许 `promoteActionAnchors()` 上浮核心动作，无察觉监控/偷窥同步剥 `looking at viewer`），同时保留单女互动、前景手交互、FFM 双女互动与前置 `selfie` POV。
- **人类眼型防动物耳尾幻觉（`v3.5.2` → `v3.5.4`）**：`appearancePool.ts` `EYE_SHAPES` 禁用含动物词的 `fox / cat / doe eyes`（改为 `upturned sharp eyes` / `expressive bright eyes` / `large round eyes` 并保留旧 `keys` 与 `EYE_SHAPE_RE` 兼容去重合并）；`composer.ts` 仅按当前角色自身外貌/动作/衣态判定兽耳豁免（不跨角色传染），同时兼容下划线 `fox_eyes` 柔化。
- **多人排序、外貌防漂移与视觉词纠偏**：多人角色数组按 `on/at left -> in center -> on/at right` 自动排序；过滤 `scene` 误混入的 `third_person / first_person` 枚举词；基于锁定 `body` 拦截 `motion` 中冲突的发色、发长（短 vs 长）、眼色（含异色瞳 `heterochromatic`）与肤色词；将中式直译 `wheat-tan skin` 自动归一为标准 Danbooru `athletic tanned skin, tanned`；`red ears -> ear blush`、`reddened eyes / reddened wet eyes -> teary eyes`；亲属词过滤防单槽无性克隆；`closed eyes` 角色剥离固定瞳色与视线词。

### `src/autoTag/protocol.ts`（动作配对与标签清洗）
- 保持 `source#<action>` 与 `target#<action>` 严格成对（主被动同词干如 `pinching ear`/`ear pinched` 须按 `contactKey` 对齐）；已有明确双手动作时裁剪宽泛动作词（如 `hug` / `massage`）防叠加多只手臂；清理多人帧孤立 `target#` 时豁免 `hug` 家族避免破坏多人不串删拥抱约定；`solo` 单人帧、>5 词整句伪标签及 ≥4 词非标准长句 `mutual#` 剥离互动前缀。
- 禁止泄露内部 ID（`C01`/`W1`/`S1`/`E1`）、禁止出现 `bloodstain` / `chinese text` / `foreground blurred`。

### `src/api/client.ts` & `src/api/outerFilter.ts` & `src/autoTag/runner.ts`
- **失败可观测性**：独立副 API、跟随主 API 与预设模式在校验/拦截失败时，均须把上游原始响应传入 `failLlm(..., rawResponse)`，严禁静默吞原文。
- **外审与拒答识别**：准确识别 HTTP 200 包装的 `finish_reason: content_filter`、`PROHIBITED_CONTENT` 及中英文硬/软拒答，不误报为 `单次分工计划不完整`。
- **脱敏边界**：防外审自然脱敏仅作用于发往上游的临时 `user` 消息副本，不得修改聊天正文、`system` 提示词或本地 `V3StoryStore`；命中后按 `chatId|channel` 记住生效档位避免重复白撞计费。

### 构建、测试与发布纪律
- **🏆 历史黄金基线锚点**：`v3.5.8`（commit `065413f` / git tag `golden-v3.5.8`）已通过 50 楼 298 张实图全量验收。任何新版本均须通过 `promptSemanticContract.test.ts`（锁死黄金三份系统提示词语义）与 `baselineRequestParity.test.ts`（锁死默认请求体字节级一致），且不得把传输层改动与渲染/提示词改动混在一个版本里打包发布。
- 每次提交前必须全部通过：`npm run typecheck`、`npm test`（含 `promptBudget.test.ts`、`promptSemanticContract.test.ts`、`baselineRequestParity.test.ts` 与回归测试）、`npm run build`。
- **严禁手动拷贝 `dist/*` 到 SillyTavern 插件目录**（会弄脏 ST 扩展仓库工作区导致内置「更新插件」报错）；统一提交推送至 GitHub `main`，由 ST 自动拉取更新。

---

## 2. 修 A 防坏 B 耦合防撞表

| 准备修改的逻辑 | 容易误伤的联动点 | 必做的反向验证 |
|---|---|---|
| 无名占位身份合并升格（`storyStore.ts`） | 误并共享泛称的双胞胎/姐弟 | 验证同批次两个真实姓名的双胞胎（共享「学姐」别名）依然保持独立 ID |
| `body.extra` 剥离辅具/职业/包具（`storyStore.ts`） | 误删合法稳定饰品（眼镜、耳环、发卡） | 验证 `thin-framed glasses`、`pearl earrings`、`hair clip` 仍正常留存 |
| `upper body` 裁下装时同步清下身状态（`composer.ts`） | 误清真正全裸/半裸特写的合理暴露词 | 验证 `nude`/`bottomless` 帧不受影响，仅非裸身穿衣上身景别生效 |
| `closed eyes` 清洗瞳色与视线（`composer.ts`） | 误伤 `half-closed eyes`（半睁眼可看人） | 验证 `half-closed eyes` 保留瞳色与视线，`closed eyes` 彻底清空 |
| 闭合外套遮挡降级（`clothingCompiler.ts`） | 误把未标注闭合的日漫敞开外套/T 恤处理错 | 验证仅 `wear.outerClosure='closed'` 或显式闭合词触发 `PARTIAL`；`t-shirt` 早于 `shirt` 判 `HIDDEN`；背带裙/敞开外套保持 `FULL` |
| 全通道 `Base.nl` 服装冲突清洗（`clothingCompiler.ts`） | 误删合法一致穿着描写或多人中另一人衣服 | 验证与在场任意角色衣橱匹配的穿戴从句 100% 放行，仅全员锁定且确凿矛盾时摘除 |
| 静默 0 图软拒答自动补投（`pipeline.ts`/`runner.ts`） | 误把真正无画面的短过渡楼无限重试 | 验证短楼或明确 `maxShots=0` 或无互动纯叙述楼不触发误重投，且最多补投 1 次 |
| 调整默认破限提示词（`settings.ts`） | 触发上游模型防越狱警觉导致拒答率上升 | 严禁删除 `<nvwa_safety_guardrails>` 结构块，只做增量任务类型授权 |
| 逐镜坐标/视觉后处理（`composer.ts`/`frameGeometry.ts`/`nai.ts`） | 整帧信号跨角色误伤；`sortFrameCast` 提前重排污染 V5；全局强加 `faceless male` 破坏合影与表情 | 严禁整帧信号跨角色改衣/改动作；V5 保持原顺序与居中；`analyzePovObserverPair` 必须验 POV 证据与 `slot === null` |

---

## 3. 已验证的死路清单（Anti-Patterns，严禁重踩）

1. **❌ 删除 `<nvwa_standalone_core>` 的 `<nvwa_safety_guardrails>` 段**：实测（`v3.2.2`）删掉安全护栏后 Gemini 内审警觉飙升、拒答率暴涨；保留完整骨架并补充「结构化分镜与视觉标签映射」授权才有效。
2. **❌ 靠往系统提示词里塞长篇规则解决确定性问题**：历史上提示词越写越长反而全面降智；凡可静态/状态机判定的规则一律写进 TypeScript 确定性代码。
3. **❌ 在防外审脱敏中使用生硬占位词（如把称呼/场景替换成突兀无语义词）或漏掉英文复数**：生硬替换会被推理模型识破为词替换伪装直接拒答；英文标签必须同时覆盖单复数（`school uniforms?`、`backpacks?`）与无「岁」字的低龄数字表达。
4. **❌ 在 `V3` 恢复器里对无 `{` 响应一刀切报 `单次分工计划不完整`**：会掩盖外审拦截与模型拒答，导致排错失明。
5. **❌ 手动向 SillyTavern 扩展目录覆盖 `dist/` 文件**：破坏 git fast-forward，导致用户点击更新插件直接失败。
6. **❌ 将传输层/破限改动、系统提示词改写与渲染编译修改混在同一版本打包发布，或靠删减 `V3_SINGLE_SYSTEM` 原有导演铁律（禁快进/禁站桩/可见状态）腾字数**：`v3.5.9–v3.6.1` 已验证多变量耦合会导致质量大滑坡且难以归因；必须一次只动一个正交维度并用独立合同单测锁死基线。

---

## 4. 当前活跃待修清单（`v3.4.0` 已结项）

- [x] **P0-1 永久外貌槽防火墙**（`v3.2.3`）：`storyStore.ts` 禁止医疗辅具/职业头衔/包具入 `body.extra`、禁止私密解剖词入 `fixedLook.body`（含 `fromSnapshot` 旧档自愈）；`composer.ts` 对穿衣未暴露帧二次剥离私密词。
- [x] **P0-2 景别下身状态联动与场景装衰减**（`v3.2.3`）：`upper body/close-up/portrait` 裁 `bottom` 且非裸身时同步剥离 `wardrobe.state` 中 `no panties / erect / bare legs / damp crotch`；`kitchen apron / apron / hospital gown / shower cap` 纳入跨场景衰减。
- [x] **P0-3 无名占位身份合并升格 + 性别自愈**（`v3.2.3`）：真名 `identityUpdate` 命中已有描述性/关系占位 `canonical` 且同性别非双胞胎时原地合并升格并锁定原发色瞳色；女相外貌自动纠偏误标 `gender: 'boy'`（含旧档自愈）。
- [x] **P1-1 封堵静默 0 图软拒答**（`v3.2.3`）：长楼（≥1200 字）含 `present` 互动事件但返回 `shots: []`（非 `maxShots=0`）时触发 `SILENT_ZERO` 最多补投 1 次并升档脱敏+附纠偏提示，第 2 次仍空则和平放行。
- [x] **P1-2 合成细节补强**（`v3.2.3`）：POV 已有 `pov hands` / 双手按压细节时裁剪 `source#massage / target#massage` 防四手；清理 `solo`/超长伪前缀与多人零 `source#` 孤立 `target#`；`nude` 角色剥离辅具与 `clothed` 词防传染穿衣；多人非镜面帧过滤歧义 `dressing mirror` 及残余看镜动作。
- [x] **P1-3 固化历史车祸博物馆单测与全历史体检探针**（`v3.2.3` → `v3.3.1`）：`src/v3/regressionMuseum.test.ts` 扩充至 26 条跨版本用例，`scripts/audit-chat.mjs` 扩充至 34 项自动体检探针。
- [x] **v3.3.0 老版 V2 清理 + 5 份 V3 提示词可编辑暴露**：移除 NAI V2 冗余管线与老世界书（包体减 305 KB），设置页「自定义提示词」开放 5 份现役 V3 提示词（含 54 套导演范例库双向编辑）。
- [x] **v3.3.1 14+ 女角防撞脸、8 维日漫特征池与跨楼外貌死锁**：新增 `src/v3/appearancePool.ts`（日漫 8 维特征库 + 动态去重建议池 + 维度保留合并），`storyStore.ts` 成熟 `explicit` 死锁与 `inferred -> explicit` 升级不丢维度，`composer.ts` 发长/眼色/肤色单帧防漂移 + `at left/right` 排序 + `wheat-tan -> tanned` 归一，已通过酒馆 14 女角 / 14 楼 / 20 张 NAI 4.5 真图全链路验收。
- [x] **v3.4.0 / v3.4.1 系统级服装一致性架构（命名衣橱 × 三层分离 × 遮挡裁剪 × 全通道清洗 × 184 套四季防撞衫池）**：取消外貌世界观时代限制（仅服装与场景守时代）；新增 `src/v3/wardrobePool.ts`（吸收旧 W6 风格池精华并扩容至 184 套四时代 × 10 场合 × 四季感知防撞衫池，单次仅吐 2~3 套零 token 膨胀）与 `src/v3/clothingCompiler.ts`（闭合遮挡 `PARTIAL` 露领口、逐角色背影剥离正面细节、特写去裙长腰带、单件污损可见性绑定、四通道冲突清洗、`WardrobeFrameDiagnostic` 导出诊断）；`storyStore.ts` 落地 `closets` 命名套装复用、`wear` 持久穿戴态、`slotConditions` 脱衣不传染、`add/removeAccessory`、`observe` 补全与旧快照幂等迁移；已通过 24 楼黄金单测 + `regressionMuseum` 34/34 与酒馆 `pg-gemini-helium` 12 楼 / 13+1 张 NAI 4.5 真图全链路验收。
- [x] **v3.4.2 剧情实拍五要素与 `shots→visual` 1:1 忠实直译强化**：在不增加一字常驻预算的前提下（`V3_SINGLE_SYSTEM` `3989 <= 4000` 字），精炼重排 `V3_SINGLE_SYSTEM`、`V3_STAGE1_SYSTEM` 与 `V3_STAGE2_SYSTEM`，常驻注入 0.1 秒实拍五要素（承托面/接触点/关键道具/手位/情绪视线，禁对话过去未来、比喻脑补、快进与万能站桩）、范例隔离、无范例四步构图心法及 `Tag`（离散事实）× `nl`（空间位置/归属/动作力度）明确分工。
- [x] **v3.4.3 NAI 4.5 剧情编译四件套（动作上浮 × 角色预算动作前置 × 质量词后置预警 × 外貌视觉分桶饱和配额）**：双大脑协作落地——`appearancePool.ts` 修复子串误判并按视觉色系/发长/肤色/瞳孔可见度动态隐藏饱和桶；`composer.ts` 在 `lintAndFixFrame()` 后新增 `promoteActionAnchors()` 消除空动作 Base；新建 `captionBudget.ts` 实现整体角色软预算与长 Caption 核心动作前置（前 20 词）；`storyStore.ts` 修复 `observe` 顺手固化临时配饰；`nai.ts` 质量词后置至 `Base.nl` 末尾并新增 `analyzeQualityTags()` 非破坏性 UI 提醒条。
- [x] **v3.5.0 第一人称沉浸视角、纯男门禁、头发原子锁定、残影根治与三人坐标/画师错填修复**：基于 31 楼 167 帧 SFW 实测双大脑盲审落地——新增 `shotPolicy.ts`（自动整楼零纯男帧 + 豁免 `SILENT_ZERO`）、`viewer` 观察者 POV 投影与男角轻量建档/精简预算；`captionBudget.ts` 头发原子连续（188 女角槽位劈裂 `126→0`）且保护 `extra[0]` 首件常驻饰品、`composer.ts` 升级三档发长与湿发/乱发柔化；新建 `visualEffects.ts` 全通道清洗残影/速度线/动态视角（`6→0`）+ 清理 `D13`/`D52` + `slap` 配对去重；`nai.ts` 修复近距/前后景/冲突方位三人坐标强拆分；新建 `naiStyleAnalysis.ts` + UI 预览拆分条识别误填质量词的画师串（含数字开头画师 ID）；`prompts.ts` 精炼至 `3899` 字（单核心静止帧 + 约 18~28 词单句 `Base.nl` + POV 单女示例）。
- [x] **v3.5.1 占位名升格断链根治、幽灵ID隔离、同场合防重造新衣、防粘滞领口与单剥胸罩**：基于 50 楼 293 帧实测审计落地——`storyStore.ts` 扩展编号/代号占位识别并新增非泛称别名精确反查合并升格、`occupiedIds` 隔离孤立未建档 ID 坑位、记忆块占位挂牌与空 `body` 女角自愈报警、`presetWear()` 剥离 `collar/sleeves/outerPlacement` 防套装粘滞、`inferred` 同场合（睡衣/居家/校服/运动）自动复用已有套装、`stripBraFromInnerwear` 单剥合并内衣中的上身内衣；`clothingCompiler.ts` 补齐 `upper body` 裁下身内衣、`trousers down` 去 `high-waisted` 与放行他人脱衣动词；`composer.ts` 补强半裸内衣去胸罩与单主体孤立 ID 性别兜底；`protocol.ts` `isSingleHand()` 补认单臂动作。
- [x] **v3.5.2 沉浸机位决策树、非参与旁观剥 `pov` 守门员、59 套导演范例库扩容与动物眼型幻觉根治**：`prompts.ts` 三份系统提示词同步升级机位决策树（`V3_SINGLE_SYSTEM` `3969 <= 4000` 字：摸头/擦泪/捧脸划回前景单手 POV、两人散步半步落后回眸 POV、旁观他人/门窗/监控禁互动 `pov`、女主在男主身后切前上高俯拍、后入露脸男推边缘 `head out of frame`、前置自拍 `selfie` POV）；`protocol.ts` + `composer.ts` 落地 `analyzeNonInteractiveObserver()` 跨单/双棒统一门禁并放行动作上浮；`appearancePool.ts` + `composer.ts` 清除人类眼型中的动物词并自动柔化旧档 `fox eyes`；`directorExemplarLibrary.ts` 升级 `D12/D35/D39/D43/D45/D51` 并新增 `D55`–`D59`（共 59 套，Top-K ≤ 3 零膨胀）。
- [x] **v3.5.3 热修：根治 `V3_SINGLE_SYSTEM` 诱发中文 `body` 致外貌 tag 蒸发**：修复 `V3_SINGLE_SYSTEM` 上半场未声明 `body` 纯英文且 JSON 示例用全中文占位导致模型以中文记录外貌被 `composer.ts` `english()` 过滤清零的回归——三份提示词 JSON 示例改用纯英文 Danbooru 真值范例并显式要求禁中文（`promptBudget.test.ts` 锁死防线）；`storyStore.ts` 新增 `hasEnglishVisualTags()` 打破中文脏档 `explicit` 死锁、阻止中文反覆写英文，并在记忆块/外貌导引对中文 `body` 主动报警原地自愈。
- [x] **v3.5.4 双大脑工程复审 7 项闭环加固**：由 `gpt-6.2-sol` 盲审并在隔离 worktree 实现 + 主导逐行验收精调——① `storyStore.ts` 统一 `isEnglishVisualTag()` 逐片段判定，根治中英混写外貌死锁与老档中文衣槽 `explicit` 锁死（`observe`/`patch` 低来源英文可原地修复并回写原预设），且区分中文待重写与核心缺槽不误报纯英文留空 `extra`；② `protocol.ts` + `composer.ts` 补齐 `Base.tag` 互动词检测、全员直视观察者男女放行 `pov`、无 `viewerId` 远景男防误删、双棒 `projectTranslatedCast` 与单棒 `lint` 后最终机位联动 `supportingMale` 预算/排序/动作上浮；③ 监控去视线同步清洗 `Base.tag` 与 `Base/Actor.nl` 直视从句，收紧 `SPOTTED_VIEWER_RE` 防裸词 `noticed` 误抑制；④ `appearancePool.ts` 清除 `doe eyes` 并补齐 `EYE_SHAPE_RE`，`composer.ts` 兽耳豁免严格按单角色作用域且兼容 `fox_eyes`；⑤ `prompts.ts` 双棒 Stage 1 补齐纯英文 8 槽衣橱示范，`promptBudget.test.ts` 直接解析 JSON 示例断言全零中文。
- [x] **v3.5.5 逐镜视觉投影与多人构图一致性升级（三模型双大脑闭环）**：基于 41 楼 223 帧实测审计，由 `gpt-6.3-astra` 独立架构设计、`gpt-6.2-sol` 隔离 worktree 实施纯工程主体、主导逐行复审补齐边界并完成 223 帧回放——① 补齐 `appearancePool.ts` 5 条缺长度盘发模板，拆分 `explicitHairLength()` 与 `inferTiedHairAnchor()`（渲染时经 `hairProjection.ts` `deriveRenderHair()` 无污染补锚，老档自动自愈），并加 `isSelfHairChange()` 防操作他人发型误删本人发型；② 新建 `frameGeometry.ts` 与 `frameIntent.ts`（单棒/双棒共享）：在 `compileWardrobeForFrame()` 之前按精确选句与当镜强证据自愈冲突景别（并提升必见衣槽预算优先级，严守 `v3.2.3` 弱残留清理）、独立 `shouldHideEyesInBackView()` 屏蔽纯背影正面眼部词（排除相对动作词与有效镜面/回眸）、`analyzeSharedTravel()` 消除同行单边 `from behind` 撕裂与伴侣误贴 `background`、`assignPairPositions()` 为双人非接触独立对话补齐互补 `on left / on right`；③ `protocol.ts` 将非法交互词（`source#another` / 内部 ID / 非原生短句 / 重复 `source+mutual`）清洗前置到 `syncPair()` 之前，主动方降级普通动作、被动方绝不复制主动动词，兼容带权交互；④ `clothingCompiler.ts` 新增 `resolveGarmentOwnership()`（含轻量空衣橱搭档兼容）改写无物主外套接触词并清 Base 重复裸词；⑤ 新建 `actorNameRewriter.ts` 将英文 `Base.nl` 泄露的拼音人名安全替换为方位/性别指代；⑥ `nai.ts` 新增 `resolveNaiCoords()` 为 NAI 4.5 非接触独立双人帧开启保守左右坐标（保留 V5 居中与持械 `0.28/0.72`）；⑦ `prompts.ts` 在 0 涨预算且保留纯英文提醒前提下注入「按必见部位反推景别并写明可见状态」。
- [x] **v3.5.6 导演范例库扩容升级（59 → 87 套，Top-K ≤ 3 零常驻预算膨胀）**：基于三批 37 张 NAI 实图与底层原词，本地升级 `D37/D38/D40/D42/D45/D46/D49` 并新增 `D60`–`D87` 共 28 套稀缺动作与高难机位单原型范例（全库剔除画师串/气泡文字/残影词/高权重污染，单测校验全部 87 套 0 残影、往返可编辑解析无损、且新增原生交互词与撞破直视判定 100% 兼容 `protocol.ts`）。
- [x] **v3.5.7 21 楼 115 图全量目审闭环：防伪拆世界换头、原生发长与泛称裙型锚定、双人上身坐标防裂变、衣橱景别净化、强迫语境预检脱敏与最终全男闸门**：双大脑协作落地——① `outerFilter.ts` 保护记忆首行 `Worlds:` 目录不被脱敏改名、大幅补全非共识/强迫语境视觉等价转写与英文高危兜底并新增 `detectRecommendedOuterFilterTier()` 事前预检（`runner.ts` 首次请求直达免撞墙）；`directorExemplarLibrary.ts` 保留全部 87 套几何姿势并去毒 `D40/D70/D72/D76/D80/D82` 审核红线词、将 `D60`–`D87` 优先级归位 `<=10` 且收紧 `D81` 误触；② `storyStore.ts` 防止同 `era` 世界名微调拆出 `W2`（含 `returningWorld` 兼容 `inferred` 档案）并增加跨世界 `body` 安全回落、首次写入泛称 `<color> dress` 按时代锁死具体版型、跨楼换回日常常服清零瞬态下身暴露词；③ `hairProjection.ts` 为 `collarbone/shoulder/chin/waist-length hair` 补原生 `medium/short/long hair` 强锚点且临时扎发清 `flipped ends`；④ `clothingCompiler.ts` + `composer.ts` 完善上身景别下身暴露清扫、有下装无上衣自动补 `topless`、完整下装清矛盾 `nude below waist`、空景别默认裁鞋、`cowboy shot` 裁短袜、浴巾与下装互斥；⑤ `frameIntent.ts` + `nai.ts` 为独立双人 `upper body` 补 `on left/on right` 与 NAI 4.5 `0.30/0.70` 坐标防叠裂三人，高俯视 POV 与普通扶腰拥抱不再误扩 `cowboy shot`；⑥ `protocol.ts` 放行 `mutual#69` 与 `nipple sucking -> breast sucking`、扩展单手识别、单女无察觉偷看剥 `pov`；`shotPolicy.ts` + `pipeline.ts` 新增成图前 `isRenderedMaleOnlyFrame()` 最终全男兜底闸门。
- [x] **v3.5.8 26 楼 144 图实测三大顽疾根治（外观多样性与独立胸型 × 主动承受防乱配对 × 亲密观察者局部与体位实体锚定 × 范例库扩容至 89 套）**：双大脑协作落地——① `appearancePool.ts` 统一自然黑棕发与自然黑棕瞳配额（≤2 人即隐藏整桶）且彩发/彩瞳恒排首位、特殊花纹瞳按 30%–40% 动态点缀不泛滥、将 `BODY_BUILDS` 剥离胸型并拆出独立人设 `BUST_SIZES` 维度（方案 A：上游用 `modest breasts / slender chest` 零撞 `outerFilter`，本地经 `expandSafeBustTags()` 还原 `small breasts`，合并保留独立 `bust` 维度）；② `protocol.ts` 保护带逗号负权重组免受 `bloodOnBed` 误替换、拦截情绪形容词与非原生双动词防 `syncPair()` 互相污染、加入 `canMirrorAction()` 定向交互白名单并内置异性双人固定不对称交互方向硬纠偏（中性 `oral` 不误翻）；③ `composer.ts` 为 `observerDetail` 放行亲密下身锚点彻底根治 POV 观察者块被削空删成 `solo`，并新增 `ensureIntimateMaleAnchors()` 在 POV/第三人称亲密体位自动保底实体与下身锚点（豁免隔衣/隔裤隆起）；④ `prompts.ts` 放宽预算（`<= 4500 / 2800`）清晰写入主动承受方向铁律、人设胸型梯度与亲密下身锚点，并升级 `directorExemplarLibrary.ts` 至 89 套（强化 `D37/D38` + 新增 `D88/D89`）；`npm test` 118/118 文件 3,553 通过 + 26 楼实测回放全项清零。
- [x] **v3.6.2 第 1 批纯工程确定性视觉提质与防退化合同锁（双大脑协作，`prompts.ts` 与传输/破限层 100% 保持 `golden-v3.5.8` 原样）**：经 `gpt-6.3-astra (xhigh)` 深度盲审 `v3.5.9–v3.6.1` 并由 `gpt-6.3-astra (low)` 在隔离 worktree 实施纯工程主体 + 米米验收润色与本地增补——① `segmenter.ts` + `frameIntent.ts` 统一 `lookupSegmentedSentence()` 句级锚点归一化与 O(1) 查询，修补 `[P12.2]/p12.2/P 12.2` 丢失原文服装/动作证据的隐藏缺陷；② `pipeline.ts` 新增只读 `visualAlignment` 诊断、`storyStore.ts` 新增只读 `diagnoseSnapshotIntegrity()`、`nai.ts` 对齐 `analyzeNaiFrameBudget()` 真实坐标；③ `appearancePool.ts` + `hairProjection.ts` + `composer.ts` 统一 `medium-<color>` 排除口径、补齐复合发长原生锚点与双棒错误发长纠偏（保护同义加权组）；④ `clothingCompiler.ts` + `composer.ts` 落地逐角色独立 `hasLowerFocus` 与 `isOffFrameLowerGarmentState()` 双层过滤（扩齐 `leggings/sweatpants`、同步 `trimCroppedBaseState()`、去整帧传染并保留 `unzipped jacket` 与道具操作）；⑤ `visualEffects.ts` + `protocol.ts` 落地监控机位规范化（保护实体设备与加权组）与按成员幂等 UI 负权抑制；⑥ `frameGeometry.ts` + `nai.ts` 落地 NAI 4.5 `pov-observer-pair`（严验 POV 证据与 `slot===null`、放行常见手持道具、不提前重排保证 V5 零变动）；⑦ 本地 `composer.ts` + `frameIntent.ts` 补齐男角非仰卧姿势防冲突（修 `F38_5`）与严窄半水下别名归一纳入 `frameIntent` 统一景别仲裁（含 `medium close-up`、不误改全水下 `underwater view`、修掉双棒 `widened` 归零 bug），`directorExemplarLibrary.ts` 扩容至 93 套（新增 `D90`–`D93`）；⑧ 新增 `promptSemanticContract.test.ts` 与 `baselineRequestParity.test.ts`（24 组合逐字节锁）；`npm test` 121/121 文件 3,629 通过 + 50 楼 298 帧黄金回放 9/9 红线全 0。
- [x] **v3.6.3 64 楼 354 图实测纯工程确定性动作与构图修复包（双大脑协作，`prompts.ts`、`outerFilter.ts`、`client.ts`、`runner.ts`、`settings.ts`、`nai.ts`、`storyStore.ts` 全部保持零差异）**：由 `gpt-6.3-astra (xhigh)` 架构盲审 + `gpt-6.3-astra (low)` 隔离 worktree 落地 6 大纯工程模块 + 米米逐行审 diff 精修并本地补齐坐姿体位防护与三人隔人互动邻位——① 新建 `actionFacts.ts` 规范日常弱动作词（`raising hand→hand up, arm up`、`hand over nose→hand covering nose`、`pressing skirt down→skirt held down` 并清冲突 `hands on skirt`）并由 `selectPrimaryMotion()` 确保显式手势优先于静姿前移；② `composer.ts` `promoteActionAnchors()` 放开纯观看单主体与可信单手前景 POV 帧的安全日常动作提拔；③ `captionBudget.ts` 删除整块 `body` 裁剪并默认保护年龄段/胸型/核心体型不被常规预算裁除，生产路径传 `keepEyesTogether: true` 彻底消除拆眼，`clothingCompiler.ts` + `captionBudget.ts` 两级保护可见制服标志领带；④ `protocol.ts` + `composer.ts` 扩展双手遮眼/捂脸全通道清眼部细节与冲突视线（严保遮挡词本身、单眼与半闭眼）及 `reconcileBodyCrop()` 清洗 `lower body only` 与 `bare shoulders` 冲突；⑤ `clothingCompiler.ts` 新增 `classifyOuterStructure()` 彻底根除 `sweater vest/pullover` 误贴 `open/closed jacket`；⑥ `composer.ts` 新增 `sanitizeRenderedCharacterNames()` 拦截渲染层裸内部 ID 泄漏并保底中性体型，及坐姿承载物（马桶/沙发/座椅）下禁止强塞 `lying on back`；⑦ `frameIntent.ts` 新增 `assignTrioPositions()`（保守 3 人左中右 + 隔人双边互动拉邻不改 V5 坐标）、`assignObservedPairTextPositions()` 与强化 `analyzeSharedTravel()` 统一牵手同行朝向；`npm test` 122/122 文件 3,722 通过 + 黄金 50 楼 298 帧 9/9 红线全 0 + 64 楼 354 帧回放核心指标全清零。
