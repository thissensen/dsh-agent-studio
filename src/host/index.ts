/**
 * dsh-agent-studio —— host 半边。
 *
 * 装配期的两条通道都在这里接上：只读观察层（observe）与生效层（apply）。
 *
 * **配置面归平台**：插件只导出 schema（`Config`），平台把 profile 里这条 row 的 `config`
 * 校验后从 `apply(ctx, config)` 交进来；写入交回平台的 `settings` 服务。插件自己不落任何
 * 配置文件——这是立身之本。面板靠 HTTP 路由取数、写配置，所以路由挂在 `webServer` 注入
 * 回调里，并从外面取当前配置作用域。
 *
 * **改配置不重启插件**：平台把 `Config` 里每个字段包成 volatile 引用（见 `config.ts`），
 * 所以我们读的是「现取现解包」，引用被平台就地更新，值就跟着变。三层与 HTTP 端点因此在
 * 配置改动后**照旧有效**，不必重挂。
 *
 * 关于 `name`：`cordis.patch.yml` 里那个 row 的 `id` 必须与它一致。
 *
 * 关于 `ctx.inject([...], …)`：用注入回调而不是 `inject: [...]` 顶层声明，
 * 是为了让本插件在缺服务的组合里也能挂载——`ctx.settings` 缺席时三层不挂，
 * `ctx.webServer` 缺席时（纯 CLI 组合）路由不挂，观察层照常工作，
 * 与「缺省不干预」原则一致。
 *
 * @module dsh-agent-studio
 */

import type { Ctx, Logger, SettingsScope, SettingsService, StudioConfig } from './types.js'
import { SETTINGS_NAMESPACE, readConfig } from './config.js'
import { mountAttribution } from './attribution.js'
import { mountObservation } from './observe.js'
import { mountApply } from './apply.js'
import { mountDelegation } from './delegate.js'
import { mountRelay } from './relay.js'
import { mountApi } from './api.js'
import { mountPtcBudget } from './ptc-budget.js'
import { createPresetRegistry } from './preset-registry.js'
import { migrateCreatedPresets, migrateRetiredWorkflowPresets } from './presets.js'

export const name = 'agent-studio'

/** 平台按这个名字认配置 schema（`Config = { … }` 是平台侧的约定名）。 */
export { Config } from './config.js'

