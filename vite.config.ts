import { defineConfig } from 'vite'
import { readFile } from 'node:fs/promises'
import { aquariumIcons } from './scripts/icons.mjs'

// 保留访问地址，浏览器可继续读取当前用户在 5173 上保存的造景。
export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: Number(process.env.PORT || 5173), strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: false },
  // 发布产物默认压缩混淆：变量名缩短、注释移除。源码保持可读。
  build: {
    target: 'es2022',
    minify: true,
  },
  plugins: [
    aquariumIcons(),
    {
      name: 'aquarium-credits',
      apply: 'build',
      async generateBundle() {
        const source = [
          await readFile('node_modules/three/LICENSE', 'utf8'),
          await readFile('node_modules/@phosphor-icons/core/LICENSE', 'utf8'),
          'CC0 textures from Poly Haven: brown_photostudio_02, natural_walnut_veneer, rock_boulder_cracked, sandy_gravel, dark_rock_02, rough_wood',
          'CC0 hand adapted from Hand_Nails_R by Miodrag Sejic (DigitalN8m4r3), Godot XR Tools',
          'https://github.com/GodotVR/godot-xr-tools/tree/master/addons/godot-xr-tools/hands',
        ].join('\n')
        this.emitFile({ type: 'asset', fileName: 'LICENSES.txt', source })
      },
    },
  ],
})
