import {parse} from 'acorn';

// Rewrite only actual syntax nodes in first-party ES modules; leave comments, shader
// strings, import maps and embedded data alone. The normal application is not edited.
export function rewrite(source) {
  const ast=parse(source,{ecmaVersion:'latest',sourceType:'module',allowHashBang:true});
  const edits=[];
  function visit(n) {
    if (!n || typeof n !== 'object') return;
    if (n.type==='NewExpression' && n.callee.type==='Identifier') {
      if(n.callee.name==='URL') edits.push([n.callee.start,n.callee.end,'globalThis.__tidalPinned.URL']);
      if(n.callee.name==='Audio' && n.arguments.length===1) {
        const a=n.arguments[0];
        edits.push([a.start,a.start,'globalThis.__tidalPinned.media('],[a.end,a.end,')']);
      }
    }
    if(n.type==='CallExpression' && n.callee.type==='Identifier' && n.callee.name==='fetch')
      edits.push([n.callee.start,n.callee.end,'globalThis.__tidalPinned.fetch']);
    for(const k of Object.keys(n)){const child=n[k];if(Array.isArray(child))child.forEach(visit);else if(child&&typeof child==='object')visit(child)}
  }
  visit(ast);
  for(const [a,b,s] of edits.sort((x,y)=>y[0]-x[0]||y[1]-x[1]))source=source.slice(0,a)+s+source.slice(b);
  return source;
}


// Before any authored content: HTML5 permits <html> and <head> to be omitted.
// Keep the original doctype and any explicit document attributes, and never
// mistake a literal "<head>" in a leading comment or a script for a start tag.
export function prependRuntime(source,boot){
 let i=source.charCodeAt(0)===0xfeff?1:0;
 const trivia=()=>{for(;;){
   const ws=/^\s+/.exec(source.slice(i));if(ws){i+=ws[0].length;continue}
   if(source.startsWith('<!--',i)){const end=source.indexOf('-->',i+4);if(end<0)throw Error('Unclosed document prefix comment');i=end+3;continue}
   return
 }};
 const tagEnd=()=>{let quote='';for(;i<source.length;i++){const c=source[i];
   if(quote){if(c===quote)quote='';continue}
   if(c==='"'||c==="'"){quote=c;continue}
   if(c==='>'){i++;return}
 }throw Error('Unclosed document prefix tag')};
 trivia();
 if(/^<!doctype\s+html\b/i.test(source.slice(i))){tagEnd();trivia()}
 if(/^<html(?=[\s>])/i.test(source.slice(i))){tagEnd();trivia()}
 if(/^<head(?=[\s>])/i.test(source.slice(i)))tagEnd();
 return source.slice(0,i)+boot+source.slice(i);
}
