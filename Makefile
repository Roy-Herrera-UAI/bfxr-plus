NODE ?= node
ifeq ($(OS),Windows_NT)
NPM := npm.cmd
else
NPM ?= npm
endif
.DEFAULT_GOAL := help

.PHONY: help build serve test

help:
	@echo "make / make help   Show commands"
	@echo "make build         Build the website into bin/"
	@echo "make serve         Prepare web assets and serve on a free port; print LAN links"
	@echo "make test          Run tests"

build: node_modules/.package-lock.json
	$(NODE) compile.js

serve:
	$(NODE) insert_templates.js
	$(NODE) tools/serve.js

test: node_modules/.package-lock.json
	$(NPM) test

node_modules/.package-lock.json: package.json package-lock.json
	$(NPM) ci
