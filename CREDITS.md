# 素材与第三方组件

本页列出浏览器运行组件、模型权重和首页明信片各自的来源与许可。TOPIQ 改编权重采用 CC BY-NC-SA 4.0，商业使用需另行取得相应权利人的授权。[上游权重许可标记](https://huggingface.co/chaofengc/IQA-PyTorch-Weights) · [随包权重许可](visual/vendor/topiq-tf/CC-BY-NC-SA-4.0.txt)

## 评测视频

旅行 Vlog 用于本机评测，公开材料只提供项目整理的计数、时间窗和审片结论。访客自行选择本地视频体验选片。[评测方法与范围](docs/evaluation.md)

应用中另有一份预设章节索引，对应「我有好吃的yo」发布的巴塞罗那与朝圣之路 Vlog。索引记录原片时间和片段描述，在导入匹配的本地文件时启用。[章节索引源码](visual/photo-sample.mjs) · [创作者发布的原作](https://www.bilibili.com/video/BV1MiLQ6eEJF/)

## 首页明信片

| 画面 | 作品出处 |
| --- | --- |
| 劳特布龙嫩，瑞士 | [美国国会图书馆馆藏](https://www.loc.gov/pictures/item/2001701328/) |
| 洪崖洞夜色，重庆 | [ダモ リ 摄影原作](https://unsplash.com/photos/a-city-skyline-at-night-with-a-bridge-over-a-body-of-water-qJdcz9tI7KU) |
| 大运河，威尼斯 | [Lina Bob 摄影原作](https://unsplash.com/photos/grand-canal-in-venice-with-historic-buildings-and-boats-sQXKS7vmjSw) |
| 可颂与果酱，巴黎 | [Intrepid 摄影原作](https://unsplash.com/photos/croissants-and-jam-on-a-table-for-breakfast-6-k9rk0Pe5I) |
| 千本鸟居，京都 | [Adam Wilson 摄影原作](https://unsplash.com/photos/a-corridor-of-red-torii-gates-in-japan-EsyRI8Wag40) |
| 海岸线，比亚里茨 | [David Samacoïts-Etchegoin 摄影原作](https://unsplash.com/photos/a-view-of-a-beach-with-buildings-in-the-background-UbsihZ1joY4) |

首张明信片出自美国国会图书馆的 Photochrom Prints 馆藏。馆方记录的出版和传播权利状态为「无已知限制」。其余五张的原作页均标明适用 Unsplash License，应用保留作者及原作入口。[馆藏权利说明](https://wwws.loc.gov/rr/print/res/244_phot.html) · [Unsplash License](https://unsplash.com/license)

## 浏览器端推理和视频读取

SigLIP 2 与 TOPIQ 的主要权重随模型 Release 分发。压缩包同时包含两组权重的清单、作者声明及许可文本。其余浏览器运行资源随源码提供。

| 组件 | 随仓库提供的说明 |
| --- | --- |
| TensorFlow.js、COCO-SSD | [TensorFlow.js 许可](visual/vendor/TFJS-LICENSE.txt) · [COCO-SSD 许可](visual/vendor/COCO-SSD-LICENSE.txt) |
| 媒体读取与解码 | [Mediabunny v1.66.2 源码与发行包](https://github.com/Vanilagy/mediabunny/releases/tag/v1.66.2) · [MPL 2.0 许可](visual/vendor/MEDIABUNNY-LICENSE.txt) |
| 人脸、身体与关键点模型 | [BlazeFace](visual/vendor/blazeface/LICENSE.txt) · [人脸检测](visual/vendor/photo-face/LICENSE.txt) · [BodyPix](visual/vendor/body-pix/NOTICE.txt) · [Face Mesh](visual/vendor/face-mesh/NOTICE.txt) |
| 实际裁图精评 | [TOPIQ-IAA-Res50 作者、原始权重与浏览器移植说明](visual/vendor/topiq-tf/NOTICE.txt) · [适用的权重许可](visual/vendor/topiq-tf/CC-BY-NC-SA-4.0.txt) · [软件许可](visual/vendor/topiq-tf/LICENSE.txt) · [S-Lab 许可](visual/vendor/topiq-tf/LICENSE-S-Lab.txt) |
| 餐食识别 | [MobileNetV4-Conv-Small、ImageNet 辅助分类和旅行分类头](visual/vendor/scene-semantic/NOTICE-food-v4.txt) · [Apache 2.0](visual/vendor/scene-semantic/LICENSE-food.txt) · [Open Images 逐图署名](visual/vendor/scene-semantic/food-openimages-attribution.txt) |
| 场景和照片表征 | [Google SigLIP 2 Base 图像编码器及量化说明](visual/vendor/travel-vision/NOTICE.txt) · [Apache 2.0](visual/vendor/travel-vision/LICENSE.txt) |

TOPIQ 移植所用的软件发行包为 `pyiqa 0.1.14.1`，随包保留其许可与 S-Lab 声明。权重发布方标明 CC BY-NC-SA 4.0，帧致保留署名并注明转换与量化修改，衍生权重沿用同一许可。[所用软件发行包](https://pypi.org/project/pyiqa/0.1.14.1/) · [上游权重声明](https://huggingface.co/chaofengc/IQA-PyTorch-Weights) · [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans)

网页版本包含计算图转换、逐通道量化和实际裁图推理。帧致基于 TOPIQ 多尺度特征分别拟合通用美学分与旅行照片发布适合度，后者以开发片选片记录校准。[TOPIQ 上游实现](https://github.com/chaofengc/IQA-PyTorch) · [原权重](https://huggingface.co/chaofengc/IQA-PyTorch-Weights/blob/main/cfanet_iaa_ava_res50-3cd62bb3.pth)

餐食分类头和裁图复核头使用 Open Images 标注与本地旅行素材。Open Images 框标注使用 CC BY 4.0，训练及校准图像的作者和许可逐图记录。EPFL Food-5K 用于本地研究和对照测试，公开展示用分类头以其他数据拟合。[Open Images](https://storage.googleapis.com/openimages/web/index.html) · [EPFL Food-5K](https://www.epfl.ch/labs/mmspg/downloads/food-image-datasets/) · [餐食头许可与署名](visual/vendor/scene-semantic/NOTICE-food-v4.txt)

场景分类头还使用 TAD66K 和 SPAQ 的部分训练样本。训练照片和评测 Vlog 留在本机。历史评测中的 Places365、MobileNetV3 和 NIMA 属于旧版决策路径，NIMA 还用于离线尺度校准和旧偏好迁移对照。[TAD66K 原作者项目](https://github.com/woshidandan/TANet-image-aesthetics-and-quality-assessment) · [SPAQ 原作者项目](https://github.com/h4nwei/SPAQ)
