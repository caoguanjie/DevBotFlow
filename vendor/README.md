# 离线依赖

本目录跟随 Skill 一起复制。安装、验证与升级直接使用以下两个包中的运行文件，不会执行 npm 生命周期脚本。依赖许可保留在对应目录。

| 包和版本 | 使用的文件 | npm 发布包 SHA-256 |
|---|---|---|
| [adm-zip 0.5.16](https://www.npmjs.com/package/adm-zip/v/0.5.16) · [MIT](adm-zip/LICENSE) | JavaScript 运行文件、模块目录和原包元数据 | `a6561ed07e4f782af9c6ded9414b4dfc3ee5c0a83a99f2f46b2e605f6e62cf23` |
| [smol-toml 1.9.1](https://www.npmjs.com/package/smol-toml/v/1.9.1) · [BSD-3-Clause](smol-toml/LICENSE) | `dist/index.cjs` 复制为 `smol-toml/index.cjs` | `4ac8392f1918c22a4366be19047cf53aa42646077d4c711b2ef73263beefb172` |

版本和摘要对应本次从本机 npm 缓存取出的压缩包。维护依赖时单独审核来源、版本、许可和摘要，在临时目录用 `npm pack 包名@版本 --ignore-scripts` 取得原包。只替换上表涉及的内容，复查读写 ZIP、注释保留和模型合并回归。`update.mjs` 只维护两套上游方法，不更新这两个库。
