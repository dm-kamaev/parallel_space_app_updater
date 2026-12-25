.PHONY: ci typecheck lint test app build dist dist-linux dist-mac dist-win install

ci: typecheck lint test

# exposes `parallel_space_app_updater` on PATH (npm link would need root: global prefix is /usr/local)
install:
	ln -sf $(CURDIR)/src/cli/main.ts $(HOME)/.local/bin/parallel_space_app_updater

typecheck:
	npx tsc --noEmit

lint:
	npx eslint .

# thresholds sit just under the current 70.6/67.3/81.3 coverage so regressions fail
test:
	node --test --experimental-test-coverage \
		--test-coverage-include=src/core/**/*.ts --test-coverage-include=src/cli/main.ts \
		--test-coverage-lines=70 --test-coverage-branches=49 --test-coverage-functions=79 \
		test/test_main.cli.test.ts test/test_i18n.test.ts

build:
	npx tsc -p tsconfig.build.json
	npx tsc -p tsconfig.desktop.json

# --no-sandbox: node_modules chrome-sandbox is not setuid for unprivileged dev users; packaged builds are unaffected
app: build
	npx electron . --no-sandbox

dist: build
	npx electron-builder --publish never

dist-linux: build
	npx electron-builder --linux --publish never

dist-mac: build
	npx electron-builder --mac --publish never

dist-win: build
	npx electron-builder --win --publish never

