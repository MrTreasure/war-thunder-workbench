import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const script = await readFile(new URL('../src/weakpoint-shell-locale.js',import.meta.url),'utf8');
const key = '网页装甲估算。红色：不可穿；绿色：可穿；黄色：接近阈值；未着色：未知或不参与着色。炮管、履带保留原材质。{0} / {1} · {2} 米。两视图按同一固定正面射击条件着色，斜前方仅改变观察角度。';
function documentFor(caption,messages){
  class Element {
    nodeType=1; childNodes=[]; attrs={};
    constructor(id,parent=null){this.id=id;this.parentElement=parent;parent?.childNodes.push(this);}
    closest(selector){for(let n=this;n;n=n.parentElement)if(selector.split(',').some(s=>s.trim()==='#'+n.id))return n;return null;}
    getAttribute(name){return this.attrs[name]??null;} setAttribute(name,value){this.attrs[name]=value;}
    get textContent(){return this.childNodes.map(n=>n.textContent).join('');}
  }
  const body=new Element('body'),figure=new Element('figure-caption',body),source=new Element('video-advice',body),button=new Element('button',body);
  function text(parent,value){const node={nodeType:3,nodeValue:value,parentElement:parent,get textContent(){return this.nodeValue;}};parent.childNodes.push(node);return node;}
  const content=text(figure,caption),protectedText=text(source,caption),label=text(button,'斜前方');
  runInNewContext(script,{document:{body,documentElement:{dataset:{wtMessages:JSON.stringify(messages)}}},Node:{TEXT_NODE:3},Element,MutationObserver:class{observe(){}}});
  return {content,protectedText,label};
}
for(const locale of ['en','ru','ja'])test(`${locale}: localize generated dual-view captions and labels while retaining source prose and shot conditions`,async()=>{
  const messages=JSON.parse(await readFile(new URL(`../data/i18n/${locale}.json`,import.meta.url)));
  const caption=key.replace('{0}','Attacker').replace('{1}','DM53').replace('{2}','500');
  const result=documentFor(caption,messages);
  assert.equal(result.content.nodeValue,messages[key].replace('{0}','Attacker').replace('{1}','DM53').replace('{2}','500'));
  assert.equal(result.protectedText.nodeValue,caption);
  assert.equal(result.label.nodeValue,messages['斜前方']);
  const neutral=documentFor('斜前方外观，无防护着色。',messages);
  assert.equal(neutral.content.nodeValue,messages['斜前方外观，无防护着色。']);
});
