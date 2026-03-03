// shared-types/MaternalGutReport.ts

export type PregnancyStage = 
  | 'PRE_PREGNANCY' 
  | 'TRIMESTER_1' 
  | 'TRIMESTER_2' 
  | 'TRIMESTER_3' 
  | 'POSTPARTUM';

export interface Biomarker {
  name: string;                // e.g., 'Lactobacillus' or 'Bifidobacterium'
  detectedValue: string;       // e.g., '4.5%' or 'Detected'
  status: 'LOW' | 'OPTIMAL' | 'HIGH' | 'ATTENTION';
}

export interface MaternalGutReport {
  reportId: string;
  clientId: string;
  dateAnalyzed: string;
  pregnancyStage: PregnancyStage;
  
  // The Data
  keyBiomarkers: Biomarker[];
  pathogensDetected: string[];
  
  // The AI Reasoning
  clinicalSummary: string;     // The "Doctor's Note" summary
  dietarySuggestions: string[]; // e.g., "Increase fermented foods"
  supplementFocus: string[];   // e.g., "Add 20mg Iron Bisglycinate"
  
  // Workflow State
  status: 'DRAFT_FROM_AI' | 'WIFE_REVIEWED' | 'APPROVED_FOR_CLIENT';
}