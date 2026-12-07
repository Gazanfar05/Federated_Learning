// Frontend identity, schema, API defaults, and browser-storage key shared by app modules.
export const hospitalConfig = {
  hospitalId: "hospital_02",
  institutionDisplayName: "Hospital 02 - Data Quality and Evaluation Unit",
  requiredFeatureColumns: [
    "Pregnancies",
    "Glucose",
    "BloodPressure",
    "SkinThickness",
    "Insulin",
    "BMI",
    "DiabetesPedigreeFunction",
    "Age"
  ],
  targetColumn: "Outcome",
  expectedInputFeatureCount: 8,
  expectedTargetClasses: [0, 1],
  centralApiBaseUrl: "https://10.250.3.162:8443",
  localAgentApiBaseUrl: "",
  requestTimeoutMs: 8000,
  staleDataMs: 30000,
  storageKey: "hospital_02_frontend_settings"
};
