# 本地运行与 GitHub Pages 部署

源码和浏览器运行文件在 `visual/`。首次正式发布的模型包使用标签 `models-v1`，一个 ZIP 包含 41 个主要权重分片。要在本地运行，先将[模型包](https://github.com/Midianoche1121/vlog-frame-picker/releases/download/models-v1/frame-picker-models-v1.zip)下载到仓库根目录，然后在该目录运行下面的命令。

```sh
python -m zipfile -e frame-picker-models-v1.zip .
python -m http.server 4173 --bind 127.0.0.1 --directory visual
```

在浏览器打开 [127.0.0.1:4173](http://127.0.0.1:4173/)。使用 Node.js 22 或以上版本，可以运行回归用例和资源完整性检查。

```sh
node --test
node scripts/verify-assets.mjs
```

部署时，在仓库 **Settings → Pages → Source** 选择 **GitHub Actions**，从 `main` 手动运行 **Check and publish website**。工作流会从 `models-v1` Release 取回模型、核对资源，再把完整应用部署到 Pages。[发布工作流](../.github/workflows/pages.yml)
