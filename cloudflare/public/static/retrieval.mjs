import {lexicalWords,overviewQuestion,representativePassages} from './language.mjs';

// Bounded, local bilingual vocabulary. These are retrieval hints, never facts
// and never quotations. The original user question and untouched source passages
// still go to the server for multilingual embeddings and grounding verification.
const concepts=[
 'laboratory laboratories lab labs प्रयोगशाला प्रयोगशालाएँ लैब',
 'close closes closing closed shutdown shut बंद बन्द समाप्त बंदी',
 'open opens opened opening accessible खुल खुलती खुलता खुले खुलना खोल खुलने',
 'time times timing timings hour hours clock schedule समय टाइम वक्त कब बजे घंटा घंटे घंटों',
 'date dates deadline deadlines cutoff अंतिम अन्तिम तिथि तारीख दिनांक समयसीमा',
 'monday mondays सोमवार सोम',
 'tuesday tuesdays मंगलवार मंगल',
 'wednesday wednesdays बुधवार बुध',
 'thursday thursdays गुरुवार गुरु बृहस्पतिवार',
 'friday fridays शुक्रवार शुक्र',
 'saturday saturdays शनिवार शनि',
 'sunday sundays रविवार रवि इतवार',
 'booking bookings reservation reservations reserve reserved appointment appointments बुकिंग आरक्षण आरक्षित अपॉइंटमेंट',
 'fee fees price prices cost costs charge charges admission शुल्क फीस मूल्य कीमत खर्च दाम',
 'visit visitor visitors entry admission access आगंतुक आगन्तुक आगमन प्रवेश मुलाकात',
 'contact contacts संपर्क सम्पर्क फोन फ़ोन phone telephone mobile number मोबाइल',
 'email emails mail e-mail ईमेल मेल',
 'address location located place venue city पता स्थान जगह शहर कहाँ कहां',
 'require required requirement requirements mandatory document documents paperwork जरूरी ज़रूरी आवश्यक अनिवार्य दस्तावेज दस्तावेज़ कागजात प्रमाणपत्र',
 'eligible eligibility qualification qualifications पात्र पात्रता योग्यता योग्य',
 'education educated degree degrees bachelor college university academic शिक्षा डिग्री कॉलेज विश्वविद्यालय स्नातक शैक्षणिक',
 'experience experienced years work employment अनुभव अनुभवी वर्ष साल नौकरी',
 'skill skills proficiency abilities expertise कौशल स्किल स्किल्स दक्षता',
 'name names named नाम नामक',
 'company companies employer employers organization organisation business कंपनी कम्पनी नियोक्ता संस्था संगठन व्यवसाय',
 'project projects product products परियोजना परियोजनाएं प्रोजेक्ट उत्पाद',
 'salary salaries stipend compensation remuneration payment pay वेतन तनख्वाह स्टाइपेंड भुगतान पारिश्रमिक',
 'role roles position positions job jobs designation पद भूमिका नौकरी नियुक्ति',
 'intern internship trainee training internships इंटर्न इंटर्नशिप प्रशिक्षण प्रशिक्षु',
 'start starts starting started beginning begin begins commencement शुरू प्रारंभ प्रारम्भ शुरुआत',
 'end ends ending completed completion finish finishes समाप्ति अंत अन्त पूरा',
 'duration term period length months month days day time अवधि काल महीना महीने माह दिन',
 'certificate certification certificates diploma credential प्रमाणपत्र सर्टिफिकेट प्रमाणन प्रमाण पत्र',
 'amount amounts total sum value money राशि धन रकम कुल मूल्य',
 'financial finance turnover revenue income earnings annual वित्तीय आय कारोबार टर्नओवर राजस्व वार्षिक',
 'tax gst pan registration registered taxid कर जीएसटी पैन पंजीकरण रजिस्ट्रेशन',
 'tender tenders bid bids bidding submission निविदा टेंडर बोली जमा प्रस्तुत',
 'security deposit emd guarantee earnest जमा जमानत सुरक्षा गारंटी',
 'approval approved accepted acceptance permission अनुमति स्वीकृति मंजूरी अनुमोदन',
 'rules rule policy policies terms conditions regulations नियम नीति शर्तें शर्त विनियम',
 'refund refunds refunded cancellation cancel रिफंड वापसी वापस रद्द निरस्त',
 'hours minutes seconds घंटे मिनट सेकंड',
 'meeting meetings event events conference बैठक मीटिंग कार्यक्रम सम्मेलन',
 'distance kilometer kilometers kilometres kilometer km दूरी किलोमीटर',
 'water supply electricity power service जल पानी बिजली आपूर्ति सेवा',
 'report results findings report रिपोर्ट निष्कर्ष परिणाम',
 'author authors writer written लेखक लिखित लेखिका',
 'sign signature signed signatures हस्ताक्षर हस्ताक्षरित',
 'website web url link links वेबसाइट लिंक',
 'account accounts bank banking खाता बैंक',
 'age ages aged birth born उम्र आयु जन्म',
 'passport identity identification id पहचान पासपोर्ट',
 'medical medicine hospital treatment health चिकित्सा दवा अस्पताल उपचार स्वास्थ्य',
 'limit limits minimum maximum threshold न्यूनतम अधिकतम न्यूनतम सीमा',
 'code codes identifier reference referencecode कोड पहचानकर्ता संदर्भ',
 'delivery deliver dispatch shipment transport वितरण डिलीवरी प्रेषण परिवहन'
].map(s=>new Set(lexicalWords(s)));
const STOP=new Set(lexicalWords('what is the a an of at in on do does how can it they to for from and or are be as with when which who my you i tell me about please this that these those will would should could was were has have had its there not के का की को से में और या यह ये वह है हैं था थी थे होता होती होते हो क्या कौन किस कितना कितनी करें कर सकता सकती बताओ बताइए मुझे आप अपना उसका उनका'));
function normalWords(s){return lexicalWords(String(s).replace(/[०-९]/g,c=>String(c.charCodeAt(0)-0x966)))}

