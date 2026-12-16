/**
 * SCRAP-LINK Pilot Simulators
 * Isolated behind clean interfaces so real IoT bin sensors, GPS telematics,
 * computer-vision sorting classifiers, and e-waste pricing APIs can be connected later.
 * Every simulated response is explicitly tagged with simulated: true.
 */

import type {
  AiSortSuggestionDTO,
  DeviceCondition,
  ElectronicsAssessmentDTO,
  MaterialCategory,
  RecoveryRoute,
  WasteType,
} from "./contracts";

// 1. Simulated IIIT Guwahati (Bongora) Campus Approach Route (works without Google Maps credentials)
export interface CampusRouteWaypoint {
  step: number;
  label: string;
  latitude: number;
  longitude: number;
  speedKmh: number;
}

export const IIITG_CAMPUS_CENTER = {
  latitude: 26.0812,
  longitude: 91.5619,
  label: "IIIT Guwahati, Bongora, Assam 781015",
};

export const DEMO_APPROACH_START = {
  latitude: 26.0912,
  longitude: 91.5715,
  label: "Bongora Airport Road (NH-17 Approach)",
};

export const GUWAHATI_CAMPUS_ROUTE: CampusRouteWaypoint[] = [
  { step: 0, label: "Bongora Airport Road Approach (Near LGBI Airport)", latitude: 26.0912, longitude: 91.5715, speedKmh: 28.0 },
  { step: 1, label: "Bongora Junction → IIITG Road", latitude: 26.0872, longitude: 91.5672, speedKmh: 24.0 },
  { step: 2, label: "IIIT Guwahati Main Gate (Bongora)", latitude: 26.0835, longitude: 91.5632, speedKmh: 15.0 },
  { step: 3, label: "Central Campus Canteen Spine", latitude: 26.0815, longitude: 91.5618, speedKmh: 12.0 },
  { step: 4, label: "Hostel A — Smart Bin SB-01", latitude: 26.08042, longitude: 91.56098, speedKmh: 8.0 },
  { step: 5, label: "Hostel B Utility Lane", latitude: 26.0796, longitude: 91.5624, speedKmh: 12.0 },
  { step: 6, label: "Campus Sorting Point (MRF)", latitude: 26.0823, longitude: 91.5602, speedKmh: 10.0 },
];

export function getNextSimulatedWaypoint(currentStep: number): CampusRouteWaypoint {
  const nextIdx = (currentStep + 1) % GUWAHATI_CAMPUS_ROUTE.length;
  return GUWAHATI_CAMPUS_ROUTE[nextIdx];
}

// 2. Simulated AI Material Classifier
export interface AiClassifierInput {
  pickupWasteType: WasteType;
  notes?: string | null;
  visualHint?: string | null;
}

export function simulateAiMaterialClassification(input: AiClassifierInput): AiSortSuggestionDTO {
  const text = `${input.pickupWasteType} ${input.notes ?? ""} ${input.visualHint ?? ""}`.toLowerCase();

  let suggestedCategory: MaterialCategory = "mixed";
  let confidence = 0.78;
  let rationale = "Defaulted to mixed recyclables based on general load description.";

  if (text.includes("pet") || text.includes("bottle") || text.includes("plastic")) {
    suggestedCategory = "PET";
    confidence = 0.94;
    rationale = "Detected clear beverage bottles / PET polymer indicators in load metadata.";
  } else if (text.includes("cardboard") || text.includes("carton") || text.includes("box") || text.includes("paper")) {
    suggestedCategory = "cardboard";
    confidence = 0.91;
    rationale = "Detected corrugated carton / packaging fibre indicators.";
  } else if (
    text.includes("laptop") ||
    text.includes("monitor") ||
    text.includes("electronic") ||
    text.includes("e-waste") ||
    text.includes("switch") ||
    text.includes("printer") ||
    text.includes("phone")
  ) {
    suggestedCategory = "electronics";
    confidence = 0.92;
    rationale = "Detected IT/electronics keywords requiring e-waste stream handling.";
  } else if (text.includes("metal") || text.includes("aluminium") || text.includes("steel") || text.includes("can")) {
    suggestedCategory = "metal";
    confidence = 0.89;
    rationale = "Detected metallic scrap / beverage can indicators.";
  } else if (text.includes("glass")) {
    suggestedCategory = "glass";
    confidence = 0.87;
    rationale = "Detected glass container indicators.";
  }

  return {
    suggestedCategory,
    confidence,
    rationale,
    simulated: true,
    label: "Simulated AI Suggestion (Requires human confirmation)",
  };
}

// 3. Electronics Indicative Valuation & Recovery Route Engine
export interface ElectronicsReferenceRow {
  device_model: string;
  normalized_model: string;
  category: string;
  base_min_paise: number;
  base_max_paise: number;
  notes: string | null;
}

const CONDITION_MULTIPLIERS: Record<
  DeviceCondition,
  { factor: number; route: RecoveryRoute; rationale: string }
> = {
  working: {
    factor: 1.0,
    route: "reuse",
    rationale: "Device powers on and functions normally; prioritise direct campus/NGO reuse.",
  },
  minor_fault: {
    factor: 0.7,
    route: "refurbishment",
    rationale: "Minor repairable fault (battery, RAM, charger, or port); economical to refurbish.",
  },
  major_fault: {
    factor: 0.35,
    route: "parts_recovery",
    rationale: "Major component failure; harvest working display, storage, or chassis parts.",
  },
  damaged: {
    factor: 0.2,
    route: "parts_recovery",
    rationale: "Physical damage limits refurbishment; recover intact assemblies before recycling.",
  },
  scrap: {
    factor: 0.08,
    route: "recycling",
    rationale: "End-of-life unit; route to authorised e-waste recycler for PCB and metal recovery.",
  },
};

export function evaluateElectronicsDevice(
  deviceModel: string,
  condition: DeviceCondition,
  catalogue: ElectronicsReferenceRow[]
): ElectronicsAssessmentDTO {
  const normalized = deviceModel.trim().toLowerCase();
  const rule = CONDITION_MULTIPLIERS[condition];

  const matched =
    catalogue.find((item) => item.normalized_model === normalized) ||
    catalogue.find(
      (item) =>
        normalized.includes(item.normalized_model) ||
        item.normalized_model.includes(normalized)
    );

  if (!matched) {
    return {
      deviceModel: deviceModel.trim(),
      condition,
      estimateAvailable: false,
      message: "estimate unavailable",
      indicativeRangePaise: null,
      suggestedRoute: rule.route,
      rationale: `${rule.rationale} No seeded reference price found for "${deviceModel.trim()}".`,
      matchedCatalogueModel: null,
      indicativeNotice: "Indicative pilot assessment only — not a binding valuation.",
      simulated: true,
    };
  }

  const minPaise = Math.round((matched.base_min_paise * rule.factor) / 100) * 100;
  const maxPaise = Math.round((matched.base_max_paise * rule.factor) / 100) * 100;

  return {
    deviceModel: deviceModel.trim(),
    condition,
    estimateAvailable: true,
    message: "Indicative estimate generated from campus reference catalogue.",
    indicativeRangePaise: { min: minPaise, max: maxPaise },
    suggestedRoute: rule.route,
    rationale: `${rule.rationale}${matched.notes ? ` (${matched.notes})` : ""}`,
    matchedCatalogueModel: matched.device_model,
    indicativeNotice: "Indicative pilot estimate only — final value determined upon inspection.",
    simulated: true,
  };
}
