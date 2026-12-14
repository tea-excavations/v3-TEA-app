export type { AssessmentInput, AssessmentResult, ValidationIssue } from "./core/models/assessment.js";
export type { PoleRecord, PecRecord, PoleStressGrade, SpeciesMapRecord } from "./core/data/records.js";
export { assertPoleRecord, assertPecRecord, assertSpeciesMapRecord } from "./core/data/records.js";
export { createPoleSpeciesLookup } from "./core/data/species-map.js";
export type { PoleSpecies, PoleSpeciesLookup } from "./core/data/species-map.js";
export { derivePoleMeasurements } from "./core/calculators/pole-measurements.js";
export type {
  PoleDiscMeasurement, PoleMeasurementInput, PoleMeasurementResult, PoleMeasurementStrengthBasis,
} from "./core/models/pole-measurements.js";
export { createPoleLookup, findPole, poleKey } from "./core/data/pole-lookup.js";
export { validateAssessmentInput } from "./core/validation.js";
export { assessRisk } from "./core/calculators/risk-assessment.js";
export { assessPartialExcavation } from "./core/calculators/partial-excavation-calculator.js";
export type {
	CalculatorInput, Criticality, CalculatorResult, CalculatorFailure, CalculatorFailureCode, FailedCalculation,
	CalculatedAssessment, PoleInfo, PoleMaterial, MeasurementSource, PecLookupKey, Outcome,
} from "./core/models/calculator.js";
export { calculatorPolicy, criticalityOptions } from "./core/models/calculator.js";
export {
  assessmentUnavailableMessage, calculationCriteriaConsultationMessage, screeningConsultationMessage,
  poleFormulaNotSupportedMessage, cannotExcavateMessage, calculationFailure, supportBlocksMessage,
} from "./core/failures.js";
export { validateCalculatorInput } from "./core/validation.js";
export { createCalculatorContext } from "./core/data/calculator-context.js";
export type { CalculatorContext } from "./core/data/calculator-context.js";
export { normalizeMaterial, poleMaterials, pecDatasetFiles } from "./core/data/materials.js";
export { parseSapStrength, resolvePoleInfo } from "./core/data/pole-resolution.js";
export { preparePecDataset, findPecMatch } from "./core/data/pec-lookup.js";
export { supportBlocksForStrength, minimumSupportBlockMassTonnes } from "./core/data/support-blocks.js";
export { poleStrengthDisplayCapKn, poleStrengthCapRepresentativeKn } from "./core/data/real-life-pole-options.js";
export type { PreparedPecDataset, PecMatch } from "./core/data/pec-lookup.js";
export { getCalculatorOptions, searchPoleNumbers } from "./core/data/calculator-options.js";
export type { CalculatorOptions, PoleSearchPage, PoleSearchOptions } from "./core/data/calculator-options.js";
export type {
  AssessmentQuestion, QuestionAnswers, QuestionIssue, QuestionnaireResult, Questionnaire,
} from "./core/models/questionnaire.js";
export { createQuestionnaire } from "./core/questions/questionnaire.js";
export {
  assessmentQuestions, assessmentQuestionnaire, createDefaultAssessmentAnswers, evaluateAssessmentQuestions,
  isWeatherOnlyAssessmentFailure,
} from "./core/questions/assessment-questions.js";
export type { AssessmentQuestionId, AssessmentAnswers } from "./core/questions/assessment-questions.js";
export { assessExcavation } from "./core/calculators/excavation-assessment.js";
export type { ExcavationAssessmentResult, SupportRequirement } from "./core/models/excavation-assessment.js";
export { assessExcavationBatch } from "./core/calculators/batch-excavation-assessment.js";
export { batchAssessmentPolicy } from "./core/models/batch-excavation-assessment.js";
export type {
  PoleAssessmentRequest, PoleCalculatorAssessmentRequest, PoleMeasurementFailureRequest,
  PoleAssessmentOutcome, PoleAssessmentEntry,
  BatchAssessmentIssue, BatchAssessmentSummary, BatchAssessmentResult,
} from "./core/models/batch-excavation-assessment.js";