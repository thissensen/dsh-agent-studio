/**
 * 预设的**工具呈现方式**：继承部署默认（`inherit`）/ 原生（`native`）/ PTC（`ptc`）。
 *
 * 预设级呈现方式只有一个机制：**预设 standing scope 里挂哪一条根注册表行**。
 * 平台给每个 scope 只留一条 root、选取时沿 scope 链就近赢、部署默认那份挂在 base
 * （`dsh-tools/src/index.ts:435-440` 的 `setRoot` 与同文件 `selectBaseRoot`；部署默认见
 * `dsh-base/cordis.patch.yml:545-550`）⇒ 「读」= 看 `plugins` 里有什么，「写」= 增删那条行。
 *
 * 本模块是纯函数：不碰服务、不落盘、不读文件，端点在它之外做 IO 与注册。
 * 输入输出都是 `preset-yaml.ts` 方言解析出来的行数组（不是行文本）——行文本只在那一份
 * 方言里读写，这里再写一套扫描器就会与它分叉。
 *
 * 旧写法（`dsh-agent-tool-presentation` + `config.mode`）在 rc.1 **依然生效**
 * （`dsh-agent-tool-presentation/src/index.ts:52-54` 直接 `ctx.plugin` 对应注册表），
 * 所以它同样是一条呈现行：读的时候认它，写的时候换成新写法（见 `writePresentation`）。
 *
 * @module dsh-agent-studio/preset-presentation
 */

import { parsePlugins, stringifyPlugins } from './preset-yaml.js'
import type { PresetPluginRow } from './types.js'

/** 三档呈现方式。 */
export type PresetPresentation = 'inherit' | 'native' | 'ptc'

/** 一份构成声明告诉面板的事实。 */
export interface PresentationFacts {
    /** 当前档位；畸形或读不出来时一律 `inherit`，原因写在 `problem` 里。 */
    presentation: PresetPresentation
    /**
     * 命中的是旧写法。三种来源：`dsh-agent-tool-presentation` + `config.mode`、
     * 它按 `mode` 挂上的 `dsh-tool-executor-*` 行、以及 0.2.x 直接写下的那两行同名包。
     */
    legacy: boolean
    /** 这份构成让不让插件改；`false` 时写端点回 409（不是参数错，是这份构成不让动）。 */
    editable: boolean
    /** 可改时也可能有一句提示（如当前行被 `disabled: true` 停用）；没有就是 `null`。 */
    problem: string | null
}

/**
 * 新式呈现行的包名：挂哪一条，就由哪个根注册表呈现工具。
 *
 * rc.1 的注册名（`dsh-base/cordis.patch.yml:545-546`、`dsh-web-app/presets/ptc.patch.yml:127-128`）。
 * 旧包名 `dsh-tool-executor-*` 在平台里**不存在任何包**，写下去等于挂一条空行。
 */
const 新式呈现名组: Record<'native' | 'ptc', string> = {
    native: '@deepseek-ai/dsh-tool-registry-native',
    ptc: '@deepseek-ai/dsh-tool-registry-ptc',
}

/** 新式行的行 id：与平台自己那份预设里的 id 一致（`tool-registry-<档>`）。 */
const 新式行id组: Record<'native' | 'ptc', string> = {
    native: 'tool-registry-native',
    ptc: 'tool-registry-ptc',
}

/**
 * 【存量兼容】本插件 0.2.x 写坏的两套旧行名（`dsh-tool-executor-*` 从未在平台存在）。
 * 读的时候按名字还原档位、标成旧写法，写的时候一律换成新名；启动迁移负责批量改写。
 */
const 旧执行器名组: Record<'native' | 'ptc', string> = {
    native: '@deepseek-ai/dsh-tool-executor-native',
    ptc: '@deepseek-ai/dsh-tool-executor-ptc',
}

/** 【存量兼容】旧写法的包名：它自己按 `config.mode` 挂上对应注册表，效果与新写法同档。 */
const 旧式呈现名 = '@deepseek-ai/dsh-agent-tool-presentation'

/** 一条行是不是呈现行（顶层与分组内一视同仁）；新旧三套名字都算。 */
function isPresentationRow(行: PresetPluginRow): boolean {
    const 名 = 行.name
    // 判空有真实触发场景：`name` 是可选键，而本函数也被 `hasNestedPresentation` 用在
    // 分组子行上（那里没有 `parsePlugins` 的类型收窄）。
    if (名 === undefined) return false

    return 名 === 新式呈现名组.native || 名 === 新式呈现名组.ptc
        || 名 === 旧执行器名组.native || 名 === 旧执行器名组.ptc
        || 名 === 旧式呈现名
}

/**
 * 分组里有没有呈现行。
 *
 * `group: true` 建的是下一层 scope：往里增删行会改掉用户写的结构，插件宁可拒绝也不做
 * 递归手术，所以只判「有没有」，不判是哪一档。
 *
 * @param 行组 - 已解析的 row 数组（`parsePlugins` 已保证 `group` 行的 `config` 是 row 数组）。
 */
function hasNestedPresentation(行组: readonly PresetPluginRow[]): boolean {
    for (const 行 of 行组) {
        if (行.group !== true) continue

        const 子行组 = 行.config as PresetPluginRow[]
        if (子行组.some(isPresentationRow) || hasNestedPresentation(子行组)) return true
    }

    return false
}