export function rankLocal(question,docs,limit=24){
 limit=Math.max(1,Math.min(24,Math.floor(limit)||24));
 // The caller applies a UTF-8 byte limit after the count limit. Even a
 // short list may be clipped, so put topical matches near the front.
 if(overviewQuestion(question))return representativePassages(docs,limit);
 const querySet=new Set(normalWords(question));
 const terms=[...querySet].filter(w=>w.length>1&&!STOP.has(w)).slice(0,100);
 const groups=concepts.filter(group=>[...querySet].some(w=>group.has(w)));
 const rows=docs.map((d,i)=>({d,i,t:new Set(normalWords(d.text)),score:0}));
 const weight=df=>Math.log(1+(rows.length-df+.5)/(df+.5));
 // Exact terms are weighted more strongly than bilingual aliases. A whole
 // concept contributes once, so a passage cannot gain by repeating synonyms.
 for(const term of terms){
  const matches=rows.filter(r=>r.t.has(term)),w=weight(matches.length)*1.35;
  for(const r of matches)r.score+=w;
 }
 for(const group of groups){
  const matches=rows.filter(r=>[...group].some(w=>r.t.has(w))),w=weight(matches.length);
  for(const r of matches)r.score+=w;
 }
 const ranked=rows.filter(r=>r.score>0).sort((a,b)=>b.score-a.score||a.i-b.i);
 // No topical match: page-diverse representative excerpts rather than biasing
 // the first 15 chunks. This cannot guarantee unseen cross-language semantics.
 if(!ranked.length)return representativePassages(docs,limit);
 const selected=[],seen=new Set(),perPage=new Map();
 const add=d=>{if(selected.length>=limit||seen.has(d))return;seen.add(d);selected.push(d);const page=d.name+'\n'+d.page;perPage.set(page,(perPage.get(page)||0)+1)};
 // Always retain the header as document-name routing relies on it; keep the
 // strongest candidates early so they survive the actual UTF-8 byte budget.
 add(docs[0]);
 const topicalLimit=Math.max(1,Math.min(limit,Math.ceil(limit*2/3)));
 for(const {d} of ranked){if(selected.length>=topicalLimit)break;if((perPage.get(d.name+'\n'+d.page)||0)<3)add(d)}
 for(const {d} of ranked){if(selected.length>=topicalLimit)break;add(d)}
 const remaining=docs.filter(d=>!seen.has(d));
 for(const d of representativePassages(remaining,limit-selected.length))add(d);
 return selected;
}
