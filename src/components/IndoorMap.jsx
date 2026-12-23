import { localizeRoomOrCounter } from '../services/localizeRoom.js';
import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Footprints,
  ListChecks,
  MapPin
} from 'lucide-react';
import {
  MAP_VIEWBOX,
  buildCorridorWaypoints,
  buildJourneyPlan,
  buildSegmentArrows,
  isMapEligibleResult
} from '../services/indoorMapLayout.js';
import './IndoorMap.css';

const JOURNEY_LABELS = {
  en: {
    routeTitle: (dest) => `Your route to ${dest}`,
    stepOf: (cur, total) => `Step ${cur} of ${total}`,
    prevStep: 'Previous',
    nextUp: 'Next',
    swipeHint: 'Swipe the map sideways to see all of it',
    stepsLabel: 'Journey steps',
    nextStep: 'Next Step',
    showAll: 'Show All Steps',
    stepByStep: 'Step-by-Step',
    tagStart: 'START',
    tagWalk: 'WALK',
    tagLift: 'LIFT',
    tagFloorChange: 'FLOOR CHANGE',
    tagDest: 'DESTINATION',
    youAreHere: 'YOU ARE HERE',
    liftStairs: 'LIFT / STAIRS',
    nurseDesk: 'STAFF DESK',
    emergencyBay: 'EMERGENCY CORRIDOR',
    liftHeading: (floorName) => `Take the lift to ${floorName}`,
    currentFloorLabel: 'Current Floor',
    destinationFloorLabel: 'Destination Floor',
    floorButtonLabel: (num) => `Floor ${num}`,
    stairsNote: 'Central Staircase is also available beside the lift.',
    reachedTitle: 'You have reached your destination.',
    arrivedBtn: "I've arrived",
    arrivedNow: (name) => `You are at ${name}`,
    walkTo: (name) => `Walk to ${name}`,
    hereLabel: 'You are here',
    statusPublic: 'Public Route',
    statusAssisted: 'Staff-Assisted Access',
    statusEmergency: 'Emergency Priority',
    unavailable: 'Visual journey map is unavailable for this route. Please follow the written directions below.',
    disclaimer: 'Schematic layout of New Age Hospitals (fictional demo; not architectural scale).'
  },
  te: {
    routeTitle: (dest) => `${dest} కు మీ దారి`,
    stepOf: (cur, total) => `దశ ${cur} / ${total}`,
    prevStep: 'వెనుకకు',
    nextUp: 'తదుపరి',
    swipeHint: 'పూర్తి మ్యాప్ చూడటానికి పక్కకు జరపండి',
    stepsLabel: 'ప్రయాణ దశలు',
    nextStep: 'తదుపరి దశ',
    showAll: 'అన్ని దశలు చూపు',
    stepByStep: 'దశలవారీగా',
    tagStart: 'ప్రారంభం',
    tagWalk: 'నడక',
    tagLift: 'లిఫ్ట్',
    tagFloorChange: 'అంతస్తు మార్పు',
    tagDest: 'గమ్యం',
    youAreHere: 'మీరు ఇక్కడ ఉన్నారు',
    liftStairs: 'లిఫ్ట్ / మెట్లు',
    nurseDesk: 'నర్స్ స్టేషన్',
    emergencyBay: 'ఎమర్జెన్సీ కారిడార్',
    liftHeading: (floorName) => `లిఫ్ట్ ద్వారా ${floorName} కు వెళ్లండి`,
    currentFloorLabel: 'ప్రస్తుత అంతస్తు',
    destinationFloorLabel: 'గమ్య అంతస్తు',
    floorButtonLabel: (num) => `ఫ్లోర్ ${num}`,
    stairsNote: 'లిఫ్ట్ పక్కనే సెంట్రల్ మెట్లు కూడా అందుబాటులో ఉన్నాయి.',
    reachedTitle: 'మీరు మీ గమ్యాన్ని చేరుకున్నారు.',
    arrivedBtn: 'నేను చేరుకున్నాను',
    arrivedNow: (name) => `మీరు ${name} వద్ద ఉన్నారు`,
    walkTo: (name) => `${name} వైపు నడవండి`,
    hereLabel: 'మీరు ఇక్కడ ఉన్నారు',
    statusPublic: 'సాధారణ దారి',
    statusAssisted: 'సిబ్బంది సహాయంతో',
    statusEmergency: 'అత్యవసర ప్రాధాన్యత',
    unavailable: 'ఈ దారికి విజువల్ మ్యాప్ అందుబాటులో లేదు. దయచేసి క్రింది లిఖిత సూచనలను అనుసరించండి.',
    disclaimer: 'న్యూ ఏజ్ హాస్పిటల్స్ స్కీమాటిక్ మ్యాప్ (డెమో లేఅవుట్; ఖచ్చితమైన కొలతలు కావు).'
  },
  hi: {
    routeTitle: (dest) => `${dest} के लिए आपका मार्ग`,
    stepOf: (cur, total) => `चरण ${cur} / ${total}`,
    prevStep: 'पीछे',
    nextUp: 'अगला',
    swipeHint: 'पूरा नक्शा देखने के लिए बगल में स्वाइप करें',
    stepsLabel: 'यात्रा के चरण',
    nextStep: 'अगला चरण',
    showAll: 'सभी चरण दिखाएं',
    stepByStep: 'चरण-दर-चरण',
    tagStart: 'शुरुआत',
    tagWalk: 'पैदल चलें',
    tagLift: 'लिफ्ट',
    tagFloorChange: 'मंजिल बदलाव',
    tagDest: 'मंज़िल',
    youAreHere: 'आप यहाँ हैं',
    liftStairs: 'लिफ्ट / सीढ़ियां',
    nurseDesk: 'स्टाफ डेस्क',
    emergencyBay: 'इमरजेंसी कॉरिडोर',
    liftHeading: (floorName) => `लिफ्ट से ${floorName} पर जाएं`,
    currentFloorLabel: 'वर्तमान मंजिल',
    destinationFloorLabel: 'गंतव्य मंजिल',
    floorButtonLabel: (num) => `मंजिल ${num}`,
    stairsNote: 'लिफ्ट के बगल में सेंट्रल सीढ़ियां भी उपलब्ध हैं।',
    reachedTitle: 'आप अपनी मंज़िल पर पहुँच गए हैं।',
    arrivedBtn: 'मैं पहुँच गया',
    arrivedNow: (name) => `आप ${name} पर हैं`,
    walkTo: (name) => `${name} की ओर चलें`,
    hereLabel: 'आप यहाँ हैं',
    statusPublic: 'सार्वजनिक मार्ग',
    statusAssisted: 'स्टाफ सहायता आवश्यक',
    statusEmergency: 'आपातकालीन प्राथमिकता',
    unavailable: 'इस मार्ग के लिए विज़ुअल मैप उपलब्ध नहीं है। कृपया नीचे दिए गए लिखित निर्देशों का पालन करें।',
    disclaimer: 'न्यू एज हॉस्पिटल्स का स्कीमैटिक मैप (डेमो लेआउट; वास्तविक पैमाने पर नहीं)।'
  }
};

