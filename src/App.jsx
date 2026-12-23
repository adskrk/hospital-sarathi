import { useEffect } from 'react';
import { AlertCircle, HeartPulse, Loader2, MapPin, Mic, MicOff, Navigation, Send, Square, Volume2 } from 'lucide-react';
import ResponseCard from './components/ResponseCard.jsx';
import VisitPlan from './components/VisitPlan.jsx';
import uiStrings from './data/uiStrings.json';
import { useVoiceAssistant } from './hooks/useVoiceAssistant.js';

const UI_TEXT = {
  en: {
    startingFrom: 'Present location',
    goingTo: 'Going to',
    placeholder: 'Type a place, e.g. Pharmacy',
    orType: 'or type your destination',
    submit: 'Find',
    tapToStop: 'Stop Listening',
    micOff: 'Mic off',
    speakingLabel: 'Speaking...',
    processingLabel: 'Processing...',
    browserNote:
      'Voice recognition uses your browser Web Speech API and may require Chrome/Edge and an internet connection.',
    unsupportedBanner:
      'Voice recognition is unavailable in this browser. You can still type any destination below.',
    voiceOutputUnavailable: (langLabel) =>
      `${langLabel} speech output voice is not installed on this device. Voice recognition and text directions remain available.`
  },
  te: {
    startingFrom: 'ప్రస్తుత స్థానం',
    goingTo: 'వెళ్తున్నది',
    placeholder: 'ఉదా: ఫార్మసీ',
    orType: 'లేదా మీ గమ్యాన్ని టైప్ చేయండి',
    submit: 'వెతుకు',
    tapToStop: 'వినడం ఆపండి',
    micOff: 'మైక్ ఆఫ్',
    speakingLabel: 'మాట్లాడుతోంది...',
    processingLabel: 'ప్రాసెస్ చేస్తోంది...',
    browserNote:
      'వాయిస్ గుర్తింపు బ్రౌజర్ Web Speech API పై ఆధారపడుతుంది మరియు Chrome/Edge మరియు ఇంటర్నెట్ కనెక్షన్ అవసరం కావచ్చు.',
    unsupportedBanner:
      'ఈ బ్రౌజర్‌లో వాయిస్ గుర్తింపు అందుబాటులో లేదు. మీరు క్రింద టైప్ చేసి దిశలను పొందవచ్చు.',
    voiceOutputUnavailable: (langLabel) =>
      `ఈ పరికరంలో ${langLabel} వాయిస్ అవుట్‌పుట్ ఇన్‌స్టాల్ చేయబడలేదు. వాయిస్ గుర్తింపు మరియు టెక్స్ట్ సూచనలు అందుబాటులో ఉన్నాయి.`
  },
  hi: {
    startingFrom: 'वर्तमान स्थान',
    goingTo: 'जा रहे हैं',
    placeholder: 'जैसे: फार्मेसी',
    orType: 'या अपना गंतव्य टाइप करें',
    submit: 'खोजें',
    tapToStop: 'सुनना बंद करें',
    micOff: 'माइक बंद',
    speakingLabel: 'बोल रहा है...',
    processingLabel: 'खोज रहा है...',
    browserNote:
      'वॉइस पहचान ब्राउज़र के Web Speech API का उपयोग करती है और इसके लिए Chrome/Edge तथा इंटरनेट कनेक्शन आवश्यक हो सकता है।',
    unsupportedBanner:
      'इस ब्राउज़र में वॉइस पहचान उपलब्ध नहीं है। आप नीचे गंतव्य टाइप करके रास्ता देख सकते हैं।',
    voiceOutputUnavailable: (langLabel) =>
      `इस डिवाइस पर ${langLabel} वॉइस आउटपुट उपलब्ध नहीं है। वॉइस पहचान और टेक्स्ट निर्देश उपलब्ध हैं।`
  }
};

const TRY_ASKING_TITLE = {
  en: 'Try asking',
  te: 'ఇలా అడిగి చూడండి',
  hi: 'यह पूछकर देखें'
};

