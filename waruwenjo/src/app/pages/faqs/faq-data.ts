// FAQ content, ported from the approved FAQs design. Answers are proposed copy: anything marked
// "To be confirmed" is a business fact that still needs sign-off and is shown to visitors as such.
export interface FaqRelated {
  /** Internal route, or an in-page anchor beginning with "#". */
  route: string;
  label: string;
}

export interface FaqItem {
  id: string;
  q: string;
  /** Static HTML written for this page (rendered through Angular's sanitiser). */
  a: string;
  rel: FaqRelated | null;
}

export interface FaqSection {
  id: string;
  title: string;
  icon: string;
  cls: string;
  bg: string;
  d: string;
  items: FaqItem[];
}

export const FAQ_SECTIONS: FaqSection[] = [
  {
    "id": "general",
    "title": "General",
    "icon": "info",
    "cls": "c1",
    "bg": "bg-w",
    "d": "The basics of a second opinion, and what it is not.",
    "items": [
      {
        "id": "what-is-second-opinion",
        "q": "What is a second medical opinion?",
        "a": "<p>A second medical opinion is another specialist’s review of your diagnosis and treatment options. You share your reports and history. The specialist reads them and tells you what they think.</p><p>You can then talk it through with your own doctor, with more information in hand.</p>",
        "rel": {
          "route": "/resources",
          "label": "Read the patient guides"
        }
      },
      {
        "id": "diagnosis-or-treatment",
        "q": "Is a second opinion the same as a diagnosis or treatment?",
        "a": "<p>No. A second opinion reviews the information you already have. It does not replace the doctor who treats you, and it is not a new course of treatment.</p><p>Decisions about your care stay with you and your own doctor.</p>",
        "rel": null
      },
      {
        "id": "will-it-change-diagnosis",
        "q": "Will a second opinion change my diagnosis?",
        "a": "<p>It might confirm your diagnosis. It might add detail to it. It might differ from it. Nobody can know which before the specialist has seen your information, and we do not promise any outcome.</p>",
        "rel": null
      },
      {
        "id": "who-is-waruwenjo",
        "q": "Who is WaruWenJo, and who is it for?",
        "a": "<p>WaruWenJo provides medical second opinions and scheduled virtual consultations with independent specialists. It is for anyone with a diagnosis or a treatment plan who wants another specialist’s view before deciding what to do.</p>",
        "rel": {
          "route": "/about",
          "label": "About WaruWenJo"
        }
      },
      {
        "id": "emergency",
        "q": "Is WaruWenJo an emergency service?",
        "a": "<p>No. WaruWenJo is not an emergency service.</p><p>If you have acute chest pain, severe shortness of breath, sudden weakness or another life-threatening problem, call your local emergency number (such as 112, 911 or 999) or go to the nearest emergency room.</p>",
        "rel": null
      },
      {
        "id": "unhappy",
        "q": "What if I am unhappy with the service?",
        "a": "<p>Tell us. WaruWenJo has a patient relations team that looks at concerns during or after your consultation. The refund policy is on the Privacy &amp; Policies page. <span class=\"tag\">To be confirmed</span></p>",
        "rel": {
          "route": "/privacy-policy",
          "label": "Privacy & Policies"
        }
      }
    ]
  },
  {
    "id": "using",
    "title": "Using the Service",
    "icon": "videocam",
    "cls": "c2",
    "bg": "bg-s",
    "d": "From your request to the specialist’s answer.",
    "items": [
      {
        "id": "how-to-request",
        "q": "How do I request a second opinion?",
        "a": "<p>Start with the Request a Second Opinion form on the website. The steps are:</p><ol class=\"steps\"><li><span>Tell us about your condition and what you want to know.</span></li><li><span>Add your medical reports.</span></li><li><span>Our team reviews them and connects you with a suitable specialist.</span></li><li><span>You receive a written second opinion, a video consultation, or both.</span></li></ol><p><span class=\"tag\">To be confirmed</span> The order of steps and the booking details.</p>",
        "rel": {
          "route": "/doctors",
          "label": "Request a Second Opinion"
        }
      },
      {
        "id": "which-documents",
        "q": "What documents should I upload?",
        "a": "<p>Upload the reports that relate to your diagnosis. Good starting points are your latest test results, scan reports, any earlier opinions and a list of the medicines you take.</p><p>You can upload through the secure website portal, send them by email, or share them by WhatsApp. WaruWenJo accepts PDFs, JPEG images, and DICOM files for radiology scans.</p><p><span class=\"tag\">To be confirmed</span> Our team forwards your reports to the specialist within 24 hours.</p>",
        "rel": {
          "route": "/resources",
          "label": "Guides on reading your reports"
        }
      },
      {
        "id": "how-long",
        "q": "How long does a response take?",
        "a": "<p>The WaruWenJo FAQ says video consultations and written second opinions are offered within 48–72 hours of submitting your medical reports. <span class=\"tag\">To be confirmed</span></p>",
        "rel": null
      },
      {
        "id": "video-consultation",
        "q": "What happens in the video consultation?",
        "a": "<p>You meet the specialist by video at a time booked in advance. They go through your reports, ask about your history and explain their view. You can ask your own questions.</p><p>Join from a quiet place with a good connection. Keep your reports and a list of questions beside you. <span class=\"tag\">To be confirmed</span> Length of the call.</p>",
        "rel": null
      },
      {
        "id": "family-member",
        "q": "Can a family member join?",
        "a": "<p>Many people like to have someone with them. Tell the care desk when you book. <span class=\"tag\">To be confirmed</span> Whether a family member can join, and how many people.</p>",
        "rel": null
      },
      {
        "id": "what-you-receive",
        "q": "What do I receive at the end?",
        "a": "<p>You receive the specialist’s opinion on your case. Depending on the option you choose, this is a written second opinion, a video consultation, or both. <span class=\"tag\">To be confirmed</span></p>",
        "rel": null
      },
      {
        "id": "more-information",
        "q": "What if I need more information afterwards?",
        "a": "<p>Write to the care desk with your question. <span class=\"tag\">To be confirmed</span> Whether follow-up questions are included, and for how long after the consultation.</p>",
        "rel": null
      }
    ]
  },
  {
    "id": "doctors",
    "title": "Doctors & Specialists",
    "icon": "stethoscope",
    "cls": "c3",
    "bg": "bg-w",
    "d": "Who reviews your case, and how to choose.",
    "items": [
      {
        "id": "how-specialists-chosen",
        "q": "How are specialists chosen?",
        "a": "<p>We recommend specialists based on your condition. WaruWenJo works only with hospitals that hold JCI or NABH accreditation and have an international patient department. We run regular quality audits, track patient outcomes and collect feedback.</p><p><span class=\"tag\">To be confirmed</span> How individual specialists are selected and verified.</p>",
        "rel": {
          "route": "/doctors",
          "label": "See the doctors"
        }
      },
      {
        "id": "choose-specialist",
        "q": "Can I choose my specialist?",
        "a": "<p>Yes. We give recommendations based on your condition, but the final choice is always yours. We can arrange consultations with more than one doctor so you can compare their credentials and approach before you decide.</p>",
        "rel": {
          "route": "/doctors",
          "label": "Browse the doctors"
        }
      },
      {
        "id": "qualifications",
        "q": "What are the specialists’ qualifications?",
        "a": "<p>Each doctor’s profile shows their speciality and qualifications. Check the profile before you choose. We show only the details the doctor has provided.</p>",
        "rel": {
          "route": "/doctors",
          "label": "Open the doctors page"
        }
      },
      {
        "id": "specialities",
        "q": "Which specialities are available?",
        "a": "<p>The Doctors page lists the specialities that are available now. We do not copy the list here, so it cannot go out of date.</p>",
        "rel": {
          "route": "/doctors",
          "label": "See specialities"
        }
      },
      {
        "id": "language",
        "q": "Does the specialist speak my language?",
        "a": "<p>It depends on the specialist. The WaruWenJo FAQ says English is the primary language at major international hospitals and that interpreter services are available for patients who need help in their own language. <span class=\"tag\">To be confirmed</span></p>",
        "rel": null
      },
      {
        "id": "jci-nabh",
        "q": "What is JCI and NABH accreditation?",
        "a": "<p>JCI (Joint Commission International) is a global hospital accreditation programme, equivalent to The Joint Commission in the USA. JCI-accredited hospitals follow clinical protocols, quality measures and patient safety standards.</p><p>NABH is India’s national accreditation body for hospitals. Accreditation applies to a hospital, not to an individual doctor.</p>",
        "rel": null
      }
    ]
  },
  {
    "id": "payments",
    "title": "Payments & Booking",
    "icon": "payments",
    "cls": "c4",
    "bg": "bg-p",
    "d": "Fees, booking, changes and refunds.",
    "items": [
      {
        "id": "cost",
        "q": "What does it cost?",
        "a": "<p><span class=\"tag\">To be confirmed</span> We have no approved prices to show on this page yet. The price for your consultation should be visible before you confirm a booking.</p>",
        "rel": null
      },
      {
        "id": "when-to-pay",
        "q": "When do I pay?",
        "a": "<p>Payment is part of booking. <span class=\"tag\">To be confirmed</span> Whether you pay in full when you book, and when a booking is confirmed.</p>",
        "rel": null
      },
      {
        "id": "reschedule-cancel",
        "q": "What if I need to reschedule or cancel?",
        "a": "<p>Contact the care desk as early as you can. <span class=\"tag\">To be confirmed</span> How to reschedule, how late you can do it, and any charge.</p><p>For money back, see the refunds question below.</p>",
        "rel": {
          "route": "#q-refunds",
          "label": "Refunds"
        }
      },
      {
        "id": "refunds",
        "q": "Can I get a refund?",
        "a": "<p>The Privacy &amp; Policies page on waruwenjo.com currently lists these refund rules for consultation fees:</p><ul><li>Full refund if you cancel 48 hours or more before the consultation.</li><li>50% refund if you cancel 24 to 48 hours before.</li><li>No refund if you cancel less than 24 hours before, or do not attend.</li></ul><p>It also says approved refunds are processed within 7 to 14 business days, to the original payment method. <span class=\"tag\">To be confirmed</span> These rules were written for the whole platform. Confirm they apply to second opinions.</p>",
        "rel": {
          "route": "/refund-policy",
          "label": "Read the Refund Policy"
        }
      },
      {
        "id": "payment-methods",
        "q": "Which payment methods can I use?",
        "a": "<p><span class=\"tag\">To be confirmed</span> The accepted payment methods are shown on the payment step of booking. We do not list them here until they are confirmed.</p>",
        "rel": null
      },
      {
        "id": "guest-or-account",
        "q": "Can I book as a guest, or do I need an account?",
        "a": "<p>You can do either. Choose Book as Guest to book a consultation without signing in, or sign in or create an account from the Login / Sign Up menu.</p><p><span class=\"tag\">To be confirmed</span> What a guest can see or change after booking.</p>",
        "rel": null
      }
    ]
  },
  {
    "id": "safety",
    "title": "Safety & Privacy",
    "icon": "shield_lock",
    "cls": "c5",
    "bg": "bg-s",
    "d": "How your information is handled, and what a second opinion can and cannot do.",
    "items": [
      {
        "id": "data-storage",
        "q": "How is my medical data stored, and who can see it?",
        "a": "<p>WaruWenJo says it uses industry-standard security measures to protect your personal and medical information, including encryption, secure servers and access controls. Data sent to the site is encrypted with SSL/TLS.</p><p><span class=\"tag\">To be confirmed</span> Exactly which people can see your records.</p>",
        "rel": {
          "route": "/privacy-policy",
          "label": "Read the Privacy Policy"
        }
      },
      {
        "id": "sharing-records",
        "q": "Do you share my records?",
        "a": "<p>Your records go to the specialist who reviews your case. Without that, a second opinion is not possible. <span class=\"tag\">To be confirmed</span> Any other sharing, and how your consent is recorded.</p>",
        "rel": {
          "route": "/privacy-policy",
          "label": "Read the Privacy Policy"
        }
      },
      {
        "id": "how-long-kept",
        "q": "How long are my records kept?",
        "a": "<p>The Privacy Policy says personal data is kept only as long as needed for its purpose, and typically for 7 years for medical records, as healthcare regulations require. <span class=\"tag\">To be confirmed</span></p>",
        "rel": null
      },
      {
        "id": "delete-data",
        "q": "How do I delete my data?",
        "a": "<p>You can ask for your data to be erased, subject to legal requirements. Write to the care desk from the email address on your account. You can also ask for account deletion at any time, subject to retention rules.</p><p><span class=\"tag\">To be confirmed</span> How long a deletion takes.</p>",
        "rel": null
      },
      {
        "id": "video-privacy",
        "q": "Is the video call private?",
        "a": "<p><span class=\"tag\">To be confirmed</span> We have no approved statement yet on how video calls are protected or whether they are recorded.</p><p>You can help by joining from a private place, using headphones if you can.</p>",
        "rel": null
      },
      {
        "id": "disclaimer",
        "q": "Medical disclaimer: what are the limits of a second opinion?",
        "a": "<p>The information on this website is for general education. It is not advice for your individual case.</p><p>A second opinion is based only on the information you provide. It may confirm your first opinion, refine it, or differ from it. It does not replace the care of the doctor who treats you.</p><p>WaruWenJo is not an emergency service. In an emergency, call your local emergency number.</p><p><span class=\"tag\">Draft for legal review</span></p>",
        "rel": null
      },
      {
        "id": "policies",
        "q": "Where can I read the full policies?",
        "a": "<p>The Privacy Policy, Refund Policy, Cookie Policy and Terms are on the Privacy &amp; Policies page of waruwenjo.com. A separate Terms &amp; Conditions page for this service does not exist yet.</p>",
        "rel": {
          "route": "/privacy-policy",
          "label": "Open Privacy & Policies"
        }
      }
    ]
  }
];
