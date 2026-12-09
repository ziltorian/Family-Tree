// Internal links are stable typed UUIDs, not ambiguous names or HTML.
export type WikiPart={text:string;target?:string}
const pattern=()=>/\[\[([pr]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\|([^\]\r\n]{0,300}))?\]\]/gi
export function parseWiki(text:string):WikiPart[]{
 const parts:WikiPart[]=[];let cursor=0
 for(const m of text.matchAll(pattern())){
  const start=m.index??0
  if(start>cursor)parts.push({text:text.slice(cursor,start)})
  parts.push({target:m[1].toLowerCase(),text:m[2]||m[1]})
  cursor=start+m[0].length
 }
 if(cursor<text.length)parts.push({text:text.slice(cursor)})
 return parts
}
export function wikiTargets(text:string){return [...new Set(parseWiki(text).flatMap(p=>p.target?[p.target]:[]))]}
export function wikiToken(id:string,title:string){return '[['+id+'|'+title.replace(/[\]\r\n]/g,' ').slice(0,300)+']]'}
