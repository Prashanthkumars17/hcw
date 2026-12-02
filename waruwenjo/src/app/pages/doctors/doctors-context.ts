// Speciality background copy from the approved Doctors design. This is general education text, not doctor data.
export interface SpecialityContext {
  b: string;
  q: string[][];
}

export const CTX: Record<string, SpecialityContext> = {
  "Cardiology": {
    "b": "Reviews often cover heart rhythm, heart failure, blood pressure and decisions about heart procedures.",
    "q": [
      [
        "Which records help a cardiology review?",
        "ECGs, echocardiogram and stress-test reports, recent blood tests and any hospital discharge letters are common starting points. The specialist will tell you if anything else would help."
      ],
      [
        "Can I get a second opinion before a heart procedure?",
        "Yes. Many patients ask for a review before a procedure so they can discuss the options with their own doctor. The review does not replace your treating team."
      ]
    ]
  },
  "Neurology": {
    "b": "Reviews often cover epilepsy, headache, movement disorders and stroke follow-up.",
    "q": [
      [
        "Which records help a neurology review?",
        "Clinic letters, MRI or CT reports (and images, if you have them), EEG results and a list of current medication are common starting points."
      ],
      [
        "Can a review confirm a diagnosis?",
        "A specialist gives their own assessment of your records and tells you whether it matches the diagnosis you were given. They may suggest what to ask your treating doctor."
      ]
    ]
  },
  "Oncology": {
    "b": "Reviews often cover treatment plans, pathology results and questions to raise before the next stage of treatment.",
    "q": [
      [
        "What should I share for a cancer review?",
        "Pathology and imaging reports, treatment summaries and recent blood tests are the usual starting points. A complete picture makes the review more useful."
      ],
      [
        "Will the specialist change my treatment?",
        "No. They give an independent opinion. You and your treating team decide what to do with it."
      ]
    ]
  },
  "Endocrinology": {
    "b": "Reviews often cover diabetes, thyroid conditions and hormone-related symptoms.",
    "q": [
      [
        "Which records help?",
        "Recent blood test results, thyroid or glucose readings, and a list of medication and doses are common starting points."
      ],
      [
        "Can I ask about long-term management?",
        "Yes. Many requests ask whether a current plan still fits and which questions to raise at the next appointment."
      ]
    ]
  },
  "Gastroenterology": {
    "b": "Reviews often cover liver conditions, inflammatory bowel disease and endoscopy results.",
    "q": [
      [
        "What helps a gastroenterology review?",
        "Endoscopy and biopsy reports, imaging, blood and stool test results, and a list of treatments tried so far."
      ],
      [
        "Can I ask about other treatment options?",
        "You can ask the specialist to comment on the options and on what to discuss with your treating doctor."
      ]
    ]
  },
  "Paediatrics": {
    "b": "Reviews often cover childhood asthma, allergy, eczema and development concerns.",
    "q": [
      [
        "Who takes part in the consultation?",
        "A parent or guardian takes part, and the child can join when appropriate. The specialist explains things in a way both can follow."
      ],
      [
        "What records help?",
        "Allergy test results, clinic letters, growth records and a list of current medication."
      ]
    ]
  },
  "Orthopaedics": {
    "b": "Reviews often cover spine and joint problems, including whether and when surgery is needed.",
    "q": [
      [
        "Can I get a second opinion before surgery?",
        "Yes. Many orthopaedic requests ask whether surgery is needed now or whether other treatment should come first. Related specialists, such as anaesthesiology, can help assess fitness for surgery."
      ],
      [
        "What records help?",
        "MRI, X-ray or CT reports (and images, if you have them), surgeon letters and a note of treatments tried so far."
      ]
    ]
  },
  "Rheumatology": {
    "b": "Reviews often cover inflammatory arthritis, lupus and other autoimmune conditions.",
    "q": [
      [
        "What records help?",
        "Blood test results, imaging reports and a timeline of symptoms and treatments."
      ],
      [
        "Can the specialist pull a long history together?",
        "Yes. Patients with many past tests often ask for one clear summary of what has been found and ruled out."
      ]
    ]
  },
  "Urology": {
    "b": "Reviews often cover raised PSA, prostate conditions and kidney stones.",
    "q": [
      [
        "What records help?",
        "PSA results, imaging and biopsy reports, and any clinic letters."
      ],
      [
        "Can I ask about surgery options?",
        "You can ask the specialist to comment on the options you were offered and which questions to raise with your surgeon."
      ]
    ]
  },
  "Nephrology": {
    "b": "Reviews often cover chronic kidney disease, blood pressure and kidney function results.",
    "q": [
      [
        "What records help?",
        "Kidney function tests over time, urine tests, imaging reports and a list of medication."
      ],
      [
        "Can I ask about long-term monitoring?",
        "Yes. The specialist can comment on how results are being tracked and what to ask your treating doctor."
      ]
    ]
  },
  "Pulmonology": {
    "b": "Reviews often cover long-term cough, adult asthma, COPD and breathlessness.",
    "q": [
      [
        "What records help?",
        "Lung function test results, chest imaging reports and a list of inhalers or other medication."
      ],
      [
        "Can I ask about a breathing test result?",
        "Yes. Many requests ask for an independent reading of results and what they could mean."
      ]
    ]
  },
  "Anaesthesiology": {
    "b": "Reviews often cover fitness for surgery and how existing conditions affect anaesthesia.",
    "q": [
      [
        "When is this useful?",
        "When you are planning an operation and have other health conditions, a review can help you understand the risks to raise with your surgical team."
      ],
      [
        "What records help?",
        "Your surgeon's letter, recent blood tests, an ECG and a list of medication and allergies."
      ]
    ]
  }
};

