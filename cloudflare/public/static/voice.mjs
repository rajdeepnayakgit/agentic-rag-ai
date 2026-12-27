import {LOCALES,answerLanguage} from './language.mjs';

/**
 * Browser-managed speech only. The application never obtains/stores audio,
 * never uses MediaRecorder or uploads speech audio. The browser/OS may use a
 * remote service; voiceConsent is required for both recognition and speech.
 * VOICEAI's explicit language/interrupt/resume state pattern informs this
 * controller, but VOICEAI is a simulator, not an audio service.
 */
export function createVoiceController({
  platform=globalThis, language=()=> 'en', consent=()=>false,
  autoSpeak=()=>false, canListen=()=>true, getDraft=()=> '',
  onTranscript=()=>{}, onState=()=>{}, onNotice=()=>{},
  maxLength=500, listenMs=30000
}={}) {
  const Recognition=platform.SpeechRecognition||platform.webkitSpeechRecognition;
  const synth=platform.speechSynthesis, Utterance=platform.SpeechSynthesisUtterance;
  const supported=Object.freeze({input:typeof Recognition==='function'&&platform.isSecureContext!==false,output:!!synth&&typeof Utterance==='function'});
  let rec=null, speech=null, timer=null, readTimer=null, processing=false, allowReply=false, state='idle';
  const setState=s=>{state=s;onState(s,supported)};
  const resting=()=>setState(processing?'processing':'idle');
  const clearListen=()=>{if(timer!==null)clearTimeout(timer);timer=null};
  const clearRead=()=>{if(readTimer!==null)clearTimeout(readTimer);readTimer=null};
  function stopListening(){
    clearListen();
    if(rec){const old=rec;rec=null;try{old.abort()}catch{}}
    if(state==='listening'||state==='starting')resting();
  }
  function stopSpeaking(){
    clearRead();
    if(speech){speech=null;try{synth.cancel()}catch{}}
    if(state==='speaking')resting();
  }
  function stopAll(){
    allowReply=false;stopListening();stopSpeaking();resting();
  }
  function startListening(){
    if(!supported.input){onNotice('Voice input is not supported in this browser. Type your question instead.');return false}
    if(!consent()){onNotice('Allow browser voice processing before using the microphone.');return false}
    if(processing||!canListen()){onNotice('Wait until the document or answer is ready.');return false}
    if(rec){stopListening();onNotice('Listening stopped. You can edit the transcript.');return false}
    stopSpeaking();allowReply=false;
    let current;
    try{current=new Recognition()}catch{onNotice('Microphone unavailable. You can type instead.');return false}
    rec=current;
    const prefix=String(getDraft()||'').trim();
    current.lang=LOCALES[answerLanguage(language())];current.interimResults=true;
    current.continuous=false;current.maxAlternatives=1;
    current.onstart=()=>{if(rec===current)setState('listening')};
    current.onresult=event=>{
      if(rec!==current||!consent())return;
      let text='';
      for(let i=0;i<event.results.length;i++)text+=' '+String(event.results[i]?.[0]?.transcript||'');
      const full=[prefix,text.trim()].filter(Boolean).join(' ');
      onTranscript(full.slice(0,maxLength));
      if(full.length>=maxLength){stopListening();onNotice('Question length limit reached. Edit your transcript before asking.')}
    };
    current.onerror=event=>{
      if(rec!==current)return;
      stopListening();
      const messages={'not-allowed':'Microphone permission denied. You can type your question instead.',
        'service-not-allowed':'Browser speech service unavailable or blocked. Type your question instead.',
        'audio-capture':'No microphone is available. Type your question instead.',
        'no-speech':'No speech detected. Try again or type your question.',
        'network':'Speech recognition network error. Type your question instead.',
        'language-not-supported':'This speech language is unavailable. Type your question instead.'};
      onNotice(messages[event.error]||'Voice input stopped. You can edit or type your question.');
    };
    current.onend=()=>{if(rec!==current)return;rec=null;clearListen();resting();onNotice('Transcript ready. Edit it, then select Ask. Nothing was submitted automatically.')};
    setState('starting');
    try{
      current.start();
      if(rec===current)timer=setTimeout(()=>{if(rec===current){stopListening();onNotice('Microphone time limit reached. Edit the transcript and select Ask.')}},listenMs);
      return true;
    }catch{stopListening();onNotice('Could not start microphone. Check browser permission or type your question.');return false}
  }
  function speak(text,chosen=language()){
    if(!supported.output){onNotice('Voice output is not supported. Read the answer below.');return false}
    if(!consent()){onNotice('Allow browser voice processing before playing an answer.');return false}
    if(processing)return false;
    stopListening();stopSpeaking();
    const locale=LOCALES[answerLanguage(chosen)], prefix=locale.split('-')[0];
    let voices=[];try{voices=synth.getVoices()||[]}catch{}
    const matching=voices.filter(v=>String(v.lang).toLowerCase().split(/[-_]/)[0]===prefix);
    const voice=matching.find(v=>v.localService&&v.lang.toLowerCase()===locale.toLowerCase())||matching.find(v=>v.lang.toLowerCase()===locale.toLowerCase())||matching.find(v=>v.localService)||matching[0];
    if(!voice){onNotice('No matching '+(prefix==='hi'?'Hindi':'English')+' speech voice is available. Read the answer or install a browser/OS language voice.');return false}
    let utterance;
    try{utterance=new Utterance(String(text).slice(0,3000));utterance.lang=locale;utterance.voice=voice;utterance.rate=1;utterance.pitch=1}catch{onNotice('Speech could not start. Read the answer instead.');return false}
    speech=utterance;setState('speaking');
    utterance.onend=()=>{if(speech!==utterance)return;speech=null;clearRead();resting()};
    utterance.onerror=()=>{if(speech!==utterance)return;speech=null;clearRead();resting();onNotice('Voice playback was blocked or interrupted. Use Play answer or read the text.')};
    try{synth.speak(utterance);if(speech===utterance)readTimer=setTimeout(()=>{if(speech===utterance){stopSpeaking();onNotice('Voice playback stopped at its time limit.')}},90000);return true}
    catch{stopSpeaking();onNotice('Voice playback unavailable. Read the answer instead.');return false}
  }
  function beginProcessing(){stopListening();stopSpeaking();processing=true;allowReply=consent()&&autoSpeak();setState('processing')}
  function finishProcessing(text,chosen){const shouldSpeak=allowReply&&consent()&&autoSpeak();processing=false;allowReply=false;resting();if(shouldSpeak&&text)speak(text,chosen)}
  function consentChanged(){if(!consent())stopAll();else onState(state,supported)}
  function languageChanged(){stopAll()}
  function manualEdit(){if(rec){stopListening();onNotice('Listening stopped so you can edit your question.')}}
  onState(state,supported);
  return {supported,startListening,stopAll,speak,beginProcessing,finishProcessing,consentChanged,languageChanged,manualEdit,get state(){return state}};
}
