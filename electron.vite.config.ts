import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {},
  preload: {
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: { esbuild: { jsx: 'automatic' }, build: { minify: 'esbuild' } },
})