export function apply(ctx: Ctx, config: unknown) {
    const logger: Logger = ctx.logger ?? console
    logger.info?.('[agent-studio] host 半边已挂载')

    // 必须在 apply 顶层挂（不能挪进 settings 那条注入回调）：这条 inject **独占** `ptcRuntime`，
    // 缺这个服务时整段静默缺席——正是「这个 profile 没装 PTC」该有的降级，不进日志也不报错。
    // 开关每次现取现解包：volatile 字段是平台给的活引用，缓存下来的永远是第一次那个值。
    mountPtcBudget(ctx, logger, () => readConfig(config).ptcBreakLimit === true)

    // 归因先挂：它要在工具注册**发生的那一刻**记录归属，观察层只是来读表。
    // 挂载失败只影响面板的来源分组（退化成「其他来源」），不能殃及后面的两层。
    let ownerOf: ((name: string) => string | undefined) | undefined
    try {
        ownerOf = mountAttribution(ctx, logger).ownerOf

    } catch (err) {
        logger.error?.('[agent-studio] 工具来源归因未挂上；面板分组退化为「其他来源」', err)
    }

    mountObservation(ctx, logger, { ownerOf })

    // 配置作用域在另一个注入回调里就绪，而两个回调的先后顺序不作保证；
    // 所以路由拿的是「现问现取」的取值函数，而不是注册方推送过来的对象。
    let settingsScope: SettingsScope | null = null

    // 自建预设的运行时注册表。它读配置、写注册，两半也都在别的注入回调里就绪，
    // 所以同样是「现问现取」；读不到配置时它就当作清单为空（什么都不注册）。
    const registry = createPresetRegistry(
        () => ctx.get?.('agentPresets'),
        { getConfig: () => (settingsScope === null ? undefined : settingsScope.get() as StudioConfig), logger },
    )

    // 只声明 `webServer`；信任清单由 `api.js` 取值式取、不参与注入——写进 deps 会让这条
    // 回调**永不满足**、五条路由一条都不注册（坑册坑 49）。
    ctx.inject(['webServer'], (webCtx: Ctx) => {
        mountApi(webCtx, logger, {
            getScope: () => settingsScope ?? undefined,
            getPresets: () => ctx.get?.('agentPresets'),
            getRegistry: () => registry,
            getLlm: () => ctx.get?.('llm'),
            getSkills: () => ctx.get?.('skills'),
            getTools: () => ctx.get?.('tools'),
            // 归因层先挂（见上），这里直接把它的查询交给端点——与观察层用的是同一份表。
            getOwnerOf: ownerOf,
            getAgents: () => ctx.get?.('agents'),
        })
    })

    ctx.inject(['settings'], (settingsCtx: Ctx) => {
        const settings = settingsCtx.settings as SettingsService

        const scope: SettingsScope = {
            get: () => readConfig(config),
            update: (patch: unknown) => settings.update(SETTINGS_NAMESPACE, patch as object),
        }

        settingsScope = scope

        const agentCount = scope.get().agents?.length ?? 0
        logger.info?.(`[agent-studio] 配置已就绪 · 已配置代理数=${agentCount}`)

        // 平台把预设从「目录里的文件」改成「运行时注册」之后，**插件每次启动都得把自建预设
        // 重新注册一遍**（平台不落盘，见 preset-registry.ts）。这条重放挂在 settings 回调里、
        // 再嵌一层 `agentPresets`：settings 缺席时 `settingsScope` 恒为 null，独立的
        // `agentPresets` 注入即使触发，`sync()` 也什么都注册不了。
        //
        // 迁移（存量兼容）必须排在 `sync()` 之前：后者是增量的，已注册的 id 不会被替换，
        // 顺序反了就等于把旧行注册出去再改写一遍。
        settingsCtx.inject(['agentPresets'], async () => {
            try {
                await migrateCreatedPresets({ scope, registry, logger })

            } catch (err) {
                // 迁移失败不阻塞启动：磁盘原样，下一次启动重试。
                logger.warn?.('[agent-studio] 自建预设的旧呈现行迁移失败', err)
            }

            try {
                await migrateRetiredWorkflowPresets({ scope, registry, logger })

            } catch (err) {
                // 与上一条迁移分开兜接：旧呈现行没迁完，也要把 0.4 已移除的 workflow 行清掉。
                logger.warn?.('[agent-studio] 自建预设的退役 workflow / Ralph 行清理失败', err)
            }

            try {
                await registry.sync()

            } catch (err) {
                logger.error?.('[agent-studio] 自建预设重放失败', err)
            }
        })

        // 平台在配置落盘后发这个事件，参数是 profile entry id（也就是我们的命名空间）。
        // 除了留痕，还要把自建预设的内存注册拉回与配置一致——面板保存、手改配置文件
        // 都会走到这里；`sync()` 是增量的、幂等的。
        ctx.on('settings/document-updated', (ns: unknown) => {
            if (ns !== SETTINGS_NAMESPACE) return

            logger.info?.(`[agent-studio] 配置已变更 · 已配置代理数=${scope.get().agents?.length ?? 0}`)
            void registry.sync().catch((err: unknown) => logger.error?.('[agent-studio] 自建预设同步失败', err))
        })

        // 这三段的异常必须就地接住，不能让它们冒到这一层回调外——路由与观察层已经挂上，
        // 挂载失败的影响面只该是「那一层不生效」。
        //
        // 2026-09-16 连续撞了两次这个形状：先是 `ctx.tools` 的属性访问抛错，接着是与用户
        // 已装插件重名时 `tools.register` 抛错；当时登记挂在 effect 上，抛错会把登记一起
        // 回滚，配置就变成「读得到、写不了」。现在配置登记归平台，但「一层坏了别拖垮别处」
        // 这条防线照旧。
        try {
            mountApply(ctx, logger, scope)

        } catch (err) {
            logger.error?.('[agent-studio] 生效层挂载失败；配置写入不受影响', err)
        }

        try {
            mountDelegation(ctx, logger, scope)

        } catch (err) {
            logger.error?.('[agent-studio] 派活工具未挂上；配置写入不受影响', err)
        }

        // 中转层：注册一个虚拟 provider（每个有候选链的代理 = 一个模型），失败后换候选全在
        // 本层内部推进；平台侧的路由从头到尾不动（不再是改写请求的那条老路）。
        // 它自己内部 `inject(['llm'])` 并注册 adapter，所以挂在这一层、不另包注入回调。
        try {
            mountRelay(ctx, logger, () => readConfig(config))

        } catch (err) {
            logger.error?.('[agent-studio] 中转层未挂上；配置写入不受影响', err)
        }
    })
}