function shortenLabel(text = '', maxLen = 18) {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1).trim()}…`;
}

/** Zoom the map to the part of the floor the route uses (+ padding), keeping a readable aspect ratio. */
function computeRouteViewBox(mapModel) {
  const full = { x: 0, y: 0, w: MAP_VIEWBOX.width, h: MAP_VIEWBOX.height };
  const focus = mapModel.nodes.filter((n) => n.isOnRoute || n.isStart || n.isEnd);
  if (focus.length === 0) return full;
  const pad = 30;
  let x1 = Math.min(...focus.map((n) => n.x - n.w / 2)) - pad;
  let x2 = Math.max(...focus.map((n) => n.x + n.w / 2)) + pad;
  let y1 = Math.min(...focus.map((n) => n.y - n.h / 2)) - pad;
  let y2 = Math.max(...focus.map((n) => n.y + n.h / 2)) + pad;
  // not narrower than 300 and not flatter than 1.6:1, so labels stay large but the picture keeps context
  const minW = 300;
  if (x2 - x1 < minW) { const m = (x1 + x2) / 2; x1 = m - minW / 2; x2 = m + minW / 2; }
  const minH = (x2 - x1) / 1.6;
  if (y2 - y1 < minH) { const m = (y1 + y2) / 2; y1 = m - minH / 2; y2 = m + minH / 2; }
  // keep inside the drawing
  const w = Math.min(x2 - x1, full.w);
  const h = Math.min(y2 - y1, full.h);
  const x = Math.max(0, Math.min(x1, full.w - w));
  const y = Math.max(0, Math.min(y1, full.h - h));
  return { x, y, w, h };
}

function FloorSchematicSvg({ stage, isEmergency, t, language }) {
  const { mapModel, role } = stage;
  const nodeById = new Map(mapModel.nodes.map((n) => [n.id, n]));
  const arrowFill = isEmergency ? '#b91c1c' : '#0b63ce';
  const vb = computeRouteViewBox(mapModel);

  return (
    <div className="journey-map-viewport">
      <svg
        className="journey-map-svg"
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        role="img"
        aria-label={`${mapModel.floor.name} — ${mapModel.floor.corridor}`}
      >
        <text x={vb.x + 12} y={vb.y + 20} className="journey-floor-label">{mapModel.floor.name}</text>

        {/* Corridor backbone */}
        <g>
          {mapModel.corridorTracks.map((track, idx) => (
            <line
              key={idx}
              x1={track.x1}
              y1={track.y1}
              x2={track.x2}
              y2={track.y2}
              className="journey-corridor-track"
            />
          ))}
        </g>

        {/* Emergency corridor bay on Ground Floor */}
        {mapModel.emergencyZone ? (
          <g>
            <rect
              x={mapModel.emergencyZone.x}
              y={mapModel.emergencyZone.y}
              width={mapModel.emergencyZone.width}
              height={mapModel.emergencyZone.height}
              rx="12"
              className="journey-emergency-rect"
            />
            <text
              x={mapModel.emergencyZone.x + mapModel.emergencyZone.width / 2}
              y={mapModel.emergencyZone.y + 15}
              textAnchor="middle"
              className="journey-emergency-label"
            >
              {t.emergencyBay}
            </text>
          </g>
        ) : null}

        {/* Active corridor-routed path with segment-centered directional arrows */}
        <g>
          {mapModel.routeSegments.map((seg, idx) => {
            const a = nodeById.get(seg.from);
            const b = nodeById.get(seg.to);
            if (!a || !b) return null;
            const waypoints = buildCorridorWaypoints(a, b, mapModel.corridorY);
            const points = waypoints.map((pt) => `${pt.x},${pt.y}`).join(' ');
            const arrows = buildSegmentArrows(a, b, mapModel.corridorY);
            return (
              <g key={`${seg.from}->${seg.to}-${idx}`}>
                <polyline
                  points={points}
                  fill="none"
                  pathLength="1"
                  style={{ '--seg': idx }}
                  className={`journey-route-line ${isEmergency ? 'emergency' : ''}`}
                />
                {arrows.map((arrow, arrowIdx) => (
                  <polygon
                    key={arrowIdx}
                    className="journey-route-arrow"
                    style={{ '--seg': idx }}
                    points="-5.5,-5 6.5,0 -5.5,5"
                    fill={arrowFill}
                    stroke="#ffffff"
                    strokeWidth="1.2"
                    transform={`translate(${arrow.x}, ${arrow.y}) rotate(${arrow.angle})`}
                  />
                ))}
              </g>
            );
          })}
        </g>

        {/* Rooms, landmarks, and lift/stairs */}
        <g>
          {mapModel.nodes.map((node) => {
            const rx = node.x - node.w / 2;
            const ry = node.y - node.h / 2;

            let stateClass = `jnode-${node.kind}`;
            if (node.isEnd) {
              stateClass =
                role === 'start-floor'
                  ? 'jnode-connector-target'
                  : isEmergency
                    ? 'jnode-dest-emergency'
                    : 'jnode-dest';
            } else if (node.isStart) {
              stateClass = 'jnode-start';
            } else if (node.isOnRoute) {
              stateClass = 'jnode-on-route';
            }
            const isFocus = node.isStart || node.isEnd || node.isOnRoute || node.kind === 'connector';
            if (!isFocus) stateClass += ' jnode-faded';

            let badge = localizeRoomOrCounter(node.roomBadge, language) || node.roomBadge;
            if (node.isStart) {
              badge = role === 'destination-floor' ? t.youAreHere : t.tagStart;
            } else if (node.isEnd) {
              badge = role === 'start-floor' ? t.liftStairs : t.tagDest;
            } else if (node.kind === 'connector') {
              badge = t.liftStairs;
            } else if (node.id === 'inpatient-reception') {
              badge = t.nurseDesk;
            }

            return (
              <g key={node.id} className={`journey-node ${stateClass}`}>
                <title>{node.fullLabel}</title>
                <rect x={rx} y={ry} width={node.w} height={node.h} rx="10" className="journey-node-box" />
                <text
                  x={node.x}
                  y={badge ? node.y - 3 : node.y + 4}
                  textAnchor="middle"
                  className="journey-node-label"
                >
                  {shortenLabel(node.label, Math.max(12, Math.floor(node.w / 8.4)))}
                </text>
                {badge ? (
                  <text x={node.x} y={node.y + 13} textAnchor="middle" className="journey-node-badge">
                    {badge}
                  </text>
                ) : null}
                {node.isStart ? (
                  <g className="journey-here" aria-hidden="true">
                    <circle cx={rx + 4} cy={ry + 4} r="6" className="journey-here-ring" />
                    <circle cx={rx + 4} cy={ry + 4} r="5" className="journey-here-dot" />
                  </g>
                ) : null}
              </g>
            );
          })}
        </g>
      </svg>
      <p className="journey-swipe-hint" aria-hidden="true">{t.swipeHint}</p>
    </div>
  );
}

function LiftTransitionCard({ stage, t }) {
  const isUp = stage.direction === 'up';
  return (
    <div className="journey-lift-card" role="region" aria-label={t.liftHeading(stage.toFloorName)}>
      <div className="lift-visual-badge" aria-hidden="true">
        <div className="lift-cabin">
          {isUp ? <ArrowUp size={22} /> : <ArrowDown size={22} />}
          <span className="lift-floor-num">{stage.toLevelNum}</span>
        </div>
        <span className="lift-btn-pill">{t.floorButtonLabel(stage.toLevelNum)}</span>
      </div>

      <div className="lift-details">
        <span className="stage-pill lift">{t.tagLift} · {t.tagFloorChange}</span>
        <h4 className="lift-title">{t.liftHeading(stage.toFloorName)}</h4>
        <div className="lift-floor-pair">
          <span className="lift-floor-chip">
            <strong>{t.currentFloorLabel}:</strong> {stage.fromFloorName}
          </span>
          <ArrowRight size={15} aria-hidden="true" />
          <span className="lift-floor-chip target">
            <strong>{t.destinationFloorLabel}:</strong> {stage.toFloorName}
          </span>
        </div>
        <p className="stage-instruction">{stage.instruction}</p>
        <p className="lift-stairs-note">{t.stairsNote}</p>
      </div>
    </div>
  );
}

function StageCard({ stage, stageNumber, isEmergency, t, language }) {
  if (stage.type === 'lift-transition') {
    return <LiftTransitionCard stage={stage} t={t} />;
  }

  const stageTag =
    stage.role === 'start-floor'
      ? `${t.tagStart} · ${t.tagWalk}`
      : stage.role === 'destination-floor'
        ? `${t.tagWalk} · ${t.tagDest}`
        : `${t.tagStart} → ${t.tagDest}`;

  const targetNode = stage.mapModel?.nodes?.find((n) => n.isEnd);
  const target = targetNode ? targetNode.label || targetNode.fullLabel : '';

  return (
    <div className="journey-stage-card">
      <div className="stage-card-top">
        <span className="stage-pill walk">
          <Footprints size={13} aria-hidden="true" />
          <span>
            {stageNumber}. {stageTag}
          </span>
        </span>
        <span className="stage-floor-name">{stage.floorName}</span>
      </div>

      <FloorSchematicSvg key={stage.id} stage={stage} isEmergency={isEmergency} t={t} language={language} />

      {target ? <h4 className="stage-action">{t.walkTo(target)}</h4> : null}
      <p className="stage-instruction">{stage.instruction}</p>
    </div>
  );
}

export default function IndoorMap({ navResult, language = 'en', arrived = false, onArrived }) {
  const t = JOURNEY_LABELS[language] || JOURNEY_LABELS.en;
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [showAllSteps, setShowAllSteps] = useState(false);

  const routeKey = `${navResult?.routePlan?.startId || ''}:${navResult?.routePlan?.endId || ''}:${navResult?.routePlan?.path?.join(',') || ''}`;

  useEffect(() => {
    setActiveStepIndex(0);
  }, [routeKey]);

  if (!isMapEligibleResult(navResult)) {
    return null;
  }

  const journey = buildJourneyPlan(navResult, language);
  if (!journey.valid || journey.stages.length === 0) {
    return (
      <div className="journey-fallback" role="status">
        <MapPin size={16} aria-hidden="true" />
        <span>{t.unavailable}</span>
      </div>
    );
  }

  const safeIndex = Math.min(activeStepIndex, journey.stages.length - 1);
  const activeStage = journey.stages[safeIndex];
  const nextStage = journey.stages[safeIndex + 1];
  const isLastStep = showAllSteps || safeIndex === journey.stages.length - 1;
  const statusLabel = journey.isEmergency
    ? t.statusEmergency
    : journey.isStaffAssisted
      ? t.statusAssisted
      : t.statusPublic;

  return (
    <section
      className={`journey-container ${journey.isEmergency ? 'emergency' : ''}`}
      aria-label={t.routeTitle(journey.endName)}
    >
      {/* A. Journey Header */}
      <div className="journey-header">
        <div>
          <div className="journey-title-row">
            <h3 className="journey-title">{t.routeTitle(journey.endName)}</h3>
            <span
              className={`journey-status-badge ${
                journey.isEmergency ? 'emergency' : journey.isStaffAssisted ? 'assisted' : 'public'
              }`}
            >
              {statusLabel}
            </span>
          </div>
          <p className="journey-summary-line">
            <span>
              {journey.startName} ({journey.startFloorName})
            </span>
            <ArrowRight size={14} aria-hidden="true" />
            <span>
              {journey.endName} ({journey.endFloorName}
              {journey.endRoom ? `, ${localizeRoomOrCounter(journey.endRoom, language)}` : ''})
            </span>
          </p>
        </div>

        {journey.stages.length > 1 ? (
          <button
            type="button"
            className="journey-mode-btn"
            onClick={() => setShowAllSteps((prev) => !prev)}
          >
            <ListChecks size={14} aria-hidden="true" />
            <span>{showAllSteps ? t.stepByStep : t.showAll}</span>
          </button>
        ) : null}
      </div>

      {/* Ordered Stepper */}
      {journey.stages.length > 1 ? (
        <ol className="journey-stepper" aria-label={t.stepsLabel}>
          {journey.stages.map((stage, idx) => {
            const isCurrent = !showAllSteps && idx === safeIndex;
            const isDone = !showAllSteps && idx < safeIndex;
            const label =
              stage.type === 'lift-transition'
                ? `${idx + 1}. ${t.tagLift} · ${t.floorButtonLabel(stage.toLevelNum)}`
                : stage.role === 'start-floor'
                  ? `${idx + 1}. ${t.tagStart} · ${stage.floorName}`
                  : stage.role === 'destination-floor'
                    ? `${idx + 1}. ${t.tagDest} · ${stage.floorName}`
                    : `${idx + 1}. ${t.tagWalk} · ${stage.floorName}`;
            return (
              <li key={stage.id} className="journey-step-item">
                <button
                  type="button"
                  aria-label={label}
                  aria-current={isCurrent ? 'step' : undefined}
                  title={label}
                  className={`journey-step-dot ${isCurrent ? 'active' : ''} ${isDone ? 'done' : ''}`}
                  onClick={() => {
                    setShowAllSteps(false);
                    setActiveStepIndex(idx);
                  }}
                >
                  {isDone ? <CheckCircle2 size={18} aria-hidden="true" /> : idx + 1}
                </button>
              </li>
            );
          })}
        </ol>
      ) : null}

      {/* B / C / D. Stage Views */}
      {showAllSteps ? (
        <div className="journey-all-stages">
          {journey.stages.map((stage, idx) => (
            <StageCard
              key={stage.id}
              stage={stage}
              stageNumber={idx + 1}
              isEmergency={journey.isEmergency}
              t={t}
              language={language}
            />
          ))}
        </div>
      ) : (
        <>
          <StageCard
            stage={activeStage}
            stageNumber={safeIndex + 1}
            isEmergency={journey.isEmergency}
            t={t}
              language={language}
          />

          {nextStage ? (
            <p className="journey-next-up">
              <span className="journey-next-label">{t.nextUp}</span>
              <ArrowRight size={14} aria-hidden="true" />
              <span>
                {nextStage.type === 'lift-transition'
                  ? t.liftHeading(nextStage.toFloorName)
                  : `${t.tagDest} · ${nextStage.floorName}`}
              </span>
            </p>
          ) : null}

          {journey.stages.length > 1 ? (
            <div className="journey-nav-controls">
              <button
                type="button"
                className="journey-nav-btn"
                onClick={() => setActiveStepIndex((i) => Math.max(0, i - 1))}
                disabled={safeIndex === 0}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                <span>{t.prevStep}</span>
              </button>
              <span className="journey-step-counter" aria-live="polite">
                {t.stepOf(safeIndex + 1, journey.stages.length)}
              </span>
              <button
                type="button"
                className="journey-nav-btn primary"
                onClick={() =>
                  setActiveStepIndex((i) => Math.min(journey.stages.length - 1, i + 1))
                }
                disabled={safeIndex === journey.stages.length - 1}
              >
                <span>{t.nextStep}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </>
      )}

      {/* E. Destination Reached */}
      {isLastStep ? (
      <div className={`journey-completion ${arrived ? 'confirmed' : ''}`}>
        <CheckCircle2 size={22} aria-hidden="true" className="journey-completion-icon" />
        <div className="journey-completion-body">
          <strong className="journey-completion-title">
            {arrived ? t.arrivedNow(journey.endName) : t.reachedTitle}
          </strong>
          <span className="journey-completion-meta">
            {journey.endName} · {journey.endFloorName}
            {journey.endRoom ? ` · ${localizeRoomOrCounter(journey.endRoom, language)}` : ''}
          </span>
        </div>
        {!arrived && onArrived ? (
          <button type="button" className="journey-arrived-btn" onClick={onArrived}>
            {t.arrivedBtn}
          </button>
        ) : null}
      </div>
      ) : null}

      <p className="journey-disclaimer">{t.disclaimer}</p>
    </section>
  );
}