const TRY_ASKING_BY_LANG = {
  en: [
    { text: 'Where is Pharmacy?' },
    { text: 'Blood Lab to Pharmacy' },
    { text: 'Where is Cardiology?' },
    { text: 'Where is X-ray?' },
    { text: 'Urgent help', isEmergency: true, badge: 'SOS' }
  ],
  te: [
    { text: 'ఫార్మసీ ఎక్కడ ఉంది?' },
    { text: 'బ్లడ్ ల్యాబ్ నుంచి ఫార్మసీకి ఎలా వెళ్లాలి?' },
    { text: 'సిటీ స్కాన్ ఎక్కడ ఉంది?' },
    { text: 'ఎక్స్-రే ఎక్కడ ఉంది?' },
    { text: 'వెంటనే సహాయం', isEmergency: true, badge: 'SOS' }
  ],
  hi: [
    { text: 'फार्मेसी कहाँ है?' },
    { text: 'ब्लड लैब से फार्मेसी कैसे जाएँ?' },
    { text: 'सीटी स्कैन कहाँ है?' },
    { text: 'एक्स-रे कहाँ है?' },
    { text: 'तुरंत मदद', isEmergency: true, badge: 'SOS' }
  ]
};

export function getVoiceActivityState({ isListening, isProcessing, isSpeaking }) {
  if (isProcessing) return 'processing';
  if (isSpeaking) return 'speaking';
  if (isListening) return 'listening';
  return 'idle';
}

