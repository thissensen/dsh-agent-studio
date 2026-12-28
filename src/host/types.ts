/**
 * 项目内的共享类型：配置领域模型 + 用到的宿主上下文形状。
 *
 * 宿主（cordis / dsh-*）的类型声明从 0.1.7 起随包发布，但本项目**不直接 import 它们的
 * 类型**（那会把插件与平台包的类型入口绑死，而两边的解析路径在 link 装法下未必一致）。
 * 这里只声明**本项目实际用到的成员**，够用即可、不追全量；写之前一律去
 * `<DSH 安装目录>/node_modules/@deepseek-ai/` 的源码注册处核对（规范第 60 条）。
 *
 * @module dsh-agent-studio/host-types
 */

// ── 配置领域模型（settings 命名空间 `agent-studio` 的形态）─────────────────────

/**
 * 子代理的后台模式：映射到派活语义。仅被当子代理时生效。
 *
 * 现行语义是两档：`always-background` = 不阻塞派活方、`foreground` = 派活方当场阻塞等结果。
 * `model-decides` 只剩**兼容读入**：schema 必须认它——schemastery 的 union 遇到列表外的值
 * 直接抛 ValidationError，一个老值就能让整条 row 失效；读出时由 `readConfig()` 归一成
 * `always-background`，界面只给两档。
 */
export type BackgroundMode = 'always-background' | 'foreground' | 'model-decides'

/** 段配置：`name` 对应平台的 section 名；带 `text` 的是自定义段。 */
export interface SectionConfig {
    name?: string
    enabled?: boolean
    text?: string
}

/** 模型路由：provider 与 model 成对给；缺省 = 继承会话。 */
export interface ModelConfig {
    provider?: string
    model?: string
    reasoningEffort?: string
}

/** 一个代理。 */
export interface AgentConfig {
    id?: string
    name?: string
    note?: string
    model?: ModelConfig
    /** 每个候选各自的重试上限（自动降级用；默认 5，与平台默认对齐）。 */
    maxRetries?: number
    /** 备用候选（有序）：主选失败后依次顶上。空 = 自动降级不接管。 */
    fallbacks?: ModelConfig[]
    background?: BackgroundMode
    promptSets?: string[]
    toolSets?: string[]
    skillSets?: string[]
    children?: string[]
}

/** 提示词集。 */
export interface PromptSetConfig {
    id?: string
    name?: string
    note?: string
    sections?: SectionConfig[]
}

/** 工具集。 */
export interface ToolSetConfig {
    id?: string
    name?: string
    note?: string
    tools?: string[]
}

/** 技能集：勾选的 skill 名单。 */
export interface SkillSetConfig {
    id?: string
    name?: string
    note?: string
    skills?: string[]
}

/** 预设 → 主代理的绑定。 */
export interface PresetBinding {
    presetId?: string
    agentId?: string
}

export interface BindingsConfig {
    presets?: PresetBinding[]
}

/**
 * 一条构成声明里的 row（预设的 `plugins` 元素）。
 *
 * **这是平台的 `EntryOptions`**（`cordis-plugin-loader`），本插件只声明用到的几个键。
 * `disabled` 可能是布尔（写死的开关），也可能是**表达式节点** `{ __jsExpr: 源码 }`
 * ——形状就是 `!!js` 标量在 YAML 里的写法，`isJsExpr()` 靠 `'__jsExpr' in value` 认它。
 */
export interface PresetPluginRow {
    id?: string
    name?: string
    config?: unknown
    disabled?: boolean | { __jsExpr: string }
    group?: boolean
    isolate?: unknown
    [key: string]: unknown
}

/**
 * 本插件建出来的预设。
 *
 * 0.1.7 起平台把预设从「目录里的文件」改成「插件声明」（`agentPresets.register(definition)`），
 * 而**注册是运行时的、不落盘**——同一个插件在下次启动时只是又一次被装配，注册全都消失。
 * 所以本插件把定义存进**自己的配置**（平台负责落盘），启动时照着重新注册；
 * 「可删」的判据就是「定义在这份清单里」（注销器只在本进程活着，重启后由这份清单补出）。
 *
 * **存的是 YAML 文本，不是解析好的对象**（2026-09-24 真机实测）：平台的
 * `settings` 写入通道在重建 volatile 配置时会把 `!!js` 表达式**求值成普通值**
 * （磁盘上留下 `disabled: true`），于是「按平台 / 环境开合」的语义会在新建那一刻被固化。
 * 文本是惰性的、不会被求值，读出来再解析即可原样还原表达式节点——这份文本用的就是平台
 * 自己的 entry-list 方言（`!!js` 标量），与 `readDocument()` 给的形态同源。
 */
