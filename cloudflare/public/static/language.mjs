/** Shared, constrained language and routing helpers for browser and Worker. */
export const LOCALES = Object.freeze({en:'en-IN', hi:'hi-IN'});
export const hasHindi = s => /\p{Script=Devanagari}/u.test(String(s));
export const answerLanguage = value => value === 'hi' ? 'hi' : 'en';
export const explicitWeb = q => /\b(?:search|check|look up|find|browse)\b.{0,45}\b(?:the web|internet|online|wikipedia)\b|\b(?:on|from|using)\s+(?:the web|wikipedia|the internet)\b/i.test(q) ||
 /(?:वेब|इंटरनेट|ऑनलाइन|विकिपीडिया|Wikipedia)\s*(?:पर|में|से).{0,60}(?:खोज|ढूँढ|ढूंढ|ढूढ़|देख|जानकारी|बत)/iu.test(q) ||
 /(?:खोज|ढूँढ|ढूंढ|ढूढ़|देख).{0,60}(?:वेब|इंटरनेट|ऑनलाइन|विकिपीडिया|Wikipedia)/iu.test(q);
export const documentRelative = q => /\b(?:this|the|my|uploaded|attached)\s+(?:pdf|document|r[eé]sum[eé]|cv|file)\b|\b(?:his|her|their|its)\s+(?:name|email|phone|address|experience|education|skills|age|number|job)\b|\b(?:this person|the candidate|the applicant|the author|the owner)\b/i.test(q) ||
 /(?:इस|मेरे|मेरी|अपलोड|दिए गए|दिए गये)\s*(?:पीडीएफ|पीडीएफ़|दस्तावेज़?|फ़ाइल|फाइल|रिज़्यूमे|रिज्यूमे|PDF|CV)|(?:उसका|उसकी|उनका|उनकी|इनका|इनकी|व्यक्ति|उम्मीदवार|आवेदक).{0,32}(?:नाम|फ़ोन|फोन|ईमेल|पता|अनुभव|शिक्षा|कौशल)/iu.test(q);
export const nameQuestion = q => (/\bname\b/i.test(q)&&/\b(?:his|her|their|candidate|applicant|owner|person|author|whose|who|what|whats)\b/i.test(q.replace(/[’']/g,''))) ||
 (/नाम/u.test(q)&&/(?:उसका|उसकी|उनका|उनकी|इनका|इनकी|व्यक्ति|उम्मीदवार|आवेदक|किसका|क्या|कौन)/u.test(q));
export const fresh = q => /\b(current|latest|today|news|recent|weather)\b/i.test(q)||/(?:आज|ताज़ा|ताजा|नवीनतम|हालिया|मौसम|समाचार)/u.test(q);
export const lexicalWords = value => String(value).normalize('NFC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu)||[];
