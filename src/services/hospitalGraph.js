import directory from '../data/hospitalDirectory.json' with { type: 'json' };
import routeGraph from '../data/routeGraph.json' with { type: 'json' };
import routeData from '../data/routes.json' with { type: 'json' };

const FLOOR_BY_ID = new Map(directory.floors.map((floor) => [floor.id, floor]));
const DESTINATION_BY_ID = new Map(directory.destinations.map((dest) => [dest.id, dest]));
const GRAPH_NODE_BY_ID = new Map(routeGraph.nodes.map((node) => [node.id, node]));

const ADJACENCY = new Map();
for (const node of routeGraph.nodes) {
  ADJACENCY.set(node.id, []);
}
for (const [a, b] of routeGraph.edges) {
  if (ADJACENCY.has(a) && ADJACENCY.has(b)) {
    ADJACENCY.get(a).push(b);
    ADJACENCY.get(b).push(a);
  }
}

export function getGraphNodeLabel(nodeId, language = 'en') {
  const dest = DESTINATION_BY_ID.get(nodeId);
  if (dest) {
    return dest.name[language] || dest.name.en;
  }
  const graphNode = GRAPH_NODE_BY_ID.get(nodeId);
  if (graphNode?.name) {
    return graphNode.name[language] || graphNode.name.en;
  }
  return nodeId;
}

export function getFloorInfo(floorId, language = 'en') {
  const floor = FLOOR_BY_ID.get(floorId);
  if (!floor) {
    return { id: floorId, level: 0, name: floorId, corridor: '' };
  }
  return {
    id: floor.id,
    level: floor.level,
    name: floor.name[language] || floor.name.en,
    corridor: floor.corridor[language] || floor.corridor.en
  };
}

/**
 * Breadth-First Search (BFS) shortest path through the fictional hospital route graph.
 */
export function findShortestPath(startId, endId) {
  if (!ADJACENCY.has(startId) || !ADJACENCY.has(endId)) {
    return null;
  }
  if (startId === endId) {
    return [startId];
  }

  const queue = [[startId]];
  const visited = new Set([startId]);

  while (queue.length > 0) {
    const path = queue.shift();
    const current = path[path.length - 1];

    for (const neighbor of ADJACENCY.get(current) || []) {
      if (visited.has(neighbor)) continue;
      const nextPath = [...path, neighbor];
      if (neighbor === endId) {
        return nextPath;
      }
      visited.add(neighbor);
      queue.push(nextPath);
    }
  }

  return null;
}

function resolveVerifiedArrivalTurn(startId, endId, endFloorId, path, usesVerticalConnector) {
  // Only return turns that are explicitly verified in curated routes.json / hospital layout.
  if (usesVerticalConnector && endFloorId === 'first') {
    return 'right';
  }
  if (usesVerticalConnector && endFloorId === 'second') {
    return 'left';
  }
  if (endId === 'emergency' && (startId === 'main-reception' || path.includes('main-reception'))) {
    return 'right';
  }
  if (startId === 'main-reception' && endId === 'registration') {
    return 'left';
  }
  if (startId === 'main-reception' && endId === 'pharmacy') {
    return 'right';
  }
  return null;
}

function buildRoutePlanFromPath(startId, endId, path) {
  const startNode = GRAPH_NODE_BY_ID.get(startId);
  const endNode = GRAPH_NODE_BY_ID.get(endId);
  const startFloor = getFloorInfo(startNode.floor, 'en');
  const endFloor = getFloorInfo(endNode.floor, 'en');

  const mode =
    path.length === 1
      ? 'same-node'
      : startNode.floor === endNode.floor
        ? 'same-floor'
        : 'multi-floor';

  const usesVerticalConnector = path.some((id) => id.startsWith('lift-'));
  const verticalDirection =
    mode === 'multi-floor' ? (endFloor.level > startFloor.level ? 'up' : 'down') : null;

  return {
    startId,
    endId,
    path,
    mode,
    startFloorId: startNode.floor,
    endFloorId: endNode.floor,
    verticalDirection,
    usesVerticalConnector,
    landmarks: {
      passesMainReception: path.slice(1, -1).includes('main-reception'),
      passesGeneralEnquiry: startId === 'main-reception' && endNode.floor !== 'ground',
      nurseStationId: path.includes('inpatient-reception') ? 'inpatient-reception' : null
    },
    arrival: {
      corridorFloorId: endNode.floor,
      turn: resolveVerifiedArrivalTurn(startId, endId, endNode.floor, path, usesVerticalConnector),
      corridorTag: endId === 'emergency' ? 'red-marked-emergency' : null
    }
  };
}

function getLiftDirectionWord(fromLevel, toLevel, language) {
  const goingUp = toLevel > fromLevel;
  if (language === 'te') return goingUp ? 'పైకి' : 'కిందికి';
  if (language === 'hi') return goingUp ? 'ऊपर' : 'नीचे';
  return goingUp ? 'up' : 'down';
}