export default function App() {
  const {
    language,
    setLanguage,
    startingLocationId,
    setStartingLocationId,
    startingLocations,
    isListening,
    isProcessing,
    isSpeaking,
    interimTranscript,
    recognizedQuery,
    textInput,
    setTextInput,
    navResult,
    statusNotice,
    speechSupported,
    voiceDiagnostics,
    toggleListening,
    stopListening,
    cancelListening,
    submitTextQuery,
    selectClarification,
    replayAudio,
    stopAudio,
    visitSession,
    lastDestination,
    advanceVisit,
    cancelVisit,
    addVisitStop,
    goToStop,
    arrivedId,
    markArrived
  } = useVoiceAssistant('en');

  const strings = uiStrings.strings[language] || uiStrings.strings.en;
  const ui = UI_TEXT[language] || UI_TEXT.en;
  const activeLangMeta = uiStrings.languages.find((l) => l.code === language);
  const selectedTtsAvailable = voiceDiagnostics?.languages?.[language]?.available;

  const handleTextSubmit = (e) => {
    e.preventDefault();
    submitTextQuery(textInput);
  };

  const voiceActivityState = getVoiceActivityState({ isListening, isProcessing, isSpeaking });

  const hasRoute = navResult?.status === 'found' && Boolean(navResult?.destination?.id);
  const arrivedHere = hasRoute && arrivedId === navResult.destination.id;
  const goingTo = hasRoute && !arrivedHere ? navResult.destination.name : null;
  const visitDone = Boolean(visitSession) && !visitSession.stops.some((st) => st.status === 'current' || st.status === 'pending');

  // On phones the result is below the query box: bring it into view when a new route appears.
  const routeKey = hasRoute ? `${navResult.destination.id}:${navResult.startingLocation?.id}` : '';
  useEffect(() => {
    if (!routeKey || typeof window === 'undefined' || window.innerWidth >= 1000) return;
    const id = window.setTimeout(() => {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      document.querySelector('.response-card')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }, 350);
    return () => window.clearTimeout(id);
  }, [routeKey]);

  const shellState = isListening
    ? 'state-listening'
    : isSpeaking
      ? 'state-speaking'
      : navResult?.isUrgentEmergency
        ? 'state-emergency'
        : 'state-idle';

  return (
    <div className={`app-shell ${shellState} ${hasRoute ? 'has-route' : ''}`}>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand-group">
            <span className="brand-emblem" aria-hidden="true">
              <HeartPulse size={22} />
            </span>
            <div>
              <h1 className="brand-title">{strings.appTitle}</h1>
              <p className="brand-subtitle">{strings.hospitalName}</p>
            </div>
          </div>

          <div className="lang-switcher" role="group" aria-label="Language selector">
            {uiStrings.languages.map((lang) => (
              <button
                key={lang.code}
                type="button"
                className={`lang-btn ${language === lang.code ? 'active' : ''}`}
                onClick={() => setLanguage(lang.code)}
                aria-pressed={language === lang.code}
              >
                {lang.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="main-content">
        <section className="voice-hero" aria-label="Voice navigation assistant">
          <div className="location-selector-row">
            <label htmlFor="starting-location-select" className="location-pill">
              <MapPin size={16} aria-hidden="true" />
              <span>{ui.startingFrom}:</span>
            </label>
            <select
              id="starting-location-select"
              className="location-select"
              value={startingLocationId}
              onChange={(e) => setStartingLocationId(e.target.value)}
            >
              {startingLocations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} ({loc.floorName})
                </option>
              ))}
            </select>
          </div>
          {goingTo ? (
            <p className="going-to" aria-live="polite">
              <Navigation size={14} aria-hidden="true" /> <span>{ui.goingTo}: <strong>{goingTo}</strong></span>
            </p>
          ) : null}

          <div className={`mic-stage ${voiceActivityState}`}>
            <button
              type="button"
              className={`mic-primary-btn ${voiceActivityState}`}
              onClick={toggleListening}
              aria-label={isListening ? ui.tapToStop : strings.tapToSpeak}
              aria-pressed={isListening}
            >
              {voiceActivityState === 'processing' ? (
                <Loader2 size={44} className="spin-icon" aria-hidden="true" />
              ) : voiceActivityState === 'speaking' ? (
                <Volume2 size={44} aria-hidden="true" />
              ) : speechSupported ? (
                <Mic size={44} aria-hidden="true" />
              ) : (
                <MicOff size={44} aria-hidden="true" />
              )}
            </button>
          </div>

          <p className="mic-primary-label">
            {voiceActivityState === 'processing'
              ? ui.processingLabel
              : voiceActivityState === 'speaking'
                ? ui.speakingLabel
                : voiceActivityState === 'listening'
                  ? strings.listening
                  : strings.tapToSpeak}
          </p>

          {isListening ? (
            <div className="listening-actions">
              <button type="button" className="stop-listening-btn" onClick={stopListening}>
                <Square size={14} aria-hidden="true" />
                <span>{ui.tapToStop}</span>
              </button>
              <button
                type="button"
                className="mic-off-btn"
                onClick={cancelListening}
                aria-label={`${ui.micOff} — ${ui.tapToStop}`}
              >
                <MicOff size={16} aria-hidden="true" />
                <span>{ui.micOff}</span>
              </button>
            </div>
          ) : null}

          {interimTranscript ? (
            <p className="interim-transcript" aria-live="polite">
              “{interimTranscript}”
            </p>
          ) : (
            <p className="mic-helper-text">{strings.micHelper}</p>
          )}

          <p className="search-or" aria-hidden="true"><span>{ui.orType}</span></p>

          <form className="text-fallback-form" onSubmit={handleTextSubmit} aria-label="Text fallback navigation">
            <input
              type="text"
              className="text-fallback-input"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={ui.placeholder}
              aria-label={ui.placeholder}
            />
            <button type="submit" className="text-fallback-submit" aria-label={ui.submit}>
              <Send size={18} aria-hidden="true" />
              <span>{ui.submit}</span>
            </button>
          </form>

          {!speechSupported ? (
            <div className="status-banner warning" role="status">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{ui.unsupportedBanner}</span>
            </div>
          ) : statusNotice ? (
            <div className={`status-banner ${statusNotice.type}`} role="status">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{statusNotice.message}</span>
            </div>
          ) : voiceDiagnostics && selectedTtsAvailable === false ? (
            <div className="status-banner info" role="status">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{ui.voiceOutputUnavailable(activeLangMeta?.label || language)}</span>
            </div>
          ) : null}
        </section>

        <VisitPlan
          language={language}
          session={visitSession}
          lastDestination={lastDestination}
          currentDestinationId={navResult?.destination?.id}
          showNextSteps={arrivedHere || visitDone}
          onNext={() => advanceVisit('next')}
          onSkip={() => advanceVisit('skip')}
          onCancel={() => cancelVisit()}
          onAddStop={(stop) => addVisitStop(stop)}
          onGoBack={(stop) => goToStop(stop)}
        />

        <ResponseCard
          language={language}
          recognizedQuery={recognizedQuery}
          navResult={navResult}
          isSpeaking={isSpeaking}
          onSelectClarification={selectClarification}
          onSelectFallback={selectClarification}
          arrived={arrivedHere}
          onArrived={() => markArrived()}
          onReplayAudio={replayAudio}
          onStopAudio={stopAudio}
        />

        <section className="try-asking-section" aria-label="Try asking example queries">
          <p className="try-asking-title">{TRY_ASKING_TITLE[language] || TRY_ASKING_TITLE.en}</p>
          <div className="try-asking-chips">
            {(TRY_ASKING_BY_LANG[language] || TRY_ASKING_BY_LANG.en).map((chip) => (
              <button
                key={chip.text}
                type="button"
                className={`try-chip ${chip.isEmergency ? 'emergency' : ''}`}
                onClick={() => submitTextQuery(chip.text)}
              >
                {chip.badge ? <span className="try-chip-badge">{chip.badge}</span> : null}
                <span>{chip.text}</span>
              </button>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
