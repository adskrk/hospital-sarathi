import { ArrowRight, Check, CornerUpLeft, Plus, SkipForward, X } from 'lucide-react';
import { currentStop } from '../services/visitSession.js';

const TEXT = {
  en: { title: 'Your visit', next: 'Done · next stop', skip: 'Skip', cancel: 'Cancel plan', add: 'What next?', back: 'Back to', complete: 'Visit plan complete' },
  te: { title: 'మీ సందర్శన', next: 'పూర్తయింది · తదుపరి', skip: 'వదిలేయండి', cancel: 'ప్లాన్ రద్దు', add: 'తర్వాత ఏమిటి?', back: 'తిరిగి', complete: 'ప్రణాళిక పూర్తయింది' },
  hi: { title: 'आपकी विज़िट', next: 'हो गया · अगला', skip: 'छोड़ें', cancel: 'प्लान रद्द', add: 'आगे क्या?', back: 'वापस', complete: 'योजना पूरी हुई' }
};

// Common next steps after a consultation. Ids are existing destinations; labels are localised.
const NEXT_STEPS = [
  { id: 'blood-lab', en: 'Blood test', te: 'రక్త పరీక్ష', hi: 'ब्लड टेस्ट' },
  { id: 'x-ray', en: 'X-ray', te: 'ఎక్స్-రే', hi: 'एक्स-रे' },
  { id: 'pharmacy', en: 'Pharmacy', te: 'ఫార్మసీ', hi: 'फार्मेसी' },
  { id: 'registration', en: 'Registration', te: 'రిజిస్ట్రేషన్', hi: 'पंजीकरण' }
];

export default function VisitPlan({ language, session, lastDestination, currentDestinationId, showNextSteps, onNext, onSkip, onCancel, onAddStop, onGoBack }) {
  const t = TEXT[language] || TEXT.en;
  const cur = session ? currentStop(session) : null;
  const showBack = lastDestination && currentDestinationId !== lastDestination.id;
  if (!session && !showBack && !showNextSteps) return null;

  return (
    <section className="visit-plan" aria-label={t.title}>
      {session ? (
        <>
          <div className="visit-plan-head">
            <h2 className="visit-plan-title">{t.title}</h2>
            <button type="button" className="visit-link" onClick={onCancel}>
              <X size={14} aria-hidden="true" /> {t.cancel}
            </button>
          </div>
          <ol className="visit-stops">
            {session.stops.map((stop) => (
              <li key={`${stop.id}-${stop.status}`} className={`visit-stop ${stop.status}`}>
                {stop.status === 'done' ? <Check size={14} aria-hidden="true" /> : null}
                <span>{stop.name}</span>
              </li>
            ))}
          </ol>
          {cur ? (
            <div className="visit-actions">
              <button type="button" className="visit-primary" onClick={onNext}>
                <span>{t.next}</span> <ArrowRight size={18} aria-hidden="true" />
              </button>
              <button type="button" className="visit-secondary" onClick={onSkip}>
                <SkipForward size={16} aria-hidden="true" /> {t.skip}
              </button>
            </div>
          ) : (
            <p className="visit-complete">{t.complete}</p>
          )}
        </>
      ) : null}

      {showNextSteps ? (
        <div className="visit-next">
          <p className="visit-next-title">{t.add}</p>
          <div className="visit-next-chips">
            {NEXT_STEPS.map((step) => (
              <button key={step.id} type="button" className="visit-chip" onClick={() => onAddStop({ id: step.id, name: step[language] || step.en })}>
                <Plus size={14} aria-hidden="true" /> {step[language] || step.en}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {showBack ? (
        <button type="button" className="visit-chip back" onClick={() => onGoBack(lastDestination)}>
          <CornerUpLeft size={14} aria-hidden="true" /> {t.back} {lastDestination.name}
        </button>
      ) : null}
    </section>
  );
}
