/**
 * 装配期观察：记录每个 agent 实际拿到了什么。
 *
 * 这一层**只读**——它不改段、不改工具，只把观察到的事实留下来，为面板提供
 * 「当前生效面」。之所以先做它：
 *
 *  - 它是设计决策「未配置的预设如实回显平台当前实际投递的内容」的数据来源；
 *  - 它同时是「生效工具面预览」的来源——两个功能共用同一份观察结果；
 *  - 不改行为，所以可以独立上线并验证，出问题也不影响用户。
 *
 * 观察点有两个，对应模型实际看到的两样东西：
 *
 *  1. `system-prompt/assemble` —— 记下**平台全量的段清单**：handler 的第一个参数
 *     `assembly` 就是进瀑布前的那一份，本插件与其他插件的段改写都发生在它之后。
 *     取它而不是瀑布走完的 `result.sections`——改写后的清单只含真正投递的段，
 *     被本插件排除的段不在里面，面板就认不出「这条是平台预设、只是被我关掉了」。
 *     注意段已**求值**（`text` 函数已被 `assemble()` 调用过），且 `order` 字段已被丢弃，
 *     只剩数组顺序——这正是平台原顺序。
 *
 *  2. `ctx.tools.getAll(scope)` —— 该 agent 所选工具根上的条目名。0.3 起这是唯一一份公有的
 *     工具名读法（旧的 `view()` 不存在了）。它只是装配期的一份**副本**：`getAll` 只列「某个
 *     根」的条目（PTC 根只有 `run_code` 一条），所以候选全集要再并上未作用域根与注册记账
 *     （见 `readToolNameUniverse`）。工具候选的权威来源仍是 `/tools` 实时端点（预设注册即
 *     激活，面板打开就能读），这里留的那份给缓存与回退用（见 `api.ts` 的 `collectLiveTools`）。
 *
 * 观察结果按会话 id 存在内存里，带上限，避免长会话把内存吃掉。
 *
 * @module dsh-agent-studio/observe
 */

import { registeredToolNameList } from './attribution.js'
import { rememberPresetObservation } from './cache.js'
import { resolvePresetId } from './preset.js'

import type { Ctx, Logger } from './types.js'

/** 最多保留多少个会话的观察结果。超出后丢弃最早记录的那个。 */
const MAX_TRACKED_SESSIONS = 50

/** 一段被观察到的段（只留面板用得到的字段）。 */
interface SectionFact {
    name?: string
    textLength: number | null
    text: string | null
}

/**
 * 一份工具观察事实（`/tools` 端点与装配期观察共用这一份形状）。
 *
 * `reachable`（「本插件收窄之前那一面」）已删除：平台不再公有暴露它，留着只会把一个恒等于
 * `visible` 的假字段长期挂在对外响应上。
 */
export interface ToolFacts {
    visible: string[]
    known?: string[]
    /** 值 = `known`：平台 0.3 不再暴露「可收窄集合」（`names()` 是私有的）。待下批删除。 */
    restrictable?: string[]
    owners?: Record<string, string>
}

/**
 * 一次工具名读数。
 *
 * 分开报两份是因为两个调用方要的不是同一件事：工具面收窄要**并集**（deny 名单覆盖得越全，
 * 原生根与 PTC 根下越一致），面板要**当次可见面**（模型真正看得见的那份）。
 */
export interface ToolNameUniverse {
    /** `scope` 根上的条目名；根读不到时 undefined（调用方据此降级）。 */
    visible?: string[]
    /** `scope` 根 ∪ 未作用域根 ∪ 注册记账，排序去重；一个源都读不到时为空数组。 */
    universe: string[]
}

/** 平台技能摘要（dsh-skill 的 `toSummary` 产物，只取面板用到的字段）。 */
interface SkillSummary {
    name?: string
    description?: string
    source?: string
    whenToUse?: string
    resourceBase?: { kind?: string; path?: string }
}

/** 面板用的技能行（与 `/skills` 直读共用同一形状）。 */
interface SkillRow {
    name?: string
    description: string
    source: string
    whenToUse?: string
    resourceBase?: { kind: string; path?: string }
}

/** 单个会话的观察结果（面板读它显示「当前生效面」）。 */
interface Observation {
    sessionId?: string
    presetId?: string
    bornPreset?: string
    sections: SectionFact[]
    variables: Record<string, string | null>
    tools?: ToolFacts
    skills?: SkillRow[]
    observedAt: number
}

/** 装配期 handler 的 `context` 参数（只取本插件用到的字段）。 */
interface AssembleContext {
    agent?: {
        session?: {
            id?: string
            header?: { agentPreset?: string; parentSession?: string; cwd?: string; origin?: string }
        }
        ctx?: unknown
    }
    scope?: unknown
}

