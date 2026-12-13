import directory from '../data/hospitalDirectory.json' with { type: 'json' };
import routeGraph from '../data/routeGraph.json' with { type: 'json' };
import { getFloorInfo, getGraphNodeLabel } from './hospitalGraph.js';

const FLOOR_BY_ID = new Map(directory.floors.map((floor) => [floor.id, floor]));
const DESTINATION_BY_ID = new Map(directory.destinations.map((dest) => [dest.id, dest]));
const GRAPH_NODE_BY_ID = new Map(routeGraph.nodes.map((node) => [node.id, node]));

export const MAP_VIEWBOX = { width: 760, height: 280 };

/**
 * Deterministic 2D schematic coordinates for each floor of the fictional
 * New Age Hospitals layout. Rooms sit on alternating sides of corridors
 * to reflect a realistic spatial wing layout (not a flat list).
 * Coordinates are schematic and do not represent measured architectural scale.
 */
export const FLOOR_SCHEMATIC_LAYOUTS = {
  ground: {
    corridorY: 138,
    corridorTracks: [
      { x1: 125, y1: 138, x2: 655, y2: 138 },
      { x1: 380, y1: 58, x2: 380, y2: 222 },
      { x1: 125, y1: 138, x2: 125, y2: 198 },
      { x1: 235, y1: 92, x2: 235, y2: 138 },
      { x1: 535, y1: 138, x2: 535, y2: 198 },
      { x1: 655, y1: 86, x2: 655, y2: 138 }
    ],
    emergencyZone: { x: 580, y: 38, width: 158, height: 112 },
    nodes: {
      'lift-ground': { x: 380, y: 58, w: 154, h: 46, kind: 'connector' },
      'general-enquiry': { x: 235, y: 84, w: 146, h: 46, kind: 'destination' },
      'main-reception': { x: 380, y: 222, w: 152, h: 46, kind: 'landmark' },
      registration: { x: 125, y: 204, w: 148, h: 48, kind: 'destination' },
      pharmacy: { x: 535, y: 204, w: 148, h: 48, kind: 'destination' },
      emergency: { x: 658, y: 90, w: 140, h: 50, kind: 'emergency' }
    }
  },
  first: {
    corridorY: 140,
    corridorTracks: [
      { x1: 95, y1: 140, x2: 660, y2: 140 },
      { x1: 230, y1: 64, x2: 230, y2: 140 },
      { x1: 335, y1: 140, x2: 335, y2: 216 },
      { x1: 440, y1: 64, x2: 440, y2: 140 },
      { x1: 545, y1: 140, x2: 545, y2: 216 },
      { x1: 655, y1: 64, x2: 655, y2: 140 }
    ],
    nodes: {
      'lift-first': { x: 95, y: 140, w: 138, h: 52, kind: 'connector' },
      'blood-lab': { x: 230, y: 64, w: 126, h: 50, kind: 'destination' },
      'x-ray': { x: 335, y: 216, w: 118, h: 50, kind: 'destination' },
      'ct-scan': { x: 440, y: 64, w: 118, h: 50, kind: 'destination' },
      'mri-scan': { x: 545, y: 216, w: 118, h: 50, kind: 'destination' },
      ultrasound: { x: 655, y: 64, w: 124, h: 50, kind: 'destination' }
    }
  },
  second: {
    corridorY: 140,
    corridorTracks: [
      { x1: 105, y1: 140, x2: 665, y2: 140 },
      { x1: 530, y1: 64, x2: 530, y2: 140 },
      { x1: 425, y1: 140, x2: 425, y2: 216 },
      { x1: 320, y1: 64, x2: 320, y2: 140 },
      { x1: 215, y1: 140, x2: 215, y2: 216 },
      { x1: 105, y1: 64, x2: 105, y2: 140 }
    ],
    nodes: {
      neurology: { x: 105, y: 64, w: 124, h: 50, kind: 'destination' },
      paediatrics: { x: 215, y: 216, w: 124, h: 50, kind: 'destination' },
      orthopaedics: { x: 320, y: 64, w: 124, h: 50, kind: 'destination' },
      'general-medicine': { x: 425, y: 216, w: 132, h: 50, kind: 'destination' },
      cardiology: { x: 530, y: 64, w: 124, h: 50, kind: 'destination' },
      'lift-second': { x: 665, y: 140, w: 136, h: 52, kind: 'connector' }
    }
  },
  third: {
    corridorY: 140,
    corridorTracks: [
      { x1: 105, y1: 140, x2: 440, y2: 140 },
      { x1: 440, y1: 62, x2: 440, y2: 218 },
      { x1: 440, y1: 62, x2: 565, y2: 62 },
      { x1: 440, y1: 140, x2: 565, y2: 140 },
      { x1: 440, y1: 218, x2: 565, y2: 218 }
    ],
    nodes: {
      'lift-third': { x: 105, y: 140, w: 136, h: 52, kind: 'connector' },
      'inpatient-reception': { x: 295, y: 140, w: 168, h: 54, kind: 'landmark' },
      'general-ward': { x: 565, y: 62, w: 158, h: 48, kind: 'assisted' },
      'private-ward': { x: 565, y: 140, w: 158, h: 48, kind: 'assisted' },
      icu: { x: 565, y: 218, w: 158, h: 48, kind: 'assisted' }
    }
  }
};

