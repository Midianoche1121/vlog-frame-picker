# 从视频帧到推荐照片

导入视频后，页面先提供可浏览的初排，再逐批完成原尺寸裁图精评。以下以空偏好的全片推荐为例。

| 阶段 | 输入和决策 | 源码 |
| --- | --- | --- |
| 采样与分段 | 沿时间线解码，根据画面变化划分片段，记录原片时间与像素裁框。 | [片段整理](../visual/photo-segments.mjs) · [多画幅候选](../visual/photo-overview.mjs) |
| 主体识别 | SigLIP 2 的旅行场景头估计风景、街道、建筑、室内等场景并提供夜景信号。MobileNetV4-Conv-Small 在完整画面和局部视图中检查食物，人物检测与姿态线索协助判断主体位置。 | [场景识别](../visual/scene-classifier.mjs) · [餐食与主体](../visual/photo-semantic.mjs) · [构图与人物](../visual/photo-pair.mjs) |
| 候选准入 | 对当前画幅逐一检查裁框、清晰度、遮挡和主体完整性；为同一片段保留可比较的时刻。 | [准入策略](../visual/selection-policy.mjs) · [快速评分](../visual/travel-aesthetic.mjs) |
| 实际裁图精评 | 从原视频重取首批裁图，再把其他通过准入的时刻按时间段交替送评，每批 12 张。TOPIQ-IAA-Res50 在实际裁图上提取多尺度表征，分别估计通用美学分与旅行照片的发布适合度。 | [裁图精评](../visual/photo-final-aesthetic.mjs) · [补充队列](../visual/final-queue.mjs) · [分批执行与恢复](../visual/progressive-final.mjs) |
| 首次推荐 | 用实际裁图复核疑似餐食与主体冲突，减少同一场景和同一道菜的大量相似照片。最多推荐 25 张，个别题材不设最低张数。 | [餐食复核](../visual/final-food-review.mjs) · [推荐编排](../visual/preference-rank.mjs) |
| 展示与反馈 | 裁图对具体题材的支持较弱，且与其他题材难以区分时，显示「人文自然」。这项归并用于显示与浏览筛选。精评前后的题材判断仍参与内部选片。 | [显示标签与筛选](../visual/display-subject.mjs) · [偏好反馈](../visual/preference-studio.mjs) |

## 已有偏好

两图取舍提供成对样本，以两张实际裁图的特征差拟合带 L2 正则的逻辑回归。单张的喜欢或少推荐也会影响排序，指出遮挡或裁切问题时还会约束相应画面。随着有效反馈积累，个性化分数的权重增加。同一浏览器在同一站点导入下一条片时可以沿用已存偏好。已有偏好通过特征映射继续使用。[偏好排序](../visual/preference-rank.mjs) · [本机存储](../visual/preference-store.mjs) · [表征兼容](../visual/travel-descriptor.mjs)

## 数据与边界

比较同一场景的不同时刻或不同裁框，可以定位闭眼、主体被遮挡、切掉餐盘、相邻帧重复等问题。暗光、字幕和平台角标本身不足以判定一张照片应当淘汰。具体误选数、标注范围和失败样例见[评测记录](evaluation.md)。
