# 指令魔杖 · 暮钟回廊

[下载单文件 HTML](https://github.com/WhiTe-kite712/cardnoita/raw/refs/heads/main/%E6%8C%87%E4%BB%A4%E9%AD%94%E6%9D%96%C2%B7%E6%9A%AE%E9%92%9F%E5%9B%9E%E5%BB%8A.html)，保存后用 Chrome 或 Edge 打开即可离线游玩。分享时只需发送这个 HTML。牌组、战绩和连战进度保存在当前浏览器中。

## 先玩一局

每回合双方同时施放。把法术排在金色钟点，触发自己的杖芯奖励。用等待推迟一刻，或用分裂让主线与支线同时命中。

- 从「残局研习」第一题开始，试试回声弹接合击弹。
- 想挑战更强的对手，选「强化陪练」，再把「随机预设」切换到「挑战 · 日冕」。
- 「三钟连战」可以用挑战码 `632522/V1-E3323021210210320` 复现同一条路线。
- 在战报里重排一轮，找到胜法后可以生成残局码，发给朋友解题。

## 开发和验证

从仓库根目录运行以下命令。构建和规则测试只需要 Node.js，已在 Node.js 24 上验证。

```sh
node --test dusk-bell/test.cjs
node dusk-bell/build.cjs
```

构建脚本会把 [v1.1.5 规则引擎](../releases/v1.1.5/cardnoita-origins-base/js/engine.js)、拓展规则、界面和三张图打包到仓库根目录的 `指令魔杖·暮钟回廊.html`。日常开发也可以直接打开 [index.html](index.html)。

可选的浏览器测试使用 Playwright 和 Chromium。安装好这两项后运行 `node dusk-bell/browser-test.cjs`，也可以用环境变量 `CHROME_PATH` 指定本机浏览器。测试会在临时离线环境中验证对局、工坊、残局分享和三关连战。

[独立平衡复测](holdout-results.json)记录了三组预设在强化陪练下的 10,800 局模拟。每个种子交换双方位置，胜记 1 分，平记半分。结果用于比较牌组，不代表真人胜率。