export function isMapEligibleResult(navResult) {
  if (!navResult) return false;
  const validStatus =
    navResult.status === 'found' ||
    navResult.status === 'staff_assisted' ||
    navResult.status === 'emergency';
  if (!validStatus) return false;
  if (navResult.destination?.policy === 'restricted') return false;
  return Array.isArray(navResult.routePlan?.path) && navResult.routePlan.path.length > 0;
}

export function getAllFloors(language = 'en') {
  return directory.floors.map((floor) => getFloorInfo(floor.id, language));
}

function getShortNodeLabel(nodeId, language) {
  const full = getGraphNodeLabel(nodeId, language);
  return full.split(' — ')[0].trim();
}

function getRoomBadge(nodeId) {
  const dest = DESTINATION_BY_ID.get(nodeId);
  return dest?.roomOrCounter || null;
}

function formatFloorBadgeNumber(floorId) {
  const level = FLOOR_BY_ID.get(floorId)?.level;
  if (level === 0) return 'G';
  if (typeof level === 'number') return String(level);
  return '?';
}

function buildFloorWalkInstruction({
  stageRole,
  floorId,
  entryNodeId,
  exitNodeId,
  navResult,
  language
}) {
  const floor = getFloorInfo(floorId, language);
  const entryName = getShortNodeLabel(entryNodeId, language);
  const exitName = getShortNodeLabel(exitNodeId, language);
  const destRoom = getRoomBadge(exitNodeId);
  const destLabel = destRoom ? `${exitName} (${destRoom})` : exitName;
  const isStaffAssisted = navResult.status === 'staff_assisted';

  if (stageRole === 'same-node') {
    if (language === 'te') {
      return `మీరు ఇప్పటికే ${floor.name} లోని ${destLabel} వద్ద ఉన్నారు.`;
    }
    if (language === 'hi') {
      return `आप पहले से ही ${floor.name} पर ${destLabel} के पास हैं।`;
    }
    return `You are already at ${destLabel} on the ${floor.name}.`;
  }

  if (stageRole === 'start-floor') {
    if (language === 'te') {
      return `${entryName} నుంచి హైలైట్ చేసిన కారిడార్ దారిలో వెళ్లి ${exitName} వద్దకు చేరుకోండి.`;
    }
    if (language === 'hi') {
      return `${entryName} से हाइलाइट किए गए कॉरिडोर मार्ग का अनुसरण करते हुए ${exitName} तक जाएं।`;
    }
    return `Start at ${entryName} and follow the highlighted corridor path to the ${exitName}.`;
  }

  // Only include a specific turn when verified in routePlan.arrival
  const verifiedTurn = navResult.routePlan?.arrival?.turn;
  const isEmergencyCorridor =
    navResult.routePlan?.arrival?.corridorTag === 'red-marked-emergency';

  if (stageRole === 'destination-floor') {
    if (isStaffAssisted) {
      if (language === 'te') {
        return `లిఫ్ట్ నుంచి బయటకు వచ్చి హైలైట్ చేసిన దారిలో నర్స్ స్టేషన్ వద్దకు వెళ్లండి; సిబ్బంది సహాయంతో ${destLabel} వద్దకు చేరుకోండి.`;
      }
      if (language === 'hi') {
        return `लिफ्ट से बाहर निकलकर हाइलाइट किए गए मार्ग से नर्स स्टेशन जाएं और स्टाफ की सहायता से ${destLabel} तक पहुंचें।`;
      }
      return `Exit the lift, follow the highlighted path to the Nurse Station, and proceed with staff assistance to ${destLabel}.`;
    }
    if (verifiedTurn === 'left') {
      if (language === 'te') {
        return `లిఫ్ట్ నుంచి బయటకు వచ్చి ఎడమవైపు ${floor.corridor} లోకి వెళ్లి ${destLabel} వద్దకు చేరుకోండి.`;
      }
      if (language === 'hi') {
        return `लिफ्ट से बाहर निकलकर बाईं ओर ${floor.corridor} में जाएं और ${destLabel} तक पहुंचें।`;
      }
      return `Exit the lift, turn left into the ${floor.corridor}, and follow the highlighted path to ${destLabel}.`;
    }
    if (verifiedTurn === 'right') {
      if (language === 'te') {
        return `లిఫ్ట్ నుంచి బయటకు వచ్చి కుడివైపు ${floor.corridor} లోకి వెళ్లి ${destLabel} వద్దకు చేరుకోండి.`;
      }
      if (language === 'hi') {
        return `लिफ्ट से बाहर निकलकर दाईं ओर ${floor.corridor} में जाएं और ${destLabel} तक पहुंचें।`;
      }
      return `Exit the lift, turn right into the ${floor.corridor}, and follow the highlighted path to ${destLabel}.`;
    }
    if (language === 'te') {
      return `లిఫ్ట్ నుంచి బయటకు వచ్చి హైలైట్ చేసిన కారిడార్‌లో ${destLabel} వద్దకు చేరుకోండి.`;
    }
    if (language === 'hi') {
      return `लिफ्ट से बाहर निकलकर हाइलाइट किए गए कॉरिडोर से ${destLabel} तक जाएं।`;
    }
    return `Exit the lift and follow the highlighted corridor path to ${destLabel}.`;
  }

  // Same-floor route
  if (isEmergencyCorridor) {
    if (language === 'te') {
      return `${entryName} నుంచి హైలైట్ చేసిన ఎరుపు ఎమర్జెన్సీ కారిడార్‌లో వెళ్లి ${destLabel} వద్దకు చేరుకోండి.`;
    }
    if (language === 'hi') {
      return `${entryName} से हाइलाइट किए गए लाल इमरजेंसी कॉरिडोर से होते हुए ${destLabel} तक जाएं।`;
    }
    return `From ${entryName}, follow the highlighted red-marked Emergency Corridor straight to ${destLabel}.`;
  }

  if (isStaffAssisted) {
    if (language === 'te') {
      return `${entryName} నుంచి హైలైట్ చేసిన దారిలో నర్స్ స్టేషన్ వద్దకు వెళ్లి సిబ్బంది సహాయంతో ${destLabel} వద్దకు చేరుకోండి.`;
    }
    if (language === 'hi') {
      return `${entryName} से हाइलाइट किए गए मार्ग से नर्स स्टेशन जाएं और स्टाफ की सहायता से ${destLabel} तक पहुंचें।`;
    }
    return `From ${entryName}, follow the highlighted path to the Nurse Station for staff-assisted access to ${destLabel}.`;
  }

  if (language === 'te') {
    return `${entryName} నుంచి హైలైట్ చేసిన దారిలో ${floor.corridor} ద్వారా ${destLabel} వద్దకు చేరుకోండి.`;
  }
  if (language === 'hi') {
    return `${entryName} से हाइलाइट किए गए मार्ग से ${floor.corridor} होते हुए ${destLabel} तक जाएं।`;
  }
  return `From ${entryName}, follow the highlighted path along the ${floor.corridor} to ${destLabel}.`;
}

