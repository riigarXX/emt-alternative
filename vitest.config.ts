import { defineConfig } from 'vitest/config'

// Configuración aparte de vite.config.ts para no cargar el proxy de desarrollo al pasar los tests.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'api/**/*.test.ts'],
  },
})
