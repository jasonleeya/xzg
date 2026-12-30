/// <reference types="vite/client" />

// scripts/icons.mjs 提供的虚拟模块，把运行时可切换的按钮图标内联成字符串。
declare module 'virtual:aquarium-icons' {
  const icons: Record<string, string>
  export default icons
}

// 调试面板读取 Chromium 非标准的堆内存计数。
interface PerformanceMemory {
  usedJSHeapSize: number
  totalJSHeapSize: number
  jsHeapSizeLimit: number
}
interface Performance {
  readonly memory?: PerformanceMemory
}

// UI 装配代码按 id 取元素后读写各种属性（value/disabled/checked/selectedOptions…）。
// 页面是静态模板、id 与标签一一对应，但为它们逐个标注标签名不值得——
// 宽松阶段用索引签名放行这些胶水代码，核心域（鱼/粮/地形）仍有完整类型。
type FlexibleElement = HTMLElement & { [key: string]: any }