function buildLiftInstruction({ fromFloor, toFloor, direction, toLevelNum, language }) {
  if (language === 'te') {
    const dirWord = direction === 'up' ? 'పైకి' : 'క్రిందికి';
    return `సెంట్రల్ లిఫ్ట్ లేదా మెట్లలో ${fromFloor.name} నుంచి ${dirWord} ${toFloor.name} (ఫ్లోర్ ${toLevelNum}) ఎంచుకుని బయటకు రండి.`;
  }
  if (language === 'hi') {
    const dirWord = direction === 'up' ? 'ऊपर' : 'नीचे';
    return `सेंट्रल लिफ्ट या सीढ़ियों से ${fromFloor.name} से ${dirWord} ${toFloor.name} (मंजिल ${toLevelNum}) चुनें और बाहर निकलें।`;
  }
  const dirWord = direction === 'up' ? 'up' : 'down';
  return `Enter the Central Lift or Staircase, go ${dirWord} to ${toFloor.name} (Floor ${toLevelNum}), and exit into the corridor.`;
}

/**
 * Project a calculated routePlan onto a specific floor, returning schematic nodes,
 * graph edges, highlighted route segments, and multi-floor transition metadata.
 */
export function buildFloorMapModel({
  floorId,
  navResult,
  language = 'en',
  overrideStartId = null,
  overrideEndId = null,
  overrideSegments = null
} = {}) {
  const layout = FLOOR_SCHEMATIC_LAYOUTS[floorId];
  if (!layout) {
    return { valid: false, reason: 'unknown-floor' };
  }

  if (!isMapEligibleResult(navResult)) {
    return { valid: false, reason: 'no-route' };
  }

  const path = navResult.routePlan.path;
  for (const id of path) {
    const graphNode = GRAPH_NODE_BY_ID.get(id);
    if (!graphNode || !FLOOR_SCHEMATIC_LAYOUTS[graphNode.floor]?.nodes?.[id]) {
      return { valid: false, reason: 'missing-node-layout' };
    }
  }

  const floor = getFloorInfo(floorId, language);
  const floorNodeIds = new Set(Object.keys(layout.nodes));
  const startId = overrideStartId || navResult.routePlan.startId;
  const endId = overrideEndId || navResult.routePlan.endId;

  const routeSegments = Array.isArray(overrideSegments)
    ? overrideSegments
    : (() => {
        const segs = [];
        for (let i = 0; i < path.length - 1; i += 1) {
          if (floorNodeIds.has(path[i]) && floorNodeIds.has(path[i + 1])) {
            segs.push({ from: path[i], to: path[i + 1] });
          }
        }
        return segs;
      })();

  const activeNodeSet = new Set();
  for (const seg of routeSegments) {
    activeNodeSet.add(seg.from);
    activeNodeSet.add(seg.to);
  }
  if (floorNodeIds.has(startId)) activeNodeSet.add(startId);
  if (floorNodeIds.has(endId)) activeNodeSet.add(endId);

  const nodesOnFloor = Object.entries(layout.nodes).map(([id, coords]) => ({
    id,
    ...coords,
    label: getShortNodeLabel(id, language),
    fullLabel: getGraphNodeLabel(id, language),
    roomBadge: getRoomBadge(id),
    isStart: id === startId,
    isEnd: id === endId,
    isOnRoute: activeNodeSet.has(id)
  }));

  const baseEdges = routeGraph.edges
    .filter(([a, b]) => floorNodeIds.has(a) && floorNodeIds.has(b))
    .map(([a, b]) => ({ from: a, to: b }));

  return {
    valid: true,
    floor,
    corridorY: layout.corridorY,
    corridorTracks: layout.corridorTracks,
    emergencyZone: layout.emergencyZone || null,
    nodes: nodesOnFloor,
    baseEdges,
    routeSegments,
    routeNodeIds: Array.from(activeNodeSet),
    isEmergency: Boolean(navResult.isUrgentEmergency || navResult.status === 'emergency'),
    isStaffAssisted: navResult.status === 'staff_assisted'
  };
}

