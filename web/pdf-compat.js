// PDF.js also runs in a dedicated module worker. Older WebView2 builds lack
// the byte conversion methods used by PDF fingerprints and embedded images.
function fallback(target, name, fn) {
  if (typeof target[name] !== 'function') {
    Object.defineProperty(target,name,{value:fn,writable:true,configurable:true});
  }
}
fallback(Uint8Array.prototype,'toHex',function(){
  return Array.from(this,n=>n.toString(16).padStart(2,'0')).join('');
});
fallback(Uint8Array,'fromBase64',value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0)));
fallback(Uint8Array.prototype,'toBase64',function(){
  let raw='';
  for(let i=0;i<this.length;i+=8192)raw+=String.fromCharCode(...this.subarray(i,i+8192));
  return btoa(raw);
});
for (const dict of [Map,WeakMap]) {
  fallback(dict.prototype,'getOrInsertComputed',function(key,make){
    if(!this.has(key))this.set(key,make(key));
    return this.get(key);
  });
  fallback(dict.prototype,'getOrInsert',function(key,value){
    if(!this.has(key))this.set(key,value);
    return this.get(key);
  });
}