function getCorridorTurnStep(floorId, endLabel, language) {
  if (floorId === 'first') {
    if (language === 'te') {
      return `కుడివైపు డయాగ్నోస్టిక్స్ కారిడార్‌లోకి తిరిగి ${endLabel} వద్దకు వెళ్లండి.`;
    }
    if (language === 'hi') {
      return `दाईं ओर डायग्नोस्टिक्स कॉरिडोर में मुड़ें; आगे ${endLabel} है।`;
    }
    return `Turn right into the Diagnostics Corridor; ${endLabel} is ahead along the corridor.`;
  }

  if (floorId === 'second') {
    if (language === 'te') {
      return `ఎడమవైపు స్పెషలిస్ట్ కన్సల్టేషన్ కారిడార్‌లోకి తిరిగి ${endLabel} వద్దకు వెళ్లండి.`;
    }
    if (language === 'hi') {
      return `बाईं ओर विशेषज्ञ परामर्श कॉरिडोर में मुड़ें; आगे ${endLabel} है।`;
    }
    return `Turn left into the Specialist Consultation Corridor; ${endLabel} is ahead along the corridor.`;
  }

  if (language === 'te') {
    return `గ్రౌండ్ ఫ్లోర్ లాబీలోకి వెళ్లి ${endLabel} వద్దకు చేరుకోండి.`;
  }
  if (language === 'hi') {
    return `भूतल लॉबी में बाहर निकलें और ${endLabel} पर पहुंचें।`;
  }
  return `Exit into the Ground Floor lobby and proceed to ${endLabel}.`;
}

