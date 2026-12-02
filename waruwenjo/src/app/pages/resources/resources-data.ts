// Resources content, ported from the approved Resources design.
// Titles, dates and read times are as listed on waruwenjo.com/blogs. The readable articles are
// plain-language adaptations; the others open the original on waruwenjo.com.
export const BLOG_BASE = 'https://www.waruwenjo.com/blogs/';

export type CategoryKey = 'second' | 'treatment' | 'cancer';

export interface Article {
  k: string;
  c: CategoryKey;
  feat?: number;
  /** 1 when the article is readable on this site. */
  read?: number;
  /** Slug of the original article on waruwenjo.com. */
  s: string;
  t: string;
  d: string;
  img: string;
  dt: string;
  m: number;
}

export interface Tile {
  k: string;
  cls: string;
  img: string;
  t: string;
  d: string;
  alt: string;
}

export interface BodySection {
  h: string;
  p?: string[];
  p2?: string[];
  qs?: string[][];
  steps?: string[][];
  ul?: string[];
  quote?: string;
  chips?: string[];
  chipcap?: string;
  tool?: number;
}

export interface ArticleBody {
  dek: string;
  take: string[];
  secs: BodySection[];
  note: string;
}

export interface Tool {
  id: string;
  tab: string;
  mode: 'check' | 'pick';
  title: string;
  sub: string;
  out: string;
  items: string[];
  pre?: number;
}

export const CATS: Record<CategoryKey, string> = {
  "second": "Second opinions & choosing care",
  "treatment": "Treatments explained",
  "cancer": "Cancer care"
};

export const ART: Article[] = [
  {
    "k": "knee",
    "c": "second",
    "feat": 1,
    "read": 1,
    "s": "Knee-Replacement-surgery-guide",
    "t": "Five questions before knee surgery",
    "d": "Technology, hospital choice and recovery, and when a second opinion helps.",
    "img": "images/resources/knee.webp",
    "dt": "Sep 02, 2026",
    "m": 8
  },
  {
    "k": "robotic",
    "c": "treatment",
    "read": 1,
    "s": "robotic-surgery-india-what-it-is-and-why-it-matters",
    "t": "Robotic surgery: what it is and what to ask your surgeon",
    "d": "The surgeon controls the robot. What that means, and which conditions it is used for.",
    "img": "images/resources/a-robotic.webp",
    "dt": "May 27, 2026",
    "m": 8
  },
  {
    "k": "cancer",
    "c": "cancer",
    "read": 1,
    "s": "advanced-cancer-treatment-in-india",
    "t": "Cancer treatment: surgery, radiation and immunotherapy explained",
    "d": "Proton beam therapy, CyberKnife, robotic surgery and immunotherapy, and how tumour boards plan care.",
    "img": "images/resources/a-cancer.webp",
    "dt": "Dec 25, 2024",
    "m": 8
  },
  {
    "k": "cart",
    "c": "cancer",
    "read": 1,
    "s": "car-t-cell-therapy-in-india",
    "t": "CAR-T cell therapy: how it works",
    "d": "A personalised immunotherapy for certain blood cancers, step by step.",
    "img": "images/resources/a-cart.webp",
    "dt": "Jan 03, 2026",
    "m": 8
  },
  {
    "k": "jci",
    "c": "second",
    "s": "jci-nabh-accreditation-indian-hospitals",
    "t": "Understanding JCI & NABH Accreditation in Indian Hospitals",
    "d": "What the two accreditations mean and how they relate to patient safety.",
    "img": "images/resources/a-jci.webp",
    "dt": "Jul 28, 2026",
    "m": 8
  },
  {
    "k": "hip",
    "c": "second",
    "s": "3d-printed-revision-hip-surgery-in-india",
    "t": "When Nigeria’s Best Wasn’t Enough: How Indian Surgeons Rebuilt a Hip No One Else Could",
    "d": "A patient story: a failed hip replacement and the revision surgery that followed.",
    "img": "images/resources/a-hip.webp",
    "dt": "May 27, 2026",
    "m": 5
  },
  {
    "k": "panc",
    "c": "second",
    "s": "how-indias-top-surgeons-removed-rare-pancreatic-tumour",
    "t": "How India’s Top Surgeons Removed a Rare 1.2 kg Pancreatic Tumour",
    "d": "A case report of robotic surgery for a rare tumour in a 22-year-old patient.",
    "img": "images/resources/a-panc.webp",
    "dt": "May 27, 2026",
    "m": 6
  },
  {
    "k": "spine",
    "c": "treatment",
    "s": "minimally-invasive-spine-surgery-in-india",
    "t": "Best Spine Surgery in India: Minimally Invasive Techniques",
    "d": "Approaches to slip disc, scoliosis and spinal fusion.",
    "img": "images/resources/a-spine.webp",
    "dt": "Dec 03, 2024",
    "m": 8
  },
  {
    "k": "gastro",
    "c": "treatment",
    "s": "robotic-gastrointestinal-surgery-india",
    "t": "Advanced Robotic Gastrointestinal Surgery in India",
    "d": "Treatments for GERD, liver disease and bariatric surgery.",
    "img": "images/resources/a-gastro.webp",
    "dt": "Dec 18, 2024",
    "m": 7
  },
  {
    "k": "eye",
    "c": "treatment",
    "s": "advanced-eye-surgery-procedures-india",
    "t": "Best Advanced Eye Surgery Procedures in India: LASIK, Cataract & Retina Care",
    "d": "Laser vision correction, cataract surgery and retinal treatments.",
    "img": "images/resources/a-eye.webp",
    "dt": "Dec 16, 2024",
    "m": 6
  },
  {
    "k": "transplant",
    "c": "treatment",
    "s": "organ-transplant-surgery-india-guide",
    "t": "Organ Transplant Surgery in India: Costs, Eligibility & Guide",
    "d": "Eligibility, the recovery timeline and how liver and kidney transplant care is organised.",
    "img": "images/resources/a-transplant.webp",
    "dt": "Dec 22, 2024",
    "m": 10
  }
];

