import {featureVersion} from "./preference-rank.mjs?edition=102";
const dbName="frames-photo-preferences-1";
let opening;
function database(){
  opening??=new Promise((resolve,reject)=>{
    const req=indexedDB.open(dbName,1);
    req.onupgradeneeded=()=>{
      for(const name of ["answers","decks","uses","evaluations"])req.result.createObjectStore(name,{keyPath:"id"});
    };
    req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();opening=null;};resolve(db);};
    req.onerror=()=>reject(Error("浏览器未允许保存盲选，请检查站点存储权限。"));
  }).catch(err=>{opening=null;throw err;});
  return opening;
}
export async function readTaste(store,id){
  const db=await database();
  return new Promise((ok,fail)=>{
    const table=db.transaction(store).objectStore(store),r=id===undefined?table.getAll():table.get(id);
    r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);
  });
}
function extendDeck(id,previous,pairs){
  const deck=previous||{id,order:[]},known=new Set(deck.order.map(row=>row.id));
  const added=pairs.filter(pair=>!known.has(pair.id)).map(pair=>({id:pair.id,swap:crypto.getRandomValues(new Uint8Array(1))[0]<128}));
  deck.order.push(...added);
  return {deck,changed:!previous||!!added.length};
}
export async function getDeck(id,pairs){
  const db=await database();
  return new Promise((ok,fail)=>{
    const tx=db.transaction("decks","readwrite"),table=tx.objectStore("decks"),get=table.get(id);
    let deck;
    get.onsuccess=()=>{
      const update=extendDeck(id,get.result,pairs);
      deck=update.deck;if(update.changed)table.put(deck);
    };
    tx.oncomplete=()=>ok(deck);tx.onabort=()=>fail(tx.error||Error("盲选顺序保存失败。"));
  });
}
export async function observerId(){
  const db=await database();
  return new Promise((ok,fail)=>{
    const tx=db.transaction("decks","readwrite"),table=tx.objectStore("decks"),req=table.get("observer");
    let key;
    req.onsuccess=()=>{key=req.result?.key||crypto.randomUUID();if(!req.result)table.add({id:"observer",key});};
    tx.oncomplete=()=>ok(key);tx.onabort=()=>fail(tx.error);
  });
}
function nextUse(film,kind,record,previous){
  const afterTest=previous?.kind==="test"&&kind==="train"&&record.kind==="photo"&&["more","less"].includes(record.answer);
  if(previous&&previous.kind!==kind&&!afterTest){
    throw Error(kind==="train"?"这条影片已留作盲测，请用另一条片校准。":"这条影片已参加训练，请用一条新影片盲测。");
  }
  return {id:film,kind,priorTest:!!(afterTest||previous?.priorTest)};
}
export async function saveJudgment(film,kind,record){
  const db=await database(),table=kind==="train"?"answers":"evaluations";
  return new Promise((ok,fail)=>{
    const tx=db.transaction(["uses",table],"readwrite"),uses=tx.objectStore("uses");
    const lookup=uses.get(film);let reason;
    lookup.onsuccess=()=>{
      // A completed blind result records the model that was shown then. Explicit
      // feedback afterwards trains future films and retires this one from testing.
      try{uses.put(nextUse(film,kind,record,lookup.result));}
      catch(error){reason=error;tx.abort();return;}
      tx.objectStore(table).put({...record,film,version:featureVersion});
    };
    tx.oncomplete=()=>ok();tx.onabort=()=>fail(reason||Error("选择未保存，请检查浏览器存储后重试。"));
  });
}

export const localPreferences={readTaste,getDeck,observerId,saveJudgment};

// A fresh visit can learn from choices in this tab without touching the regular observer.
export function temporaryPreferences(){
  const tables={answers:new Map(),evaluations:new Map(),decks:new Map(),uses:new Map()};
  const observer=crypto.randomUUID();
  return {
    readTaste(store,id){return id===undefined?[...tables[store].values()]:tables[store].get(id);},
    getDeck(id,pairs){const {deck}=extendDeck(id,tables.decks.get(id),pairs);tables.decks.set(id,deck);return deck;},
    observerId(){return observer;},
    saveJudgment(film,kind,record){
      tables.uses.set(film,nextUse(film,kind,record,tables.uses.get(film)));
      tables[kind==="train"?"answers":"evaluations"].set(record.id,{...record,film,version:featureVersion});
    }
  };
}