/**
 * 读一份构成声明的呈现方式。
 *
 * 判定顺序即优先级，第一条命中就返回：嵌套 ⇒ 畸形；多条 ⇒ 畸形；单条旧写法（三种形态，
 * 见 `legacy` 字段注释）⇒ 对应档 + `legacy`；单条新式 ⇒ 新档；零条 ⇒ 继承。
 *
 * @param 行组 - 一份预设的顶层 row 数组。
 * @returns 档位、是否旧写法、可不可改。
 */
export function readPresentation(行组: readonly PresetPluginRow[]): PresentationFacts {
    if (hasNestedPresentation(行组)) {
        return { presentation: 'inherit', legacy: false, editable: false, problem: '呈现行嵌在分组里，插件不改这种构成' }
    }

    const 呈现行组 = 行组.filter(isPresentationRow)

    if (呈现行组.length === 0) return { presentation: 'inherit', legacy: false, editable: true, problem: null }

    if (呈现行组.length > 1) {
        return { presentation: 'inherit', legacy: false, editable: false, problem: `找到 ${呈现行组.length} 条呈现行（同一 scope 只能有一条）` }
    }

    const 行 = 呈现行组[0]

    // 停用判定对新旧两种写法一样：`disabled: true` 等于没声明（写任一档都会换掉它），
    // 而表达式（`!!js`）意味着「按环境开合」——插件算不出结果，就不去动它。
    if (行.disabled === true) {
        return { presentation: 'inherit', legacy: false, editable: true, problem: '这条呈现行被 disabled: true 停用' }
    }

    if (行.disabled !== undefined && typeof 行.disabled !== 'boolean') {
        return { presentation: 'inherit', legacy: false, editable: false, problem: '这条呈现行的 disabled 是表达式，插件不改' }
    }

    if (行.name === 旧式呈现名) {
        const 模式 = (行.config as { mode?: unknown } | undefined)?.mode

        if (模式 !== 'native' && 模式 !== 'ptc') {
            return { presentation: 'inherit', legacy: false, editable: false, problem: '旧呈现行没有可识别的 mode' }
        }

        return { presentation: 模式, legacy: true, editable: true, problem: null }
    }

    // 本插件 0.2.x 写出的行名（平台上没有这个包）：按名字认档，标旧写法让面板提示 + 迁移改写。
    if (行.name === 旧执行器名组.native) return { presentation: 'native', legacy: true, editable: true, problem: null }
    if (行.name === 旧执行器名组.ptc) return { presentation: 'ptc', legacy: true, editable: true, problem: null }

    const 档位: PresetPresentation = 行.name === 新式呈现名组.native ? 'native' : 'ptc'
    return { presentation: 档位, legacy: false, editable: true, problem: null }
}

/**
 * 把一份构成改成目标档位。
 *
 * 三条取舍都是为了「写下去的构成是平台认得的」：
 * 1. 行对象只写 `id` + `name`：两个根注册表的 config 都有默认值（native 没有 `Config`，
 *    ptc 的 `maxParallelSubCalls` 默认 10）；`disabled` 更不写——用户显式定档就是无条件生效。
 * 2. 有原位就在原位替换（diff 最小，落点与平台自己的 `ptc` 预设一致），没有就追加到末尾
 *    （根注册表行与其他行之间没有顺序依赖）。
 * 3. 写完当场 `stringifyPlugins` → `parsePlugins` 回读：读不成目标档就当作写入失败，
 *    调用方因此拿不到未经校验的构成。
 *
 * @param 行组 - 当前的顶层 row 数组。
 * @param 目标档位 - 要改成哪一档。
 * @returns 改动后的 row 数组；`changed === false` 表示本来就是这一档，没有写盘的必要。
 */
export function writePresentation(
    行组: readonly PresetPluginRow[],
    目标档位: PresetPresentation,
): { 行组: PresetPluginRow[]; changed: boolean } {
    const 当前事实 = readPresentation(行组)
    if (!当前事实.editable) throw new Error(当前事实.problem ?? '这份构成不让插件改呈现方式')

    const 顶层呈现行组 = 行组.filter(isPresentationRow)
    let 下一组: PresetPluginRow[]

    if (目标档位 === 'inherit') {
        // 显式选「继承」= 连旧式行一起删：旧写法在 rc.1 依然生效，留着它「继承」就名不副实。
        if (顶层呈现行组.length === 0) return { 行组: [...行组], changed: false }

        下一组 = 行组.filter((行) => !isPresentationRow(行))

    } else {
        const 原行: PresetPluginRow | undefined = 顶层呈现行组[0]
        const 目标行: PresetPluginRow = { id: 新式行id组[目标档位], name: 新式呈现名组[目标档位] }
        const 已是目标形态 = 原行 !== undefined
            && 原行.id === 目标行.id
            && 原行.name === 目标行.name
            && 原行.disabled === undefined
            && 原行.config === undefined

        if (已是目标形态) return { 行组: [...行组], changed: false }

        const 插入下标 = 原行 === undefined ? 行组.length : 行组.indexOf(原行)

        下一组 = 行组.filter((行) => !isPresentationRow(行))
        下一组.splice(插入下标, 0, 目标行)
    }

    // 写后自校验：方言或平台行校验只要有一处回归，这里当场抛——绝不把认不出的构成写进配置。
    const 回读事实 = readPresentation(parsePlugins(stringifyPlugins(下一组), '改档后的构成声明'))
    if (回读事实.presentation !== 目标档位 || !回读事实.editable) {
        throw new Error(`改档后的构成声明回读不成「${目标档位}」：读到「${回读事实.presentation}」，${回读事实.problem ?? '没有给出原因'}`)
    }

    return { 行组: 下一组, changed: true }
}
