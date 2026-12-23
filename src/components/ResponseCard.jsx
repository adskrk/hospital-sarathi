import { localizeRoomOrCounter } from '../services/localizeRoom.js';
import {
  AlertTriangle,
  ChevronRight,
  HelpCircle,
  MapPin,
  ShieldAlert,
  Square,
  UserCheck,
  Volume2
} from 'lucide-react';
import IndoorMap from './IndoorMap.jsx';

const LABELS = {
  en: {
    youAsked: 'You asked',
    directionsFrom: 'Directions from',
    replay: 'Speak Again',
    stopSpeaking: 'Stop Voice',
    chooseOption: 'Please select one:',
    fallbackAction: 'Go to General Enquiry Counter 3',
    helpTitle: 'How Hospital Sarathi Can Help'
  },
  te: {
    youAsked: 'మీరు అడిగినది',
    directionsFrom: 'ప్రారంభ స్థానం నుండి దారి:',
    replay: 'మళ్లీ వినండి',
    stopSpeaking: 'వాయిస్ ఆపండి',
    chooseOption: 'దయచేసి ఒకటి ఎంచుకోండి:',
    fallbackAction: 'జనరల్ ఎంక్వైరీ కౌంటర్ 3 కి వెళ్లండి',
    helpTitle: 'హాస్పిటల్ సారథి సహాయం'
  },
  hi: {
    youAsked: 'आपने पूछा',
    directionsFrom: 'यहाँ से रास्ता:',
    replay: 'फिर से सुनें',
    stopSpeaking: 'आवाज़ रोकें',
    chooseOption: 'कृपया एक चुनें:',
    fallbackAction: 'सामान्य पूछताछ काउंटर 3 पर जाएं',
    helpTitle: 'हॉस्पिटल सारथी सहायता'
  }
};

export default function ResponseCard({
  language,
  recognizedQuery,
  navResult,
  isSpeaking,
  onSelectClarification,
  onSelectFallback,
  onReplayAudio,
  onStopAudio,
  arrived = false,
  onArrived
}) {
  if (!navResult) return null;

  const t = LABELS[language] || LABELS.en;
  const {
    status,
    startingLocation,
    destination,
    steps,
    notice,
    message,
    options,
    fallbackDestination,
    isUrgentEmergency
  } = navResult;

  const cardVariant =
    isUrgentEmergency || status === 'emergency'
      ? 'response-card emergency'
      : status === 'restricted'
        ? 'response-card restricted'
        : status === 'staff_assisted'
          ? 'response-card assisted'
          : 'response-card';

  const directionsHeading = startingLocation?.name
    ? `${t.directionsFrom} ${startingLocation.name}`
    : `${t.directionsFrom} Main Reception`;

  return (
    <section className={cardVariant} aria-live="polite" aria-label="Navigation response">
      {recognizedQuery ? (
        <p className="recognized-query">
          <span className="recognized-label">{t.youAsked}:</span> “{recognizedQuery}”
        </p>
      ) : null}

      <div className="response-header">
        <div className="response-title-group">
          {destination ? (
            <>
              <h2 className="response-destination">{destination.name}</h2>
              <p className="response-meta">
                <MapPin size={15} aria-hidden="true" />
                <span>
                  {destination.floorName} · {destination.corridor} · {localizeRoomOrCounter(destination.roomOrCounter, language)}
                </span>
              </p>
            </>
          ) : (
            <h2 className="response-destination">
              {status === 'clarification_needed'
                ? t.chooseOption
                : status === 'help'
                  ? t.helpTitle
                  : 'Hospital Sarathi'}
            </h2>
          )}
        </div>

        <div className="audio-controls">
          {isSpeaking ? (
            <button type="button" className="audio-btn stop" onClick={onStopAudio}>
              <Square size={15} aria-hidden="true" />
              <span>{t.stopSpeaking}</span>
            </button>
          ) : (
            <button type="button" className="audio-btn" onClick={onReplayAudio}>
              <Volume2 size={15} aria-hidden="true" />
              <span>{t.replay}</span>
            </button>
          )}
        </div>
      </div>

      {isUrgentEmergency && notice ? (
        <div className="policy-banner emergency" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {status === 'staff_assisted' && notice ? (
        <div className="policy-banner assisted" role="note">
          <UserCheck size={18} aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {status === 'restricted' && notice ? (
        <div className="policy-banner restricted" role="alert">
          <ShieldAlert size={18} aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {(status === 'unknown' || status === 'empty' || status === 'help') && message ? (
        <div className="policy-banner info" role={status === 'help' ? 'region' : undefined}>
          <HelpCircle size={18} aria-hidden="true" />
          <span>{message}</span>
        </div>
      ) : null}

      {status === 'clarification_needed' && message ? (
        <div className="clarification-block">
          <p className="clarification-prompt">{message}</p>
          <div className="clarification-options">
            {options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="option-chip"
                onClick={() => onSelectClarification(opt)}
              >
                <span className="option-text">
                  <span className="option-name">{opt.name}</span>
                  <span className="option-floor">{opt.floorName}</span>
                </span>
                <ChevronRight size={22} className="option-chevron" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <IndoorMap navResult={navResult} language={language} arrived={arrived} onArrived={onArrived} />

      {status !== 'restricted' && Array.isArray(steps) && steps.length > 0 ? (
        <details className="steps-block">
          <summary className="steps-heading">{directionsHeading}</summary>
          <ol className="steps-list">
            {steps.map((step, idx) => (
              <li key={idx} className="step-item">
                {step}
              </li>
            ))}
          </ol>
        </details>
      ) : null}

      {status === 'unknown' && fallbackDestination ? (
        <div className="fallback-action-row">
          <button
            type="button"
            className="option-chip"
            onClick={() => onSelectFallback(fallbackDestination)}
          >
            {t.fallbackAction}
          </button>
        </div>
      ) : null}
    </section>
  );
}
