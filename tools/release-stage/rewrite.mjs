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

