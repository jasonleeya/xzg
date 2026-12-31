// 配置由各缸共享，数组和嵌套对象同样需要保护。运行时参数使用独立副本。
export function freezeConfig<T extends object>(data: T): T {
  if (!Object.isFrozen(data)) {
    for (const value of Object.values(data)) {
      if (value && typeof value === 'object') freezeConfig(value)
    }
    Object.freeze(data)
  }
  return data
}