export interface PresetDefinitionConfig {
    id?: string
    name?: string
    description?: string
    /** 构成声明（entry-list YAML 文本；`plugins` 数组那一份）。 */
    presetYaml?: string
}

/**
 * 插件配置。
 *
 * 字段全部可选：读取时 schema 的 `.default()` 会补值，但**写入端点的部分键**
 * （没发某个键的调用方）确实可能是 undefined——「不发 = 这一项不参与写入」，
 * 所以类型必须如实反映。
 */
export interface StudioConfig {
    version?: number
    /**
     * 本插件建出来的预设（定义原文；启动时照它重新注册，见 `PresetDefinitionConfig`）。
     *
     * 类型是定义对象——但**旧盘上的数据可能是字符串 id**（那时预设是平台目录里的文件，
     * 这里只记来源标记）。schema 认那种形态只为「旧配置不至于让整条 row 失效」，读出时由
     * `readConfig()` 归一成 `{ id }`；它没有构成声明、因而注册不了（见 `PresetDefinitionSchema`）。
     */
    createdPresets?: PresetDefinitionConfig[]
    agents?: AgentConfig[]
    promptSets?: PromptSetConfig[]
    toolSets?: ToolSetConfig[]
    skillSets?: SkillSetConfig[]
    runtimeContextOff?: string[]
    bindings?: BindingsConfig
    /**
     * 面板是否挂到平台主页面：界面偏好，不是池（不进三池那套装载 / 投递语义）。
     *
     * 关掉后 `main` 与 `sidebar.panellist` 两条槽位一起注销：左栏入口与主页面那一页一起
     * 消失（主区退回会话页），设置页那一节始终在——不想在左栏和主页面看见它、但仍要能
     * 从设置里进去改配置，是这条开关存在的理由。默认 true（老盘没有这个键时按 true 读）。
     */
    mountMainPage?: boolean
    /**
     * PTC 模式下把 `run_code` 的程序预算抬到平台计时器上限（默认开）。
     *
     * 界面偏好、不是池：改成即时落盘、不进面板草稿——它一改就得立刻作用到进程里的运行时
     * （见 `ptc-budget.ts`）。
     */
    ptcBreakLimit?: boolean
}

// ── 宿主 ────────────────────────────────────────────────────────────────────

/** 宿主 logger（cordis logger 的子集；各项都可能是可选方法）。 */
export interface Logger {
    info?(...args: unknown[]): void
    warn?(...args: unknown[]): void
    error?(...args: unknown[]): void
    debug?(...args: unknown[]): void
}

/**
 * 本插件自造的配置作用域（`index.ts` 里构造）。
 *
 * 读的那一半解包平台交进来的 config；写的那一半把 patch 交回平台的 `settings` 服务。
 * 三层（生效 / 派活 / 降级）与 HTTP 端点只认这个接口，跟平台实现的换法解耦。
 */
export interface SettingsScope {
    get(): StudioConfig
    update(patch: unknown): Promise<void>
}

/**
 * 平台的 `settings` 服务（实现是 `SettingsForms`）。只声明本项目用到的成员。
 *
 * `ns` 是 profile entry id（就是 `SETTINGS_NAMESPACE`）。合并语义：对象递归、
 * **数组整体替换**、`undefined` 跳过 ⇒ 可增删的集合一律用数组（见 `config.ts`）。
 */
export interface SettingsService {
    update(ns: string, patch: object, expectedRevision?: number): Promise<void>
    [key: string]: unknown
}

/** PTC 运行时里要读写的两个数字。 */
export interface PtcBudgetConfigLike {
    timeoutMs: number
    maxTimeoutMs: number
}

