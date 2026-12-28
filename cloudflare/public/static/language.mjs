/** Shared, constrained language and routing helpers for browser and Worker. */
export const LOCALES = Object.freeze({en:'en-IN', hi:'hi-IN'});
export const hasHindi = s => /\p{Script=Devanagari}/u.test(String(s));
export const answerLanguage = value => value === 'hi' ? 'hi' : 'en';
export const explicitWeb = q => /\b(?:search|check|look up|find|browse)\b.{0,45}\b(?:the web|internet|online|wikipedia)\b|\b(?:on|from|using)\s+(?:the web|wikipedia|the internet)\b/i.test(q) ||
 /(?:वेब|इंटरनेट|ऑनलाइन|विकिपीडिया|Wikipedia)\s*(?:पर|में|से).{0,60}(?:खोज|ढूँढ|ढूंढ|ढूढ़|देख|जानकारी|बत)/iu.test(q) ||
 /(?:खोज|ढूँढ|ढूंढ|ढूढ़|देख).{0,60}(?:वेब|इंटरनेट|ऑनलाइन|विकिपीडिया|Wikipedia)/iu.test(q);
export const documentRelative = q => /\b(?:this|the|my|uploaded|attached)\s+(?:pdf|document|r[eé]sum[eé]|cv|file)\b|\b(?:his|her|their|its)\s+(?:name|email|phone|address|experience|education|skills|age|number|job)\b|\b(?:this person|the candidate|the applicant|the author|the owner)\b/i.test(q) ||
 /(?:इस|मेरे|मेरी|अपलोड|दिए गए|दिए गये)\s*(?:पीडीएफ|पीडीएफ़|दस्तावेज़?|फ़ाइल|फाइल|रिज़्यूमे|रिज्यूमे|PDF|CV)|(?:उसका|उसकी|उनका|उनकी|इनका|इनकी|व्यक्ति|उम्मीदवार|आवेदक).{0,32}(?:नाम|फ़ोन|फोन|ईमेल|पता|अनुभव|शिक्षा|कौशल)/iu.test(q);
