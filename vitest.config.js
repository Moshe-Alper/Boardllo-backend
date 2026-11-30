import { defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		environment: 'node',
		include: ['test/**/*.test.js'],
		setupFiles: ['test/setup.js'],
		env: {
			NODE_ENV: 'test',
			SECRET: 'test-secret-not-for-production',
		},
		// The first run may download a MongoDB binary for mongodb-memory-server
		hookTimeout: 120_000,
	},
})
