export const film={
  id:"camino",title:"一个人旅行 Vlog · 巴塞罗那与朝圣之路",author:"我有好吃的yo",
  source:"https://www.bilibili.com/video/BV1MiLQ6eEJF/",duration:3001.033,
};
export const chapters=[
  {id:"road",coverTime:2272.37,name:"从林间小路到桥上旅人",start:2254,end:2279,mode:"auto"},
  {id:"church",coverTime:742.26,name:"教堂彩窗与仰望的人",start:730,end:746,mode:"auto"},
  {id:"breakfast",coverTime:345.15,name:"街边的咖啡与可颂",start:343.5,end:347.9,mode:"food"},
  {id:"dinner",coverTime:525.13,name:"餐桌上的摆盘",start:521.5,end:529,mode:"food"},
  {id:"terrace",coverTime:2176,name:"露台上的侧脸",start:2175,end:2181,mode:"portrait"},
  {id:"sandwich",coverTime:2183,name:"露台的三明治",start:2181,end:2185,mode:"food"},
];
export const originalLink=t=>film.source+"?t="+Math.floor(t);
const editions=new Map([
  [1164801480,"0d004ac76ece17e4829d2df867135e288e8981be0bff22ee8194d5e4febb842d"],
  [604018148,"67f397c88902fbdc731ac39c5286b1525aefb9cd0d0bea181f0c8510ba8b2fac"]
]);
export async function isCaseFile(file,duration){
  if(Math.abs(duration-film.duration)>=3 || !editions.has(file.size) || !globalThis.crypto?.subtle)return false;
  const edges=new Blob([file.slice(0,65536),file.slice(-65536)]);
  const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",await edges.arrayBuffer()));
  return Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("")===editions.get(file.size);
}
