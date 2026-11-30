import { AlertCircle, HeartPulse, MapPin, Mic, MicOff, Send, Square } from 'lucide-react';
import ResponseCard from './components/ResponseCard.jsx';
import uiStrings from './data/uiStrings.json';
import { useVoiceAssistant } from './hooks/useVoiceAssistant.js';

const UI_TEXT = {
  en: {
    startingFrom: 'Starting from',
    placeholder: 'Or type a destination (e.g., Pharmacy from Blood Lab)...',
    submit: 'Find',
    tapToStop: 'Stop Listening',
    browserNote:
      'Voice recognition uses your browser Web Speech API and may require Chrome/Edge and an internet connection.',
    unsupportedBanner:
      'Voice recognition is unavailable in this browser. You can still type any destination below.',
    voiceOutputUnavailable: (langLabel) =>
      `${langLabel} speech output voice is not installed on this device. Voice recognition and text directions remain available.`
  },
  te: {
    startingFrom: 'ప్రారంభ స్థానం',
    placeholder: 'లేదా టైప్ చేయండి (ఉదా: బ్లడ్ ల్యాబ్ నుండి ఫార్మసీ)...',
    submit: 'వెతుకు',
    tapToStop: 'వినడం ఆపండి',
    browserNote:
      'వాయిస్ గుర్తింపు బ్రౌజర్ Web Speech API పై ఆధారపడుతుంది మరియు Chrome/Edge మరియు ఇంటర్నెట్ కనెక్షన్ అవసరం కావచ్చు.',
    unsupportedBanner:
      'ఈ బ్రౌజర్‌లో వాయిస్ గుర్తింపు అందుబాటులో లేదు. మీరు క్రింద టైప్ చేసి దిశలను పొందవచ్చు.',
    voiceOutputUnavailable: (langLabel) =>
      `ఈ పరికరంలో ${langLabel} వాయిస్ అవుట్‌పుట్ ఇన్‌స్టాల్ చేయబడలేదు. వాయిస్ గుర్తింపు మరియు టెక్స్ట్ సూచనలు అందుబాటులో ఉన్నాయి.`
  },
  hi: {
    startingFrom: 'प्रारंभिक स्थान',
    placeholder: 'या टाइप करें (जैसे: ब्लड लैब से फार्मेसी)...',
    submit: 'खोजें',
    tapToStop: 'सुनना बंद करें',
    browserNote:
      'वॉइस पहचान ब्राउज़र के Web Speech API का उपयोग करती है और इसके लिए Chrome/Edge तथा इंटरनेट कनेक्शन आवश्यक हो सकता है।',
    unsupportedBanner:
      'इस ब्राउज़र में वॉइस पहचान उपलब्ध नहीं है। आप नीचे गंतव्य टाइप करके रास्ता देख सकते हैं।',
    voiceOutputUnavailable: (langLabel) =>
      `इस डिवाइस पर ${langLabel} वॉइस आउटपुट उपलब्ध नहीं है। वॉइस पहचान और टेक्स्ट निर्देश उपलब्ध हैं।`
  }
};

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
    submitTextQuery,
    selectClarification,
    replayAudio,
    stopAudio
  } = useVoiceAssistant('en');

  const strings = uiStrings.strings[language] || uiStrings.strings.en;
  const ui = UI_TEXT[language] || UI_TEXT.en;
  const activeLangMeta = uiStrings.languages.find((l) => l.code === language);
  const selectedTtsAvailable = voiceDiagnostics?.languages?.[language]?.available;

  const handleTextSubmit = (e) => {
    e.preventDefault();
    submitTextQuery(textInput);
  };

  const shellState = isListening
    ? 'state-listening'
    : isSpeaking
      ? 'state-speaking'
      : navResult?.isUrgentEmergency
        ? 'state-emergency'
        : 'state-idle';

  return (
    <div className={`app-shell ${shellState}`}>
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

          <div
            className={`mic-stage ${
              isListening
                ? 'listening'
                : isProcessing
                  ? 'processing'
                  : isSpeaking
                    ? 'speaking'
                    : 'idle'
            }`}
          >
            <button
              type="button"
              className={`mic-primary-btn ${isListening ? 'listening' : ''}`}
              onClick={toggleListening}
              aria-label={isListening ? ui.tapToStop : strings.tapToSpeak}
              aria-pressed={isListening}
            >
              {speechSupported ? (
                <Mic size={44} aria-hidden="true" />
              ) : (
                <MicOff size={44} aria-hidden="true" />
              )}
            </button>
          </div>

          <p className="mic-primary-label">
            {isListening ? strings.listening : strings.tapToSpeak}
          </p>

          {isListening ? (
            <button type="button" className="stop-listening-btn" onClick={stopListening}>
              <Square size={14} aria-hidden="true" />
              <span>{ui.tapToStop}</span>
            </button>
          ) : null}

          {interimTranscript ? (
            <p className="interim-transcript" aria-live="polite">
              “{interimTranscript}”
            </p>
          ) : (
            <p className="mic-helper-text">{strings.micHelper}</p>
          )}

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

        <ResponseCard
          language={language}
          recognizedQuery={recognizedQuery}
          navResult={navResult}
          isSpeaking={isSpeaking}
          onSelectClarification={selectClarification}
          onSelectFallback={selectClarification}
          onReplayAudio={replayAudio}
          onStopAudio={stopAudio}
        />

        <form className="text-fallback-form" onSubmit={handleTextSubmit} aria-label="Text fallback navigation">
          <input
            type="text"
            className="text-fallback-input"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder={ui.placeholder}
            aria-label={ui.placeholder}
          />
          <button type="submit" className="text-fallback-submit">
            <Send size={16} aria-hidden="true" />
            <span>{ui.submit}</span>
          </button>
        </form>
      </main>
    </div>
  );
}
