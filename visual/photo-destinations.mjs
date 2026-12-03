export const photoRatios=[
  {key:"portrait",label:"3:4",w:3,h:4},
  {key:"square",label:"1:1",w:1,h:1},
  {key:"vertical",label:"9:16",w:9,h:16},
  {key:"classic",label:"4:3",w:4,h:3},
  {key:"wide",label:"16:9",w:16,h:9}
];

export const destinations=[
  {id:"xiaohongshu",name:"小红书",placement:"图文笔记",formats:["portrait","square","classic","wide"],
    note:"图文组图先试 3:4。发布器也建议横图，风景可切到 4:3 或 16:9 保留两侧。",
    source:"https://creator.xiaohongshu.com/publish/publish?target=image",sourceLabel:"小红书图文发布入口"},
  {id:"douyin",name:"抖音",placement:"图文作品",formats:["portrait","classic","vertical","square","wide"],
    note:"图文发布器推荐 3:4、4:3。这里为人像先选竖幅、风景先选横幅，也可试 9:16 竖屏。",
    source:"https://creator.douyin.com/creator-micro/content/upload?default-tab=3",sourceLabel:"抖音图文发布入口"},
  {id:"weibo",name:"微博",placement:"图片微博",formats:["square","classic","portrait","wide"],
    note:"组图可先试方形，想保留左右景物时可用 4:3。这里按展示意图给出比例。",
    source:"https://kefu.weibo.com/faqdetail?id=12483",sourceLabel:"微博图片发布说明"}
];

export function recommendedFormat(destination,genre) {
  return destination.id==="douyin" && genre==="landscape"?"classic":destination.formats[0];
}
