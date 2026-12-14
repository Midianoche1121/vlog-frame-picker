// Keep diagnostics local and deliberately narrow. Never accept free-form errors,
// filenames, media, profile data or user identifiers in a diagnostic summary.
const stages={
  weights:"模型准备",warm:"首次推理",scan:"扫描与识别",resume:"断点续扫",
  index:"读取索引",score:"照片精评"
};
const outcomes=new Set(["OK","WEIGHTS_FAILED","SCAN_FAILED","GRAPHICS_RESET","SCORE_PENDING","RECOGNITION_PENDING"]);
export function scanReport(clock=()=>performance.now(),changed=()=>{}){
  const history=[];
  let outcome=null,background=0,freezes=0;
  return {
    step(stage){
      if(outcome||!Object.hasOwn(stages,stage)||history.at(-1)?.stage===stage)return;
      history.push({stage,at:clock()});
      changed();
    },
    frozen(){if(!outcome){freezes++;changed();}},
    get backgroundCount(){return background;},
    backgroundCheck(){
      if(!outcome){background++;changed();}
    },
    finish(code){
      if(outcome||!outcomes.has(code))return;
      outcome={code,at:clock()};
      changed();
    },
    summary(){
      const end=outcome?.at??clock();
      const rows=history.map(({stage,at},i)=>{
        const ms=Math.round((history[i+1]?.at??end)-at);
        return stages[stage]+"  "+ms+" ms";
      });
      if(freezes)rows.push("浏览器冻结  "+freezes+" 次");
      if(background)rows.push("后台已检查  "+background+" 段");
      return ["帧致 119    "+(outcome?.code??"RUNNING"),...rows].join("\n");
    }
  };
}
// Reading the last time window does not finish reviewing its shots.
export function scanStatus(sampled,total,checked){
  const pct=Math.floor(100*sampled/total);
  const label=sampled>=total?"正在核对镜头":"正在扫描 "+pct+"%";
  return {label,tab:(sampled>=total?"核对镜头":"扫描 "+pct+"%")+" · "+checked+" 段"};
}
export function bindScanReport(panel){
  const field=panel.querySelector("textarea"),button=panel.querySelector("button");
  panel.open=false;field.value="";button.textContent="复制摘要";
  function refresh(){if(panel.open)field.value=report.summary();}
  const report=scanReport(undefined,refresh);
  panel.ontoggle=refresh;
  button.onclick=async()=>{
    refresh();const value=field.value;
    try{
      await navigator.clipboard.writeText(value);
      if(value===field.value)button.textContent="已复制";
    }catch{
      if(value===field.value){field.focus();field.select();button.textContent="已选中，请手动复制";}
    }
  };
  return report;
}
