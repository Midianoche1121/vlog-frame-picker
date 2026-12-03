# 帧致 · 旅行视频选片台

从自己的旅行视频里挑照片。帧致沿着时间线整理镜头，推荐最多 25 张。点开喜欢的一张，可以回看原片、调整取景，再导出 JPG。首次选片无需设置偏好。

## [在线体验帧致 ↗](https://midianoche1121.github.io/vlog-frame-picker/)

打开网页，选择本地视频或把文件拖入页面即可开始。视频在你的设备上解码和选片。[备用体验入口](https://video-stills.modernflute8.chatgpt.site/)

> **首次使用**　选好视频后，浏览器会分阶段自动下载主要模型权重（41 个分片，约 **170 MB**，另有网页运行资源），无需手动安装。首次推荐需要等待模型加载和视频扫描。缓存有效时，再次选片可复用模型文件。

## 选片怎么实现

| 环节 | 做什么 | 源码 |
| --- | --- | --- |
| 找画面 | 沿时间线解码，按镜头变化采样。用 SigLIP 2 识别旅行场景，用 MobileNetV4-Conv-Small 判断画面里是否有食物主体。 | [视频采样](visual/photo-segments.mjs) · [场景分类](visual/scene-classifier.mjs) · [餐食识别](visual/photo-semantic.mjs) |
| 挑照片 | 检查清晰度、遮挡和主体完整性，再用 TOPIQ-IAA-Res50 给实际裁图评分。编排推荐时还会减少重复出现的菜品。 | [候选筛选](visual/selection-policy.mjs) · [裁图精评](visual/photo-final-aesthetic.mjs) · [餐食去重](visual/meal-novelty.mjs) |
| 记住偏好 | 可以在两张照片里挑一张，也可以对单张照片反馈。后续排序会参考同一浏览器里留下的选择。 | [偏好交互](visual/preference-studio.mjs) · [偏好排序](visual/preference-rank.mjs) |

[完整选片流程](docs/selection.md) · [评测结果与局限](docs/evaluation.md) · [本地运行与部署](docs/deployment.md) · [模型与素材署名](CREDITS.md)