export const TILES: Tile[] = [
  {
    "k": "second",
    "cls": "w7",
    "img": "images/resources/t-second.webp",
    "t": "Is a second opinion right for me?",
    "d": "When another view helps, and how to choose where to be treated.",
    "alt": "A doctor and a patient looking at an x-ray on a laptop"
  },
  {
    "k": "treatment",
    "cls": "w5",
    "img": "images/resources/t-treat.webp",
    "t": "What are my treatment options?",
    "d": "Robotic, spine, eye, digestive and transplant care explained.",
    "alt": "A surgical team working in an operating theatre"
  },
  {
    "k": "cancer",
    "cls": "w5",
    "img": "images/resources/t-cancer.webp",
    "t": "How is cancer treated?",
    "d": "Surgery, radiation and immunotherapy in plain words.",
    "alt": "A doctor pointing at brain scans held up to the light"
  },
  {
    "k": "guides",
    "cls": "w7",
    "img": "images/resources/t-prep.webp",
    "t": "How do I prepare for a consultation?",
    "d": "Three tools: documents, questions and video-call set-up.",
    "alt": "A doctor and a patient at a table going through paperwork"
  }
];

export const TOOLS: Tool[] = [
  {
    "id": "docs",
    "tab": "Documents checklist",
    "mode": "check",
    "title": "Documents checklist",
    "sub": "What to gather before a specialist reviews your case. Tick each item as you find it.",
    "out": "My documents checklist",
    "items": [
      "Medical reports and discharge summaries",
      "Scans and imaging (reports and, if you can, the image files)",
      "Laboratory and test results",
      "List of current medicines and doses",
      "Timeline of symptoms and past treatment",
      "Details of your first doctor’s recommendation",
      "Your questions, written down"
    ]
  },
  {
    "id": "qs",
    "tab": "Questions to ask",
    "mode": "pick",
    "title": "Questions for my specialist",
    "sub": "Tick the questions you want to ask, add your own, then copy the list to your appointment.",
    "out": "Questions for my appointment",
    "items": [
      "What is my diagnosis, in plain words?",
      "Which tests or scans is it based on?",
      "How certain is the diagnosis, and what could change it?",
      "What are all my options, including waiting or monitoring?",
      "What are the main benefits and risks of each option?",
      "What happens if I take more time to decide?",
      "What will recovery or follow-up look like?",
      "Which symptoms mean I should call sooner?",
      "Would another specialist’s opinion be useful?"
    ],
    "pre": 6
  },
  {
    "id": "video",
    "tab": "Video consultation",
    "mode": "check",
    "title": "Video consultation set-up",
    "sub": "A short list to run through before your call.",
    "out": "Before my video consultation",
    "items": [
      "A stable internet connection and a charged device",
      "A quiet, well-lit space where you will not be interrupted",
      "Reports and scans saved as files you can share",
      "Your list of medicines and doses to hand",
      "A notebook or document open to take notes",
      "Your questions written down",
      "A family member or friend, if you would like support"
    ]
  }
];