/** `system-prompt/assemble` 的 `assembly` 参数（进瀑布前的全量段清单）。 */
interface Assembly {
    sections?: Array<{ name?: string; text?: string }>
    variables?: Record<string, unknown>
}

/** 宿主 `tools` 服务（本插件只用公有面 `getAll`；`visible` / `names` 在 0.3 是私有的）。 */
export interface ToolsService {
    getAll(scope?: unknown): readonly { name?: string }[]
}

/** 宿主 `skills` 服务（观察层只用 `snapshot`）。 */
interface SkillsService {
    snapshot(options: { scope: unknown; cwd?: string }): Promise<{ skills?: SkillSummary[] }>
}

/** 每个会话的观察结果：段清单 + 工具清单 + 身份信息。 */
const observations = new Map<string, Observation>()

function remember(sessionId: string, snapshot: Observation): void {
    if (observations.has(sessionId)) observations.delete(sessionId)
    observations.set(sessionId, snapshot)

    while (observations.size > MAX_TRACKED_SESSIONS) {
        const oldest = observations.keys().next().value
        observations.delete(oldest as string)
    }
}

/**
 * 取一个会话最近的观察结果。面板读它来显示「当前生效面」。
 * @param sessionId - 会话 id。
 * @returns 观察结果，从未观察过时为 undefined。
 */
export function observeFor(sessionId: string): Observation | undefined {
    return observations.get(sessionId)
}

/** 列出所有已观察到的会话，供面板列出「有哪些 agent 正在跑」。 */
export function observedSessions(): Observation[] {
    return [...observations.values()]
}

/**
 * 读一份「工具名全集」：`scope` 根 ∪ 未作用域根 ∪ 注册记账。
 *
 * 三个源缺一不可，原因是 `getAll` 只列**该 scope 选中的那个根**的条目：
 *
 *  1. `getAll(scope)` —— 原生根给该 scope 的全部注册（该 scope 自己的注册 + 继承面，已扣本次
 *     restrict），但 PTC 根只给 `run_code` 一条（`dsh-tool-registry-ptc` 的 `getAll`）；
 *  2. `getAll()`（无参）—— 未作用域上下文选中的根。Web 部署里它就是原生根（`dsh-base`
 *     基座层启用原生根，PTC 根只在 PTC 预设的 scope 里挂），正好补上第 1 个源缺的那一半；
 *  3. 注册记账（`registeredToolNameList()`）—— 本进程内经 `ctx.tools.register` 见过的名字，
 *     前两个源都读不到时兜底。
 *
 * 工具面收窄与面板候选都必须用这一份：只取第 1 个源会让 PTC 预设下的 deny 名单塌成
 * `['run_code']`（它还是保留名，点名即抛），收窄静默失效。
 *
 * @param tools - 宿主工具服务；缺席时 undefined（调用方降级）。
 * @param scope - 要读的 **scope key**。对 agent 而言 **agent 对象本身就是 scope key**
 *   （平台 `scopeTarget(this.tools, exec.agent)` 同一口径），所以 `apply.ts` 传 agent。
 * @returns `{ visible, universe }`；一个源都读不到时 undefined。
 */
export function readToolNameUniverse(tools: ToolsService | undefined, scope: unknown): ToolNameUniverse | undefined {
    if (typeof tools?.getAll !== 'function') return undefined

    const visible = readRootNames(tools, scope)
    const unscoped = readRootNames(tools, undefined)
    const registered = registeredToolNameList()
    if (visible === undefined && unscoped === undefined && registered.length === 0) return undefined

    return {
        visible: visible === undefined ? undefined : [...visible].sort(),
        universe: [...new Set([...(visible ?? []), ...(unscoped ?? []), ...registered])].sort(),
    }
}

/**
 * 读一个根上的条目名。
 *
 * 根未就绪、预设破损、PTC 运行时缺席都会让 `getAll` 抛；一律当「读不到」——这一层只做观察
 * 与降级，绝不能因为自身读失败打断用户的请求或工具调用。
 *
 * @param tools - 宿主工具服务。
 * @param scope - scope key；传 `undefined` 读未作用域根。
 * @returns 条目名（保持根给出的顺序）；读不到时 undefined。
 */
function readRootNames(tools: ToolsService, scope: unknown): string[] | undefined {
    try {
        return tools.getAll(scope)
            .map((definition) => definition.name)
            .filter((name): name is string => typeof name === 'string')

    } catch {
        return undefined
    }
}

/**
 * 读某 scope 此刻的工具观察事实（本插件**收窄之后**那一份）。
 *
 * `visible` 只报 scope 根（模型当次真正看得见的那份），`known` / `restrictable` 报候选全集
 * （见 `readToolNameUniverse`）。`restrictable` 与 `known` 同源是临时降级：平台 0.3 把
 * 「可收窄集合」收成了私有方法 `names()`，公有面拿不到第二档口径。
 *
 * @param tools - 宿主工具服务。
 * @param scope - 要观察的 scope key（装配上下文里就是 `context.scope`，对 agent 而言就是
 *   agent 对象本身）。
 * @param ownerOf - 归因查询；没挂归因层时 undefined，整张来源表就不产出。
 * @returns 工具观察事实；一个源都读不到时 undefined。
 */