// Header-priority owner lookup is only for personal-name phrasing, not companies,
// cities, projects, or other entities mentioned in an uploaded document.
export const nameQuestion = value => {
 const q=String(value).normalize('NFC').toLowerCase().replace(/[’']/g,'');
 return /\b(?:his|her|their|candidate(?:s)?|applicant(?:s)?|owner(?:s)?|person(?:s)?|author(?:s)?)\s+name\b/.test(q)||
 /\bname\s+of\s+(?:the\s+)?(?:candidate|applicant|owner|person|author)\b/.test(q)||
 /(?:उसका|उसकी|उनका|उनकी|इनका|इनकी|व्यक्ति का|उम्मीदवार का|आवेदक का|लेखक का)\s*नाम/u.test(q);
};
export const entityNameQuestion = q => /\bname\b/i.test(q)&&/\b(?:company|employer|organization|organisation|project|product|brand|business|city|school|college|university|institute|role|job|position|team|document|file|country|state)\b/i.test(q)||/नाम/u.test(q)&&/(?:कंपनी|संस्था|संगठन|परियोजना|प्रोजेक्ट|उत्पाद|शहर|कॉलेज|विश्वविद्यालय|स्थान|पद|दस्तावेज़?|फ़ाइल|फाइल)/u.test(q);
export const fresh = q => /\b(current|latest|today|news|recent|weather)\b/i.test(q)||/(?:आज|ताज़ा|ताजा|नवीनतम|हालिया|मौसम|समाचार)/u.test(q);
export const lexicalWords = value => String(value).normalize('NFC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu)||[];

// General document-overview questions do not have a topical retrieval keyword.
// Match only explicit overview phrasing; do not turn specific missing facts into summaries.
export function keyPointsQuestion(value){
 const q=String(value).normalize('NFC').toLowerCase().replace(/[’']/g,'').replace(/[?!।.,]+/g,' ').replace(/\s+/g,' ').trim().replace(/^(?:please |can you |could you )+/,'').replace(/ please$/,'');
 return /^(?:(?:give|tell|show) me |list |extract |what are |what r )?(?:the )?(?:important|main|key|major|essential|salient) (?:points?|poits?|ponts?|takeaways?|highlights?)(?: (?:from|of|in) (?:this|the|my|uploaded) (?:pdf|document|file|article|report))?$/.test(q)||
 /^(?:key takeaways|key points|important points|highlights)$/.test(q)||
 /^(?:(?:इस|यह|इसका|इसके|इसमें)\s*(?:पीडीएफ़?|pdf|दस्तावेज़?|फाइल|फ़ाइल)?\s*(?:के|का|में से)?\s*)?(?:मुख्य|महत्वपूर्ण|ज़रूरी|जरूरी)\s*(?:बिंदु|बिन्दु|बातें|बात|पॉइंट्स)(?:\s*(?:बताओ|बताइए|बताएं|दीजिए|दो|दें))?$/u.test(q);
}
export function overviewQuestion(value){
 const q=String(value).normalize('NFC').toLowerCase().replace(/[’']/g,'').replace(/[?!।.,]+/g,' ').replace(/\s+/g,' ').trim().replace(/^(?:please |can you |could you )+/,'').replace(/ please$/,'');
 const subject='(?:this|it|that|the (?:uploaded |attached )?(?:pdf|document|file|cover letter|resume|résumé|cv|article)|(?:this|that|my|uploaded|attached) (?:pdf|document|file|cover letter|resume|résumé|cv|article))';
 return keyPointsQuestion(value)||/^what(?:s| is) (?:this|it|that)$/.test(q)||new RegExp('^what(?:s| is| does)? '+subject+'(?: is)? about$').test(q)||
  new RegExp('^what(?:s| is) (?:in|inside) '+subject+'$').test(q)||
  new RegExp('^what(?:s| is) the (?:topic|subject|purpose|main idea) of '+subject+'$').test(q)||
  new RegExp('^(?:summari[sz]e|explain|describe|tell me about) '+subject+'$').test(q)||
  new RegExp('^(?:(?:give me|provide|write) (?:a |an |the )?)?(?:short |brief )?(?:summary|overview) (?:of|about) '+subject+'$').test(q)||
  /^(?:summari[sz]e|summary|overview|document summary|pdf summary)$/.test(q)||
  /^(?:यह|ये|वह|इस|इसका|इसके|इसमें|ये दस्तावेज़?|यह दस्तावेज़?|यह पीडीएफ़?|ये पीडीएफ़?|यह फाइल|यह फ़ाइल|यह pdf|ये pdf)(?: (?:पीडीएफ़?|pdf|दस्तावेज़?|फाइल|फ़ाइल|लेख|कवर लेटर))? (?:किस बारे में है|क्या है|क्या लिखा है|में क्या है|के बारे में बताओ|के बारे में बताइए|का सारांश (?:बताओ|बताइए|दो|दीजिए|दें)|सारांश (?:बताओ|बताइए|दो|दीजिए|दें)|का विषय क्या है)$/u.test(q)||
  /^(?:इसका(?: सारांश)? (?:बताओ|बताइए|दो|दीजिए|दें)|इस (?:pdf|पीडीएफ़?|दस्तावेज़?|फाइल|फ़ाइल) का (?:सारांश|सार) (?:बताओ|बताइए|दो|दीजिए|दें)|सारांश(?: बताओ| बताइए| दो| दीजिए| दें)?|(?:ye|yeh|yah) kis (?:bare|baare) (?:me|mein) hai)$/u.test(q);
}

// Keep the beginning, ending and evenly distributed pages; add other chunks
// only after page diversity. Caller controls the excerpt count and byte budget.
export function representativePassages(docs,limit){
 if(docs.length<=limit)return [...docs];
 const byPage=new Map();
 for(const d of docs){const key=d.name+'\n'+d.page;if(!byPage.has(key))byPage.set(key,[]);byPage.get(key).push(d)}
 const pages=[...byPage.values()];
 const chooseEven=(list,n)=>n<=0?[]:n===1?[list[0]]:list.length<=n?list:Array.from({length:n},(_,i)=>list[Math.round(i*(list.length-1)/(n-1))]);
 const chosen=chooseEven(pages.map(p=>p[0]),limit);
 const seen=new Set(chosen);
 const other=docs.filter(d=>!seen.has(d));
 for(const d of chooseEven(other,limit-chosen.length))chosen.push(d);
 return chosen;
}