/** Specialities that are often consulted alongside another one, with the reason. */
export const REL: Record<string, string[][]> = {
  "Cardiology": [
    [
      "Pulmonology",
      "Breathlessness and lung causes"
    ],
    [
      "Endocrinology",
      "Diabetes and cholesterol risk"
    ],
    [
      "Anaesthesiology",
      "Fitness for surgery"
    ]
  ],
  "Neurology": [
    [
      "Cardiology",
      "Heart rhythm and stroke risk"
    ],
    [
      "Endocrinology",
      "Metabolic causes"
    ],
    [
      "Rheumatology",
      "Autoimmune nerve conditions"
    ]
  ],
  "Oncology": [
    [
      "Pulmonology",
      "Lung assessment before treatment"
    ],
    [
      "Cardiology",
      "Heart safety during treatment"
    ],
    [
      "Anaesthesiology",
      "Fitness for surgery"
    ]
  ],
  "Endocrinology": [
    [
      "Cardiology",
      "Heart risk with diabetes"
    ],
    [
      "Nephrology",
      "Kidney health"
    ],
    [
      "Gastroenterology",
      "Liver and metabolic health"
    ]
  ],
  "Gastroenterology": [
    [
      "Oncology",
      "Tumour assessment"
    ],
    [
      "Endocrinology",
      "Fatty liver and diabetes"
    ],
    [
      "Rheumatology",
      "Joint symptoms with bowel disease"
    ]
  ],
  "Paediatrics": [
    [
      "Pulmonology",
      "Breathing and asthma"
    ],
    [
      "Gastroenterology",
      "Digestive symptoms"
    ],
    [
      "Neurology",
      "Development and seizures"
    ]
  ],
  "Orthopaedics": [
    [
      "Anaesthesiology",
      "Fitness for surgery"
    ],
    [
      "Rheumatology",
      "Inflammatory joint disease"
    ],
    [
      "Endocrinology",
      "Bone health and diabetes"
    ]
  ],
  "Rheumatology": [
    [
      "Nephrology",
      "Kidney involvement"
    ],
    [
      "Pulmonology",
      "Lung involvement"
    ],
    [
      "Orthopaedics",
      "Joint surgery options"
    ]
  ],
  "Urology": [
    [
      "Nephrology",
      "Kidney function"
    ],
    [
      "Oncology",
      "Cancer assessment"
    ],
    [
      "Anaesthesiology",
      "Fitness for surgery"
    ]
  ],
  "Nephrology": [
    [
      "Cardiology",
      "Heart and blood pressure"
    ],
    [
      "Endocrinology",
      "Diabetes and the kidneys"
    ],
    [
      "Urology",
      "Urinary tract"
    ]
  ],
  "Pulmonology": [
    [
      "Cardiology",
      "Heart causes of breathlessness"
    ],
    [
      "Oncology",
      "Lung nodules and cancer"
    ],
    [
      "Rheumatology",
      "Autoimmune lung disease"
    ]
  ],
  "Anaesthesiology": [
    [
      "Cardiology",
      "Heart assessment"
    ],
    [
      "Pulmonology",
      "Lung assessment"
    ],
    [
      "Orthopaedics",
      "Joint and spine surgery"
    ]
  ]
};
