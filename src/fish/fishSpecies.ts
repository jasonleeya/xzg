// 3D 物种目录。每个 id 对应一个模型槽。
// 花色、体色和品系通过同一模型记录中的纹理方案表达。
// 目录用于资产管理，跨栖息型的鱼不代表可直接混养。

// 樱花虾不是游鱼，没有体长与花色字段，其余字段也可选以容纳未来扩展。
export interface Species {
  id: string
  name: string
  scientificName?: string
  group?: string
  displayLengthCm?: number
  small?: boolean
  patterns?: number[]
}

export const fishSpecies: Species[] = [
  {
    id: 'neon',
    name: '霓虹灯鱼',
    scientificName: 'Paracheirodon innesi',
    group: '小型群游鱼',
    displayLengthCm: 3.2,
    small: true,
    patterns: [1],
  },
  {
    id: 'cardinal',
    name: '宝莲灯鱼',
    scientificName: 'Paracheirodon axelrodi',
    group: '小型群游鱼',
    displayLengthCm: 3.2,
    small: true,
    patterns: [1],
  },
  {
    id: 'guppy',
    name: '孔雀鱼',
    scientificName: 'Poecilia reticulata',
    group: '活泼小型鱼',
    displayLengthCm: 4.2,
    small: true,
    patterns: [1, 2, 3, 4],
  },
  {
    id: 'platy',
    name: '月光鱼',
    scientificName: 'Xiphophorus maculatus',
    group: '活泼小型鱼',
    displayLengthCm: 4.5,
    small: true,
    patterns: [1, 2, 3, 4],
  },
  {
    id: 'swordtail',
    name: '剑尾鱼',
    scientificName: 'Xiphophorus hellerii',
    group: '活泼小型鱼',
    displayLengthCm: 7,
    small: true,
    patterns: [1, 2, 3, 4],
  },
  {
    id: 'betta',
    name: '斗鱼',
    scientificName: 'Betta splendens',
    group: '慢游鱼',
    displayLengthCm: 6,
    small: true,
    patterns: [1, 2, 3, 4],
  },
  {
    id: 'zebra_danio',
    name: '斑马鱼',
    scientificName: 'Danio rerio',
    group: '活跃群游鱼',
    displayLengthCm: 5,
    small: true,
    patterns: [1],
  },
  {
    id: 'harlequin_rasbora',
    name: '三角灯鱼',
    scientificName: 'Trigonostigma heteromorpha',
    group: '小型群游鱼',
    displayLengthCm: 4,
    small: true,
    patterns: [1],
  },
  {
    id: 'bronze_corydoras',
    name: '青铜鼠鱼',
    scientificName: 'Corydoras aeneus',
    group: '底栖群游鱼',
    displayLengthCm: 5,
    small: true,
    patterns: [0],
  },
  {
    id: 'honey_gourami',
    name: '蜜丽鱼',
    scientificName: 'Trichogaster chuna',
    group: '暖水鱼',
    displayLengthCm: 5,
    small: true,
    patterns: [0, 1],
  },
  {
    id: 'dwarf_gourami',
    name: '丽丽鱼',
    scientificName: 'Trichogaster lalius',
    group: '暖水鱼',
    displayLengthCm: 7,
    small: true,
    patterns: [1, 2],
  },
  {
    id: 'angelfish',
    name: '神仙鱼',
    scientificName: 'Pterophyllum scalare',
    group: '深体型热带鱼',
    displayLengthCm: 12,
    small: false,
    patterns: [1, 2, 3],
  },
  {
    id: 'goldfish',
    name: '金鱼',
    scientificName: 'Carassius auratus',
    group: '温带鱼',
    displayLengthCm: 10,
    small: false,
    patterns: [0, 1, 2, 3],
  },
  {
    id: 'koi',
    name: '锦鲤',
    scientificName: 'Cyprinus carpio',
    group: '大型池塘鱼',
    displayLengthCm: 12,
    small: false,
    patterns: [1, 0, 3, 2, 5, 4],
  },
]

// 造景面板的鱼种下拉列表。 shrimp 只计数不渲染成游鱼。
export const livestockSpecies: (Species & { color: string })[] = [
  ...fishSpecies.map(({ id, name, patterns, small, displayLengthCm }) => ({
    id,
    name,
    patterns,
    small,
    displayLengthCm,
    color: id === 'neon' || id === 'cardinal' ? '#62d7e7' : '#ffc954',
  })),
  { id: 'shrimp', name: '樱花虾', color: '#fc6c57' },
]

export const speciesById = new Map<string, Species>(fishSpecies.map((entry) => [entry.id, entry]))