/** 平台 PTC 运行时服务里本插件用到的面（`config` 是非公开的实例字段）。 */
export interface PtcRuntimeService {
    readonly config?: PtcBudgetConfigLike
}

/**
 * 平台的 `llm` 服务（实现是 `LlmRuntime`）。只声明本插件用到的成员。
 *
 * 中转层要的不止「列模型」：`registerAdapter()` 拿虚拟 provider、`resolveModelInfo()`
 * 读候选的真实元数据、`stream()` 把这次调用转给内层候选。返回值一律 `unknown`：
 * 平台会把它自己校验过一遍再交给上层（`normalizeModelInfo`），这里再抄一套类型只会漂移。
 */
export interface LlmService {
    /** 注册 provider 路由；返回的 handle 随注册方 fiber 卸载自动释放。 */
    registerAdapter(providers: string[], adapter: unknown): unknown
    /** 发起一次模型调用（公开入口，走 `llm/stream` 瀑布）。 */
    stream(options: unknown): AsyncIterable<unknown>
    /** 解析一个确切 provider/model 的元数据（上下文窗口、输入模态、推理档位）。 */
    resolveModelInfo(provider: string, model: string, signal?: AbortSignal): Promise<unknown>
    listProviders(): { id: string; name: string }[]
    listModels(provider: string): Promise<unknown[]>
}

/** 平台的 `sessions` 服务：按会话 id 取还活着的会话。 */
export interface SessionsService {
    get(id: string): SessionLike | undefined
}

/**
 * 平台的一条会话（`dsh-session` 的 `Session`）。只声明中转层用到的成员。
 *
 * `append()` 写 surface 事件（`user/message` 这类进上下文的事件）**必须**带 `surfaceOp`，
 * 缺了直接抛（`dsh-session/src/surface.ts:297-300`）。
 */
export interface SessionLike {
    id: string
    append(type: string, data: unknown, opts?: { surfaceOp?: 'append' | 'replace' }): unknown
    /**
     * 已落盘的请求头；`config` 是这次请求实际走的 provider/model（`reasoningEffort` 可空）。
     *
     * 中转层用它判断这次请求是不是还走中转（平台 `request/header` 的实际路由，坑 74）。
     * 派活层**不**读它：继承型子代理的主候选取父 Agent 的 `model.current()`（已选未发的路由优先）。
     */
    requestHeader?(): { config?: { provider?: string; model?: string; reasoningEffort?: string } } | undefined
}

/**
 * 插件所在的 context。
 *
 * `[key: string]: unknown` 让各文件能就地断言自己用到的宿主细节（比如 `tools`
 * 的方法形状），不把整个宿主契约摊到这个文件里。
 */
export interface Ctx {
    logger?: Logger
    get?<T = unknown>(name: string): T
    /**
     * 注册事件监听。`options.prepend` 把监听器排到链首——瀑布事件里谁在前谁先拿决策权，
     * 自动降级要靠它抢在内置重试（`dsh-llm-retry`）之前；`options.global` 让会话级事件
     * （`session/disposed` 等）连别的插件建的会话也一起报上来。
     */
    on(event: string, handler: (...args: unknown[]) => void, options?: { prepend?: boolean; global?: boolean }): void
    /**
     * cordis 的生命周期挂载点（`Context extends Pick<Fiber,'effect'>`）：回调里返回一个清理函数，
     * 插件卸载时按逆序执行。用法照平台：`effect(() => { …; return dispose })`。
     */
    effect?(execute: () => () => void, label?: string): unknown
    inject(names: string[], callback: (ctx: Ctx) => void): void
    settings?: SettingsService
    tools?: unknown
    webServer?: unknown
    /** 命令行侧的 web 启动服务；信任主机清单在它的 `trustedHosts` 上。 */
    webStartup?: unknown
    subagents?: unknown
    /**
     * PTC 运行时服务（`ptc-budget.ts` 那条**独占** inject 的对象）。平台只在 PTC 组合里提供它，
     * 缺席 = 这个 profile 没有 PTC，预算那段逻辑整段静默缺席。
     */
    readonly ptcRuntime?: PtcRuntimeService
    fiber?: unknown
    [key: string]: unknown
}