export function readToolFacts(tools: ToolsService | undefined, scope: unknown, ownerOf?: (name: string) => string | undefined): ToolFacts | undefined {
    const reading = readToolNameUniverse(tools, scope)
    if (reading === undefined) return undefined

    return {
        visible: reading.visible ?? [],
        known: reading.universe,
        restrictable: reading.universe,
        owners: ownersFor(reading.universe, ownerOf),
    }
}

/**
 * 技能摘要 → 面板候选行。这是**唯一**的形状定义：装配期观察与 `/skills` 直读
 * （`api.js`）共用它，两条路给面板的行永远长得一样。
 *
 * `resourceBase` 只收面板要用的两位（目录类技能给目录路径，面板按它分组）；
 * 其余形态（`url` / `opaque`、或平台压根没给的 runtime 技能）只留 `kind`——
 * 面板把它们归进「（无目录信息）」，不编造目录。
 *
 * @param skill - 平台技能摘要（`dsh-skill` 的 `toSummary` 产出）。
 * @returns `{ name, description, source, whenToUse, resourceBase }`。
 */
export function skillRowOf(skill: SkillSummary | undefined): SkillRow {
    const base = skill?.resourceBase

    return {
        name: skill?.name,
        description: typeof skill?.description === 'string' ? skill.description : '',
        source: typeof skill?.source === 'string' ? skill.source : '',
        whenToUse: typeof skill?.whenToUse === 'string' ? skill.whenToUse : undefined,
        resourceBase: resourceBaseOf(base),
    }
}

/**
 * 「资源基座」摘成面板要用的两位。
 * @param base - 平台技能摘要的 `resourceBase`（`directory` / `url` / `opaque` 三态联合）。
 * @returns `{ kind, path? }`；平台没给（runtime 技能）时 undefined。
 */
function resourceBaseOf(base: { kind?: string; path?: string } | undefined): { kind: string; path?: string } | undefined {
    if (typeof base?.kind !== 'string') return undefined
    if (base.kind !== 'directory' || typeof base.path !== 'string') return { kind: base.kind }

    return { kind: 'directory', path: base.path }
}

/**
 * 读某 agent 看到的 skill 清单（面板「技能集」的候选来源）。
 *
 * 用 `snapshot` 而不是 `list`：两者给的都是「就近层赢」的合并结果，但 `snapshot`
 * 额外告诉我们发现是否完整——清单不完整时面板可以等下一次装配自愈。
 * `scope` 传 agent 对象（与平台自己的技能目录同源），于是采到的是**这个 agent**
 * 视角的清单（含本插件注册的隐藏覆盖，名字与来源不受影响）。
 *
 * @param ctx - 插件所在的 context。
 * @param context - 本次装配的 context（`agent` 是 viewing scope）。
 * @returns `[{ name, description, source, whenToUse, resourceBase }]`；读不到时返回 undefined。
 */
async function readSkillCatalog(ctx: Ctx, context: unknown): Promise<SkillRow[] | undefined> {
    try {
        const skills = ctx.get?.('skills') as SkillsService | undefined
        if (skills?.snapshot === undefined) return undefined

        const agent = (context as { agent?: { session?: { header?: { cwd?: string } } } } | undefined)?.agent
        const snapshot = await skills.snapshot({
            scope: agent,
            cwd: agent?.session?.header?.cwd,
        })

        // 只留面板要用的字段：正文不进观察（可能很大，面板也不展示）。
        return (snapshot?.skills ?? []).map((skill) => skillRowOf(skill))

    } catch {
        // 清单读不到是可接受的状态（技能服务缺席、发现失败）。观察失败绝不能影响请求。
        return undefined
    }
}

/**
 * 每个工具名的来源，交给面板分组用（`lib/attribution.js` 供 `ownerOf`）。
 * 归因拿不到的名字**不进表**——界面把它们并进「其他来源」，不编造出处。
 *
 * 两处共用这一份：观察层落缓存，`/tools` 端点实时读（见 `api.ts` 的 `collectLiveTools`）。
 *
 * @param names - 要归因的工具名。
 * @param ownerOf - 归因查询；没挂归因层时是 undefined，整表就不产出。
 * @returns 名字 → 来源；没挂归因时 undefined。
 */
export function ownersFor(names: string[], ownerOf?: (name: string) => string | undefined): Record<string, string> | undefined {
    if (typeof ownerOf !== 'function') return undefined

    const owners: Record<string, string> = {}
    for (const name of names) {
        const owner = ownerOf(name)
        if (owner !== undefined) owners[name] = owner
    }

    return owners
}

