// Stands in for `import "server-only"` in the integration tests (aliased in vitest.config.mts).
// Next resolves that import itself; under vitest the server modules run in plain Node, where the
// guard has nothing to guard.
export {};
