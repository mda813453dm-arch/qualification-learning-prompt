// Isolated preview only. This module is not registered or served under any published URI.
import { widgetHtml as v211Html } from './widget-v211.js';

export function widgetHtml(){
  let html=v211Html();
  function once(old,replacement){
    if(html.split(old).length!==2)throw new Error('DESCRIPTIVE_TOPIC_EXPECTED_ONE_ANCHOR');
    html=html.replace(old,()=>replacement);
  }
  const start=html.indexOf('  function descriptiveTopicNumber(topic){');
  const end=html.indexOf('  // 記述式の対応年度は',start);
  if(start<0||end<start)throw new Error('DESCRIPTIVE_TOPIC_HELPER_ANCHOR_MISSING');
  once(html.slice(start,end),String.raw`  // A typed topic can narrow the picker, but never override an explicit contradiction.
  function descriptiveTopicTarget(topic){
    var t=String(topic || '').normalize('NFKC');
    // A small question label never competes with the top-level examination question.
    var text=t.replace(/小\s*問\s*\d+|小\s*第\s*\d+\s*問/g,' ');
    var numbers=[];
    function add(n){ n=Number(n); if(numbers.indexOf(n)===-1) numbers.push(n); }
    for (var m of text.matchAll(/第\s*(\d+)\s*問|問\s*(\d+)/g)) add(m[1] || m[2]);
    for (var group of text.matchAll(/(?:問\s*\d+|第\s*\d+\s*問)((?:\s*(?:、|,|・|\/|か|または|と|及び|～|~|‐|－|-)\s*\d+(?!\d)(?!\s*(?:年|年度|月|日|点|%|％)))+)/g)) {
      for (var part of group[1].matchAll(/\d+/g)) add(part[0]);
    }
    var am=text.includes('午前'), pm=text.includes('午後');
    if(numbers.length>1) return {number:null,notice:'記述式の問題番号を一つだけ指定してください。'};
    var n=numbers.length ? numbers[0] : null;
    if(n!==null && n!==11 && n!==21 && n!==22)
      return {number:null,notice:'記述式は午前の部・問11、午後の部・問21または問22を指定してください。'};
    if((am && pm)||(am && n!==null && n!==11)||(pm && n===11))
      return {number:null,notice:'午前の部は問11、午後の部は問21または問22です。試験区分と問題番号を確認してください。'};
    if(n===null){
      if(am) n=11;
      else if(pm && /土地/.test(text) && !/建物/.test(text)) n=21;
      else if(pm && /建物/.test(text) && !/土地/.test(text)) n=22;
    }
    return {number:n,notice:''};
  }
  function descriptiveTopicNumber(topic){return descriptiveTopicTarget(topic).number;}
  function descriptiveTopicNotice(topic){
    return descriptiveYearIssueNotice(descriptiveTopicYearInfo(topic)) || descriptiveTopicTarget(topic).notice;
  }
`);
  once('var startYearNotice = descriptiveYearIssueNotice(descriptiveTopicYearInfo(choice.topic));',
       'var startYearNotice = descriptiveTopicNotice(choice.topic);');
  once('var resumeYearNotice = descriptiveYearIssueNotice(descriptiveTopicYearInfo(chosen.topic));',
       'var resumeYearNotice = descriptiveTopicNotice(chosen.topic);');
  return html;
}