export const BODY: Record<string, ArticleBody> = {
  "knee": {
    "dek": "Knee replacement raises more than one decision: the technology, the hospital and the recovery. These questions help you understand each before you say yes.",
    "take": [
      "Robotic technology assists the surgeon. It does not operate on its own.",
      "Understand why surgery is recommended, and whether other options exist.",
      "The surgeon matters, and so do the hospital and the rehabilitation that follows.",
      "A second opinion is a way to understand your options, not a sign you doubt your doctor."
    ],
    "secs": [
      {
        "h": "What “robotic” means",
        "p": [
          "Robotic-assisted joint replacement is a significant development in modern orthopaedics. Despite the name, a robot does not perform the procedure by itself. The surgeon remains at the centre, and the technology acts as an advanced tool that can assist with planning and precision.",
          "Technology is valuable when it supports clinical expertise and helps plan treatment around your own anatomy. Joint damage, bone structure, lifestyle and expectations differ from person to person, so ask not only what technology is used but why it is being recommended for you."
        ]
      },
      {
        "h": "Five questions to start with",
        "qs": [
          [
            "Why do I need a knee replacement?",
            "What is causing your symptoms, how advanced the damage is, and why surgery is being considered now."
          ],
          [
            "Are there other treatment options?",
            "Depending on your condition, doctors may consider other approaches before surgery."
          ],
          [
            "Which type of knee replacement is right for me?",
            "The answer depends on your anatomy, condition, activity level and overall health."
          ],
          [
            "What will recovery look like?",
            "Ask about rehabilitation, physiotherapy, mobility and what to realistically expect."
          ],
          [
            "Would a second opinion be useful?",
            "Another expert perspective can add clarity on your diagnosis and the recommendation."
          ]
        ],
        "p": [
          "Asking questions does not mean questioning your doctor. It means taking an active role in your own care."
        ],
        "tool": 1
      },
      {
        "h": "Should you get a second opinion?",
        "p": [
          "A second opinion does not automatically mean the first recommendation was wrong. It gives another qualified specialist the chance to review your medical history, diagnostic reports, scans and proposed treatment plan."
        ],
        "quote": "A second opinion is not about changing the decision. It is about making the decision with confidence.",
        "p2": [
          "It can help answer whether surgery is necessary at this stage, whether there are alternatives, what type of procedure may suit you, what outcomes to expect and what recovery involves."
        ]
      },
      {
        "h": "Looking beyond the surgeon",
        "p": [
          "Hospital accreditation, such as NABH and JCI, gives information about adherence to recognised standards for quality and patient safety. It should not be the only thing you consider. Also look at:"
        ],
        "ul": [
          "The surgeon’s experience with your specific procedure.",
          "The hospital’s orthopaedic infrastructure.",
          "Infection-control and patient-safety protocols.",
          "Diagnostic and surgical technology available.",
          "Rehabilitation and follow-up care.",
          "Experience with complex or revision procedures, where relevant."
        ],
        "p2": [
          "The best hospital is not the same for every patient. It depends on your diagnosis, history, location and circumstances."
        ]
      },
      {
        "h": "After the operation",
        "p": [
          "Recovery is not identical for everyone. Depending on your circumstances and your surgeon’s protocol, you may be encouraged to start moving relatively soon after surgery, but recovery continues well beyond the operating room."
        ],
        "chips": [
          "Age",
          "Overall health",
          "Muscle strength",
          "Type of surgery",
          "Existing conditions",
          "Sticking to rehabilitation"
        ],
        "chipcap": "Factors named in the original WaruWenJo article. Your surgeon can tell you how they apply to you.",
        "p2": [
          "Physiotherapy, exercises, follow-up appointments, medication and wound care can all form part of recovery. Ask your surgeon both “How will the surgery be done?” and “What happens after?”"
        ]
      }
    ],
    "note": "The original says the guide was shaped by a discussion with Dr. Akash C. Gundalli, orthopaedic and robotic joint replacement surgeon."
  },
  "robotic": {
    "dek": "Robot-assisted surgery is often described as the future of operating. Here is what it actually is, which conditions it is used for, and what to ask before you agree to it.",
    "take": [
      "The surgeon controls every movement through a console. The robot does not operate on its own.",
      "Operations are done through small incisions rather than one large cut.",
      "It is used across many specialities, but it is not right for every patient.",
      "Ask why it is being recommended for you and what the alternatives are."
    ],
    "secs": [
      {
        "h": "What robotic surgery is",
        "p": [
          "Robotic surgery, more precisely robot-assisted minimally invasive surgery, is a form of surgery in which a surgeon controls a robotic system to carry out precise procedures through small incisions rather than large open cuts.",
          "The most widely used platform is the da Vinci Surgical System. The robot does not operate independently. The surgeon controls every movement in real time through a console, and the system translates those movements into smaller, more precise actions inside the body."
        ],
        "quote": "The robot does not operate independently. The surgeon controls every movement in real time."
      },
      {
        "h": "What it can be used for",
        "p": [
          "The WaruWenJo article lists these among the conditions and procedures treated with robotic assistance:"
        ],
        "ul": [
          "Prostate and kidney cancer surgery, and other urological procedures.",
          "Hysterectomy and fibroid removal; cervical and uterine cancer surgery.",
          "Colon and rectal cancer surgery.",
          "Hernia repair and gallbladder surgery.",
          "Cardiac procedures, including valve repair.",
          "Robotic knee and hip replacement, and robotic spine surgery.",
          "Deep brain stimulation, and head and neck cancer surgery."
        ]
      },
      {
        "h": "Advantages people describe",
        "p": [
          "Commonly described advantages include smaller incisions, a magnified 3D view for the surgeon and, for some procedures, a shorter hospital stay and faster recovery. How much any of this applies to you depends on your condition and the procedure."
        ]
      },
      {
        "h": "Questions to ask your surgeon",
        "qs": [
          [
            "Why is a robotic approach suggested for me?",
            "Ask how it compares with other approaches for your specific condition."
          ],
          [
            "How experienced is the team with this procedure?",
            "Ask how often they perform it and with which system."
          ],
          [
            "What happens if the operation needs to change approach?",
            "Ask under what circumstances, and what that would mean for you."
          ],
          [
            "What will recovery look like?",
            "Ask about hospital stay, rehabilitation and follow-up."
          ],
          [
            "Would a second opinion be useful?",
            "Another specialist can review the plan before you decide."
          ]
        ],
        "tool": 1
      }
    ],
    "note": "The original article also covers costs and travel arrangements, which are not repeated here."
  },
  "cancer": {
    "dek": "A cancer diagnosis comes with many treatment words. This guide explains four of the approaches described by WaruWenJo, and the role of the team that plans your care.",
    "take": [
      "Cancer care often combines surgery, radiation and drug-based treatments.",
      "Radiation aims to destroy cancer cells while sparing healthy tissue.",
      "Immunotherapy trains the body’s own immune system to recognise cancer cells.",
      "Ask which approach is proposed for you, and why."
    ],
    "secs": [
      {
        "h": "A team plans your care",
        "p": [
          "The article describes multidisciplinary tumour boards, where surgical, medical and radiation oncologists review a patient’s case together to tailor an individual plan. If you are not sure who has looked at your case, it is reasonable to ask."
        ]
      },
      {
        "h": "Radiation therapy",
        "p": [
          "Modern radiation therapy aims to destroy cancer cells while sparing healthy tissue. The article describes two technologies."
        ],
        "steps": [
          [
            "Proton beam therapy",
            "Protons release most of their energy inside the tumour and then stop, which can mean less damage to surrounding tissue. The article lists paediatric cancers, brain tumours, skull-base lesions and recurrent cancers near critical organs as typical uses."
          ],
          [
            "CyberKnife radiosurgery",
            "A robotic arm delivers high-dose radiation with sub-millimetre precision and tracks tumour movement in real time, for example in the lungs as you breathe. Treatment is completed in one to five sessions."
          ]
        ]
      },
      {
        "h": "Surgery and immunotherapy",
        "p": [
          "Minimally invasive and robot-assisted surgery lets surgical oncologists remove tumours through small incisions, which may mean a shorter hospital stay and faster recovery.",
          "Immunotherapy and targeted therapy include checkpoint inhibitors, monoclonal antibodies and CAR-T cell therapy. These work by training the immune system to identify and destroy specific cancer cells."
        ]
      },
      {
        "h": "Questions to ask your oncology team",
        "qs": [
          [
            "What type and stage of cancer do I have?",
            "Ask which reports and tests this is based on."
          ],
          [
            "What treatments are proposed, and in what order?",
            "Ask how surgery, radiation and drug treatments fit together."
          ],
          [
            "What are the benefits and side effects of each?",
            "Ask what to expect during and after treatment."
          ],
          [
            "Has my case been reviewed by a tumour board?",
            "Ask who took part in the decision."
          ],
          [
            "Would a second opinion be useful?",
            "Another oncologist can review your reports and plan."
          ]
        ],
        "tool": 1
      }
    ],
    "note": "The original article also compares costs and describes travel support, which are not repeated here."
  },
  "cart": {
    "dek": "CAR-T cell therapy is sometimes called a “living drug”. Here is how it works, in plain steps, and who it is meant for.",
    "take": [
      "CAR-T is a personalised immunotherapy made from your own T-cells.",
      "It is used for certain blood cancers, such as relapsed B-cell acute lymphoblastic leukaemia and diffuse large B-cell lymphoma.",
      "The process takes several weeks from collection to infusion.",
      "Ask your specialist whether it is an option for you, and what the risks are."
    ],
    "secs": [
      {
        "h": "What CAR-T cell therapy is",
        "p": [
          "Chimeric antigen receptor T-cell (CAR-T) therapy is a form of personalised immunotherapy. It re-engineers a patient’s own immune cells to seek out and destroy cancer cells. The WaruWenJo article describes it for specific blood cancers.",
          "Unlike chemotherapy or radiation, which also affect healthy dividing cells, CAR-T cells are programmed with a synthetic receptor aimed at a protein on the cancer cell, such as CD19."
        ]
      },
      {
        "h": "How it works, step by step",
        "steps": [
          [
            "T-cell harvest",
            "White blood cells, specifically T-cells, are taken from your blood with a filtration procedure called leukapheresis."
          ],
          [
            "Genetic engineering",
            "In a specialist laboratory the T-cells are given a gene for the chimeric antigen receptor, so they can recognise cancer markers such as CD19."
          ],
          [
            "Cell expansion",
            "The engineered cells are grown and multiplied over a period of two to three weeks."
          ],
          [
            "Infusion",
            "The CAR-T cells are infused back into your bloodstream, where they seek out and destroy target cancer cells on contact."
          ]
        ]
      },
      {
        "h": "NexCAR19",
        "p": [
          "The article describes NexCAR19 as India’s first indigenously developed CAR-T therapy, developed jointly by IIT Bombay, Tata Memorial Centre and ImmunoACT. It reports lower rates of serious cytokine release syndrome and neurotoxicity than first-generation products. Both are known side effects of CAR-T therapy, so ask your team how they are monitored and managed."
        ]
      },
      {
        "h": "Questions to ask your specialist",
        "qs": [
          [
            "Is CAR-T an option for my type and stage of cancer?",
            "Ask what has to be true for treatment to be suitable."
          ],
          [
            "What are the risks and side effects?",
            "Ask how they are monitored and treated."
          ],
          [
            "What does the timeline look like?",
            "Ask about collection, manufacturing time and infusion."
          ],
          [
            "What are the alternatives?",
            "Ask how they compare for your situation."
          ],
          [
            "Would a second opinion be useful?",
            "Another specialist can review your records first."
          ]
        ],
        "tool": 1
      }
    ],
    "note": "The original article also discusses costs and access, which are not repeated here."
  }
};
