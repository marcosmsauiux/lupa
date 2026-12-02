import { NextResponse } from 'next/server'

export const runtime='nodejs'
export const revalidate=900

type NewsItem={title:string;url:string;source:string;date:string;image:string|undefined}

const feeds=[
  {source:'Status Invest',url:'https://statusinvest.com.br/noticias/rss'},
  {source:'Investidor10',url:'https://investidor10.com.br/rss/noticias/'},
  {source:'InfoMoney',url:'https://www.infomoney.com.br/feed/'},
]

function clean(value:string){return value.replace(/<!\[CDATA\[|\]\]>/g,'').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim()}
function tag(block:string,name:string){const match=block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`,'i'));return match?clean(match[1]):''}
function parse(xml:string,source:string){
  return Array.from(xml.matchAll(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi)).map(match=>{
    const block=match[0],title=tag(block,'title')
    const link=tag(block,'link')||(block.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1]??'')
    const date=tag(block,'pubDate')||tag(block,'published')||tag(block,'updated')
    const image=block.match(/<(?:media:content|media:thumbnail|enclosure)[^>]+(?:url|href)=["']([^"']+)["']/i)?.[1]
    return title&&link?{title,url:link,source,date:date?new Date(date).toLocaleDateString('pt-BR'):'Agora',image}:null
  }).filter((item):item is NewsItem=>Boolean(item))
}

export async function GET(){
  const results=await Promise.all(feeds.map(async feed=>{try{const response=await fetch(feed.url,{next:{revalidate:900},headers:{accept:'application/rss+xml, application/xml, text/xml'}});if(!response.ok)return [];return parse(await response.text(),feed.source).slice(0,4)}catch{return []}}))
  const items=results.flat().slice(0,9)
  return NextResponse.json({items,updated_at:new Date().toISOString()},{headers:{'Cache-Control':'s-maxage=900, stale-while-revalidate=1800'}})
}