/**
 * 挂上观察点。
 * @param ctx - 插件所在的 context。
 * @param logger - 用于报错的 logger。
 * @param deps - `{ ownerOf }`：工具来源查询（可选，缺了就不产出来源表）。
 */
export function mountObservation(ctx: Ctx, logger: Logger, deps: { ownerOf?: (name: string) => string | undefined } = {}): void {
    const ownerOf = deps.ownerOf

    ctx.on('system-prompt/assemble', async (assemblyArg: unknown, contextArg: unknown, nextArg: unknown) => {
        const next = nextArg as () => Promise<unknown>
        const context = contextArg as AssembleContext | undefined
        const assembly = assemblyArg as Assembly | undefined

        const session = context?.agent?.session
        const sessionId = session?.id
        const isFirstSight = sessionId !== undefined && !observations.has(sessionId)

        const result = await next()

        // 段的权威快照取**进瀑布前**那份（见模块头注释）：只有它含被本插件排除的段。
        const sections = assembly?.sections
        if (!Array.isArray(sections) || sessionId === undefined) return result

        const toolFacts = readToolFacts(ctx.get?.('tools') as ToolsService | undefined, context?.scope, ownerOf)
        const skills = await readSkillCatalog(ctx, context)
        // 当前预设必须走 resolvePresetId；出生预设只留作对照——两者实测会不一致
        // （见 docs/platform-capabilities.md §5.1），而预设自己打的日志更不可信：
        // 实验台是从别的预设复制来的，它的 guard 里硬编码着原来的预设名。
        const presetId = resolvePresetId(ctx, context?.agent?.ctx)

        // 数组顺序即平台原顺序——按观察到的顺序记，不做任何排序。
        // 正文一起留下（`text`）：面板的「平台预设预览」靠它。段正文是平台当次求值的
        // 的结果（`text` 函数已调用过），最大的段（tools:sdk）也就 2 万字符量级。
        const sectionFacts: SectionFact[] = (sections).map((s) => ({
            name: s?.name,
            textLength: typeof s?.text === 'string' ? s.text.length : null,
            text: typeof s?.text === 'string' ? s.text : null,
        }))

        // 插值变量：`assembly.variables` 在进瀑布前就求值完毕（内置 provider/model/cwd +
        // 各插件注册的），键就是段里能写的 `{{名字}}`。面板据此列「可用变量」，
        // 写入端点据此拦「未知变量」（写了平台没注册的变量，渲染时会让整个请求抛错）。
        const variables: Record<string, string | null> = {}
        for (const [name, value] of Object.entries(assembly?.variables ?? {})) {
            variables[name] = typeof value === 'string' ? value : null
        }

        remember(sessionId, {
            sessionId,
            presetId,
            bornPreset: session?.header?.agentPreset,
            sections: sectionFacts,
            variables,
            tools: toolFacts,
            skills,
            observedAt: Date.now(),
        })

        // 另按预设落一份到盘上：进程重启后还没对过话时，面板就靠它列工具候选与段预览。
        // 装配期是热路径，所以这一步只在内容真的变化时落盘（见 `cache.js`）。
        rememberPresetObservation(presetId as string, { sections: sectionFacts, variables, tools: toolFacts, skills }, logger)

        // 只在该会话首次被观察时打，避免每个请求都刷屏。
        if (isFirstSight) {
            logger.info?.(
                `[agent-studio] 首次观察到会话 ${sessionId.slice(0, 18)}… · 预设 ${presetId ?? '解析不出'} · 段 ${sections.length} · 工具 ${toolFacts?.visible?.length ?? '?'}`,
            )

            // 清单也打出来。它同时是验证生效层（段过滤 / 工具收窄）真的改动了投递的直接证据，
            // 也是日志侧复现面板显示内容的唯一途径。
            // 第三行是**候选全集**（`known`，两个根 + 注册记账的并集）：他报「放行了却没有」
            // 时先看这一份——名字不在里面 ⇒ 平台根本不认识它，在里面却不可见 ⇒ 被某个守卫挡掉了。
            // 「本插件收窄之前」的那一面已没有公有读法，`/tools` 端点给的也是并集（见 `api.ts`）。
            logger.info?.(`[agent-studio] 平台段清单 · ${sections.map((s) => s?.name).join(' · ')}`)
            logger.info?.(`[agent-studio] 工具清单 · ${toolFacts?.visible?.join(' · ') ?? '（根读不到）'}`)
            logger.info?.(`[agent-studio] 候选全集 · ${toolFacts?.known?.join(' · ') ?? '（读不到）'}`)
        }

        return result
    })

    logger.info?.('[agent-studio] 装配期观察已挂上')
}
