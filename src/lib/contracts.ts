/**
 * SCRAP-LINK Shared API Contract & Domain Types
 * Used by both Next.js App Router API routes and Frontend components.
 */

export type Role = "requester" | "operator" | "collector" | "sorting_staff" | "buyer";

export type WasteType = "PET" | "cardboard" | "electronics" | "metal" | "glass" | "organic" | "mixed";

export type MaterialCategory = "PET" | "cardboard" | "electronics" | "metal" | "glass" | "organic" | "mixed" | "reject";

export type PickupStatus =
  | "requested"
  | "assigned"
  | "en_route"
  | "collected"
  | "cancelled"
  | "skipped"
  | "failed";

export type PickupSource = "manual" | "smart_bin";
export type BinArmState = "armed" | "triggered" | "awaiting_reset" | "needs_check";
export type ScanCategory = "PET" | "cardboard" | "electronics" | "metal" | "glass" | "organic" | "mixed" | "unknown";

export type BatchType = "sellable" | "reject";
export type QualityGrade = "A" | "B" | "C" | "reject";
export type BatchStatus = "available" | "reserved" | "handed_over" | "sold" | "reject_logged";
export type OfferStatus = "pending" | "declined" | "accepted" | "closed";
export type HandoverStatus = "pending_confirmation" | "completed" | "cancelled";
export type PaymentStatus = "pending" | "settled";

export type DeviceCondition = "working" | "minor_fault" | "major_fault" | "damaged" | "scrap";
export type RecoveryRoute = "reuse" | "refurbishment" | "parts_recovery" | "recycling";

export interface ApiErrorResponse {
  error: string;
  code:
    | "VALIDATION_ERROR"
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "CONFLICT"
    | "INVALID_TRANSITION"
    | "INTERNAL_ERROR";
  fieldErrors?: Record<string, string>;
}

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: Role;
  campusId: string;
  campusName: string;
  serviceArea: string;
  department: string | null;
  buyerProfileId: string | null;
  isDemo: boolean;
  aiSegregationAccess?: boolean;
  serviceLocationId?: string | null;
  serviceLocationName?: string | null;
}

export interface CampusLocationDTO {
  id: string;
  campusId: string;
  name: string;
  locationType: "hostel" | "canteen" | "academic" | "sorting_center" | "gate";
  address: string;
  latitude: number;
  longitude: number;
  active: boolean;
  isDemoPin?: boolean;
  accessInstructions?: string | null;
}

export interface PickupDTO {
  id: string;
  campusId: string;
  locationId: string;
  locationName: string;
  locationType: string;
  locationAddress: string;
  locationLatitude?: number;
  locationLongitude?: number;
  destinationLat?: number;
  destinationLng?: number;
  accessInstructions?: string | null;
  plannedDistanceKm?: number | null;
  plannedDurationSec?: number | null;
  collectorDemoStart?: {
    lat: number;
    lng: number;
    label: string;
  } | null;
  demoPlayback?: {
    progressMeters: number;
    currentLat: number | null;
    currentLng: number | null;
    speedKmh: number;
    arrived: boolean;
    updatedAt: string | null;
  };
  requesterId: string;
  requesterName: string;
  source: PickupSource;
  sourceBinId: string | null;
  sourceBinCode?: string | null;
  sourceBinLabel?: string | null;
  detectedWeightKg: number | null;
  thresholdKg: number | null;
  scanSummary: string | null;
  scanStatus: "available" | "pending" | "unavailable" | null;
  lastScanAt?: string | null;
  hasUncertainScan?: boolean;
  alertTriggeredAt: string | null;
  wasteType: WasteType;
  estimatedWeightKg: number;
  collectedWeightKg: number | null;
  preferredSlot: string;
  scheduledDate: string;
  isScheduled: boolean;
  notes: string | null;
  status: PickupStatus;
  failureReason: string | null;
  activeAssignment: {
    id: string;
    collectorId: string;
    collectorName: string;
    assignedAt: string;
    notes: string | null;
  } | null;
  batchedWeightKg?: number;
  remainingWeightKg?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PickupDetailDTO extends PickupDTO {
  assignments: Array<{
    id: string;
    collectorId: string;
    collectorName: string;
    assignedByName: string;
    status: string;
    notes: string | null;
    assignedAt: string;
    endedAt: string | null;
  }>;
  statusHistory: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    changedByName: string;
    reason: string | null;
    createdAt: string;
  }>;
  batches: MaterialBatchDTO[];
}

export interface MaterialBatchDTO {
  id: string;
  campusId: string;
  pickupId: string;
  locationName?: string;
  sortedBy: string;
  sortedByName?: string;
  batchType: BatchType;
  materialCategory: MaterialCategory;
  aiSuggestedCategory: string | null;
  aiConfidence: number | null;
  aiSimulated: boolean;
  aiCorrected: boolean;
  netWeightKg: number;
  qualityGrade: QualityGrade;
  contaminationPct: number;
  sortingLocation: string;
  sortedAt: string;
  status: BatchStatus;
  reservedByBuyerId: string | null;
  reservedByBuyerName?: string | null;
  reservedAt: string | null;
  handoverId?: string | null;
  offersCount?: number;
  createdAt: string;
}

