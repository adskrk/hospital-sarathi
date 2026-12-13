import { describe, expect, it } from 'vitest';
import directory from '../../data/hospitalDirectory.json' with { type: 'json' };
import {
  FLOOR_SCHEMATIC_LAYOUTS,
  buildFloorMapModel,
  buildJourneyPlan,
  buildSegmentArrows,
  getAllFloors,
  isMapEligibleResult
} from '../indoorMapLayout.js';
import { resolveNavigation } from '../navigationEngine.js';

describe('Indoor Map Layout & Route Projection', () => {
  it('supports all four hospital floors in EN, TE, and HI', () => {
    const enFloors = getAllFloors('en');
    const teFloors = getAllFloors('te');
    const hiFloors = getAllFloors('hi');

    expect(enFloors.map((f) => f.id)).toEqual(['ground', 'first', 'second', 'third']);
    expect(teFloors).toHaveLength(4);
    expect(hiFloors).toHaveLength(4);
    expect(Object.keys(FLOOR_SCHEMATIC_LAYOUTS)).toEqual(['ground', 'first', 'second', 'third']);
  });

  it('rejects empty, unknown, clarification_needed, restricted, and help results from map rendering', () => {
    expect(isMapEligibleResult(null)).toBe(false);
    expect(isMapEligibleResult(resolveNavigation(''))).toBe(false);
    expect(isMapEligibleResult(resolveNavigation('Nonexistent Room 999'))).toBe(false);
    expect(isMapEligibleResult(resolveNavigation('scan centre'))).toBe(false);
    expect(isMapEligibleResult(resolveNavigation('Take me to Operation Theatre'))).toBe(false);
    expect(
      isMapEligibleResult({
        status: 'help',
        language: 'en',
        destination: null,
        routePlan: null,
        steps: []
      })
    ).toBe(false);
  });

  it('highlights same-floor routes with exact Start, Destination, and directed segments', () => {
    const navResult = resolveNavigation('Where is Pharmacy?', { language: 'en' });
    expect(isMapEligibleResult(navResult)).toBe(true);

    const model = buildFloorMapModel({ floorId: 'ground', navResult, language: 'en' });
    expect(model.valid).toBe(true);
    expect(model.routeSegments).toEqual([{ from: 'main-reception', to: 'pharmacy' }]);

    const startNode = model.nodes.find((n) => n.id === 'main-reception');
    const endNode = model.nodes.find((n) => n.id === 'pharmacy');
    expect(startNode?.isStart).toBe(true);
    expect(endNode?.isEnd).toBe(true);
    expect(endNode?.roomBadge).toBe('Counter 2');
  });

  it('projects multi-floor routes across floors with lift/stair transitions and excludes unrelated floors', () => {
    const navResult = resolveNavigation('Where is Blood Laboratory?', { language: 'en' });
    expect(navResult.routePlan.mode).toBe('multi-floor');

    // Ground floor (start): projects only Ground Floor segment to Central Lift
    const groundModel = buildFloorMapModel({ floorId: 'ground', navResult, language: 'en' });
    expect(groundModel.valid).toBe(true);
    expect(groundModel.routeSegments).toEqual([{ from: 'main-reception', to: 'lift-ground' }]);

    // First floor (destination): projects only First Floor segment and highlights Blood Lab
    const firstModel = buildFloorMapModel({ floorId: 'first', navResult, language: 'en' });
    expect(firstModel.valid).toBe(true);
    expect(firstModel.routeSegments).toEqual([{ from: 'lift-first', to: 'blood-lab' }]);
    expect(firstModel.nodes.find((n) => n.id === 'blood-lab')?.isEnd).toBe(true);

    // Second floor (unrelated): zero route segments
    const secondModel = buildFloorMapModel({ floorId: 'second', navResult, language: 'en' });
    expect(secondModel.valid).toBe(true);
    expect(secondModel.routeSegments).toEqual([]);
    expect(secondModel.routeNodeIds).toEqual([]);

    // Journey plan represents the lift transition cleanly as Stage 2
    const journey = buildJourneyPlan(navResult, 'en');
    expect(journey.stages[1]).toMatchObject({
      type: 'lift-transition',
      fromFloorId: 'ground',
      toFloorId: 'first',
      direction: 'up'
    });
  });

  it('updates map route cleanly on starting-location changes and clears stale highlighting on new queries', () => {
    const firstQuery = resolveNavigation('Where is Pharmacy?', {
      language: 'en',
      startingLocationId: 'main-reception'
    });
    const secondQuery = resolveNavigation('Where is Cardiology?', {
      language: 'en',
      startingLocationId: 'pharmacy'
    });

    const groundAfterSecond = buildFloorMapModel({
      floorId: 'ground',
      navResult: secondQuery,
      language: 'en'
    });
    expect(groundAfterSecond.nodes.find((n) => n.id === 'main-reception')?.isStart).toBe(false);
    expect(groundAfterSecond.nodes.find((n) => n.id === 'pharmacy')?.isStart).toBe(true);
    expect(groundAfterSecond.nodes.find((n) => n.id === 'pharmacy')?.isEnd).toBe(false);
    expect(groundAfterSecond.routeSegments).toEqual([{ from: 'pharmacy', to: 'lift-ground' }]);

    const secondAfterSecond = buildFloorMapModel({
      floorId: 'second',
      navResult: secondQuery,
      language: 'en'
    });
    expect(secondAfterSecond.nodes.find((n) => n.id === 'cardiology')?.isEnd).toBe(true);
    expect(firstQuery.routePlan.endId).not.toBe(secondQuery.routePlan.endId);
  });

  it('supports Telugu and Hindi localized labels and staff-assisted Third Floor routes', () => {
    const icuTe = resolveNavigation('ఐసీయూ ఎక్కడ ఉంది?', {
      language: 'te',
      startingLocationId: 'pharmacy'
    });
    expect(icuTe.status).toBe('staff_assisted');
    expect(isMapEligibleResult(icuTe)).toBe(true);

    const thirdTe = buildFloorMapModel({ floorId: 'third', navResult: icuTe, language: 'te' });
    expect(thirdTe.valid).toBe(true);
    expect(thirdTe.isStaffAssisted).toBe(true);
    expect(thirdTe.routeSegments).toEqual([
      { from: 'lift-third', to: 'inpatient-reception' },
      { from: 'inpatient-reception', to: 'icu' }
    ]);
    expect(thirdTe.nodes.find((n) => n.id === 'icu')?.label).toBe('ఐసియు (ICU)');
  });

  it('produces valid map models for all 17 routable destinations and gracefully handles missing map data', () => {
    const routable = directory.destinations.filter((d) => d.policy !== 'restricted');
    expect(routable).toHaveLength(17);

    for (const dest of routable) {
      const navResult = resolveNavigation(dest.name.en, { language: 'en' });
      expect(isMapEligibleResult(navResult)).toBe(true);
      const model = buildFloorMapModel({
        floorId: dest.floor,
        navResult,
        language: 'en'
      });
      expect(model.valid).toBe(true);
      expect(model.nodes.some((n) => n.id === dest.id && n.isEnd)).toBe(true);
    }

    const unknownFloor = buildFloorMapModel({
      floorId: 'basement',
      navResult: resolveNavigation('Where is Pharmacy?'),
      language: 'en'
    });
    expect(unknownFloor).toEqual({ valid: false, reason: 'unknown-floor' });

    const brokenPath = buildFloorMapModel({
      floorId: 'ground',
      navResult: {
        status: 'found',
        destination: { id: 'phantom', policy: 'public' },
        routePlan: { path: ['main-reception', 'phantom-node'] }
      },
      language: 'en'
    });
    expect(brokenPath).toEqual({ valid: false, reason: 'missing-node-layout' });
  });

  it('builds dynamic 3-stage journey for Main Reception -> Cardiology (Ground -> Lift 2 -> Second) without intermediate First Floor', () => {
    const navResult = resolveNavigation('Where is Cardiology?', { language: 'en' });
    const journey = buildJourneyPlan(navResult, 'en');

    expect(journey.valid).toBe(true);
    expect(journey.isMultiFloor).toBe(true);
    expect(journey.stages).toHaveLength(3);

    // Stage 1: Starting Floor (Ground)
    expect(journey.stages[0]).toMatchObject({
      type: 'floor-walk',
      role: 'start-floor',
      floorId: 'ground',
      entryNodeId: 'main-reception',
      exitNodeId: 'lift-ground'
    });
    expect(journey.stages[0].mapModel.routeSegments).toEqual([
      { from: 'main-reception', to: 'lift-ground' }
    ]);

    // Stage 2: Lift Transition directly to Second Floor (Floor 2)
    expect(journey.stages[1]).toMatchObject({
      type: 'lift-transition',
      fromFloorId: 'ground',
      toFloorId: 'second',
      toLevelNum: '2',
      direction: 'up'
    });

    // Stage 3: Destination Floor (Second)
    expect(journey.stages[2]).toMatchObject({
      type: 'floor-walk',
      role: 'destination-floor',
      floorId: 'second',
      entryNodeId: 'lift-second',
      exitNodeId: 'cardiology'
    });
    expect(journey.stages[2].mapModel.routeSegments).toEqual([
      { from: 'lift-second', to: 'cardiology' }
    ]);
    expect(journey.stages[2].instruction).toMatch(/turn left/i);
  });

  it('builds journeys for Blood Lab (Ground->1st), Pharmacy (same-floor), General Ward (Ground->3rd staff-assisted), and rejects OT', () => {
    // 1. Main Reception -> Blood Lab (Ground -> First)
    const blood = buildJourneyPlan(resolveNavigation('Where is Blood Laboratory?'), 'en');
    expect(blood.stages).toHaveLength(3);
    expect(blood.stages[1]).toMatchObject({ toFloorId: 'first', toLevelNum: '1', direction: 'up' });
    expect(blood.stages[2].mapModel.routeSegments).toEqual([
      { from: 'lift-first', to: 'blood-lab' }
    ]);

    // 2. Main Reception -> Pharmacy (same-floor)
    const pharmacy = buildJourneyPlan(resolveNavigation('Where is Pharmacy?'), 'en');
    expect(pharmacy.isMultiFloor).toBe(false);
    expect(pharmacy.stages).toHaveLength(1);
    expect(pharmacy.stages[0].role).toBe('same-floor');
    expect(pharmacy.stages[0].mapModel.routeSegments).toEqual([
      { from: 'main-reception', to: 'pharmacy' }
    ]);

    // 3. Main Reception -> General Ward (Ground -> Third, staff-assisted)
    const ward = buildJourneyPlan(resolveNavigation('Where is General Ward?'), 'en');
    expect(ward.isStaffAssisted).toBe(true);
    expect(ward.stages).toHaveLength(3);
    expect(ward.stages[1]).toMatchObject({ toFloorId: 'third', toLevelNum: '3', direction: 'up' });
    expect(ward.stages[2].mapModel.routeSegments).toEqual([
      { from: 'lift-third', to: 'inpatient-reception' },
      { from: 'inpatient-reception', to: 'general-ward' }
    ]);

    // 4. Restricted Operation Theatre -> no journey map
    const ot = buildJourneyPlan(resolveNavigation('Take me to Operation Theatre'), 'en');
    expect(ot.valid).toBe(false);
    expect(ot.stages).toEqual([]);
  });

  it('localizes journey stage instructions in Telugu and Hindi without untranslated English sentences', () => {
    const teJourney = buildJourneyPlan(
      resolveNavigation('కార్డియాలజీ ఎక్కడ ఉంది?', { language: 'te' }),
      'te'
    );
    expect(teJourney.valid).toBe(true);
    expect(teJourney.stages[0].instruction).toMatch(/[\u0C00-\u0C7F]/);
    expect(teJourney.stages[1].instruction).toMatch(/ఫ్లోర్ 2/);
    expect(teJourney.stages[2].instruction).toMatch(/[\u0C00-\u0C7F]/);

    const hiJourney = buildJourneyPlan(
      resolveNavigation('कार्डियोलॉजी कहाँ है?', { language: 'hi' }),
      'hi'
    );
    expect(hiJourney.valid).toBe(true);
    expect(hiJourney.stages[0].instruction).toMatch(/[\u0900-\u097F]/);
    expect(hiJourney.stages[1].instruction).toMatch(/मंजिल 2/);
    expect(hiJourney.stages[2].instruction).toMatch(/[\u0900-\u097F]/);
  });

  it('has zero overlapping blocks with >= 20px clearance on Ground Floor and all other floors', () => {
    for (const [floorId, layout] of Object.entries(FLOOR_SCHEMATIC_LAYOUTS)) {
      const entries = Object.entries(layout.nodes);
      for (let i = 0; i < entries.length; i += 1) {
        for (let j = i + 1; j < entries.length; j += 1) {
          const [idA, a] = entries[i];
          const [idB, b] = entries[j];
          const dx = Math.abs(a.x - b.x) - (a.w + b.w) / 2;
          const dy = Math.abs(a.y - b.y) - (a.h + b.h) / 2;
          const separated = dx >= 20 || dy >= 20;
          expect(separated, `${floorId}: ${idA} vs ${idB} overlap/too close`).toBe(true);
        }
      }
    }
  });

  it('aligns directional arrows strictly along route segments using atan2 without 45-degree corner tilt', () => {
    // Ground -> Second (Main Reception -> Cardiology)
    const cardioJourney = buildJourneyPlan(resolveNavigation('Where is Cardiology?'), 'en');
    const groundModel = cardioJourney.stages[0].mapModel;
    const gStart = groundModel.nodes.find((n) => n.id === 'main-reception');
    const gLift = groundModel.nodes.find((n) => n.id === 'lift-ground');
    const groundArrows = buildSegmentArrows(gStart, gLift, groundModel.corridorY);
    expect(groundArrows.length).toBeGreaterThan(0);
    expect(groundArrows[0].angle).toBe(-90);
    expect(groundArrows[0].x).toBe(380);

    const secondModel = cardioJourney.stages[2].mapModel;
    const sLift = secondModel.nodes.find((n) => n.id === 'lift-second');
    const sCardio = secondModel.nodes.find((n) => n.id === 'cardiology');
    const secondArrows = buildSegmentArrows(sLift, sCardio, secondModel.corridorY);
    expect(secondArrows.length).toBeGreaterThan(0);
    expect(Math.abs(secondArrows[0].angle)).toBe(180);

    // Ground -> First (Main Reception -> Blood Lab)
    const bloodJourney = buildJourneyPlan(resolveNavigation('Where is Blood Laboratory?'), 'en');
    const firstModel = bloodJourney.stages[2].mapModel;
    const fLift = firstModel.nodes.find((n) => n.id === 'lift-first');
    const fBlood = firstModel.nodes.find((n) => n.id === 'blood-lab');
    const firstArrows = buildSegmentArrows(fLift, fBlood, firstModel.corridorY);
    expect(firstArrows.length).toBeGreaterThan(0);
    expect(firstArrows[0].angle).toBe(0);

    // Same-floor (Main Reception -> Pharmacy)
    const pharmJourney = buildJourneyPlan(resolveNavigation('Where is Pharmacy?'), 'en');
    const pharmModel = pharmJourney.stages[0].mapModel;
    const pStart = pharmModel.nodes.find((n) => n.id === 'main-reception');
    const pEnd = pharmModel.nodes.find((n) => n.id === 'pharmacy');
    const pharmArrows = buildSegmentArrows(pStart, pEnd, pharmModel.corridorY);
    expect(pharmArrows.map((a) => a.angle)).toEqual([-90, 0, 90]);
  });
});

import { collapsePassThroughRooms } from '../indoorMapLayout.js';

describe('collapsePassThroughRooms', () => {
  it('drops plain rooms the route only walks past, keeping connectors, landmarks and endpoints', () => {
    const nodes = {
      lift: { kind: 'connector' },
      a: { kind: 'destination' },
      b: { kind: 'destination' },
      desk: { kind: 'landmark' },
      end: { kind: 'destination' }
    };
    const segs = [
      { from: 'lift', to: 'a' },
      { from: 'a', to: 'b' },
      { from: 'b', to: 'desk' },
      { from: 'desk', to: 'end' }
    ];
    expect(collapsePassThroughRooms(segs, nodes)).toEqual([
      { from: 'lift', to: 'desk' },
      { from: 'desk', to: 'end' }
    ]);
  });
});
