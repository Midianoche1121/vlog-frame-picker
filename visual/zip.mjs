const encoder = new TextEncoder();
const CRC_POLY = 0xedb88320;
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let bit = 0; bit < 8; bit += 1) byte = (byte >>> 1) ^ (byte & 1 ? CRC_POLY : 0);
  return byte >>> 0;
});
function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) value = (value >>> 8) ^ crcTable[(value ^ byte) & 255];
  return (value ^ 0xffffffff) >>> 0;
}

// Store already compressed JPEGs and office document parts using UTF-8 entry names.
export function zipWriter() {
  const local = [];
  const central = [];
  let offset = 0;
  let centralSize = 0;
  function add(path,text) {
    const name = encoder.encode(path);
    const data = text instanceof Uint8Array ? text : encoder.encode(text);
    if(central.length>=65535||offset+data.length+centralSize+76+name.length*2>0xffffffff)throw Error("压缩包过大，请分批导出。");
    const checksum = crc32(data);
    const header = new Uint8Array(30 + name.length);
    const hv = new DataView(header.buffer);
    hv.setUint32(0, 0x04034b50, true);
    hv.setUint16(4, 20, true);
    hv.setUint16(6, 0x0800, true);
    hv.setUint16(12, 33, true);
    hv.setUint32(14, checksum, true);
    hv.setUint32(18, data.length, true);
    hv.setUint32(22, data.length, true);
    hv.setUint16(26, name.length, true);
    header.set(name, 30);
    const entry = new Uint8Array(46 + name.length);
    const ev = new DataView(entry.buffer);
    ev.setUint32(0, 0x02014b50, true);
    ev.setUint16(4, 20, true);
    ev.setUint16(6, 20, true);
    ev.setUint16(8, 0x0800, true);
    ev.setUint16(14, 33, true);
    ev.setUint32(16, checksum, true);
    ev.setUint32(20, data.length, true);
    ev.setUint32(24, data.length, true);
    ev.setUint16(28, name.length, true);
    ev.setUint32(42, offset, true);
    entry.set(name, 46);
    local.push(header,new Blob([data]));
    central.push(entry);
    offset += header.length + data.length;
    centralSize += entry.length;
  }
  function finish(){
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, central.length, true);
    endView.setUint16(10, central.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, offset, true);
    return new Blob([...local,...central,end],{type:"application/zip"});
  }
  return {add,finish};
}