/**
 * Dynamically generate ordered step-by-step journey stages from navResult.routePlan.path:
 *   - Same-floor: [floor-walk]
 *   - Multi-floor: [start-floor walk] -> [lift-transition] -> [destination-floor walk]
 * Never invents intermediate floors or directions not present in routePlan.path.
 */
export function buildJourneyPlan(navResult, language = 'en') {
  if (!isMapEligibleResult(navResult)) {
    return { valid: false, reason: 'no-route', stages: [] };
  }

  const path = navResult.routePlan.path;
  for (const id of path) {
    const graphNode = GRAPH_NODE_BY_ID.get(id);
    if (!graphNode || !FLOOR_SCHEMATIC_LAYOUTS[graphNode.floor]?.nodes?.[id]) {
      return { valid: false, reason: 'missing-node-layout', stages: [] };
    }
  }

  const startId = navResult.routePlan.startId;
  const endId = navResult.routePlan.endId;
  const startFloor = getFloorInfo(navResult.routePlan.startFloorId, language);
  const endFloor = getFloorInfo(navResult.routePlan.endFloorId, language);

  // Split path into contiguous floor segments without inventing extra stops
  const floorRuns = [];
  for (const nodeId of path) {
    const node = GRAPH_NODE_BY_ID.get(nodeId);
    const lastRun = floorRuns[floorRuns.length - 1];
    if (!lastRun || lastRun.floorId !== node.floor) {
      floorRuns.push({ floorId: node.floor, nodeIds: [nodeId] });
    } else {
      lastRun.nodeIds.push(nodeId);
    }
  }

  const stages = [];

  if (floorRuns.length === 1) {
    const run = floorRuns[0];
    const role = path.length === 1 ? 'same-node' : 'same-floor';
    const segs = [];
    for (let i = 0; i < run.nodeIds.length - 1; i += 1) {
      segs.push({ from: run.nodeIds[i], to: run.nodeIds[i + 1] });
    }
    const floorModel = buildFloorMapModel({
      floorId: run.floorId,
      navResult,
      language,
      overrideStartId: startId,
      overrideEndId: endId,
      overrideSegments: segs
    });
    stages.push({
      id: `walk-${run.floorId}`,
      type: 'floor-walk',
      role,
      floorId: run.floorId,
      floorName: getFloorInfo(run.floorId, language).name,
      entryNodeId: startId,
      exitNodeId: endId,
      mapModel: floorModel,
      instruction: buildFloorWalkInstruction({
        stageRole: role,
        floorId: run.floorId,
        entryNodeId: startId,
        exitNodeId: endId,
        navResult,
        language
      })
    });
  } else {
    // Multi-floor: Starting Floor -> Lift Transition -> Destination Floor
    const firstRun = floorRuns[0];
    const lastRun = floorRuns[floorRuns.length - 1];

    const startSegs = [];
    for (let i = 0; i < firstRun.nodeIds.length - 1; i += 1) {
      startSegs.push({ from: firstRun.nodeIds[i], to: firstRun.nodeIds[i + 1] });
    }
    const startExitId = firstRun.nodeIds[firstRun.nodeIds.length - 1];
    const startMapModel = buildFloorMapModel({
      floorId: firstRun.floorId,
      navResult,
      language,
      overrideStartId: firstRun.nodeIds[0],
      overrideEndId: startExitId,
      overrideSegments: startSegs
    });
    stages.push({
      id: `walk-start-${firstRun.floorId}`,
      type: 'floor-walk',
      role: 'start-floor',
      floorId: firstRun.floorId,
      floorName: startFloor.name,
      entryNodeId: firstRun.nodeIds[0],
      exitNodeId: startExitId,
      mapModel: startMapModel,
      instruction: buildFloorWalkInstruction({
        stageRole: 'start-floor',
        floorId: firstRun.floorId,
        entryNodeId: firstRun.nodeIds[0],
        exitNodeId: startExitId,
        navResult,
        language
      })
    });

    const direction = endFloor.level > startFloor.level ? 'up' : 'down';
    const toLevelNum = formatFloorBadgeNumber(lastRun.floorId);
    const fromLevelNum = formatFloorBadgeNumber(firstRun.floorId);
    stages.push({
      id: `lift-${firstRun.floorId}-to-${lastRun.floorId}`,
      type: 'lift-transition',
      role: 'lift-transition',
      fromFloorId: firstRun.floorId,
      fromFloorName: startFloor.name,
      fromLevelNum,
      toFloorId: lastRun.floorId,
      toFloorName: endFloor.name,
      toLevelNum,
      direction,
      instruction: buildLiftInstruction({
        fromFloor: startFloor,
        toFloor: endFloor,
        direction,
        toLevelNum,
        language
      })
    });

    const destSegs = [];
    for (let i = 0; i < lastRun.nodeIds.length - 1; i += 1) {
      destSegs.push({ from: lastRun.nodeIds[i], to: lastRun.nodeIds[i + 1] });
    }
    const destEntryId = lastRun.nodeIds[0];
    const destExitId = lastRun.nodeIds[lastRun.nodeIds.length - 1];
    const destMapModel = buildFloorMapModel({
      floorId: lastRun.floorId,
      navResult,
      language,
      overrideStartId: destEntryId,
      overrideEndId: destExitId,
      overrideSegments: destSegs
    });
    stages.push({
      id: `walk-dest-${lastRun.floorId}`,
      type: 'floor-walk',
      role: 'destination-floor',
      floorId: lastRun.floorId,
      floorName: endFloor.name,
      entryNodeId: destEntryId,
      exitNodeId: destExitId,
      mapModel: destMapModel,
      instruction: buildFloorWalkInstruction({
        stageRole: 'destination-floor',
        floorId: lastRun.floorId,
        entryNodeId: destEntryId,
        exitNodeId: destExitId,
        navResult,
        language
      })
    });
  }

  return {
    valid: true,
    startId,
    endId,
    startName: getShortNodeLabel(startId, language),
    endName: getShortNodeLabel(endId, language),
    endRoom: getRoomBadge(endId),
    startFloorName: startFloor.name,
    endFloorName: endFloor.name,
    isMultiFloor: floorRuns.length > 1,
    isEmergency: Boolean(navResult.isUrgentEmergency || navResult.status === 'emergency'),
    isStaffAssisted: navResult.status === 'staff_assisted',
    stages
  };
}
