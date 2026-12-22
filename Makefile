.PHONY: ci typecheck lint test app dist dist-linux dist-mac dist-win

ci: typecheck lint test

typecheck:
	npx tsc --noEmit

lint:
	npx eslint .

# thresholds sit just under the current 70.6/67.3/81.3 coverage so regressions fail
test:
	node --test --experimental-test-coverage \
		--test-coverage-include=src/core/**/*.ts --test-coverage-include=src/cli/update_parallel.ts \
		--test-coverage-lines=70 --test-coverage-branches=49 --test-coverage-functions=79 \
		test/test_update_parallel.test.ts test/test_i18n.test.ts

build:
	npx tsc -p tsconfig.build.json
	npx tsc -p tsconfig.desktop.json

# --no-sandbox: node_modules chrome-sandbox is not setuid for unprivileged dev users; packaged builds are unaffected
app: build
	npx electron . --no-sandbox

dist: build
	npx electron-builder

dist-linux: build
	npx electron-builder --linux

dist-mac: build
	npx electron-builder --mac

dist-win: build
	npx electron-builder --win