/**
 * Buyer-safe offer DTO: intentionally omits requester contact details and private pickup notes.
 */
export interface OfferDTO {
  id: string;
  batchId: string;
  buyerId: string;
  buyerOrganizationName: string;
  status: OfferStatus;
  matchReasons: string[];
  proposedAmountPaise: number;
  respondedAt: string | null;
  createdAt: string;
  batch: {
    id: string;
    materialCategory: MaterialCategory;
    netWeightKg: number;
    qualityGrade: QualityGrade;
    contaminationPct: number;
    sortingLocation: string;
    pickupArea: string;
    status: BatchStatus;
    sortedAt: string;
  };
  handoverId: string | null;
}

export interface HandoverDTO {
  id: string;
  campusId: string;
  batchId: string;
  offerId: string;
  materialCategory: MaterialCategory;
  qualityGrade: QualityGrade;
  contaminationPct: number;
  sortingLocation: string;
  senderOperatorId: string | null;
  senderOperatorName: string | null;
  buyerId: string;
  buyerOrganizationName: string;
  measuredWeightKg: number;
  finalWeightKg: number;
  agreedAmountPaise: number;
  operatorConfirmed: boolean;
  operatorConfirmedAt: string | null;
  buyerConfirmed: boolean;
  buyerConfirmedAt: string | null;
  detailsVersion: number;
  handoverAt: string | null;
  status: HandoverStatus;
  transaction: TransactionDTO | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionDTO {
  id: string;
  campusId: string;
  handoverId: string;
  batchId: string;
  buyerId: string;
  buyerOrganizationName?: string;
  materialCategory?: string;
  finalWeightKg: number;
  agreedAmountPaise: number;
  paymentStatus: PaymentStatus;
  settledBy: string | null;
  settledAt: string | null;
  settlementReference: string | null;
  createdAt: string;
}

export interface LedgerEntryDTO {
  id: string;
  campusId: string;
  userId: string;
  transactionId: string | null;
  entryType: "requester_credit" | "collector_earning" | "buyer_payable" | "campus_revenue";
  amountPaise: number;
  description: string;
  status: PaymentStatus;
  createdAt: string;
}

export interface SmartBinDTO {
  id: string;
  campusId: string;
  locationId: string;
  locationName: string;
  latitude: number;
  longitude: number;
  code: string;
  deviceId: string;
  label: string;
  wasteStream: string;
  capacityKg: number;
  currentWeightKg: number;
  pickupThresholdKg: number;
  resetThresholdKg: number;
  stabilityWindowReadings: number;
  consecutiveAboveThreshold: number;
  deviceStatus: "online" | "offline" | "maintenance";
  scannerStatus: "online" | "offline";
  armState: BinArmState;
  preferredCollectorId: string | null;
  preferredCollectorName: string | null;
  currentFillPct: number | null;
  alertActive: boolean;
  isStale: boolean;
  minutesSinceUpdate: number;
  lastReadingAt: string;
  lastCollectedAt: string | null;
  scanSummary: string;
  scanStatus: "available" | "pending" | "unavailable";
  recentScansCount: number;
  activePickup: {
    id: string;
    status: PickupStatus;
    assignedCollectorName: string | null;
    detectedWeightKg: number | null;
  } | null;
  isSimulated: boolean;
}

export interface NotificationDTO {
  id: string;
  campusId: string;
  userId: string;
  pickupId: string | null;
  binId: string | null;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface VehicleLocationDTO {
  id: string;
  collectorId: string;
  collectorName: string;
  vehicleCode: string;
  latitude: number;
  longitude: number;
  speedKmh: number;
  headingLabel: string;
  routeStep: number;
  isSimulated: boolean;
  recordedAt: string;
}

export interface ElectronicsAssessmentDTO {
  deviceModel: string;
  condition: DeviceCondition;
  estimateAvailable: boolean;
  message: string;
  indicativeRangePaise: { min: number; max: number } | null;
  suggestedRoute: RecoveryRoute;
  rationale: string;
  matchedCatalogueModel: string | null;
  indicativeNotice: string;
  simulated: boolean;
}

export interface AiSortSuggestionDTO {
  suggestedCategory: MaterialCategory;
  confidence: number;
  rationale: string;
  simulated: true;
  label: string;
}

export function formatINR(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function formatKg(kg: number | string | null | undefined): string {
  if (kg === null || kg === undefined) return "—";
  const num = typeof kg === "string" ? Number(kg) : kg;
  if (Number.isNaN(num)) return "—";
  return `${num.toFixed(num % 1 === 0 ? 1 : 2)} kg`;
}

export function formatIST(isoString: string | null | undefined): string {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "—";
  return (
    new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(date) + " IST"
  );
}