function buildStepsFromPlan(routePlan, language) {
  const { startId, endId, path, mode, startFloorId, endFloorId, landmarks, arrival } = routePlan;

  // Preserve the curated Main Reception routes when starting at Main Reception
  if (startId === 'main-reception' && routeData.routes[endId]?.steps?.[language]) {
    return routeData.routes[endId].steps[language];
  }

  const startLabel = getGraphNodeLabel(startId, language);
  const endLabel = getGraphNodeLabel(endId, language);
  const startFloor = getFloorInfo(startFloorId, language);
  const endFloor = getFloorInfo(endFloorId, language);

  if (mode === 'same-node') {
    if (language === 'te') {
      return [`మీరు ఇప్పటికే ${endLabel} (${endFloor.name}) వద్ద ఉన్నారు.`];
    }
    if (language === 'hi') {
      return [`आप पहले से ही ${endLabel} (${endFloor.name}) पर हैं।`];
    }
    return [`You are already at ${endLabel} (${endFloor.name}).`];
  }

  const steps = [];

  // Step 1: Starting location
  if (language === 'te') {
    steps.push(`${startFloor.name} లోని ${startLabel} వద్ద ప్రారంభించండి.`);
  } else if (language === 'hi') {
    steps.push(`${startFloor.name} पर ${startLabel} से शुरू करें।`);
  } else {
    steps.push(`Start at ${startLabel} on the ${startFloor.name}.`);
  }

  // Same-floor navigation
  if (mode === 'same-floor') {
    if (
      endId === 'emergency' &&
      landmarks.passesMainReception &&
      arrival.corridorTag === 'red-marked-emergency'
    ) {
      if (language === 'te') {
        steps.push('మెయిన్ రిసెప్షన్ దాటి కుడివైపున ఉన్న ఎరుపు రంగు ఎమర్జెన్సీ కారిడార్‌లోకి తిరగండి.');
        steps.push(`${endLabel} వద్దకు చేరుకుంటారు.`);
      } else if (language === 'hi') {
        steps.push('मुख्य रिसेप्शन से आगे बढ़ें और दाईं ओर लाल निशान वाले इमरजेंसी कॉरिडोर में मुड़ें।');
        steps.push(`${endLabel} पर पहुंचें।`);
      } else {
        steps.push('Continue past Main Reception and turn right into the red-marked Emergency Corridor.');
        steps.push(`Arrive at ${endLabel}.`);
      }
      return steps;
    }

    if (landmarks.passesMainReception) {
      if (language === 'te') {
        steps.push('మెయిన్ రిసెప్షన్ దాటి నేరుగా ముందుకు వెళ్లండి.');
      } else if (language === 'hi') {
        steps.push('मुख्य रिसेप्शन से आगे सीधे चलें।');
      } else {
        steps.push('Continue straight past Main Reception.');
      }
    } else if (language === 'te') {
      steps.push(`${startFloor.corridor} లో నేరుగా ముందుకు వెళ్లండి.`);
    } else if (language === 'hi') {
      steps.push(`${startFloor.corridor} में सीधे आगे बढ़ें।`);
    } else {
      steps.push(`Continue straight along the ${startFloor.corridor}.`);
    }

    if (landmarks.nurseStationId) {
      const nurseStation = getGraphNodeLabel(landmarks.nurseStationId, language);
      if (language === 'te') {
        steps.push(`${nurseStation} వద్ద సిబ్బంది సహాయంతో విజిటర్ గైడెన్స్ పొంది ${endLabel} కు వెళ్లండి.`);
      } else if (language === 'hi') {
        steps.push(`${nurseStation} पर स्टाफ से विजिटर मार्गदर्शन लेकर ${endLabel} जाएं।`);
      } else {
        steps.push(`Check in at ${nurseStation} for staff-assisted visitor guidance to ${endLabel}.`);
      }
    } else if (language === 'te') {
      steps.push(`${endLabel} వద్దకు చేరుకుంటారు.`);
    } else if (language === 'hi') {
      steps.push(`${endLabel} पर पहुंचें।`);
    } else {
      steps.push(`Arrive at ${endLabel}.`);
    }

    return steps;
  }

  // Multi-floor navigation via Central Lift & Staircase
  const liftOutIndex = path.findIndex((id) => id.startsWith('lift-'));
  const beforeLift = path.slice(1, liftOutIndex);

  if (beforeLift.includes('main-reception')) {
    if (language === 'te') {
      steps.push('మెయిన్ రిసెప్షన్ దాటి సెంట్రల్ లిఫ్ట్ & మెట్ల వద్దకు వెళ్లండి.');
    } else if (language === 'hi') {
      steps.push('मुख्य रिसेप्शन से आगे सेंट्रल लिफ्ट और सीढ़ियों तक जाएं।');
    } else {
      steps.push('Continue past Main Reception to the Central Lift & Staircase.');
    }
  } else if (beforeLift.length > 0) {
    if (language === 'te') {
      steps.push(`${startFloor.corridor} లో నేరుగా సెంట్రల్ లిఫ్ట్ & మెట్ల వద్దకు వెళ్లండి.`);
    } else if (language === 'hi') {
      steps.push(`${startFloor.corridor} में सीधे सेंट्रल लिफ्ट और सीढ़ियों तक जाएं।`);
    } else {
      steps.push(`Continue straight along the ${startFloor.corridor} to the Central Lift & Staircase.`);
    }
  } else if (language === 'te') {
    steps.push('సెంట్రల్ లిఫ్ట్ & మెట్ల వద్దకు వెళ్లండి.');
  } else if (language === 'hi') {
    steps.push('सेंट्रल लिफ्ट और सीढ़ियों तक जाएं।');
  } else {
    steps.push('Go to the Central Lift & Staircase.');
  }

  const directionWord = getLiftDirectionWord(startFloor.level, endFloor.level, language);
  if (language === 'te') {
    steps.push(`సెంట్రల్ లిఫ్ట్ లేదా మెట్ల ద్వారా ${directionWord} ${endFloor.name} కు వెళ్లండి.`);
  } else if (language === 'hi') {
    steps.push(`सेंट्रल लिफ्ट या सीढ़ियों से ${directionWord} ${endFloor.name} पर जाएं।`);
  } else {
    steps.push(`Take the Central Lift or Staircase ${directionWord} to the ${endFloor.name}.`);
  }

  if (landmarks.nurseStationId) {
    const nurseStation = getGraphNodeLabel(landmarks.nurseStationId, language);
    if (language === 'te') {
      steps.push(`${nurseStation} వద్ద ఆగి ${endLabel} కోసం సిబ్బంది సహాయంతో విజిటర్ గైడెన్స్ పొందండి.`);
    } else if (language === 'hi') {
      steps.push(`${nurseStation} पर रुकें और ${endLabel} के लिए स्टाफ की सहायता से विजिटर मार्गदर्शन प्राप्त करें।`);
    } else {
      steps.push(
        `Stop at ${nurseStation} and request staff-assisted visitor guidance for ${endLabel}.`
      );
    }
    return steps;
  }

  if (endId === 'emergency' && arrival.corridorTag === 'red-marked-emergency') {
    if (language === 'te') {
      steps.push(`బయటకు వచ్చి కుడివైపున ఉన్న ఎరుపు రంగు ఎమర్జెన్సీ కారిడార్‌లో ${endLabel} వద్దకు వెళ్లండి.`);
    } else if (language === 'hi') {
      steps.push(`बाहर निकलकर दाईं ओर लाल निशान वाले इमरजेंसी कॉरिडोर में ${endLabel} पर पहुंचें।`);
    } else {
      steps.push(`Exit and turn right into the red-marked Emergency Corridor to ${endLabel}.`);
    }
    return steps;
  }

  steps.push(getCorridorTurnStep(endFloorId, endLabel, language));
  return steps;
}

/**
 * Calculate both structured route metadata (routePlan) and localized written steps
 * from a single BFS pass.
 */
export function calculateRoute(startId = 'main-reception', endId, language = 'en') {
  if (!endId || endId === 'operation-theatre') {
    return { routePlan: null, steps: [] };
  }

  const path = findShortestPath(startId, endId);
  if (!path) {
    return { routePlan: null, steps: [] };
  }

  const routePlan = buildRoutePlanFromPath(startId, endId, path);
  const steps = buildStepsFromPlan(routePlan, language);
  return { routePlan, steps };
}

/**
 * Generate concise, landmark-focused, localized step-by-step directions
 * from any valid starting node to any valid non-restricted destination using BFS.
 */
export function generateRouteSteps(startId = 'main-reception', endId, language = 'en') {
  return calculateRoute(startId, endId, language).steps;
}
