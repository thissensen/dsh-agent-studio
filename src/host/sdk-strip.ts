/**
 * PTC 的 `tools:sdk` 声明正文裁剪：把「收不动、又调不了」的工具从 TypeScript 声明里删掉。
 *
 * 为什么需要：SDK 正文由平台按当前视图生成，而 `restrict()` 按设计只收**继承面**
 * ——注册在 agent 本层（= 该 agent 作用域自己的注册）的工具（`subagent` /
 * `list_subagent_models` 就是这样装上去的）收不掉。这类工具现在都不豁免：没勾进工具集
 * 就会被 guard 拒，声明也得跟着裁，否则会「能看不能调」。声明是 PTC 下模型唯一的工具
 * 知识来源，投递什么由我们说了算，所以按同一判据在文本层再裁一道。
 *
 * 文本形态由平台的 `renderToolsSdk`（`dsh-tool-registry-ptc/src/ts-types.ts:360-387`）唯一
 * 决定。0.4.0-rc.1 起是**每工具一节**，旧版那两个 `interface ToolArgsMap/ToolOutputMap`
 * 块没有了：
 *
 *   - 固定前言（使用说明 + 程序说明）+ 一块 `ts` 代码块（`type JsonValue` / `declare class
 *     Image` / `declare function inspect` / `declare class ToolCallError`）；
 *   - 之后每工具一节、按名字字典序，节与节之间恰隔一个空行（`blocks.join('\n\n')`）；
 *   - 一节只有两种开头：标题行（`Available` + 反引号 `run_code` + ` tool ` + 反引号包住的
 *     名字 + `:`）+ 空行 + 一行描述 + `ts` 代码块（有描述），或标题行直接跟 `ts` 代码块
 *     （无描述）。描述经 `collapseProse` 折成**单行**，以 `#` 或三重反引号开头时被转义；
 *   - 代码块里是 `tools.<名>: (args: …) => Promise<…>`（非标识符名写成 `tools["…"]`），
 *     参数与返回类型都可以多行。
 *
 * 标题行本身不足以认出「一节」：描述只折叠空白、并不禁止它长得像标题，所以按**位置**认——
 * 真标题后面必然紧跟上面那两种开头之一，描述里那一行于是只会被当成描述吃掉。
 *
 * 失败姿势刻意保守：任何一节不符合上述形态（标题后不是那两种开头、围栏不闭合、签名不是
 * `=> Promise<…>`、标题里的名字与签名里的绑定对不上）就整体**原样返回**——宁可不裁，
 * 也不半删出一段坏声明；删完再做一次自校验兜底。
 *
 * @module dsh-agent-studio/sdk-strip
 */

/** 一节的标题行：`Available` + 反引号 `run_code` + ` tool ` + 反引号包住的名字 + `:`。 */
const SDK_TOOL_HEADING = /^Available `run_code` tool `(.+)`:$/

/** 代码块围栏：平台恒以 `ts` 标注开头，收尾是不带标注的三个反引号。 */
const SDK_FENCE_OPEN = '```ts'
const SDK_FENCE_CLOSE = '```'

/** 合法标识符：平台用它决定绑定写成 `tools.<名>` 还是 `tools["<名>"]`。 */
const SDK_BARE_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/

/** 一次裁剪的结果。 */
export interface SdkStripResult {
    /** 删过之后的文本；没命中时与输入值相等。 */
    text: string
    /** 实际删掉的工具名（一工具一节，正常一名一条）。 */
    removed: string[]
}

/** 一趟扫描的结果：`output` 是删过之后的行；`removed` 是实际命中的工具名；`keys` 是文本里出现的全部工具名。 */
interface SdkScan {
    output: string[]
    removed: string[]
    keys: Set<string>
}

/** 一节工具声明：名字与它的行区间。 */
interface SdkToolSection {
    name: string
    /** 节结束后的下一行下标（已吃掉收尾围栏）。 */
    end: number
}

/**
 * 从一段 `tools:sdk` 正文里删掉点名工具的整节声明（标题 + 描述 + 代码块）。
 *
 * @param text - 平台的 SDK 声明全文。
 * @param removeNames - 要删掉声明的工具名。
 * @returns 裁剪结果；没命中、或结构认不出时 `text` 与输入值相等、`removed` 为空。
 */
