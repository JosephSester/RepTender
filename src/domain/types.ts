export type Sex = 'male' | 'female' | 'unknown';
export type Origin = 'captive_bred' | 'wild_caught' | 'unknown';

/** How a gene is carried: shown, carried (optionally a chance like 66%), or maybe carried. */
export type GeneLevel = 'visual' | 'het' | 'possible_het';

export interface Gene {
  name: string;
  level: GeneLevel;
  /** Whole number 1–99, only with level 'het': "66% het". */
  percent?: number;
}

export interface ParentRef {
  name?: string;
  morph?: string;
  genes?: Gene[];
  /** A photo on this phone only, never shared. */
  photoId?: string;
  petId?: string;
}

export interface HabitatTargets {
  warmMinC?: number;
  warmMaxC?: number;
  coolMinC?: number;
  coolMaxC?: number;
  humidityMin?: number;
  humidityMax?: number;
}

interface Timestamps {
  createdAt: string;
  updatedAt: string;
}

export interface Pet extends Timestamps {
  id: string;
  name: string;
  photoId?: string;
  species: string;
  morph?: string;
  /** Absent = never set; [] = emptied by the user (see the genetics spec, "Sharing"). */
  genes?: Gene[];
  sex: Sex;
  birthDate?: string; // yyyy-MM-dd
  birthDateApprox: boolean;
  description?: string;
  origin: Origin;
  acquiredFrom?: string;
  acquiredDate?: string; // yyyy-MM-dd
  pricePaid?: number;
  sire?: ParentRef;
  dam?: ParentRef;
  feedingIntervalDays: number;
  usualFoodItem?: string;
  usualQuantity: number;
  usualFeedTime?: string; // HH:mm
  enclosureLabel?: string;
  habitatTargets: HabitatTargets;
  nextFeedingOverride?: string; // ISO datetime
  /** yyyy-MM-dd. Set by Mark "in blue" (spec §5.7), cleared when the next shed is logged. */
  inBlueSince?: string;
  archivedAt?: string;
}

export type FeedingOutcome = 'ate' | 'refused';

export interface Feeding extends Timestamps {
  id: string;
  petId: string;
  at: string; // ISO datetime
  foodItem: string;
  quantity: number;
  outcome: FeedingOutcome;
  notes?: string;
}

export interface Regurgitation extends Timestamps {
  id: string;
  petId: string;
  at: string; // ISO datetime it was found
  feedingId: string;
  pushBackDays?: number;
  notes?: string;
}

export type PoopKind = 'normal' | 'runny' | 'urate_only' | 'abnormal';

export interface Poop extends Timestamps {
  id: string;
  petId: string;
  at: string; // ISO datetime
  kind: PoopKind;
  notes?: string;
}

export type ShedQuality = 'complete' | 'partial' | 'stuck';

export interface Shed extends Timestamps {
  id: string;
  petId: string;
  date: string; // yyyy-MM-dd
  inBlueDate?: string; // yyyy-MM-dd
  quality: ShedQuality;
  notes?: string;
}

/** At least one of weightG / lengthMm is set. Canonical units: grams and millimetres. */
export interface Measurement extends Timestamps {
  id: string;
  petId: string;
  date: string; // yyyy-MM-dd
  weightG?: number;
  lengthMm?: number;
}

/** At least one value is set. Canonical unit: °C. */
export interface HabitatReading extends Timestamps {
  id: string;
  petId: string;
  at: string; // ISO datetime
  warmC?: number;
  coolC?: number;
  humidityPct?: number;
}

export interface CareTask extends Timestamps {
  id: string;
  /** Empty means the task is for all pets. */
  petId?: string;
  name: string;
  intervalDays: number;
  timeOfDay?: string; // HH:mm
  archivedAt?: string;
}

export interface CareCompletion extends Timestamps {
  id: string;
  taskId: string;
  at: string; // ISO datetime
}

export interface VetVisit extends Timestamps {
  id: string;
  petId: string;
  date: string; // yyyy-MM-dd
  clinic?: string;
  vet?: string;
  phone?: string;
  reason?: string;
  notes?: string;
  cost?: number;
  photoIds: string[];
  nextAppointment?: string; // ISO datetime
}

export interface Note extends Timestamps {
  id: string;
  petId: string;
  at: string; // ISO datetime
  text: string;
}

export interface Photo extends Timestamps {
  id: string;
  blob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
}

export interface FoodItem extends Timestamps {
  id: string;
  name: string;
  isCustom: boolean;
}

export type ThemePref = 'light' | 'dark' | 'auto';
export type TempUnit = 'F' | 'C';
export type WeightUnit = 'g' | 'oz' | 'lb';
export type LengthUnit = 'in' | 'cm';

export interface Settings {
  id: 'settings';
  theme: ThemePref;
  tempUnit: TempUnit;
  weightUnit: WeightUnit;
  lengthUnit: LengthUnit;
  lastBackupAt?: string;
  /** This phone's id on the push server: 32 hex digits, made on the first "Turn on notifications". Never in a backup. */
  pushDeviceId?: string;
  /** Notifications are turned on for this phone. Never in a backup. */
  pushEnabled?: boolean;
}

export type ShareRole = 'owner' | 'member';

export interface ShareMember {
  id: string;
  name: string;
  role: ShareRole;
}

/** This phone's membership of a shared pet (Plan 6). Holds the member token: never in a backup. */
export interface Share {
  /** The share's id on the server: 32 hex digits. */
  id: string;
  petId: string;
  memberId: string;
  /** The secret the server knows this phone by (43 characters). */
  token: string;
  role: ShareRole;
  myName: string;
  /** The server's seq this phone has seen everything up to. */
  lastSeq: number;
  members: ShareMember[];
  /** Every member name seen, also of phones that left, by member id (for the author chips). */
  names: Record<string, string>;
  syncedAt?: string;
  /** Why the last sync failed (cleared by the next good one). */
  error?: string;
  /** Another phone stopped sharing: the profile shows a note until it is dismissed, then the row is deleted. */
  stoppedAt?: string;
  /** The name of the phone that stopped sharing, when it wasn't this one. */
  stoppedBy?: string;
}

/** A shared row as last agreed with the server (Plan 6). Never in a backup. */
export interface SyncBase {
  /** "<shareId>|<table>|<id>" */
  key: string;
  shareId: string;
  /** The row's shared form as canonical JSON, or null for a deleted row. */
  json: string | null;
  /** The member id of the phone that first logged it. */
  createdBy?: string;
}
