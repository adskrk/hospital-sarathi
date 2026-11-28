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

function getLiftDirectionWord(fromLevel, toLevel, language) {
  const goingUp = toLevel > fromLevel;
  if (language === 'te') return goingUp ? 'పైకి' : 'కిందికి';
  if (language === 'hi') return goingUp ? 'ऊपर' : 'नीचे';
  return goingUp ? 'up' : 'down';
}

function formatNodeList(nodeIds, language) {
  const names = nodeIds.map((id) => getGraphNodeLabel(id, language));
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  const joinWord = language === 'te' ? ' మరియు ' : language === 'hi' ? ' और ' : ', and ';
  return `${names.slice(0, -1).join(', ')}${joinWord}${names[names.length - 1]}`;
}

/**
 * Generate consistent, localized step-by-step directions from any valid
 * starting node to any valid non-restricted destination using BFS.
 */
export function generateRouteSteps(startId = 'main-reception', endId, language = 'en') {
  if (!endId || endId === 'operation-theatre') {
    return [];
  }

  // Preserve the curated Main Reception routes when starting at Main Reception
  if (startId === 'main-reception' && routeData.routes[endId]?.steps?.[language]) {
    return routeData.routes[endId].steps[language];
  }

  const path = findShortestPath(startId, endId);
  if (!path) {
    return [];
  }

  const startNode = GRAPH_NODE_BY_ID.get(startId);
  const endNode = GRAPH_NODE_BY_ID.get(endId);
  const startLabel = getGraphNodeLabel(startId, language);
  const endLabel = getGraphNodeLabel(endId, language);
  const startFloor = getFloorInfo(startNode.floor, language);
  const endFloor = getFloorInfo(endNode.floor, language);

  if (path.length === 1) {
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
  if (startNode.floor === endNode.floor) {
    const intermediate = path.slice(1, -1).filter((id) => !id.startsWith('lift-'));
    if (intermediate.length > 0) {
      const via = formatNodeList(intermediate, language);
      if (language === 'te') {
        steps.push(`${startFloor.corridor} గుండా ${via} దాటి ముందుకు నడవండి.`);
      } else if (language === 'hi') {
        steps.push(`${startFloor.corridor} में ${via} से आगे बढ़ें।`);
      } else {
        steps.push(`Walk along the ${startFloor.corridor} past ${via}.`);
      }
    } else if (language === 'te') {
      steps.push(`${startFloor.corridor} వైపు ముందుకు నడవండి.`);
    } else if (language === 'hi') {
      steps.push(`${startFloor.corridor} की ओर आगे बढ़ें।`);
    } else {
      steps.push(`Walk along the ${startFloor.corridor}.`);
    }

    if (endNode.floor === 'third') {
      const nurseStation = getGraphNodeLabel('inpatient-reception', language);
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
  const liftInIndex = path.findLastIndex((id) => id.startsWith('lift-'));
  const beforeLift = path.slice(1, liftOutIndex);
  const afterLift = path.slice(liftInIndex + 1, -1);

  if (beforeLift.length > 0) {
    const viaStart = formatNodeList(beforeLift, language);
    if (language === 'te') {
      steps.push(`${startFloor.corridor} గుండా ${viaStart} దాటి సెంట్రల్ లిఫ్ట్ & మెట్ల వద్దకు వెళ్లండి.`);
    } else if (language === 'hi') {
      steps.push(`${startFloor.corridor} में ${viaStart} से आगे बढ़ते हुए सेंट्रल लिफ्ट और सीढ़ियों तक जाएं।`);
    } else {
      steps.push(`Walk along the ${startFloor.corridor} past ${viaStart} to the Central Lift & Staircase.`);
    }
  } else if (language === 'te') {
    steps.push(`${startFloor.name} లోని సెంట్రల్ లిఫ్ట్ & మెట్ల వద్దకు వెళ్లండి.`);
  } else if (language === 'hi') {
    steps.push(`${startFloor.name} पर सेंट्रल लिफ्ट और सीढ़ियों तक जाएं।`);
  } else {
    steps.push(`Walk to the Central Lift & Staircase on the ${startFloor.name}.`);
  }

  const directionWord = getLiftDirectionWord(startFloor.level, endFloor.level, language);
  if (language === 'te') {
    steps.push(`సెంట్రల్ లిఫ్ట్ లేదా మెట్ల ద్వారా ${directionWord} ${endFloor.name} (${endFloor.corridor}) కు వెళ్లండి.`);
  } else if (language === 'hi') {
    steps.push(`सेंट्रल लिफ्ट या सीढ़ियों से ${directionWord} ${endFloor.name} (${endFloor.corridor}) पर जाएं।`);
  } else {
    steps.push(`Take the Central Lift or Staircase ${directionWord} to the ${endFloor.name} (${endFloor.corridor}).`);
  }

  if (endNode.floor === 'third') {
    const nurseStation = getGraphNodeLabel('inpatient-reception', language);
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

  if (afterLift.length > 0) {
    const viaEnd = formatNodeList(afterLift, language);
    if (language === 'te') {
      steps.push(`బయటకు వచ్చి ${endFloor.corridor} లో ${viaEnd} దాటి ${endLabel} వద్దకు చేరుకోండి.`);
    } else if (language === 'hi') {
      steps.push(`बाहर निकलकर ${endFloor.corridor} में ${viaEnd} से आगे बढ़ें और ${endLabel} पर पहुंचें।`);
    } else {
      steps.push(`Exit into the ${endFloor.corridor}, continue past ${viaEnd}, and arrive at ${endLabel}.`);
    }
  } else if (language === 'te') {
    steps.push(`బయటకు వచ్చి ${endFloor.corridor} లో ${endLabel} వద్దకు చేరుకోండి.`);
  } else if (language === 'hi') {
    steps.push(`बाहर निकलकर ${endFloor.corridor} में ${endLabel} पर पहुंचें।`);
  } else {
    steps.push(`Exit into the ${endFloor.corridor} and proceed to ${endLabel}.`);
  }

  return steps;
}
