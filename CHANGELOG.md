# Changelog

Calandria began as a fork of [Operator](https://github.com/iishyfishyy/operator-oss)
by [@iishyfishyy](https://github.com/iishyfishyy), under the Apache License 2.0.
Releases up to and including 0.2.0 were cut while this repository was still a
GitHub fork of that project; 0.3.0 is the first release after the divergence —
detached from the upstream fork network, with the codebase renamed end to end.
Upstream's copyright and license are retained in [NOTICE](NOTICE) and credited
in README's "Name and lineage" section; this changelog only covers Calandria.

## [0.32.2](https://github.com/calandria-dev/calandria/compare/v0.32.1...v0.32.2) (2026-12-31)


### Dependencies

* **deps:** bump minimatch ([3c0af23](https://github.com/calandria-dev/calandria/commit/3c0af23c4d211693d587f5ab2ec13779edc4a22c))
* **deps:** bump minimatch from 11.0.12 to 11.0.31 in /desktop ([#762](https://github.com/calandria-dev/calandria/issues/762)) ([3c0af23](https://github.com/calandria-dev/calandria/commit/3c0af23c4d211693d587f5ab2ec13779edc4a22c))
* **deps:** bump ws to 8.23.4 and js-yaml to 4.3.3 for security advisories ([#764](https://github.com/calandria-dev/calandria/issues/764)) ([3f41ac3](https://github.com/calandria-dev/calandria/commit/3f41ac3667def9a614f224df6a85afeaf32e21b8))

## [0.32.1](https://github.com/calandria-dev/calandria/compare/v0.32.0...v0.32.1) (2026-12-27)


### Bug Fixes

* **server:** keep idle connections open for two minutes ([#758](https://github.com/calandria-dev/calandria/issues/758)) ([a6c305a](https://github.com/calandria-dev/calandria/commit/a6c305a2e002a80946c5971085a31b375efb18c2)), refs [#743](https://github.com/calandria-dev/calandria/issues/743)
* **ui:** keep a running turn's tool calls open when it starts elsewhere ([#757](https://github.com/calandria-dev/calandria/issues/757)) ([3d8af4c](https://github.com/calandria-dev/calandria/commit/3d8af4c454f33943e9a7915eb5a9e4c1571c7eaa)), refs [#706](https://github.com/calandria-dev/calandria/issues/706)

## [0.32.0](https://github.com/calandria-dev/calandria/compare/v0.31.0...v0.32.0) (2026-12-26)


### Features

* **changes:** land work in a set_diff_target repo from the Changes pane ([#708](https://github.com/calandria-dev/calandria/issues/708)) ([14d5e4e](https://github.com/calandria-dev/calandria/commit/14d5e4e0a908608de28322789e69a2e912c8dede))


### Bug Fixes

* **codex:** price and offer gpt-6.3-astra and gpt-6.2-astra ([#723](https://github.com/calandria-dev/calandria/issues/723)) ([325a704](https://github.com/calandria-dev/calandria/commit/325a704f0f08cb015e8508cd358618b1e96fa298))
* **docker:** bump the image's npm to 12.2.3 to clear the weekly scan ([#727](https://github.com/calandria-dev/calandria/issues/727)) ([5978117](https://github.com/calandria-dev/calandria/commit/5978117b57d1df71d5e4e3fc85ecab16200204a8))


### Dependencies

* **deps-dev:** bump vite from 6.4.5 to 6.4.6 in the npm_and_yarn group across 1 directory ([#736](https://github.com/calandria-dev/calandria/issues/736)) ([d86cc62](https://github.com/calandria-dev/calandria/commit/d86cc62631d8781b4b9a1209ba1a5602734411db))
* **deps:** bump Codex CLI to 0.175.0 ([#717](https://github.com/calandria-dev/calandria/issues/717)) ([6188131](https://github.com/calandria-dev/calandria/commit/61881319b4727a62c6d2913e2004a0fe1a0ee4b8))
* **deps:** bump Codex CLI to 0.177.1 ([#721](https://github.com/calandria-dev/calandria/issues/721)) ([4bf0473](https://github.com/calandria-dev/calandria/commit/4bf0473a78d1af4dd5eeefc211d2044cb26f2dda))
* **deps:** bump Codex CLI to 0.177.4 ([#724](https://github.com/calandria-dev/calandria/issues/724)) ([eb6329b](https://github.com/calandria-dev/calandria/commit/eb6329b9e7f3774a82092a858e0c3a62535e1f70))
* **deps:** bump Codex CLI to 0.179.0 ([#737](https://github.com/calandria-dev/calandria/issues/737)) ([14fc45a](https://github.com/calandria-dev/calandria/commit/14fc45a6e329ef3847b06607ba3d865bbff48aa8))
* **deps:** bump dompurify from 3.4.17 to 3.5.1 in the npm_and_yarn group across 1 directory ([#712](https://github.com/calandria-dev/calandria/issues/712)) ([f4ed4bf](https://github.com/calandria-dev/calandria/commit/f4ed4bff1c81b18a0526ad077a70da39718919ea))
* **deps:** bump minimatch ([35c8663](https://github.com/calandria-dev/calandria/commit/35c86637e1079352a0693259b50ac9bc19520188))
* **deps:** bump minimatch from 11.0.8 to 11.0.12 in /desktop in the npm_and_yarn group across 1 directory ([#718](https://github.com/calandria-dev/calandria/issues/718)) ([35c8663](https://github.com/calandria-dev/calandria/commit/35c86637e1079352a0693259b50ac9bc19520188))
* **deps:** bump node ([220e33c](https://github.com/calandria-dev/calandria/commit/220e33c9edf731d2decf964baeab8ac01823153b))
* **deps:** bump node ([1c82c7d](https://github.com/calandria-dev/calandria/commit/1c82c7dcaaa6205bfa72309185818fc276d85a2d))
* **deps:** bump node from `5df7998` to `c54438b` in the base-image group ([#709](https://github.com/calandria-dev/calandria/issues/709)) ([1c82c7d](https://github.com/calandria-dev/calandria/commit/1c82c7dcaaa6205bfa72309185818fc276d85a2d))
* **deps:** bump node from `c54438b` to `91800df` in the base-image group ([#750](https://github.com/calandria-dev/calandria/issues/750)) ([220e33c](https://github.com/calandria-dev/calandria/commit/220e33c9edf731d2decf964baeab8ac01823153b))
* **deps:** bump semver from 7.8.5 to 7.8.6 in the npm_and_yarn group across 1 directory ([#730](https://github.com/calandria-dev/calandria/issues/730)) ([1b01dd0](https://github.com/calandria-dev/calandria/commit/1b01dd05817aecac9ec68a45da802d828db9b7da))
* **deps:** bump the gh CLI to 2.107.0 ([#725](https://github.com/calandria-dev/calandria/issues/725)) ([38b72dc](https://github.com/calandria-dev/calandria/commit/38b72dc6b2a1518411fcf2934854ec7d0d8a37b3))
* **deps:** bump the gh CLI to 2.108.0 ([#753](https://github.com/calandria-dev/calandria/issues/753)) ([eed5e7d](https://github.com/calandria-dev/calandria/commit/eed5e7d86192dbe4b472da74d7731fe217a54f24))
* **deps:** bump the npm_and_yarn group across 1 directory with 2 updates ([#746](https://github.com/calandria-dev/calandria/issues/746)) ([31c8a85](https://github.com/calandria-dev/calandria/commit/31c8a854eaab605c1d4811d5ab44487697eaec9e))
* **deps:** refresh agent CLI pins ([#704](https://github.com/calandria-dev/calandria/issues/704)) ([555f26f](https://github.com/calandria-dev/calandria/commit/555f26fa8fbed65f1282e31f7389a6c35f6b4def))
* **deps:** refresh agent CLI pins ([#714](https://github.com/calandria-dev/calandria/issues/714)) ([bdb815a](https://github.com/calandria-dev/calandria/commit/bdb815ab27e2aff1f7177a1d16c411fae0acf7d3))
* **deps:** refresh agent CLI pins ([#715](https://github.com/calandria-dev/calandria/issues/715)) ([3570a78](https://github.com/calandria-dev/calandria/commit/3570a78c8b590bee74b0a991ca7129afb440e204))
* **deps:** refresh agent CLI pins ([#719](https://github.com/calandria-dev/calandria/issues/719)) ([9247002](https://github.com/calandria-dev/calandria/commit/92470024410d195cf151a6e99e8550e816c5f274))
* **deps:** refresh agent CLI pins ([#722](https://github.com/calandria-dev/calandria/issues/722)) ([db447cb](https://github.com/calandria-dev/calandria/commit/db447cbbc8848db264ad625a179ae505b7d65566))
* **deps:** refresh agent CLI pins ([#726](https://github.com/calandria-dev/calandria/issues/726)) ([0ff4942](https://github.com/calandria-dev/calandria/commit/0ff49425a5946f2c76cdec20cd116c5579a15a61))
* **deps:** refresh agent CLI pins ([#729](https://github.com/calandria-dev/calandria/issues/729)) ([2dfec8e](https://github.com/calandria-dev/calandria/commit/2dfec8e1d29083dafe8f05554d953b1a248f45ea))
* **deps:** refresh agent CLI pins ([#731](https://github.com/calandria-dev/calandria/issues/731)) ([f441d4a](https://github.com/calandria-dev/calandria/commit/f441d4ae49cde6b510a6450fa4ba57a9443d5971))
* **deps:** refresh agent CLI pins ([#734](https://github.com/calandria-dev/calandria/issues/734)) ([1cdc881](https://github.com/calandria-dev/calandria/commit/1cdc881ce7c3e48d2fb8a5583ee5637160337d0f))
* **deps:** refresh agent CLI pins ([#735](https://github.com/calandria-dev/calandria/issues/735)) ([2fd101c](https://github.com/calandria-dev/calandria/commit/2fd101c42c93be189840e2c18c1d9a57958dda16))
* **deps:** refresh agent CLI pins ([#740](https://github.com/calandria-dev/calandria/issues/740)) ([d58ff9f](https://github.com/calandria-dev/calandria/commit/d58ff9f4ef9fc31a8a15abaecfc0cbdb75838ba7))
* **deps:** refresh agent CLI pins ([#741](https://github.com/calandria-dev/calandria/issues/741)) ([65e716a](https://github.com/calandria-dev/calandria/commit/65e716ab2d292f1a30ad1b140ba29725007fc0f2))
* **deps:** refresh agent CLI pins ([#742](https://github.com/calandria-dev/calandria/issues/742)) ([00b8815](https://github.com/calandria-dev/calandria/commit/00b88158f7beefb3c7543f3289798f018196534d))
* **deps:** refresh agent CLI pins ([#744](https://github.com/calandria-dev/calandria/issues/744)) ([062d53e](https://github.com/calandria-dev/calandria/commit/062d53efb8abe8bd306ea64e8c3495a9278b94d3))
* **deps:** refresh agent CLI pins ([#749](https://github.com/calandria-dev/calandria/issues/749)) ([41e95cd](https://github.com/calandria-dev/calandria/commit/41e95cda86a31bf4a1b2eb0bf05a392dc142c2e3))

## [0.31.0](https://github.com/calandria-dev/calandria/compare/v0.30.0...v0.31.0) (2026-12-02)


### Features

* **agents:** let a session point the Changes pane at another repo ([#698](https://github.com/calandria-dev/calandria/issues/698)) ([b8c3c17](https://github.com/calandria-dev/calandria/commit/b8c3c170b309cac04062c8b13357d173129d012c))
* **coordinator:** add a cross-project coordinator chat ([#700](https://github.com/calandria-dev/calandria/issues/700)) ([be45388](https://github.com/calandria-dev/calandria/commit/be453883b47028e733dad33367bf4470f029f4bc))
* **transcript:** fold a finished turn's tool calls behind a disclosure row ([#697](https://github.com/calandria-dev/calandria/issues/697)) ([240a528](https://github.com/calandria-dev/calandria/commit/240a5282a7f3de503882455ab9d396dc8505e213))


### Dependencies

* **deps:** refresh agent CLI pins ([#703](https://github.com/calandria-dev/calandria/issues/703)) ([3a06d0c](https://github.com/calandria-dev/calandria/commit/3a06d0c298d8a49760cff455def58e3a1aeec47a))

## [0.30.0](https://github.com/calandria-dev/calandria/compare/v0.29.1...v0.30.0) (2026-11-30)


### Features

* **transcript:** show images the agent views with Read in the tool card ([#693](https://github.com/calandria-dev/calandria/issues/693)) ([380b1ea](https://github.com/calandria-dev/calandria/commit/380b1ea7866d9e7d26bc15eb3bbc198f4e1739f1))
* **tray:** filter suggestions by status and show where each one runs ([#692](https://github.com/calandria-dev/calandria/issues/692)) ([8452925](https://github.com/calandria-dev/calandria/commit/845292543fdcd83c91a97873b11396450c22a3d9))


### Bug Fixes

* **codex:** offer GPT-6.2 Sol in the Codex model picker ([#673](https://github.com/calandria-dev/calandria/issues/673)) ([e582705](https://github.com/calandria-dev/calandria/commit/e5827059776433a235b3c1cee5db9920fb696ff7))
* **codex:** price gpt-6.2-sol and bump the gh CLI to 2.105.0 ([#670](https://github.com/calandria-dev/calandria/issues/670)) ([9b38451](https://github.com/calandria-dev/calandria/commit/9b38451338a15ea9c83eda0088f6bb1613d67b27))
* **desktop:** unpack the bundled Windows node with PowerShell 5.1's own Archive module ([#679](https://github.com/calandria-dev/calandria/issues/679)) ([975b578](https://github.com/calandria-dev/calandria/commit/975b5789883ab4ad64cbf2eb1cbc81360ca72c6e))
* **runbooks:** drop a stale runbook list that lands after a project switch ([#689](https://github.com/calandria-dev/calandria/issues/689)) ([24eb8d4](https://github.com/calandria-dev/calandria/commit/24eb8d45d55027925a13c6057795b9a7c89c99b4))


### Dependencies

* **deps:** bump Codex CLI to 0.170.0 ([#672](https://github.com/calandria-dev/calandria/issues/672)) ([ef09dd9](https://github.com/calandria-dev/calandria/commit/ef09dd94a5533b6efedb33ae4c557f030370c4fa))
* **deps:** bump hono from 4.13.13 to 4.13.19 in the npm_and_yarn group across 1 directory ([#676](https://github.com/calandria-dev/calandria/issues/676)) ([7e98945](https://github.com/calandria-dev/calandria/commit/7e989453b1a0172ffbbd0464b34a744f38497cd2))
* **deps:** bump next from 15.5.28 to 15.5.29 in the npm_and_yarn group across 1 directory ([#681](https://github.com/calandria-dev/calandria/issues/681)) ([b052e6c](https://github.com/calandria-dev/calandria/commit/b052e6c876e39e933c5b42924a82468d1a487f7e))
* **deps:** bump node ([53f6ef7](https://github.com/calandria-dev/calandria/commit/53f6ef7f63cc0315debfd684026fb3ebef5f6961))
* **deps:** bump node from `2989926` to `5df7998` in the base-image group ([#677](https://github.com/calandria-dev/calandria/issues/677)) ([53f6ef7](https://github.com/calandria-dev/calandria/commit/53f6ef7f63cc0315debfd684026fb3ebef5f6961))
* **deps:** bump the gh CLI to 2.106.0 ([#688](https://github.com/calandria-dev/calandria/issues/688)) ([a215c8f](https://github.com/calandria-dev/calandria/commit/a215c8fbc8d1cc5a3349c34f0f1f69422a81384b))
* **deps:** refresh agent CLI pins ([#674](https://github.com/calandria-dev/calandria/issues/674)) ([d7979fa](https://github.com/calandria-dev/calandria/commit/d7979fa18710c54abba6254cef6c5b7f7631ec71))
* **deps:** refresh agent CLI pins ([#675](https://github.com/calandria-dev/calandria/issues/675)) ([5879fde](https://github.com/calandria-dev/calandria/commit/5879fdeed011c30e1ba1164f3f41aa9284c95837))
* **deps:** refresh agent CLI pins ([#680](https://github.com/calandria-dev/calandria/issues/680)) ([82ca06e](https://github.com/calandria-dev/calandria/commit/82ca06e66f273ecf76d75fc4b44012522c82043d))
* **deps:** refresh agent CLI pins ([#685](https://github.com/calandria-dev/calandria/issues/685)) ([3c2194c](https://github.com/calandria-dev/calandria/commit/3c2194c5fed0304e88b2a3d8054696c1e4df148d))
* **deps:** refresh agent CLI pins ([#686](https://github.com/calandria-dev/calandria/issues/686)) ([1c0c9d9](https://github.com/calandria-dev/calandria/commit/1c0c9d96db0c1f19627e477f433c5556727a8db7))
* **deps:** refresh agent CLI pins ([#694](https://github.com/calandria-dev/calandria/issues/694)) ([d83e34a](https://github.com/calandria-dev/calandria/commit/d83e34a2608e03b4dd1442d4a30cb7d606ea8c75))

## [0.29.1](https://github.com/calandria-dev/calandria/compare/v0.29.0...v0.29.1) (2026-11-18)


### Dependencies

* **deps:** refresh agent CLI pins ([#668](https://github.com/calandria-dev/calandria/issues/668)) ([a330637](https://github.com/calandria-dev/calandria/commit/a330637d1b2233a8b644e0c0ae45d4ec24aba3ed))

## [0.29.0](https://github.com/calandria-dev/calandria/compare/v0.28.1...v0.29.0) (2026-11-17)


### Features

* **models:** offer Mythos 5.2 and 5.1 in the Claude model picker ([#666](https://github.com/calandria-dev/calandria/issues/666)) ([4874a85](https://github.com/calandria-dev/calandria/commit/4874a8502367b3187099da435b5e070f63f7548d))
* **session:** split effort and permissions into separate header chips ([#664](https://github.com/calandria-dev/calandria/issues/664)) ([8338829](https://github.com/calandria-dev/calandria/commit/8338829ab6ba78c4e01662388387a8edea019b8f))


### Bug Fixes

* **docker:** bump pinned gh CLI to 2.104.0 ([#660](https://github.com/calandria-dev/calandria/issues/660)) ([2497b1a](https://github.com/calandria-dev/calandria/commit/2497b1ae10ffbccdf354f00611a9ba4b7b0e54e2)), closes [#652](https://github.com/calandria-dev/calandria/issues/652)


### Dependencies

* **deps:** bump @hono/node-server from 2.1.5 to 2.1.8 in the npm_and_yarn group across 1 directory ([#655](https://github.com/calandria-dev/calandria/issues/655)) ([197556f](https://github.com/calandria-dev/calandria/commit/197556fb2c8622b9b9676a9eadb91307a9f1c67a))
* **deps:** bump Codex CLI to 0.168.0 ([#658](https://github.com/calandria-dev/calandria/issues/658)) ([210c327](https://github.com/calandria-dev/calandria/commit/210c327f5b2e875327c3c00c6fd3f9034a666a2c))
* **deps:** bump Codex CLI to 0.169.0 ([#661](https://github.com/calandria-dev/calandria/issues/661)) ([723f2f4](https://github.com/calandria-dev/calandria/commit/723f2f486e81923bc40bffd9ce15e6255c6d6d98))
* **deps:** clear Dependabot alert [#108](https://github.com/calandria-dev/calandria/issues/108) (minimatch in desktop) ([#651](https://github.com/calandria-dev/calandria/issues/651)) ([3e1bdfb](https://github.com/calandria-dev/calandria/commit/3e1bdfbf1fe5cd39a3ccf35209692dbc578b7fd6))
* **deps:** refresh agent CLI pins ([#663](https://github.com/calandria-dev/calandria/issues/663)) ([9e0f2e7](https://github.com/calandria-dev/calandria/commit/9e0f2e77e5ef8d76496110a6d3eba7926a691c3e))
* **deps:** refresh agent CLI pins ([#665](https://github.com/calandria-dev/calandria/issues/665)) ([1987c33](https://github.com/calandria-dev/calandria/commit/1987c33d7f422eeddda8465068faf2fdb40ec1f8))

## [0.28.1](https://github.com/calandria-dev/calandria/compare/v0.28.0...v0.28.1) (2026-11-13)


### Dependencies

* **deps:** refresh agent CLI pins ([#653](https://github.com/calandria-dev/calandria/issues/653)) ([5bc7a3d](https://github.com/calandria-dev/calandria/commit/5bc7a3da399e10ee4c674bedba22b766e25edf63))

## [0.28.0](https://github.com/calandria-dev/calandria/compare/v0.27.8...v0.28.0) (2026-11-12)


### Features

* **auth:** add CALANDRIA_API_TOKEN and record the server URL for CLI clients ([#649](https://github.com/calandria-dev/calandria/issues/649)) ([0696627](https://github.com/calandria-dev/calandria/commit/069662783802211825069b0085b45c5c865a8a28))


### Bug Fixes

* **agents:** pin Fable 5.2 in the Claude model picker ([#648](https://github.com/calandria-dev/calandria/issues/648)) ([d6cdf24](https://github.com/calandria-dev/calandria/commit/d6cdf249bc3832446fba998fc0d4573fa7947a20))

## [0.27.8](https://github.com/calandria-dev/calandria/compare/v0.27.7...v0.27.8) (2026-11-12)


### Dependencies

* **deps:** bump Codex CLI to 0.167.2 ([#646](https://github.com/calandria-dev/calandria/issues/646)) ([1a52679](https://github.com/calandria-dev/calandria/commit/1a52679795c967b85529e9b4584f551f9af4f906))

## [0.27.7](https://github.com/calandria-dev/calandria/compare/v0.27.6...v0.27.7) (2026-11-10)


### Dependencies

* **deps:** bump Codex CLI to 0.167.1 ([#644](https://github.com/calandria-dev/calandria/issues/644)) ([1312f19](https://github.com/calandria-dev/calandria/commit/1312f19197ba1441e0d35ea480ebc9875ea5c94c))

## [0.27.6](https://github.com/calandria-dev/calandria/compare/v0.27.5...v0.27.6) (2026-11-10)


### Dependencies

* **deps:** refresh agent CLI pins ([#641](https://github.com/calandria-dev/calandria/issues/641)) ([2bd695a](https://github.com/calandria-dev/calandria/commit/2bd695a99e5650477ecbd4694d88548b5efa4ea4))
* **deps:** refresh agent CLI pins ([#643](https://github.com/calandria-dev/calandria/issues/643)) ([b4fd16a](https://github.com/calandria-dev/calandria/commit/b4fd16a19e30fd76690b5a681b70d7c5855354f0))

## [0.27.5](https://github.com/calandria-dev/calandria/compare/v0.27.4...v0.27.5) (2026-11-06)


### Dependencies

* **deps:** refresh agent CLI pins ([#638](https://github.com/calandria-dev/calandria/issues/638)) ([83ba16c](https://github.com/calandria-dev/calandria/commit/83ba16c2e68e6da610fa1878c76c001bd3b0ea8c))

## [0.27.4](https://github.com/calandria-dev/calandria/compare/v0.27.3...v0.27.4) (2026-11-06)


### Bug Fixes

* **shell:** keep a Work Center chip's destination through boot ([#636](https://github.com/calandria-dev/calandria/issues/636)) ([6046a06](https://github.com/calandria-dev/calandria/commit/6046a06f1397721f50d8e1162f6066a7050ed04a))

## [0.27.3](https://github.com/calandria-dev/calandria/compare/v0.27.2...v0.27.3) (2026-11-06)


### Dependencies

* **deps:** bump Codex CLI to 0.167.0 ([#634](https://github.com/calandria-dev/calandria/issues/634)) ([411d3e2](https://github.com/calandria-dev/calandria/commit/411d3e2e7b0ba15faf6681458a5a61bb63393805))

## [0.27.2](https://github.com/calandria-dev/calandria/compare/v0.27.1...v0.27.2) (2026-11-04)


### Dependencies

* **deps:** refresh agent CLI pins ([#630](https://github.com/calandria-dev/calandria/issues/630)) ([473eb71](https://github.com/calandria-dev/calandria/commit/473eb713412ee5a75a18470693abc81c31c65c70))

## [0.27.1](https://github.com/calandria-dev/calandria/compare/v0.27.0...v0.27.1) (2026-11-03)


### Dependencies

* **deps:** refresh agent CLI pins ([#628](https://github.com/calandria-dev/calandria/issues/628)) ([abcdc88](https://github.com/calandria-dev/calandria/commit/abcdc8830fcff60239c958ab738b227805bc88bb))

## [0.27.0](https://github.com/calandria-dev/calandria/compare/v0.26.5...v0.27.0) (2026-11-01)


### Features

* background fetch per project and Fix with AI for a diverged base ([#625](https://github.com/calandria-dev/calandria/issues/625)) ([e040b76](https://github.com/calandria-dev/calandria/commit/e040b76d9f6be518348fb59294f2a2d7cd61f79b))
* **transcript:** render inline images from worktree paths ([#627](https://github.com/calandria-dev/calandria/issues/627)) ([8dbd4f5](https://github.com/calandria-dev/calandria/commit/8dbd4f5488aed92a574028dff05b378448f50e12))


### Bug Fixes

* **git:** override GIT_EDITOR during continueWorktreeRebase ([#623](https://github.com/calandria-dev/calandria/issues/623)) ([32067a9](https://github.com/calandria-dev/calandria/commit/32067a94367b77311ce4d503c5f6d467ad9e5762))
* **ui:** do not report running or unstarted task as running in main repo ([#612](https://github.com/calandria-dev/calandria/issues/612)) ([#624](https://github.com/calandria-dev/calandria/issues/624)) ([58d9370](https://github.com/calandria-dev/calandria/commit/58d9370c501f6457e7e546fac575dcda155af5c0))

## [0.26.5](https://github.com/calandria-dev/calandria/compare/v0.26.4...v0.26.5) (2026-10-31)


### Dependencies

* **deps:** refresh agent CLI pins ([#621](https://github.com/calandria-dev/calandria/issues/621)) ([813cb30](https://github.com/calandria-dev/calandria/commit/813cb30cd3a72f5c9adaf75c1e48673fa35c4f31))

## [0.26.4](https://github.com/calandria-dev/calandria/compare/v0.26.3...v0.26.4) (2026-10-30)


### Dependencies

* **deps:** refresh agent CLI pins ([#619](https://github.com/calandria-dev/calandria/issues/619)) ([190c6d6](https://github.com/calandria-dev/calandria/commit/190c6d67285f47a40a5c0b238e215209d3d6863a))

## [0.26.3](https://github.com/calandria-dev/calandria/compare/v0.26.2...v0.26.3) (2026-10-29)


### Dependencies

* **deps:** bump Codex CLI to 0.166.0 ([#615](https://github.com/calandria-dev/calandria/issues/615)) ([7591a51](https://github.com/calandria-dev/calandria/commit/7591a5106f2484f3266342586467657c03e7421e))

## [0.26.2](https://github.com/calandria-dev/calandria/compare/v0.26.1...v0.26.2) (2026-10-29)


### Dependencies

* **deps:** bump @hono/node-server from 2.1.0 to 2.1.5 in the npm_and_yarn group across 1 directory ([#613](https://github.com/calandria-dev/calandria/issues/613)) ([c958df7](https://github.com/calandria-dev/calandria/commit/c958df7b786984eec479d775445b807d5445c409))

## [0.26.1](https://github.com/calandria-dev/calandria/compare/v0.26.0...v0.26.1) (2026-10-28)


### Bug Fixes

* **desktop:** keep checking for updates after one has downloaded ([#610](https://github.com/calandria-dev/calandria/issues/610)) ([a3d9296](https://github.com/calandria-dev/calandria/commit/a3d9296e4472217aaca812410e78d06b7cff7a8a))

## [0.26.0](https://github.com/calandria-dev/calandria/compare/v0.25.0...v0.26.0) (2026-10-28)


### Features

* **usage:** match the Usage Center design return ([#609](https://github.com/calandria-dev/calandria/issues/609)) ([341f2ca](https://github.com/calandria-dev/calandria/commit/341f2ca3463bbf11646793926fe8c7757eb17b11))


### Bug Fixes

* **agent-tools:** refuse update_task status=done on another task with an unread clean scheduled run ([#598](https://github.com/calandria-dev/calandria/issues/598)) ([3450a9a](https://github.com/calandria-dev/calandria/commit/3450a9ae33dd7ac7368ae5e519b9d734b10ce7b9))
* **codex:** handle provider 503 errors and preserve running command context ([#491](https://github.com/calandria-dev/calandria/issues/491)) ([#600](https://github.com/calandria-dev/calandria/issues/600)) ([9d9916b](https://github.com/calandria-dev/calandria/commit/9d9916b0d1e9a7c841206d717c78832d77f3f9f1))
* **git:** guard task PRs against inherited local base work ([#604](https://github.com/calandria-dev/calandria/issues/604)) ([0de1616](https://github.com/calandria-dev/calandria/commit/0de16167b3ebdc248147bb0cf142c4c2c584ed1f))
* **git:** stop treating a zero-commit task branch as already merged ([#597](https://github.com/calandria-dev/calandria/issues/597)) ([287f1f0](https://github.com/calandria-dev/calandria/commit/287f1f071b018da7d839d58e1be494df77ef1fb1))
* **reclaim:** refuse to tear down a checkout this server can't delete ([#608](https://github.com/calandria-dev/calandria/issues/608)) ([d549016](https://github.com/calandria-dev/calandria/commit/d549016a8fadfe9f0aa8f2fc3f6324e7bd106fcd))
* **shell:** read the OS color scheme through useSyncExternalStore ([#599](https://github.com/calandria-dev/calandria/issues/599)) ([a14de36](https://github.com/calandria-dev/calandria/commit/a14de368d0eaecec51aa9b92d29d830dadf5d0ef))
* **test:** run Docker tests as the host user so reclaim can delete worktrees ([#606](https://github.com/calandria-dev/calandria/issues/606)) ([e436d30](https://github.com/calandria-dev/calandria/commit/e436d3021bde4862b2552b704b7bafa449dcfb54))


### Dependencies

* **deps:** refresh agent CLI pins ([#607](https://github.com/calandria-dev/calandria/issues/607)) ([7845bee](https://github.com/calandria-dev/calandria/commit/7845bee5390fcdc342a8d83821f882d5cb445741))
* **docker:** bump pinned gh CLI to 2.103.3 ([#592](https://github.com/calandria-dev/calandria/issues/592)) ([#603](https://github.com/calandria-dev/calandria/issues/603)) ([b1855d1](https://github.com/calandria-dev/calandria/commit/b1855d1d1eb631ca52369f67f4453158df8fa7b7))

## [0.25.0](https://github.com/calandria-dev/calandria/compare/v0.24.1...v0.25.0) (2026-10-27)


### Features

* **usage:** record weekly usage peaks and infer each agent's primary/occasional role ([#591](https://github.com/calandria-dev/calandria/issues/591)) ([dc520a9](https://github.com/calandria-dev/calandria/commit/dc520a927365ba2ecde83746654dedf3acb8ca4e))
* **usage:** replace per-agent plan pills with one Usage Center chip ([#594](https://github.com/calandria-dev/calandria/issues/594)) ([278bef3](https://github.com/calandria-dev/calandria/commit/278bef3de82ed56dfef35c61e02b05763d177355))


### Bug Fixes

* **git:** distinguish legitimate heading underlines from merge conflict markers ([#480](https://github.com/calandria-dev/calandria/issues/480)) ([#585](https://github.com/calandria-dev/calandria/issues/585)) ([f9e6208](https://github.com/calandria-dev/calandria/commit/f9e620800eddaf1ecd53332ebf26c56c826726e6))
* **pr:** honor explicit metadata when updating an existing PR ([#588](https://github.com/calandria-dev/calandria/issues/588)) ([24284e1](https://github.com/calandria-dev/calandria/commit/24284e158688ead5677fbf497f8504c5d2b3174f))
* **terminal:** name the real cause when the /pty upgrade is refused ([#587](https://github.com/calandria-dev/calandria/issues/587)) ([bb56852](https://github.com/calandria-dev/calandria/commit/bb568521b085e35a2aa1e299e5a76c6852a8e747))
* **test:** isolate Docker dependency caches for parallel worktrees ([#590](https://github.com/calandria-dev/calandria/issues/590)) ([c059a9b](https://github.com/calandria-dev/calandria/commit/c059a9b452bb95857c1bfe9d3f9cd9776cc4c962))
* **test:** isolate Docker dependency caches for parallel worktrees (calandria task nB0poHAdLnON7f4xdsQO4) ([c059a9b](https://github.com/calandria-dev/calandria/commit/c059a9b452bb95857c1bfe9d3f9cd9776cc4c962))
* **ui:** render fallback bug report cards for nested Codex tool calls ([#481](https://github.com/calandria-dev/calandria/issues/481)) ([#589](https://github.com/calandria-dev/calandria/issues/589)) ([50be81e](https://github.com/calandria-dev/calandria/commit/50be81edad58bee2e28c32feae904b6de3dd9148))


### Dependencies

* **deps-dev:** bump http-cache-semantics ([43dbf1a](https://github.com/calandria-dev/calandria/commit/43dbf1a85083feefc94444668824eb41b9eaeecf))
* **deps-dev:** bump http-cache-semantics from 4.2.0 to 4.3.0 in /desktop in the npm_and_yarn group across 1 directory ([#595](https://github.com/calandria-dev/calandria/issues/595)) ([43dbf1a](https://github.com/calandria-dev/calandria/commit/43dbf1a85083feefc94444668824eb41b9eaeecf))
* **deps:** refresh agent CLI pins ([#593](https://github.com/calandria-dev/calandria/issues/593)) ([c043b8e](https://github.com/calandria-dev/calandria/commit/c043b8e0ccab0bb38e5e8f34a13331d1364f3595))

## [0.24.1](https://github.com/calandria-dev/calandria/compare/v0.24.0...v0.24.1) (2026-10-26)


### Bug Fixes

* **build:** silence the workspace-root and edge-runtime build warnings ([#579](https://github.com/calandria-dev/calandria/issues/579)) ([e9524a4](https://github.com/calandria-dev/calandria/commit/e9524a4c2c4c0cb81ccffe1ce95e45d960f08a81))
* **desktop:** handle revoked OIDC refresh token and halt retry loop ([#477](https://github.com/calandria-dev/calandria/issues/477)) ([#581](https://github.com/calandria-dev/calandria/issues/581)) ([7408d76](https://github.com/calandria-dev/calandria/commit/7408d76aa28952338f06d146e166843efb28baf0))


### Performance Improvements

* **services:** make the win32 boot-restore orphan probe non-blocking ([#583](https://github.com/calandria-dev/calandria/issues/583)) ([27c59ea](https://github.com/calandria-dev/calandria/commit/27c59eadca33e76e969e07d526984049452805b9))
* **services:** probe orphan command lines asynchronously and concurrently on win32 ([27c59ea](https://github.com/calandria-dev/calandria/commit/27c59eadca33e76e969e07d526984049452805b9))

## [0.24.0](https://github.com/calandria-dev/calandria/compare/v0.23.0...v0.24.0) (2026-10-25)


### Features

* **work-center:** list running tasks first and collapse sections ([#574](https://github.com/calandria-dev/calandria/issues/574)) ([7bef943](https://github.com/calandria-dev/calandria/commit/7bef943216b203154293af9b9fbefa19e462a55a))


### Bug Fixes

* **desktop:** send the instance credential on the /pty WebSocket upgrade ([#577](https://github.com/calandria-dev/calandria/issues/577)) ([cd9f6dc](https://github.com/calandria-dev/calandria/commit/cd9f6dcb70538fb7e0600f7bf20b3cb2a9d751f7))
* **pty:** contain PTY startup failures and adopt the ConPTY handle fix ([#578](https://github.com/calandria-dev/calandria/issues/578)) ([2f152bf](https://github.com/calandria-dev/calandria/commit/2f152bf108b396ffca6a0893909d4d57a77a313c))
* **work-center:** list finished turns as needing you and clear all edits with one acknowledge ([#576](https://github.com/calandria-dev/calandria/issues/576)) ([d8fe154](https://github.com/calandria-dev/calandria/commit/d8fe15462f82b540c8583b67983e0b60ec51b157))

## [0.23.0](https://github.com/calandria-dev/calandria/compare/v0.22.2...v0.23.0) (2026-10-25)


### Features

* **work-center:** replace the Needs you inbox with Work Center and add agent review submissions ([#572](https://github.com/calandria-dev/calandria/issues/572)) ([ca7a753](https://github.com/calandria-dev/calandria/commit/ca7a753e01cd62d0c2b4936a910dc80e92418f5a))
* **work-center:** submit-review tools and completion safeguards (WC-13) ([ca7a753](https://github.com/calandria-dev/calandria/commit/ca7a753e01cd62d0c2b4936a910dc80e92418f5a))
* **work-center:** transition-based notifications and desktop counts ([ca7a753](https://github.com/calandria-dev/calandria/commit/ca7a753e01cd62d0c2b4936a910dc80e92418f5a))


### Bug Fixes

* **deps:** resolve remaining production audit findings ([#562](https://github.com/calandria-dev/calandria/issues/562)) ([de22845](https://github.com/calandria-dev/calandria/commit/de22845990401e48cd7901ca0af766b00dbb6e6e))
* **work-center:** drop closed tasks' agent edits and keep row titles readable ([#573](https://github.com/calandria-dev/calandria/issues/573)) ([53c202c](https://github.com/calandria-dev/calandria/commit/53c202c8fcd305eb13ed831ae62f9afbdccaccf4))
* **work-center:** stop the project count cache serving a stale zero (WC-11) ([ca7a753](https://github.com/calandria-dev/calandria/commit/ca7a753e01cd62d0c2b4936a910dc80e92418f5a))


### Dependencies

* **deps:** bump Claude Code CLI to 2.1.310 and Agent SDK to 0.3.310 ([#459](https://github.com/calandria-dev/calandria/issues/459)) ([#558](https://github.com/calandria-dev/calandria/issues/558)) ([872d862](https://github.com/calandria-dev/calandria/commit/872d862838075c63fa506d63e3f4d686a8814781))
* **deps:** refresh agent CLI pins ([#560](https://github.com/calandria-dev/calandria/issues/560)) ([61409ee](https://github.com/calandria-dev/calandria/commit/61409eec9dc0beaaa36a9b828b5e270527e7a42d))

## [0.22.2](https://github.com/calandria-dev/calandria/compare/v0.22.1...v0.22.2) (2026-10-24)


### Bug Fixes

* **docker:** stop agy and gh pins from breaking image builds ([#555](https://github.com/calandria-dev/calandria/issues/555)) ([e1a6a7d](https://github.com/calandria-dev/calandria/commit/e1a6a7dd2de3429a3132f92fe9771e7246651cab))

## [0.22.1](https://github.com/calandria-dev/calandria/compare/v0.22.0...v0.22.1) (2026-10-24)


### Bug Fixes

* **composer:** attach files on a phone and keep them across rotation ([#549](https://github.com/calandria-dev/calandria/issues/549)) ([f33754f](https://github.com/calandria-dev/calandria/commit/f33754fc0225edc21a1bafd1acfb2eda56eca48a))
* **docker:** bump agy CLI pin to 1.4.7 ([#554](https://github.com/calandria-dev/calandria/issues/554)) ([9e2786c](https://github.com/calandria-dev/calandria/commit/9e2786cddd30b71ad656d75eca472727307bec61))

## [0.22.0](https://github.com/calandria-dev/calandria/compare/v0.21.4...v0.22.0) (2026-10-24)


### Features

* **transcript:** render mermaid diagrams in chat messages ([#545](https://github.com/calandria-dev/calandria/issues/545)) ([b9212f5](https://github.com/calandria-dev/calandria/commit/b9212f575841c9b2281dbabbdbfc2bedb5192d54))


### Bug Fixes

* **security:** bump body-parser to 2.4.0 for GHSA-27r3-jxmh-p828 ([#541](https://github.com/calandria-dev/calandria/issues/541)) ([29c5921](https://github.com/calandria-dev/calandria/commit/29c59214e3b0d525eb07c0c2a1d64b4f11f44536))


### Dependencies

* **deps-dev:** bump electron from 44.5.0 to 44.9.1 in /desktop ([#539](https://github.com/calandria-dev/calandria/issues/539)) ([5a57dac](https://github.com/calandria-dev/calandria/commit/5a57dace3436b24271411c2d3a169b104e4ba7ab))
* **deps-dev:** bump fast-uri from 3.1.8 to 3.1.9 in /desktop ([#537](https://github.com/calandria-dev/calandria/issues/537)) ([11444ea](https://github.com/calandria-dev/calandria/commit/11444eaba93812dd623fdcb065a960161ca337a3))
* **deps-dev:** bump undici from 6.29.0 to 6.29.1 in /desktop ([#543](https://github.com/calandria-dev/calandria/issues/543)) ([d2267fa](https://github.com/calandria-dev/calandria/commit/d2267fa4513fbd473c26fe1096f29b919dfb60fe))

## [0.21.4](https://github.com/calandria-dev/calandria/compare/v0.21.3...v0.21.4) (2026-10-23)


### Bug Fixes

* **docker:** bump gh apt pin to 2.103.2 ([#534](https://github.com/calandria-dev/calandria/issues/534)) ([b24b866](https://github.com/calandria-dev/calandria/commit/b24b8665bfd3c51f23aef769b302f972bdc27997))

## [0.21.3](https://github.com/calandria-dev/calandria/compare/v0.21.2...v0.21.3) (2026-10-23)


### Bug Fixes

* **security:** bump dompurify, next, MCP SDK, gh and Antigravity pins to clear the audit and image gates ([#523](https://github.com/calandria-dev/calandria/issues/523)) ([d74f6b9](https://github.com/calandria-dev/calandria/commit/d74f6b9c8fc663bbc89ad15f22b9847bcc866c83))


### Dependencies

* **deps-dev:** bump electron from 44.0.0 to 44.5.0 in /desktop ([#529](https://github.com/calandria-dev/calandria/issues/529)) ([5d974ba](https://github.com/calandria-dev/calandria/commit/5d974ba36a09588a71f84957d585cade43dcd44c))
* **deps-dev:** bump vite from 6.4.3 to 6.4.5 ([#526](https://github.com/calandria-dev/calandria/issues/526)) ([98156b2](https://github.com/calandria-dev/calandria/commit/98156b22e37301f62cb3e05be93c2ee6a09fbe25))
* **deps:** bump Codex CLI and SDK to 0.164.0 ([#459](https://github.com/calandria-dev/calandria/issues/459)) ([#524](https://github.com/calandria-dev/calandria/issues/524)) ([69db5fe](https://github.com/calandria-dev/calandria/commit/69db5fe2eb9614f21573e9aac76972e23e28783a))
* **deps:** bump hono, ip-address and vitest with the lockfile gypfile fix ([#528](https://github.com/calandria-dev/calandria/issues/528)) ([146ce8d](https://github.com/calandria-dev/calandria/commit/146ce8d0ffc24f01e39bd2536237291aa3dcc50c))
* **deps:** bump zod from 4.4.3 to 4.6.7 ([#531](https://github.com/calandria-dev/calandria/issues/531)) ([ac74f0d](https://github.com/calandria-dev/calandria/commit/ac74f0d66fdf71cfb2f00393efcebe75c6caed58))
* **deps:** refresh agent CLI pins ([#511](https://github.com/calandria-dev/calandria/issues/511)) ([587ebc3](https://github.com/calandria-dev/calandria/commit/587ebc3d4fc2e4b87f14fcb059c6dbe3fc685547))

## [0.21.2](https://github.com/calandria-dev/calandria/compare/v0.21.1...v0.21.2) (2026-10-20)


### Bug Fixes

* **gemini:** hand out the whole Google sign-in URL for Antigravity login ([#497](https://github.com/calandria-dev/calandria/issues/497)) ([0f708f8](https://github.com/calandria-dev/calandria/commit/0f708f876b0b9e43ef2e5862e93d5e4d377e3972))
* **mcp:** name the reason a /api/mcp request was refused ([#506](https://github.com/calandria-dev/calandria/issues/506)) ([48d23be](https://github.com/calandria-dev/calandria/commit/48d23bef534b200c3cae9863be1a4db3b69ede5d))


### Dependencies

* **deps:** bump Antigravity CLI to 1.3.4 ([#495](https://github.com/calandria-dev/calandria/issues/495)) ([99130fe](https://github.com/calandria-dev/calandria/commit/99130feaea6bbb429d123f2b36a7082e56fb7c4e))
* **deps:** bump Antigravity CLI to 1.3.5 ([#496](https://github.com/calandria-dev/calandria/issues/496)) ([6a568fe](https://github.com/calandria-dev/calandria/commit/6a568feaf51fbb5c0bd0dca9bcd2fa8f66370c09))
* **deps:** bump Antigravity CLI to 1.4.0 ([#500](https://github.com/calandria-dev/calandria/issues/500)) ([35f329a](https://github.com/calandria-dev/calandria/commit/35f329a4aa7a5157bb7c4e214c7e711822766941))
* **deps:** bump Antigravity CLI to 1.4.2 ([#503](https://github.com/calandria-dev/calandria/issues/503)) ([311e2a7](https://github.com/calandria-dev/calandria/commit/311e2a7baeacc13e50d9d7fc18e253734b695338))
* **deps:** bump Antigravity CLI to 1.4.3 ([#507](https://github.com/calandria-dev/calandria/issues/507)) ([a5dd3ae](https://github.com/calandria-dev/calandria/commit/a5dd3aeb0054967c32f9da0f3837a42bd4bb22b0))
* **deps:** bump Claude Code CLI to 2.1.303 ([#505](https://github.com/calandria-dev/calandria/issues/505)) ([a1eb26b](https://github.com/calandria-dev/calandria/commit/a1eb26b1865141609a3d1f85977a54d07fff4512))
* **deps:** bump node from `662933c` to `2989926` in the base-image group across 1 directory ([#504](https://github.com/calandria-dev/calandria/issues/504)) ([a6e6980](https://github.com/calandria-dev/calandria/commit/a6e698068550feb47dd939ee900ae3f9ce4cb033))

## [0.21.1](https://github.com/calandria-dev/calandria/compare/v0.21.0...v0.21.1) (2026-10-12)


### Bug Fixes

* **mcp:** annotate external tools for client confirmations ([#482](https://github.com/calandria-dev/calandria/issues/482)) ([4e141a7](https://github.com/calandria-dev/calandria/commit/4e141a733722e72ddb896a929a45d6732946529f))
* **security:** prevent external MCP from releasing unattended work ([#492](https://github.com/calandria-dev/calandria/issues/492)) ([ca55bcf](https://github.com/calandria-dev/calandria/commit/ca55bcf2f700b7482f41a32cf51e472912c829ef))

## [0.21.0](https://github.com/calandria-dev/calandria/compare/v0.20.0...v0.21.0) (2026-10-04)


### Features

* **mcp:** serve the task tools to external agents at /api/mcp ([#473](https://github.com/calandria-dev/calandria/issues/473)) ([edf3588](https://github.com/calandria-dev/calandria/commit/edf35886fd94321a3b86df8c4a1de0de1ee81182))


### Bug Fixes

* **docker:** bump gh apt pin to 2.102.0 ([#474](https://github.com/calandria-dev/calandria/issues/474)) ([d01085f](https://github.com/calandria-dev/calandria/commit/d01085ff5a920e6954a9e91db9abaec7b841105d))
* **gemini:** discover models from the Antigravity CLI ([#463](https://github.com/calandria-dev/calandria/issues/463)) ([c05af0e](https://github.com/calandria-dev/calandria/commit/c05af0eaeba618f4a043d2733cf6de92249f91e0))

## [0.20.0](https://github.com/calandria-dev/calandria/compare/v0.19.0...v0.20.0) (2026-09-29)


### Features

* **ui:** single-key task navigation (j/k/enter/t/d/n) ([#454](https://github.com/calandria-dev/calandria/issues/454)) ([ed7bba4](https://github.com/calandria-dev/calandria/commit/ed7bba4745b32260e6f495ab717ac8c71ef88d3e))


### Bug Fixes

* **a11y:** replace bare outline:none with the handoff focus outline ([#452](https://github.com/calandria-dev/calandria/issues/452)) ([5d9076c](https://github.com/calandria-dev/calandria/commit/5d9076c5fa8b4db613e9112df2478b6082ff5a6c))
* offer Sonnet 5.5 and GPT-6.1 Sol in the model pickers ([#455](https://github.com/calandria-dev/calandria/issues/455)) ([33437c0](https://github.com/calandria-dev/calandria/commit/33437c0812e04ced243966bb4eed8c04b286b40a))

## [0.19.0](https://github.com/calandria-dev/calandria/compare/v0.18.0...v0.19.0) (2026-09-23)


### Features

* **claude:** name the Opus 5 family in the model picker ([#428](https://github.com/calandria-dev/calandria/issues/428)) ([332e02a](https://github.com/calandria-dev/calandria/commit/332e02af1084bc8f6c42973ed345e5c9349246d1))
* detect Claude alias resolution drift ([#429](https://github.com/calandria-dev/calandria/issues/429)) ([6fe7f37](https://github.com/calandria-dev/calandria/commit/6fe7f378f0356c30c8436a83c1d795d206f1e71a))
* detect Codex embedded default-model drift between CLI patches ([#435](https://github.com/calandria-dev/calandria/issues/435)) ([e1646cb](https://github.com/calandria-dev/calandria/commit/e1646cb1d79d0d7ad128b8f4ebee4339c9015fd0))
* **tasks:** add effort selection to suggestions and task dialogs ([#421](https://github.com/calandria-dev/calandria/issues/421)) ([0157a91](https://github.com/calandria-dev/calandria/commit/0157a91388a0768e234760d69fd6b418efe4fc62))


### Bug Fixes

* **codex:** default to gpt-6-astra, the pinned CLI's embedded default ([#437](https://github.com/calandria-dev/calandria/issues/437)) ([0ddac38](https://github.com/calandria-dev/calandria/commit/0ddac3834dab7d3fceb408000ef1ec7fc85a4931))
* **desktop:** bound Windows shell startup waits ([#424](https://github.com/calandria-dev/calandria/issues/424)) ([d7dd501](https://github.com/calandria-dev/calandria/commit/d7dd501d56f6442cba2ebbd1c6935359760dfe7e))
* **pin-drift:** rewrite the recorded Codex embedded default on bump ([#438](https://github.com/calandria-dev/calandria/issues/438)) ([8e0dc3a](https://github.com/calandria-dev/calandria/commit/8e0dc3a4d57d0860a644a99dbd4a672727744984))
* **pty:** drain unread shell output before node-pty discards it on exit ([#434](https://github.com/calandria-dev/calandria/issues/434)) ([08c0b21](https://github.com/calandria-dev/calandria/commit/08c0b21a832cabd95f9f9ef54b67c63903498f88))
* **pty:** serialize sidecar frame writes ([#427](https://github.com/calandria-dev/calandria/issues/427)) ([74fdf8f](https://github.com/calandria-dev/calandria/commit/74fdf8f026d03e78f0d49fc04541f5c9220078c0))
* support Opus 5.5 and restore release builds ([#433](https://github.com/calandria-dev/calandria/issues/433)) ([c4eb265](https://github.com/calandria-dev/calandria/commit/c4eb26593565f563315965c04443748c7da4ec80))
* **test:** label disposable Docker caches ([#430](https://github.com/calandria-dev/calandria/issues/430)) ([87c4065](https://github.com/calandria-dev/calandria/commit/87c4065317e2638d2196028fd7c7f4cfc5e493cc))

## [0.18.0](https://github.com/calandria-dev/calandria/compare/v0.17.0...v0.18.0) (2026-09-21)


### Features

* **advanced-env:** add mandatory approval and turn capability primitives ([#410](https://github.com/calandria-dev/calandria/issues/410)) ([be3bab5](https://github.com/calandria-dev/calandria/commit/be3bab55ec9026bd281175394bc70dad918cc936))
* **advanced-env:** add proposal service and private approval inputs ([#411](https://github.com/calandria-dev/calandria/issues/411)) ([cc6290e](https://github.com/calandria-dev/calandria/commit/cc6290e9dce223f2a1ae056947f8fe42d465440b))
* **advanced-env:** add pure agent snapshot and Codex control resolvers ([#406](https://github.com/calandria-dev/calandria/issues/406)) ([94b6a6d](https://github.com/calandria-dev/calandria/commit/94b6a6da01363df600faecdad932e87fa3ae9d5a))
* **advanced-env:** add scope-aware environment catalog and validators ([#397](https://github.com/calandria-dev/calandria/issues/397)) ([26dccc6](https://github.com/calandria-dev/calandria/commit/26dccc63c216a74151f70e46456f7651b4e6ce4a))
* **advanced-env:** add Settings -&gt; Advanced app and agent environment tables ([#409](https://github.com/calandria-dev/calandria/issues/409)) ([a4c3aa2](https://github.com/calandria-dev/calandria/commit/a4c3aa2fc6e3dbd09aa2405585aced297fc14afb))
* **advanced-env:** apply saved app settings at boot and package the loader ([#404](https://github.com/calandria-dev/calandria/issues/404)) ([5abb807](https://github.com/calandria-dev/calandria/commit/5abb807162862f6a620cbf1cb345eb3ec06a5940))
* **advanced-env:** persist app and agent settings and serve browser CRUD ([#400](https://github.com/calandria-dev/calandria/issues/400)) ([6153f08](https://github.com/calandria-dev/calandria/commit/6153f08963df2a7905c56a687dd38184f5d95c61))
* **advanced-env:** wire agent tools and safe transport lifecycle ([#412](https://github.com/calandria-dev/calandria/issues/412)) ([b45f509](https://github.com/calandria-dev/calandria/commit/b45f5096cba9ec044461977a54f00abe67b71b57))
* **advanced-env:** wire session settings across agent drivers ([#408](https://github.com/calandria-dev/calandria/issues/408)) ([471ecfc](https://github.com/calandria-dev/calandria/commit/471ecfc8ce7619751b484ab307015b1fe0a7cad8))
* **agent-tools:** let suggest_task pick the coding environment ([#399](https://github.com/calandria-dev/calandria/issues/399)) ([49e5060](https://github.com/calandria-dev/calandria/commit/49e506068e9cbd7b05cbdc50af2a14663d3c5062))
* **agent-tools:** refuse done while a worktree holds stranded work ([#418](https://github.com/calandria-dev/calandria/issues/418)) ([a8fb106](https://github.com/calandria-dev/calandria/commit/a8fb1065c6c605a37bd4f799c15560e28218094d))
* **pin-drift:** report a class-two pin behind on patch distance ([#407](https://github.com/calandria-dev/calandria/issues/407)) ([c9fda07](https://github.com/calandria-dev/calandria/commit/c9fda0717e81018a3d7d375f540df74c92f8dc51))
* **tasks:** fold any status group in the list, not only Done ([#417](https://github.com/calandria-dev/calandria/issues/417)) ([ce6808c](https://github.com/calandria-dev/calandria/commit/ce6808cff346a4c035800e9e467cd1793787f59c))


### Bug Fixes

* **advanced-env:** guard the one-shot secret approval and settle crashed proposals ([#414](https://github.com/calandria-dev/calandria/issues/414)) ([0ffc049](https://github.com/calandria-dev/calandria/commit/0ffc04978d16c95626a0574386563783f773ecd7))
* **agent-tools:** check a runbook's model against its coding environment ([#403](https://github.com/calandria-dev/calandria/issues/403)) ([9ae039e](https://github.com/calandria-dev/calandria/commit/9ae039ed6fc8d98e1499e8b6a19a750a93143662))
* **ci:** reuse setup-node headers for Linux desktop builds ([#394](https://github.com/calandria-dev/calandria/issues/394)) ([b1cdfd5](https://github.com/calandria-dev/calandria/commit/b1cdfd587b69ae013df192a951fff361452f39c2))
* **ci:** unblock agent CLI bump auto-merge ([#392](https://github.com/calandria-dev/calandria/issues/392)) ([32f34a5](https://github.com/calandria-dev/calandria/commit/32f34a5c6ceeeaac83421d4595564d5e0d21a461))
* **codex:** re-probe the sandbox before refusing a turn ([#415](https://github.com/calandria-dev/calandria/issues/415)) ([b18e6b5](https://github.com/calandria-dev/calandria/commit/b18e6b54ff3096cc1f081313340f44539777631f))
* **gemini:** lift the agy print-mode turn timeout ([#402](https://github.com/calandria-dev/calandria/issues/402)) ([3055c2d](https://github.com/calandria-dev/calandria/commit/3055c2d22484e4e1bcf2356bf6a940b8476cd146))
* **shell:** drop superseded project loads in the shell ([#396](https://github.com/calandria-dev/calandria/issues/396)) ([1d712f4](https://github.com/calandria-dev/calandria/commit/1d712f488831332637a9d8f1954bec275d3e6ca5))

## [0.17.0](https://github.com/calandria-dev/calandria/compare/v0.16.0...v0.17.0) (2026-09-18)


### Features

* **issues:** draft a GitHub bug report or feature request inline ([#388](https://github.com/calandria-dev/calandria/issues/388)) ([1eed6e8](https://github.com/calandria-dev/calandria/commit/1eed6e834615aac4f875b435621ce41973d2fd99))

## [0.16.0](https://github.com/calandria-dev/calandria/compare/v0.15.0...v0.16.0) (2026-09-17)


### Features

* **codex:** expose hook inventory, per-hook review and run lifecycle ([#377](https://github.com/calandria-dev/calandria/issues/377)) ([6c62b01](https://github.com/calandria-dev/calandria/commit/6c62b01f4b01bd7ee656b1d19ca9159db8d28029))


### Bug Fixes

* harden the Windows process reap, the desktop Node probe and the CI lanes ([#383](https://github.com/calandria-dev/calandria/issues/383)) ([a31979b](https://github.com/calandria-dev/calandria/commit/a31979bff7f2319d4f9cb3ba076835cb7acf34ec))

## [0.15.0](https://github.com/calandria-dev/calandria/compare/v0.14.2...v0.15.0) (2026-09-16)


### ⚠ BREAKING CHANGES

* **db:** drop the legacy agent_env columns ([#368](https://github.com/calandria-dev/calandria/issues/368))

### Features

* **agents:** detect a cut-off tool call on the stdio MCP bridge ([#367](https://github.com/calandria-dev/calandria/issues/367)) ([39c0cb7](https://github.com/calandria-dev/calandria/commit/39c0cb7b72716f6c7226e9e993f66e38c7e94280))
* **codex:** add independent sandbox settings ([#360](https://github.com/calandria-dev/calandria/issues/360)) ([e00547c](https://github.com/calandria-dev/calandria/commit/e00547ca046f675ec8dd6e71d0b77ed5c6c1e823))
* **db:** drop the legacy agent_env columns ([#368](https://github.com/calandria-dev/calandria/issues/368)) ([e2825b8](https://github.com/calandria-dev/calandria/commit/e2825b8f0f2d929ed8d4b6c9efd13e2486c1b67b))


### Bug Fixes

* **ci:** upgrade base packages so the weekly image scan can pass ([#366](https://github.com/calandria-dev/calandria/issues/366)) ([2d6f309](https://github.com/calandria-dev/calandria/commit/2d6f3095d11c77ffb480edc4a42a53700432da0e)), closes [#363](https://github.com/calandria-dev/calandria/issues/363)
* **codex:** detect pre-dispatch MCP tool cutoffs ([#371](https://github.com/calandria-dev/calandria/issues/371)) ([3401cb5](https://github.com/calandria-dev/calandria/commit/3401cb510c7fd7f341e22a369d0391e9b8efd185))
* **mobile:** remove keyboard gap below composer ([#362](https://github.com/calandria-dev/calandria/issues/362)) ([0c4003b](https://github.com/calandria-dev/calandria/commit/0c4003bbe628863d6a18d2283fef4e38e5554855))
* recover expired forward-auth sessions ([#369](https://github.com/calandria-dev/calandria/issues/369)) ([d523c42](https://github.com/calandria-dev/calandria/commit/d523c424de70f85d89dbfd3deff8b7f81d0056d3))
* **ui:** stabilize model picker live refreshes ([#358](https://github.com/calandria-dev/calandria/issues/358)) ([aa977ba](https://github.com/calandria-dev/calandria/commit/aa977ba396611f78e6870fe32609e9e6e1506c95))

## [0.14.2](https://github.com/calandria-dev/calandria/compare/v0.14.1...v0.14.2) (2026-09-15)


### Bug Fixes

* **desktop:** restore Windows auto-updates ([#356](https://github.com/calandria-dev/calandria/issues/356)) ([8f66911](https://github.com/calandria-dev/calandria/commit/8f669116b34f5971fa9f2ab984cf15de5f501124))

## [0.14.1](https://github.com/calandria-dev/calandria/compare/v0.14.0...v0.14.1) (2026-09-14)


### Bug Fixes

* **ci:** allow release-neutral prebuild drift ([#354](https://github.com/calandria-dev/calandria/issues/354)) ([cf8d2e6](https://github.com/calandria-dev/calandria/commit/cf8d2e6f70df9907e3903aea8762bade6a51685c))
* **ci:** avoid release asset name collisions ([#355](https://github.com/calandria-dev/calandria/issues/355)) ([4dba359](https://github.com/calandria-dev/calandria/commit/4dba3598cf20ea82b6f31db36d8dc8f05c7218df))
* **ci:** recover prebuilt release promotion ([#352](https://github.com/calandria-dev/calandria/issues/352)) ([e499df8](https://github.com/calandria-dev/calandria/commit/e499df800cf4a8a49e0fe4c81c448cd79df0a9a7))

## [0.14.0](https://github.com/calandria-dev/calandria/compare/v0.13.0...v0.14.0) (2026-09-14)


### Features

* **mobile:** give managed services a phone surface ([#338](https://github.com/calandria-dev/calandria/issues/338)) ([6597a6d](https://github.com/calandria-dev/calandria/commit/6597a6d461af28a4350f918d3d8c41226f030b48))
* **providers:** configure model providers in Settings and pick models through one picker ([#345](https://github.com/calandria-dev/calandria/issues/345)) ([42a43cc](https://github.com/calandria-dev/calandria/commit/42a43cc4456655bb1cc7ca06e18d11f6fdb72685))


### Bug Fixes

* keep diff text size consistent on mobile ([#347](https://github.com/calandria-dev/calandria/issues/347)) ([2504bf6](https://github.com/calandria-dev/calandria/commit/2504bf6614d479baddabc4a186e1202b8d8db3dc))
* **mobile:** keep phone inputs above the keyboard ([#350](https://github.com/calandria-dev/calandria/issues/350)) ([e05d846](https://github.com/calandria-dev/calandria/commit/e05d846c516ec4c810184d70cb40ff70a38392f0))
* **mobile:** size the phone shell to the visible viewport under the keyboard ([#349](https://github.com/calandria-dev/calandria/issues/349)) ([868b6e4](https://github.com/calandria-dev/calandria/commit/868b6e42461aa2ae4edce4654f895bffa552b6e6))
* **reclaim:** close tasks when pull requests merge ([#330](https://github.com/calandria-dev/calandria/issues/330)) ([44c5e7a](https://github.com/calandria-dev/calandria/commit/44c5e7acd23c05f9c0602439626a7be523ac941b))
* **settings:** re-resolve the utility agent when its setting changes ([#346](https://github.com/calandria-dev/calandria/issues/346)) ([ca38a1c](https://github.com/calandria-dev/calandria/commit/ca38a1c31b33222cf18f2171e3138b8ded444c5c))

## [0.13.0](https://github.com/calandria-dev/calandria/compare/v0.12.0...v0.13.0) (2026-09-11)


### Features

* Add files and images in the new/edit task modal (calandria task c0nTUFRrFwCrpBS6Vxo_4) ([080d00d](https://github.com/calandria-dev/calandria/commit/080d00d899f1f10264e2c8928a700ab325b55258))
* prompt for pull request title ([#310](https://github.com/calandria-dev/calandria/issues/310)) ([d7f490c](https://github.com/calandria-dev/calandria/commit/d7f490cc4ddbc540d361ca3d797475dd24144bef))
* support multi-tag task filters ([#312](https://github.com/calandria-dev/calandria/issues/312)) ([99b7c63](https://github.com/calandria-dev/calandria/commit/99b7c6320493c1d53ce95bf50eb17dc30471ffde))
* **tags:** let a task's primary tag be starred, deciding what its session reads first ([#313](https://github.com/calandria-dev/calandria/issues/313)) ([6da4477](https://github.com/calandria-dev/calandria/commit/6da44775818ac6fdb02cafa03cc89db14c1619a7))
* **tasks:** attach files and images in the task dialogs and agent tools ([#306](https://github.com/calandria-dev/calandria/issues/306)) ([080d00d](https://github.com/calandria-dev/calandria/commit/080d00d899f1f10264e2c8928a700ab325b55258))


### Bug Fixes

* **agents:** explain chat attachments to Codex and Gemini turns ([#309](https://github.com/calandria-dev/calandria/issues/309)) ([ebd1b47](https://github.com/calandria-dev/calandria/commit/ebd1b479c6d1d26c680514f1e1e9f8d1be52195c))
* classify Codex plan windows by duration ([#304](https://github.com/calandria-dev/calandria/issues/304)) ([f23cb5c](https://github.com/calandria-dev/calandria/commit/f23cb5ceabb5030f58c5b89f9b55ed2cf4cb67d0))
* **desktop:** name the product in the Windows installer UAC prompt ([#308](https://github.com/calandria-dev/calandria/issues/308)) ([2f8fb39](https://github.com/calandria-dev/calandria/commit/2f8fb39bf45a53fd1e6184c0077e6ba383b737ce))
* **desktop:** remember the window's size and position across instance switches and restarts ([#307](https://github.com/calandria-dev/calandria/issues/307)) ([f87f117](https://github.com/calandria-dev/calandria/commit/f87f11764f2a68784572dbe2e89731882f9a6871))
* **usage:** stop offering a usage-window resume for a redirected task ([#311](https://github.com/calandria-dev/calandria/issues/311)) ([bc8e92d](https://github.com/calandria-dev/calandria/commit/bc8e92d82769e17e4acdd6bd5819c05396f0d47c))

## [0.12.0](https://github.com/calandria-dev/calandria/compare/v0.11.0...v0.12.0) (2026-09-10)


### Features

* **ci:** sign Windows artifacts with Azure Artifact Signing ([#301](https://github.com/calandria-dev/calandria/issues/301)) ([e31563d](https://github.com/calandria-dev/calandria/commit/e31563de22234a90c27038927073cefb7b8eab1a))
* **ci:** verify the Windows signing credential actually signs ([#284](https://github.com/calandria-dev/calandria/issues/284)) ([89bce6a](https://github.com/calandria-dev/calandria/commit/89bce6a81c527e880a6994c8b734811dc4240b66))
* **notifications:** report a queued start firing or being skipped ([#297](https://github.com/calandria-dev/calandria/issues/297)) ([4c3f5a4](https://github.com/calandria-dev/calandria/commit/4c3f5a4980d421b05f084f3dda5fbd39bca54e77))
* **pin-drift:** watch @anthropic-ai/claude-agent-sdk for staleness ([#294](https://github.com/calandria-dev/calandria/issues/294)) ([176a0a7](https://github.com/calandria-dev/calandria/commit/176a0a743305c4c4e889c592eee93c21e116bd0e))
* **sync:** flag the tasks a landing task's force-push orphaned ([#298](https://github.com/calandria-dev/calandria/issues/298)) ([e6d739f](https://github.com/calandria-dev/calandria/commit/e6d739f4692bd3501207ab762df39507006f6c7b))
* **transcript:** copy a fenced code block on hover ([#285](https://github.com/calandria-dev/calandria/issues/285)) ([1c4784a](https://github.com/calandria-dev/calandria/commit/1c4784a0a00e4b031827f5dc32384237790f7147))
* **updates:** titlebar update notifications, server check and desktop bridge ([#300](https://github.com/calandria-dev/calandria/issues/300)) ([7f4c542](https://github.com/calandria-dev/calandria/commit/7f4c542c88495754657fae4f77d5bf8ef9494ada))


### Bug Fixes

* **ci:** stop charging runner queue time to the release Test gate ([#293](https://github.com/calandria-dev/calandria/issues/293)) ([404713c](https://github.com/calandria-dev/calandria/commit/404713c3ca95c85d60f0191bee6afd0c91dab422))
* **composer:** give the message field an accessible name ([#287](https://github.com/calandria-dev/calandria/issues/287)) ([e27c25d](https://github.com/calandria-dev/calandria/commit/e27c25dfa1f09c483d5ada4f13570564c5357523))
* **composer:** make the message field a contenteditable editor ([#295](https://github.com/calandria-dev/calandria/issues/295)) ([9297967](https://github.com/calandria-dev/calandria/commit/92979675c3de204747a0cab38e45b2158428ff2e))
* **deps:** bump next, sharp and hono to clear the critical advisories ([#289](https://github.com/calandria-dev/calandria/issues/289)) ([a230698](https://github.com/calandria-dev/calandria/commit/a230698f2e613f0a8b58354225773fe87d7970a2))
* **plan-usage:** scope the plan meter and auth status to projects on the login ([#302](https://github.com/calandria-dev/calandria/issues/302)) ([67d230e](https://github.com/calandria-dev/calandria/commit/67d230eb8897dd7d005da6d22c29016b495ee6be))
* **transcript:** open file links in the app instead of a 404 popup ([#303](https://github.com/calandria-dev/calandria/issues/303)) ([236daa4](https://github.com/calandria-dev/calandria/commit/236daa41b202fbfebc8223e062903ae38c36c21b))

## [0.11.0](https://github.com/calandria-dev/calandria/compare/v0.10.0...v0.11.0) (2026-09-08)


### Features

* **collab:** persist edits and the general note, save a forgotten comment, edit draft comments ([#245](https://github.com/calandria-dev/calandria/issues/245)) ([607c03c](https://github.com/calandria-dev/calandria/commit/607c03c20dbe81c24a6ed599637826ce0daf5cbd))
* **collab:** persist edits and the general note, save a forgotten comment, edit drafts ([607c03c](https://github.com/calandria-dev/calandria/commit/607c03c20dbe81c24a6ed599637826ce0daf5cbd))
* **sync:** offer a rebase when a task's base branch was rewritten ([#276](https://github.com/calandria-dev/calandria/issues/276)) ([81b91d2](https://github.com/calandria-dev/calandria/commit/81b91d22c139ff236c7f31e7c0536f8cb2d4f651))
* **tags:** collapse a long tag description behind Show more ([#248](https://github.com/calandria-dev/calandria/issues/248)) ([1f0a3fc](https://github.com/calandria-dev/calandria/commit/1f0a3fc0707c9e39f8529e6d83b98095e94432e4))
* **usage:** opt-in auto-queue of a resume at the usage-window reset ([#283](https://github.com/calandria-dev/calandria/issues/283)) ([0cf163f](https://github.com/calandria-dev/calandria/commit/0cf163f07369de6ed7085e291661909aba15121a))


### Bug Fixes

* **desktop:** repair the macOS signing and release-manifest defects in the desktop release lane ([#239](https://github.com/calandria-dev/calandria/issues/239)) ([0416d2c](https://github.com/calandria-dev/calandria/commit/0416d2c428ab5d460d21eac82667805bf4971f17))
* **desktop:** stop the packaged macOS app hanging on the platform keyring ([#250](https://github.com/calandria-dev/calandria/issues/250)) ([f248324](https://github.com/calandria-dev/calandria/commit/f24832487e413a39da51afa8b0a3c6e8ffd9b412)), closes [#240](https://github.com/calandria-dev/calandria/issues/240)
* **pwa:** bound transcript state, suspend hidden phone terminals, add lifecycle diagnostics ([#260](https://github.com/calandria-dev/calandria/issues/260)) ([de50c65](https://github.com/calandria-dev/calandria/commit/de50c655c6dba8af96b17ee259cdc23de12b2bd7))
* **reclaim:** don't auto-reclaim a task whose session is still open ([#280](https://github.com/calandria-dev/calandria/issues/280)) ([ec41512](https://github.com/calandria-dev/calandria/commit/ec41512abc2375306e2e57148f2b5332568e0c77))
* **sync:** detect a base branch whose history was rewritten upstream ([#255](https://github.com/calandria-dev/calandria/issues/255)) ([a06b630](https://github.com/calandria-dev/calandria/commit/a06b630af2c49428d1a2afd1dcc1e8191c54cba6))
* **tags:** make the +N tag pill reachable without a pointer ([#282](https://github.com/calandria-dev/calandria/issues/282)) ([df97a4b](https://github.com/calandria-dev/calandria/commit/df97a4baee411f23df23f0ac77dafc79051454b2))
* **terminal:** respawn the visible mobile terminal on resume ([#272](https://github.com/calandria-dev/calandria/issues/272)) ([06f6e25](https://github.com/calandria-dev/calandria/commit/06f6e255d4a34ce8e9db3351f49574164a58753f))

## [0.10.0](https://github.com/calandria-dev/calandria/compare/v0.9.0...v0.10.0) (2026-09-06)


### Features

* **agents:** stream assistant and reasoning deltas as live typing ([#236](https://github.com/calandria-dev/calandria/issues/236)) ([57b5f0f](https://github.com/calandria-dev/calandria/commit/57b5f0fac87f58247674ee2c7087fddaaf2493e4))
* **codex:** app-server transport with real permission modes and approval cards ([#231](https://github.com/calandria-dev/calandria/issues/231)) ([eb9301b](https://github.com/calandria-dev/calandria/commit/eb9301b9db08cd3a565224df0d8478535f0eed82))
* **codex:** feed app-server rate-limit notifications into the plan-usage meter ([#234](https://github.com/calandria-dev/calandria/issues/234)) ([504073e](https://github.com/calandria-dev/calandria/commit/504073ea90c4e1bbd6ae51054ecb613973751104))
* **codex:** report sandbox health on the connect card and refuse broken sandboxed modes ([#235](https://github.com/calandria-dev/calandria/issues/235)) ([97739b8](https://github.com/calandria-dev/calandria/commit/97739b828f8e40f6e75af9973c546c8559db138a))
* **codex:** stream command output into the live tool row ([#238](https://github.com/calandria-dev/calandria/issues/238)) ([e15ec2b](https://github.com/calandria-dev/calandria/commit/e15ec2b8f5eb7af3c86b7500357bb013efaecd27))

## [0.9.0](https://github.com/calandria-dev/calandria/compare/v0.8.0...v0.9.0) (2026-09-04)


### Features

* **desktop:** sign in to an instance through the system browser ([#224](https://github.com/calandria-dev/calandria/issues/224)) ([e448dac](https://github.com/calandria-dev/calandria/commit/e448dac13f6c019546f2b69b3cb5f412b2460321))


### Bug Fixes

* **codex:** inert transport on disabled MCP overrides, inherit user servers by default ([#221](https://github.com/calandria-dev/calandria/issues/221)) ([c3a7131](https://github.com/calandria-dev/calandria/commit/c3a713127e47a8f6c5c0dc100907abb90a6f5878))

## [0.8.0](https://github.com/calandria-dev/calandria/compare/v0.7.1...v0.8.0) (2026-09-04)

Calandria 0.8.0 puts a LiteLLM gateway on the model-provider seam. Set one base URL and a
project can route its Claude Code, Codex or Antigravity turns through the proxy, billed to a
gateway key or forwarded to the CLI's own login, with every turn tagged by project, task and
agent so LiteLLM's spend views break down by task on their own. The gateway's model catalog
feeds the pickers, context gauges and price estimates. Opt in to per-task virtual keys and each
task mints its own budget-capped key, deleted when the task finishes, with the proxy's ledger
replacing the spend estimate. The gateway's hosted MCP servers mount on any task through the
permission gate, and a turn that exceeds its budget parks its queue and offers Retry the way a
dead login does. The desktop shell attaches to a remote instance by URL or through an SSH port
forward, sums its badge across instances and gains a right-click menu. Claude Code can take
Calandria's tools over the stdio bridge, every tool call is journaled with a named message when
the CLI cuts one off, and a PR a session opened by hand is linked back to its task. Codex reads
its context window and default model from `~/.codex` and offers GPT-6 Astra; the pickers show
what a Claude alias resolves to, hide agents nobody is signed in to, and each titlebar usage
tracker can be switched off.


### Features

* **agents:** route Claude Code through a LiteLLM gateway preset ([#181](https://github.com/calandria-dev/calandria/issues/181)) ([731a760](https://github.com/calandria-dev/calandria/commit/731a760512b58ce7af3fe22c3d7c1132d5069927))
* **agents:** route Codex through the LiteLLM gateway ([#187](https://github.com/calandria-dev/calandria/issues/187)) ([63af6d1](https://github.com/calandria-dev/calandria/commit/63af6d18566393054f4f685dc0ba36d7dac1dfe1))
* **agents:** serve the LiteLLM gateway's model catalog for picker options, context windows and price estimates ([#186](https://github.com/calandria-dev/calandria/issues/186)) ([ee5d26f](https://github.com/calandria-dev/calandria/commit/ee5d26fcbfca0057c999606c47f2f3f7b0b4e233))
* **claude:** serve Calandria's tools over the stdio bridge on request ([#214](https://github.com/calandria-dev/calandria/issues/214)) ([4b18109](https://github.com/calandria-dev/calandria/commit/4b18109b1cd2394c489f4bfa7e9ba0fe945d5c22))
* **codex:** offer GPT-6 Astra and price it at its own rates ([#198](https://github.com/calandria-dev/calandria/issues/198)) ([7afc6d5](https://github.com/calandria-dev/calandria/commit/7afc6d5cba62ad43a8313b0dc850073a207d25dc))
* **codex:** read the context window and default model from ~/.codex ([#208](https://github.com/calandria-dev/calandria/issues/208)) ([65ce186](https://github.com/calandria-dev/calandria/commit/65ce18669ca62fefb522bd6f196294c964844f46))
* **desktop:** attach the shell through an SSH port forward ([#180](https://github.com/calandria-dev/calandria/issues/180)) ([17833af](https://github.com/calandria-dev/calandria/commit/17833afb6d7ff7871319f1b4e5cdbc75044a8a8e))
* **desktop:** attach the shell to remote instances by URL ([#178](https://github.com/calandria-dev/calandria/issues/178)) ([49783aa](https://github.com/calandria-dev/calandria/commit/49783aa2f23b412eeac0bf7a2c85c4dacc9e068d))
* **desktop:** sum the badge across instances and let a server name itself ([#185](https://github.com/calandria-dev/calandria/issues/185)) ([d3a230c](https://github.com/calandria-dev/calandria/commit/d3a230c8e2101d0a850e3ac54ba59c44eb9fc352))
* **diff:** move the PR status chip into the diff toolbar ([#199](https://github.com/calandria-dev/calandria/issues/199)) ([dcd5a89](https://github.com/calandria-dev/calandria/commit/dcd5a89dc77ebbbf1c63ba0773e2b6b1a79de3ec))
* **github:** link a PR a session opened by hand to its task ([#212](https://github.com/calandria-dev/calandria/issues/212)) ([128079c](https://github.com/calandria-dev/calandria/commit/128079c6ec3b8c930d336fe1d07f896ec36ce12c))
* **litellm:** per-task virtual keys, budget failures, hosted MCP servers and Antigravity routing ([#215](https://github.com/calandria-dev/calandria/issues/215)) ([e987365](https://github.com/calandria-dev/calandria/commit/e98736515fef849ed8b0783485e0c881c5a6df42))
* **models:** show the id a Claude family alias resolves to ([#176](https://github.com/calandria-dev/calandria/issues/176)) ([74aca30](https://github.com/calandria-dev/calandria/commit/74aca300f6ac6207a21f946e734a27c02ea87e41))
* **ui:** let each agent's titlebar usage tracker be switched off ([#202](https://github.com/calandria-dev/calandria/issues/202)) ([90e0c57](https://github.com/calandria-dev/calandria/commit/90e0c570ff6dea914d54ba59b9fdd263a45cc72c))
* **usage:** record the model each internal job actually ran on ([#175](https://github.com/calandria-dev/calandria/issues/175)) ([52e7727](https://github.com/calandria-dev/calandria/commit/52e7727486fbd43ca335bc4fc059354dfc71a434))


### Bug Fixes

* **agents:** record every Calandria tool call, and say what to do when the CLI cuts one off ([#206](https://github.com/calandria-dev/calandria/issues/206)) ([96bad9d](https://github.com/calandria-dev/calandria/commit/96bad9d4b9ab401bd38ff65ad6d26daac9a3ae59))
* **codex:** mark the resolved default in the model picker ([#213](https://github.com/calandria-dev/calandria/issues/213)) ([38b1a0e](https://github.com/calandria-dev/calandria/commit/38b1a0e5fc63dcaee668a920d4832bbd2df92787))
* **desktop:** add a right-click menu so copy and paste work from the mouse ([#188](https://github.com/calandria-dev/calandria/issues/188)) ([97a69d2](https://github.com/calandria-dev/calandria/commit/97a69d2d6b017b483cc4428b22f9a501f4eb8e08))
* **diff:** resolve a task's diff base through the base branch's remote-tracking ref ([#190](https://github.com/calandria-dev/calandria/issues/190)) ([dde26d4](https://github.com/calandria-dev/calandria/commit/dde26d48768ef12ecc0c527237e57c004145db35))
* **docker:** bump the pinned Antigravity CLI to 1.1.25 ([#183](https://github.com/calandria-dev/calandria/issues/183)) ([7c67f78](https://github.com/calandria-dev/calandria/commit/7c67f783bea501edd7c4fd8f60f276f4404e4cd2))
* **docker:** move the Antigravity CLI pin to 1.1.26 ([#216](https://github.com/calandria-dev/calandria/issues/216)) ([9d97d43](https://github.com/calandria-dev/calandria/commit/9d97d43d451402004ac0159d87578491d51765f3))
* **docker:** move the Claude Code CLI pin to 2.1.260 ([#210](https://github.com/calandria-dev/calandria/issues/210)) ([a001c36](https://github.com/calandria-dev/calandria/commit/a001c36407ff0e32f0355a75db855081ea5584d4))
* **suggestions:** withhold Start on a blocked suggestion ([#177](https://github.com/calandria-dev/calandria/issues/177)) ([c01c829](https://github.com/calandria-dev/calandria/commit/c01c82939d4c5ed6f680ff2ced17102d095c8111))
* **tags:** offer Create for a base branch nothing has made yet ([#189](https://github.com/calandria-dev/calandria/issues/189)) ([3f92e7d](https://github.com/calandria-dev/calandria/commit/3f92e7dbfecf241231c18ea1a5bdc5e710742b1f))
* **tags:** offer Create for a base branch nothing has made, and count remote-only ones as existing ([3f92e7d](https://github.com/calandria-dev/calandria/commit/3f92e7dbfecf241231c18ea1a5bdc5e710742b1f))
* **ui:** filter unconnected agents out of the Schedules and Runbooks pickers ([#211](https://github.com/calandria-dev/calandria/issues/211)) ([632b4fd](https://github.com/calandria-dev/calandria/commit/632b4fd3b517edd235409d1dbd87eb1337de2c49))
* **ui:** stop offering agents nobody is signed in to in the task dialogs ([#200](https://github.com/calandria-dev/calandria/issues/200)) ([bac37ad](https://github.com/calandria-dev/calandria/commit/bac37adf2c394063274b4b59d5fc1179cd668e25))

## [0.7.1](https://github.com/calandria-dev/calandria/compare/v0.7.0...v0.7.1) (2026-09-03)


### Bug Fixes

* **agents:** name the CLI's own interrupted tool result and log it ([#169](https://github.com/calandria-dev/calandria/issues/169)) ([cdfd554](https://github.com/calandria-dev/calandria/commit/cdfd554da443d7f7db279c3d558a82a139a8859c))
* **projects:** keep the base branch when a project edit sends a blank one ([#168](https://github.com/calandria-dev/calandria/issues/168)) ([5e21c9b](https://github.com/calandria-dev/calandria/commit/5e21c9b63fe4e1a26a5f0d3ea279e4c0e044207d))
* **usage:** record what a Stopped turn spent ([#171](https://github.com/calandria-dev/calandria/issues/171)) ([84ec089](https://github.com/calandria-dev/calandria/commit/84ec08956401b051b562d444f1389ad01bf7f0e9))

## [0.7.0](https://github.com/calandria-dev/calandria/compare/v0.6.2...v0.7.0) (2026-09-02)

Calandria 0.7.0 adds a third agent: Google's Antigravity (Gemini) CLI joins Claude Code and
Codex as a first-class driver, with its own connect flow and plan-usage meter. Local models
arrive too: a project can point Claude Code or Codex at Ollama or LM Studio and pick from the
endpoint's live model list, and the internal jobs (recaps, context drafts, `/clear` summaries)
can be pinned to a model of their own. The titlebar meters ChatGPT plan usage beside Claude's.
Plans got sturdier: a tag's tasks can build on their own base branch and the strip says when it
drifts from the project default, a session is told when its worktree was cut from a stale base,
a whole plan can be refreshed against the code from the tag strip, and agents gain `move_task`.
Fixes cover the `/clear` turn slot, remote-only base branches, silent agent and connection
fallbacks, the Codex local-provider mapping, dependency gating on a manual start, reclaiming a
squash-merged branch, a project saved with no base branch, and the pane-visibility race that
flaked CI. Thanks to @hardiksh28 for the Codex test-isolation fix (#106)!


### Features

* **agents:** add Antigravity (Gemini) as a first-class agent driver ([#166](https://github.com/calandria-dev/calandria/issues/166)) ([96e8f8e](https://github.com/calandria-dev/calandria/commit/96e8f8e60bd93a8d182adfbe2738fbe5016f1a2d))
* **agents:** add move_task so an agent can re-parent tasks ([#24](https://github.com/calandria-dev/calandria/issues/24)) ([64f90ae](https://github.com/calandria-dev/calandria/commit/64f90aeb2aa499f41632d0b42605b18d743729b7))
* **agents:** free-form model picker and live model list for a local endpoint ([#132](https://github.com/calandria-dev/calandria/issues/132)) ([6982ddf](https://github.com/calandria-dev/calandria/commit/6982ddf9ce928839b9553fa2e6418886f6011088))
* **agents:** per-project provider override for local models (Ollama / LM Studio) ([#114](https://github.com/calandria-dev/calandria/issues/114)) ([#121](https://github.com/calandria-dev/calandria/issues/121)) ([b91aad8](https://github.com/calandria-dev/calandria/commit/b91aad8060b0a95bb59b44bacd50e8a996d6569b))
* **agents:** pick the model Calandria's internal jobs run on ([#141](https://github.com/calandria-dev/calandria/issues/141)) ([f3679cd](https://github.com/calandria-dev/calandria/commit/f3679cd13b7b20f188c2758af05e26055112a48a))
* **agents:** pin Fable 5.1 so a stale CLI can still reach it ([#107](https://github.com/calandria-dev/calandria/issues/107)) ([eb10c78](https://github.com/calandria-dev/calandria/commit/eb10c786c412e9a4d1f9344f44572c1bafa2a39b))
* **codex:** meter ChatGPT plan usage in the titlebar ([#159](https://github.com/calandria-dev/calandria/issues/159)) ([503bf3e](https://github.com/calandria-dev/calandria/commit/503bf3ed29dbfbb116a019ffd83f1c3a9611408d))
* **desktop:** show a spinner on the boot screen, not a log console ([#89](https://github.com/calandria-dev/calandria/issues/89)) ([#122](https://github.com/calandria-dev/calandria/issues/122)) ([7f18115](https://github.com/calandria-dev/calandria/commit/7f1811589034845ee86bef366c1868641f594be2))
* **git:** surface a tag branch's drift from the project default, with Sync ([#155](https://github.com/calandria-dev/calandria/issues/155)) ([88c4c09](https://github.com/calandria-dev/calandria/commit/88c4c092167e6652832463e529f8982d7684ebcc))
* **git:** tell a session its worktree was cut from a stale base branch ([#156](https://github.com/calandria-dev/calandria/issues/156)) ([22f6e2d](https://github.com/calandria-dev/calandria/commit/22f6e2d38e1b875b7c83b516831ab18a08e6fe9e))
* **schedules:** delete from the UI, and fire once instead of weekly ([#151](https://github.com/calandria-dev/calandria/issues/151)) ([1c36ec5](https://github.com/calandria-dev/calandria/commit/1c36ec57873b130438ebbc1144e006a5a4299259))
* **tags:** refresh a whole plan against the code from the tag strip ([#158](https://github.com/calandria-dev/calandria/issues/158)) ([7c9b021](https://github.com/calandria-dev/calandria/commit/7c9b021f5ac1fbbae7102e9ceea3bf50ad1a0584))


### Bug Fixes

* **agents:** invalidate a Claude connection when the CLI's provider changes ([#109](https://github.com/calandria-dev/calandria/issues/109)) ([#116](https://github.com/calandria-dev/calandria/issues/116)) ([242640c](https://github.com/calandria-dev/calandria/commit/242640c64b73e6a4bdc6caf580c7cc949929a868))
* **agents:** prove the Codex local-provider mapping took, don't silently bill the cloud login ([#146](https://github.com/calandria-dev/calandria/issues/146)) ([b7a25eb](https://github.com/calandria-dev/calandria/commit/b7a25ebb88ad5ea90e5bc4f8a22293b994be5e7e))
* **ci:** key the Node Current lane's node-pty check on config.gypi, not build/ ([#149](https://github.com/calandria-dev/calandria/issues/149)) ([38bec73](https://github.com/calandria-dev/calandria/commit/38bec7348d565b46a2d46b9e7fab318b26e24eda))
* **ci:** key the Node Current lane's node-pty check on config.gypi, not build/ ([#164](https://github.com/calandria-dev/calandria/issues/164)) ([38bec73](https://github.com/calandria-dev/calandria/commit/38bec7348d565b46a2d46b9e7fab318b26e24eda))
* **composer:** stop the empty box growing to fit its own placeholder ([#150](https://github.com/calandria-dev/calandria/issues/150)) ([ad113cb](https://github.com/calandria-dev/calandria/commit/ad113cb7a0669ddd63b6eb7643189d8675d37fd7))
* **core:** hold the /clear turn slot, guard checked-out base branches, dock parked questions, add move_task ([#165](https://github.com/calandria-dev/calandria/issues/165)) ([64f90ae](https://github.com/calandria-dev/calandria/commit/64f90aeb2aa499f41632d0b42605b18d743729b7))
* **core:** materialise remote-only base branches, and stop silent agent and connection fallbacks ([#135](https://github.com/calandria-dev/calandria/issues/135)) ([185610c](https://github.com/calandria-dev/calandria/commit/185610c1e7a2c37a17de91773ef5b1b4e07cc546))
* **deps:** clear the fast-uri and qs advisories failing npm audit ([#163](https://github.com/calandria-dev/calandria/issues/163)) ([1853103](https://github.com/calandria-dev/calandria/commit/185310307a3a80742fc5a25245f2fe30c87fd6bb))
* **desktop:** stand the push panel down in the shell, and land macOS updates through the drain ([#120](https://github.com/calandria-dev/calandria/issues/120)) ([b2dc0b0](https://github.com/calandria-dev/calandria/commit/b2dc0b044c9bac5fae54b606ec66f49aa29bea93))
* **git:** make a base branch with no local ref say so, not report zero ([#138](https://github.com/calandria-dev/calandria/issues/138)) ([78ae866](https://github.com/calandria-dev/calandria/commit/78ae866224eeb4f04256431dc64f4a501421b26f))
* **mobile:** stop padding the composer for the home indicator twice ([#112](https://github.com/calandria-dev/calandria/issues/112)) ([#117](https://github.com/calandria-dev/calandria/issues/117)) ([d0308f1](https://github.com/calandria-dev/calandria/commit/d0308f1192d77821ffa13ca2c1a70d4dd7fcdc7f))
* **models:** stop alias labels claiming a version the CLI may not pick ([#143](https://github.com/calandria-dev/calandria/issues/143)) ([16ea816](https://github.com/calandria-dev/calandria/commit/16ea816002fbaffcd5ff8d3fb871b1f98bf1f4e9))
* **projects:** refuse an empty base branch instead of saving it ([#167](https://github.com/calandria-dev/calandria/issues/167)) ([3eaa772](https://github.com/calandria-dev/calandria/commit/3eaa77247554a12501b0df8451111b6c518659a9))
* **reclaim:** stop reading a synced, squash-merged branch as unpushed work ([#137](https://github.com/calandria-dev/calandria/issues/137)) ([d0f815c](https://github.com/calandria-dev/calandria/commit/d0f815cdd421422cf27f5feb04e0bfd3ce7334d1))
* **shell:** derive pane visibility from current state, not from a transition ([#104](https://github.com/calandria-dev/calandria/issues/104)) ([#115](https://github.com/calandria-dev/calandria/issues/115)) ([#118](https://github.com/calandria-dev/calandria/issues/118)) ([d41f673](https://github.com/calandria-dev/calandria/commit/d41f6734b019ad060dbed11dc4045773fdeafc30))
* **tasks:** gate a manual start on dependencies server-side ([#139](https://github.com/calandria-dev/calandria/issues/139)) ([79843e8](https://github.com/calandria-dev/calandria/commit/79843e8463dab9639323c20189cb722d3a95c17f))
* **tests:** reset codex_approval_downgraded in beforeEach to fix shuffled test isolation — thanks @hardiksh28! ([#106](https://github.com/calandria-dev/calandria/issues/106)) ([e1b6fb5](https://github.com/calandria-dev/calandria/commit/e1b6fb57fd9285d015d9ea9b287d96b116fee4d5))
* **transcript:** settle an AskUserQuestion card the turn never answered ([#157](https://github.com/calandria-dev/calandria/issues/157)) ([a40d6df](https://github.com/calandria-dev/calandria/commit/a40d6dfc14737c4f63e5192d02efe212599aadfe))
* **ui:** show suggested blockers in the dependency picker, and read a check's latest attempt in the PR rollup ([#133](https://github.com/calandria-dev/calandria/issues/133)) ([dc2cd65](https://github.com/calandria-dev/calandria/commit/dc2cd65d9cefeef3826fa5d678c9d0d8f32ea574))
* **usage:** record a custom endpoint's cost as unknown, not as zero ([#129](https://github.com/calandria-dev/calandria/issues/129)) ([4e3291b](https://github.com/calandria-dev/calandria/commit/4e3291b65dadf120630c5bf2fbb56aa739e705f1))

## [0.6.2](https://github.com/calandria-dev/calandria/compare/v0.6.1...v0.6.2) (2026-09-01)


### Bug Fixes

* **desktop:** read a launch env file, and stop leaking NODE_ENV into turns ([#103](https://github.com/calandria-dev/calandria/issues/103)) ([86446c1](https://github.com/calandria-dev/calandria/commit/86446c1d6b230f8be1baac847619e605fc8eaaf1))

## [0.6.1](https://github.com/calandria-dev/calandria/compare/v0.6.0...v0.6.1) (2026-08-31)


### Bug Fixes

* **desktop:** give the macOS titlebar the two jobs hiddenInset handed it ([#96](https://github.com/calandria-dev/calandria/issues/96)) ([2bd92bd](https://github.com/calandria-dev/calandria/commit/2bd92bd80fff0176b12d126782c4b755985c5b2c))

## [0.6.0](https://github.com/calandria-dev/calandria/compare/v0.5.2...v0.6.0) (2026-08-31)


### Features

* **ui:** show the agent as its brand mark, left of the title ([#93](https://github.com/calandria-dev/calandria/issues/93)) ([1715d28](https://github.com/calandria-dev/calandria/commit/1715d2878698e5335eb0af6a70beb6605108164f))
* **uploads:** accept any file type as a staged chat attachment ([#92](https://github.com/calandria-dev/calandria/issues/92)) ([8093e52](https://github.com/calandria-dev/calandria/commit/8093e5236fba0e39cbfc2cb59cfd4d449bf5124d))
* **usage:** split cumulative token spend into main session and subagents ([#91](https://github.com/calandria-dev/calandria/issues/91)) ([9b984b8](https://github.com/calandria-dev/calandria/commit/9b984b826f064ed12854060002cba59397103df0))


### Bug Fixes

* **push:** zero-pad the VAPID private scalar to 32 bytes ([#95](https://github.com/calandria-dev/calandria/issues/95)) ([4931777](https://github.com/calandria-dev/calandria/commit/49317778266902e3fca4ad02604e9032d705478d))
* **shell:** return to the last project open, not the first ([#90](https://github.com/calandria-dev/calandria/issues/90)) ([6ab916b](https://github.com/calandria-dev/calandria/commit/6ab916bb77594a8c100bcf2b5c5a4cc51d77b804))

## [0.5.2](https://github.com/calandria-dev/calandria/compare/v0.5.1...v0.5.2) (2026-08-31)


### Bug Fixes

* **desktop:** hand electron-builder a signing qualifier, not a certificate name ([#87](https://github.com/calandria-dev/calandria/issues/87)) ([96f38c5](https://github.com/calandria-dev/calandria/commit/96f38c5fff471f4c49e4e178ffe6caa30bf22673))

## [0.5.1](https://github.com/calandria-dev/calandria/compare/v0.5.0...v0.5.1) (2026-08-30)


### Bug Fixes

* **ci:** stop the desktop lanes publishing, and asking for a token they have no business holding ([#84](https://github.com/calandria-dev/calandria/issues/84)) ([15ce022](https://github.com/calandria-dev/calandria/commit/15ce022a577bd6830b8734f999d95bec78978261))

## [0.5.0](https://github.com/calandria-dev/calandria/compare/v0.4.1...v0.5.0) (2026-08-30)


### Features

* **ci:** publish signed desktop artifacts on a release tag ([#77](https://github.com/calandria-dev/calandria/issues/77)) ([e216a90](https://github.com/calandria-dev/calandria/commit/e216a90a294080925c24cae83510c5b72a56eb98))
* **desktop:** a Windows packaging target, unsigned ([#71](https://github.com/calandria-dev/calandria/issues/71)) ([d67a756](https://github.com/calandria-dev/calandria/commit/d67a756733b8767ae0f2b662d722f0c4b749cec0))
* **desktop:** an Electron shell with a supervisor, packaging and four CI lanes ([#54](https://github.com/calandria-dev/calandria/issues/54)) ([1e8770b](https://github.com/calandria-dev/calandria/commit/1e8770bf5960658b5cbcb363c471625cab57cbec))
* **desktop:** auto-update through the drain, never around it ([#79](https://github.com/calandria-dev/calandria/issues/79)) ([2aacc05](https://github.com/calandria-dev/calandria/commit/2aacc057b0893c72d6c89cac529c45cc7b939c30))
* **desktop:** build macOS dmg and zip, and sign before they are cut ([#72](https://github.com/calandria-dev/calandria/issues/72)) ([f182301](https://github.com/calandria-dev/calandria/commit/f1823013592b1dc6dceebbdd2fc97829876ff67b))
* **desktop:** env-driven Developer ID signing and notarization ([#76](https://github.com/calandria-dev/calandria/issues/76)) ([f9d95fa](https://github.com/calandria-dev/calandria/commit/f9d95fad074d46dcf0fd559948873afdf56d72aa))
* **ui:** render the unstarted task's brief as markdown, and stop truncating the box under it ([#83](https://github.com/calandria-dev/calandria/issues/83)) ([33ca3fb](https://github.com/calandria-dev/calandria/commit/33ca3fb565927ec35a9e584d5117aa4930e42b2f))


### Bug Fixes

* collapse the session header's control rail to fit the pane ([#80](https://github.com/calandria-dev/calandria/issues/80)) ([6ea0283](https://github.com/calandria-dev/calandria/commit/6ea02834159473be9b73caa45b6cba0faf60a6d1))
* don't offer a finished task as a blocker, and sort the pickers A→Z ([#81](https://github.com/calandria-dev/calandria/issues/81)) ([539ed39](https://github.com/calandria-dev/calandria/commit/539ed39366e1fb292f65ac43e990af194629086c))

## [0.4.1](https://github.com/calandria-dev/calandria/compare/v0.4.0...v0.4.1) (2026-08-29)


### Bug Fixes

* **ci:** stop the release PR's post-merge label from cancelling main's Test run ([#68](https://github.com/calandria-dev/calandria/issues/68)) ([e216f21](https://github.com/calandria-dev/calandria/commit/e216f2186f17535fce1ddc06537c70ee589430b5)), closes [#48](https://github.com/calandria-dev/calandria/issues/48)

## [0.4.0](https://github.com/calandria-dev/calandria/compare/v0.3.0...v0.4.0) (2026-08-29)


### Features

* A cc/codex compatible skill for analyzing a calandria project and suggesting changes to support worktree development (calandria task qEYs7gB2pGrbLpRbcw1Wq) ([2f0ae01](https://github.com/calandria-dev/calandria/commit/2f0ae01be4ad3aa6e62d3badf92437e2ce0c8772))
* land work by pull request — PR state, create_pr, squash-merge, reclaim and red-build inbox ([#63](https://github.com/calandria-dev/calandria/issues/63)) ([d08146d](https://github.com/calandria-dev/calandria/commit/d08146d675c9af4af3af37e2a508f559206bca45))
* Let an agent suggest a task in-window, and offer the option to start that task directly. (calandria task Go_M3t7wSGLjeFTImRY31) ([3bcb135](https://github.com/calandria-dev/calandria/commit/3bcb1356ab2c8e97736af0ea973189289198d565))
* Let an agent suggest a task in-window, and offer the option to start that task directly. (calandria task Go_M3t7wSGLjeFTImRY31) ([669fea0](https://github.com/calandria-dev/calandria/commit/669fea0a45051c10224e6035467077d6a779d9b3))
* Move the delegation rule into the session prompt, where it fires ([#56](https://github.com/calandria-dev/calandria/issues/56)) ([7c45436](https://github.com/calandria-dev/calandria/commit/7c454366e2457a4e76ef74911fc1dcf39fc7da06))
* ship a worktree-readiness skill for Claude Code and Codex ([bdaba0a](https://github.com/calandria-dev/calandria/commit/bdaba0af31c53374f15cf4c61034aa5325cd1e23))
* **website:** calandria.dev placeholder + Cloudflare Pages deploy ([3a5bdb6](https://github.com/calandria-dev/calandria/commit/3a5bdb629fb856da51efe594d0e8ee0cbb46477a))
* **website:** create the calandria-dev Pages project, attach the domains, harden TLS ([e894bae](https://github.com/calandria-dev/calandria/commit/e894baee424767a9df08c4523ab905ca778c5d49))


### Bug Fixes

* npm ci compiles better-sqlite3 despite gypfile:false (main is red) (calandria task 4aJN-clk-dIiQs0nIyerr) ([0162c61](https://github.com/calandria-dev/calandria/commit/0162c6176197d233f3b97b9ba8e74bdc59a1d413))
* npm ci compiles better-sqlite3 despite gypfile:false (main is red) (calandria task 4aJN-clk-dIiQs0nIyerr) ([59a9dc3](https://github.com/calandria-dev/calandria/commit/59a9dc32dc9bcaa7082bc8b2b9d18a3243958edc))
* **tests:** close the backup fixture's SQLite handle from teardown ([#64](https://github.com/calandria-dev/calandria/issues/64)) ([a4cebba](https://github.com/calandria-dev/calandria/commit/a4cebbac669212b27e306e99e0fb783d82719d88))
* **ui:** shed a side column on a narrow window, not the transcript ([#66](https://github.com/calandria-dev/calandria/issues/66)) ([7b09dc4](https://github.com/calandria-dev/calandria/commit/7b09dc44bdfe40c0d30e5a25a8daf3d61ac0da81))

## [0.3.0](https://github.com/calandria-dev/calandria/compare/v0.2.0...v0.3.0) (2026-08-27)


### ⚠ BREAKING CHANGES

* ORCH_* env vars, the `orchestrator` MCP server name (the mcp__orchestrator__* tools), `orch/<id>` task branches, /home/orch and the ORCH_* compose variables are replaced by their CALANDRIA / calandria spellings. Old env names are honored as deprecated aliases and pre-rename on-disk state (~/.zen-orchestrator/orchestrator.db, ~/.agent-orchestrator/worktrees, orch/ branches) is found in place — but anything the user wrote against the old names, such as a ~/.claude allow rule on mcp__orchestrator__* or a compose override naming /home/orch or ORCH_USER, needs the new spelling. Upgrading needs no data migration.

### Features

* **agents:** update_task can edit any task, and the user sees what changed ([bb6f4a6](https://github.com/calandria-dev/calandria/commit/bb6f4a6ee43c31630a606c24723cc4af6d34eca4))
* rename the product surface from Operator/orchestrator to Calandria ([bb6f4a6](https://github.com/calandria-dev/calandria/commit/bb6f4a6ee43c31630a606c24723cc4af6d34eca4))
* **storage:** default instance state to ~/.calandria, with a pre-rename fallback ([bb6f4a6](https://github.com/calandria-dev/calandria/commit/bb6f4a6ee43c31630a606c24723cc4af6d34eca4))


### Bug Fixes

* **agent-edits:** refuse a Revert that would overwrite a later change; ack per row ([903b2da](https://github.com/calandria-dev/calandria/commit/903b2daad9dfc93389ad6bc6555e5b91416f628f))
* **autoStart:** declare a RunContext for dependency-triggered launches ([be0a345](https://github.com/calandria-dev/calandria/commit/be0a3457da503e5c7f32e3caf1a67dc71c0b24a2)), closes [#37](https://github.com/calandria-dev/calandria/issues/37)
* **board:** hold task_edited while this tab's drop is in flight ([b07eb1b](https://github.com/calandria-dev/calandria/commit/b07eb1b1efa566c013e2bc1b60f2da5fec6843b0)), closes [#35](https://github.com/calandria-dev/calandria/issues/35)
* **ci:** hand the notify job a token so it can actually file an issue ([b86ce31](https://github.com/calandria-dev/calandria/commit/b86ce31c695cc64eb2066709c16d6e397a16da19)), closes [#26](https://github.com/calandria-dev/calandria/issues/26)
* **ci:** make the release gate wait for test.yml instead of racing it ([41adba4](https://github.com/calandria-dev/calandria/commit/41adba41e7cc91f19bb057805b7ad79f0bc0db5f))
* **gauge:** size an unknown model id by the narrowest window, not the widest ([d4032cf](https://github.com/calandria-dev/calandria/commit/d4032cffea9b827ecddf872655a453c864c3ff67)), closes [#39](https://github.com/calandria-dev/calandria/issues/39)
* **git:** key the fetch cooldown on repo identity and branch, not the raw path ([dbd854d](https://github.com/calandria-dev/calandria/commit/dbd854d74d810625790ab5fb30e118b9ce5f9a64)), closes [#41](https://github.com/calandria-dev/calandria/issues/41)
* **git:** reattach a pruned pre-rename task to its orch/ branch, not a fresh calandria/ one ([fe2b0a2](https://github.com/calandria-dev/calandria/commit/fe2b0a2aa6d3167667a88048f605c15f80643555))
* **git:** surface a rejected push's hook output instead of the generic line ([0a993c9](https://github.com/calandria-dev/calandria/commit/0a993c9eb01fe833f7c6b013909d3be25277bfaa)), closes [#45](https://github.com/calandria-dev/calandria/issues/45)
* **scripts:** make the npm scripts run from a Windows shell ([bb6f4a6](https://github.com/calandria-dev/calandria/commit/bb6f4a6ee43c31630a606c24723cc4af6d34eca4))
* **start:** ship cross-env and concurrently as runtime dependencies ([5acb043](https://github.com/calandria-dev/calandria/commit/5acb04384afa2bb7536908feb65d2afdd684377d)), closes [#32](https://github.com/calandria-dev/calandria/issues/32)
* **tests:** pin CALANDRIA_PROJECTS_DIR so the unit suite never writes ~/projects ([550e90f](https://github.com/calandria-dev/calandria/commit/550e90fa7f94e50e0685e18c26707c04a997d195)), closes [#34](https://github.com/calandria-dev/calandria/issues/34)
* **tests:** stop the plan-usage overlay test expiring on a calendar date ([96ba9cc](https://github.com/calandria-dev/calandria/commit/96ba9cc0d5512182fc85d4addaa10a78138eb6c9)), closes [#31](https://github.com/calandria-dev/calandria/issues/31)
* **tests:** treat the generated CHANGELOG as frozen history in the naming guard ([a40ee80](https://github.com/calandria-dev/calandria/commit/a40ee80704805a4b0e3f9fde627eb7f1ed583000))

## [0.2.0](https://github.com/calandria-dev/calandria/compare/v0.1.0...v0.2.0) (2026-08-25)


### ⚠ BREAKING CHANGES

* remove upstream control-plane interop code

### Features

* **board:** card footers — worktree branch, diff stats, sparkline ([#10](https://github.com/calandria-dev/calandria/issues/10)) ([ed34488](https://github.com/calandria-dev/calandria/commit/ed344887c448148a002f99b24ecaa9533a076e44))
* **diffs:** unified/split toggle + review comments ([#10](https://github.com/calandria-dev/calandria/issues/10)) ([ce432fc](https://github.com/calandria-dev/calandria/commit/ce432fc2d545b7aba0b01acc3bfe8d0d67418644))
* **mobile:** bottom tab bar IA — board, diffs, terminals, insights ([#10](https://github.com/calandria-dev/calandria/issues/10)) ([3ad8481](https://github.com/calandria-dev/calandria/commit/3ad8481dbe57723933d91a5ecb07e13326213d63))
* Notifications (orchestrator task c5RKDR_deS46SWrmYceBc) ([d669278](https://github.com/calandria-dev/calandria/commit/d66927806328349760843b66e21bac247f31a05b))
* **privacy:** remove PostHog telemetry ([f3ff635](https://github.com/calandria-dev/calandria/commit/f3ff6351a00ba15b148af852c1e83c969c767f1f)), closes [#19](https://github.com/calandria-dev/calandria/issues/19)
* Queue task to auto start at usage window reset (orchestrator task P6VoygVH4XXS07px4mn9v) ([faeb1e7](https://github.com/calandria-dev/calandria/commit/faeb1e799521813a292d6b7551aa8b6aedff0673))
* **release:** add release-please, tag-triggered publish gate, latest/edge split ([8d83cc0](https://github.com/calandria-dev/calandria/commit/8d83cc0a2ee052d49250d0b0bdc9c1872bff5d2b))
* remove upstream control-plane interop code ([965f3c7](https://github.com/calandria-dev/calandria/commit/965f3c796b0994e2c413210a729937e5dd90de6d)), closes [#20](https://github.com/calandria-dev/calandria/issues/20)
* Runbooks (orchestrator task 3nyWB2XIvbjYToDqZBw8a) ([14e7354](https://github.com/calandria-dev/calandria/commit/14e73540668c52bdb54b475ccd6cbf8ed499c88b))
* Runbooks (orchestrator task 3nyWB2XIvbjYToDqZBw8a) ([5fa87f2](https://github.com/calandria-dev/calandria/commit/5fa87f26d4a66022afde57ca503fb94c4e21382b))
* **shutdown:** drain in-flight turns on SIGTERM/SIGINT (issue [#14](https://github.com/calandria-dev/calandria/issues/14) item 1) ([7f18986](https://github.com/calandria-dev/calandria/commit/7f1898619bfa76563ec0341edceab139e96b5d2a))


### Bug Fixes

* **config:** validate numeric env vars at boot instead of failing deep ([4766797](https://github.com/calandria-dev/calandria/commit/4766797d61cf678b506fbd49aaa40875c1a9a715))
* **db:** set busy_timeout so concurrent readers stall instead of erroring ([09002b4](https://github.com/calandria-dev/calandria/commit/09002b4f8031a84865df5287ae109f0f6ba48636))
* **diffs:** no-newline marker handling + side-qualified, versioned comment anchors ([#10](https://github.com/calandria-dev/calandria/issues/10)) ([0816ab6](https://github.com/calandria-dev/calandria/commit/0816ab68613b33fabd4421916eee7e26c90735ff))
* **docker:** bump bundled npm to patch vendored tar/brace-expansion CVEs ([04f50c8](https://github.com/calandria-dev/calandria/commit/04f50c828386a4d450f6d62c4ef0f2b7d08eeaec)), closes [#21](https://github.com/calandria-dev/calandria/issues/21)
* **docker:** pin gh apt package to defeat layer-cache staleness ([341c180](https://github.com/calandria-dev/calandria/commit/341c18085ac3f329295cd548302184e17bb0a465)), closes [#21](https://github.com/calandria-dev/calandria/issues/21)
* **fonts-test:** drop dotAll regex flag unsupported by ES2017 target ([a6854fa](https://github.com/calandria-dev/calandria/commit/a6854fabcfa2c351e3e42b4657c13accad0dd25e))
* **github:** resolve the gh binary beyond the server's PATH (ORCH_GH_BIN + install-dir probe) ([4810f47](https://github.com/calandria-dev/calandria/commit/4810f472d9f409c1e8cddeac1c2d6c8d4e11c199))
* **mobile:** clear floating button from tab bar ([#10](https://github.com/calandria-dev/calandria/issues/10)) ([6d26e80](https://github.com/calandria-dev/calandria/commit/6d26e80a55a21eee6ce625a5cfe53a0d250cad22))
* **mobile:** More-collapsed chat rail, flex titlebar, wider blur clearance, themed canvas ([4f2b105](https://github.com/calandria-dev/calandria/commit/4f2b105503fa46b10e2639bed744d0629110ef95))
* **mobile:** one-tap cards, send keeps the keyboard, taller titlebar, themed keyboard, more blur clearance ([24b8e69](https://github.com/calandria-dev/calandria/commit/24b8e69a8731f43cdb52faadda419aa097f46211))
* **mobile:** restore composer autocorrect; stop the needs-you pill squishing ([777f8ea](https://github.com/calandria-dev/calandria/commit/777f8ea95d870c2dd39544e973dac49134bbdd1e))
* **mobile:** return = newline, centered input line, keyboard-aware tab bar, reliable needs-you jump, reordered chat rail ([d48450a](https://github.com/calandria-dev/calandria/commit/d48450a39a23539d9923ae1a571fa72f56f0b21d))
* **mobile:** six touch/PWA papercuts — tap targets, layout wrap, iOS quirks ([8063304](https://github.com/calandria-dev/calandria/commit/8063304824831a373ec9d4d686abe6ef8236c562))
* nav-trap on mobile tabs, fail-closed diff stats, env-driven metadataBase, cache/token cleanups ([0ec09bb](https://github.com/calandria-dev/calandria/commit/0ec09bb404a41c10f2b7d6057fa0baf8f82656f6))
* **notifications:** stop blaming the user for a browser policy block ([fc3ca35](https://github.com/calandria-dev/calandria/commit/fc3ca35a46fb73b24d6b1520c00e52d267cdd29a))
* **release:** cut plain `vX.Y.Z` tags so publish-image.yml actually fires ([eaf256e](https://github.com/calandria-dev/calandria/commit/eaf256ec0f2b1e7d29d183d211a2cedd0b7ac0a7))
* **release:** run release-please in manifest mode so 0.x config applies ([a1052b2](https://github.com/calandria-dev/calandria/commit/a1052b2a1cc8d2d265fea45eee344c710b9ef1ca))
* resolve merge conflicts and add verifyClient to pty-server.js ([90ad5ec](https://github.com/calandria-dev/calandria/commit/90ad5ec6ea31dba469e75d67547e649789398238))
* secure local browser origin boundary ([a9068d1](https://github.com/calandria-dev/calandria/commit/a9068d12e429f0266dd24419ff393a0044dd93ef))
* **security:** scope .trivyignore to genuinely upstream-blocked CVEs ([cce8efe](https://github.com/calandria-dev/calandria/commit/cce8efe2dbc561402b430c7fb8ea44c9903862fb)), closes [#21](https://github.com/calandria-dev/calandria/issues/21)
* **ui:** hide the task agent picker when only one agent is connected ([a3b4ea4](https://github.com/calandria-dev/calandria/commit/a3b4ea42e702bab000cebb4e0e05f0d308587920))
* **ui:** revamp bug roundup — full-width task cards, wrapping titles, font-picker focus box, modal heading face ([fb6a603](https://github.com/calandria-dev/calandria/commit/fb6a603266178a74d33049414c59195068fdf260))
* **ui:** roundup follow-ups — badge to the foot, pill ↔ snooze swap, real font-picker fix, body-face field labels ([19ec965](https://github.com/calandria-dev/calandria/commit/19ec96539267ee55082e817ee73185ac5a32faa2))