export function stripSdkEntries(text: string, removeNames: Set<string>): SdkStripResult {
    if (removeNames.size === 0) return { text, removed: [] }

    const first = scanSdkSections(text.split('\n'), removeNames)
    if (first === undefined || first.removed.length === 0) return { text, removed: [] }

    // 自校验：删过的文本必须仍能解析、点名工具一节不剩、剩下的节数也没被多吃。
    const second = scanSdkSections(first.output, removeNames)
    if (second === undefined || second.removed.length > 0) return { text, removed: [] }
    if (second.keys.size !== first.keys.size - new Set(first.removed).size) return { text, removed: [] }

    return { text: first.output.join('\n'), removed: first.removed }
}

/** 空删集：只用来驱动扫描收集工具名。 */
const NO_REMOVALS = new Set<string>()

/**
 * 读一段 `tools:sdk` 正文里出现的全部工具名。
 *
 * 裁剪的判据要「正文里有什么」而不是「视图里有什么」（平台没把视图读法放出来），所以先把
 * 节名读出来，再与工具集并集比对 —— 两侧同一份文本，声明与执行才不会分叉。
 *
 * @param text - 平台的 SDK 声明全文。
 * @returns 工具名（去重）；结构认不出时为空集合（与裁剪一样保守：读不懂就不动它）。
 */
export function readSdkEntryNames(text: string): Set<string> {
    const scanned = scanSdkSections(text.split('\n'), NO_REMOVALS)

    return scanned === undefined ? new Set<string>() : scanned.keys
}

/**
 * 逐行扫描每工具一节，把点名工具的整节略去。
 *
 * 只有「处在节位置」的标题行才算一节的开头；描述正文里长得像标题的那一行只会被当成描述吃掉。
 *
 * @param lines - 已按行切开文本。
 * @param removeNames - 要删掉的工具名。
 * @returns 扫描结果；结构认不出（标题后不是预期开头、围栏不闭合、签名不对）时 undefined。
 */
function scanSdkSections(lines: string[], removeNames: Set<string>): SdkScan | undefined {
    const output: string[] = []
    const removed: string[] = []
    const keys = new Set<string>()
    let index = 0

    while (index < lines.length) {
        if (SDK_TOOL_HEADING.test(lines[index]) !== true) {
            output.push(lines[index])
            index += 1
            continue
        }

        const section = readToolSection(lines, index)
        if (section === undefined) return undefined

        keys.add(section.name)
        if (removeNames.has(section.name)) {
            removed.push(section.name)
            // 节与节之间恰隔一个空行：连它一起删，删完不留双空行。
            if (output.length > 0 && output[output.length - 1] === '') output.pop()
        } else {
            output.push(...lines.slice(index, section.end))
        }
        index = section.end
    }

    return { output, removed, keys }
}

/**
 * 从 `start` 起读一节工具声明；形态不符合平台生成规则时返回 undefined。
 *
 * @param lines - 已按行切开的文本。
 * @param start - 标题行的下标。
 * @returns 一节（含结束下标）；认不出时 undefined。
 */
function readToolSection(lines: string[], start: number): SdkToolSection | undefined {
    const heading = SDK_TOOL_HEADING.exec(lines[start])
    if (heading === null) return undefined

    const name = heading[1].replaceAll('\\`', '`')
    let index = start + 1

    // 有描述：空行 + 一行描述；无描述：标题行直接跟围栏。
    if (lines[index] === '') {
        if (lines[index + 1] === undefined || lines[index + 1] === '') return undefined
        index += 2
    }
    if (lines[index] !== SDK_FENCE_OPEN) return undefined
    index += 1

    const bodyStart = index
    while (index < lines.length && lines[index] !== SDK_FENCE_CLOSE) index += 1
    if (index >= lines.length) return undefined

    const body = lines.slice(bodyStart, index).join('\n')
    const binding = SDK_BARE_NAME.test(name) ? `tools.${name}` : `tools[${JSON.stringify(name)}]`
    if (body.startsWith(`${binding}: (args: `) !== true) return undefined
    if (/\) => Promise<[\s\S]+>$/.test(body) !== true) return undefined

    return { name, end: index + 1 }
}
