/**
 * Copy and data for the CM KAMAL Yojana landing page (/cm-kamal-yojana).
 *
 * Kept in one plain module so the server page, its JSON-LD and the client
 * motion pieces all read the same words — the FAQ schema can never drift from
 * the FAQ on screen.
 *
 * The old `/services/cm-kamal-yojana` URL stays a 404 on purpose (see
 * src/lib/removed-services.ts). This is a separate marketing page whose only
 * action is WhatsApp; it collects nothing itself.
 */

/** The bot starts the KAMAL form on the word "kamal" — keep it in the text. */
export const KAMAL_WHATSAPP_URL = "https://wa.me/917571062710?text=CM%20Kamal%20Yojna%20form%20bharna%20hai";
export const KAMAL_WHATSAPP_DISPLAY = "75710 62710";

export const KAMAL_PAGE_PATH = "/cm-kamal-yojana";

export const KAMAL_DISCLAIMER =
  "DigiConnect Dukan एक निजी डिजिटल सेवा केंद्र है, सरकारी विभाग नहीं। योजना की आधिकारिक जानकारी सरकारी पोर्टल पर देखें।";

export const KAMAL_TEAM = [
  { name: "Saloni", phone: "7458968947" },
  { name: "Affan", phone: "9455062648" },
  { name: "Megha", phone: "7007890402" },
] as const;

export type ChatLine = { from: "bot" | "user"; text: string };

export type KamalStep = {
  id: string;
  title: string;
  english: string;
  body: string;
  chat: ChatLine[];
};

export const KAMAL_STEPS: KamalStep[] = [
  {
    id: "step-whatsapp",
    title: "WhatsApp बटन दबाएँ",
    english: "Tap the WhatsApp button",
    body: "बटन दबाते ही WhatsApp खुलेगा और संदेश पहले से लिखा होगा। बस भेज दीजिए।",
    chat: [
      { from: "user", text: "CM Kamal Yojna form bharna hai" },
      { from: "bot", text: "नमस्ते 🙏 CM KAMAL योजना का फ़ॉर्म FREE भरा जाएगा। शुरू करें?" },
    ],
  },
  {
    id: "step-bot",
    title: "Bot एक-एक करके जानकारी लेगा",
    english: "The bot asks one thing at a time",
    body: "नाम, आधार, मोबाइल, पता — एक बार में एक सवाल। जवाब लिखिए, बस।",
    chat: [
      { from: "bot", text: "आवेदक महिला का पूरा नाम लिखें" },
      { from: "user", text: "सुनीता देवी" },
      { from: "bot", text: "धन्यवाद। अब आधार नंबर लिखें" },
    ],
  },
  {
    id: "step-call",
    title: "Saloni / Affan / Megha में से कोई कॉल करेगा, OTP बताइए",
    english: "Our trained team calls you for the OTP",
    body: "हमारी ट्रेंड टीम का कोई एक सदस्य कॉल करेगा। आपके मोबाइल पर आया OTP सिर्फ़ उन्हें बताइए।",
    chat: [
      { from: "bot", text: "हमारी टीम से Saloni आपको कॉल करेंगी 📞" },
      { from: "bot", text: "OTP सिर्फ़ 7458968947 / 9455062648 / 7007890402 को ही बताएँ" },
    ],
  },
  {
    id: "step-done",
    title: "फ़ॉर्म जमा, रसीद WhatsApp पर",
    english: "Form submitted, receipt on WhatsApp",
    body: "फ़ॉर्म जमा होते ही रसीद और आगे की जानकारी WhatsApp पर आ जाएगी।",
    chat: [
      { from: "bot", text: "✅ आपका फ़ॉर्म जमा हो गया" },
      { from: "bot", text: "रसीद संलग्न है। स्थिति की जानकारी यहीं मिलती रहेगी।" },
    ],
  },
];

export const KAMAL_FAQS: Array<{ q: string; a: string }> = [
  {
    q: "क्या फ़ॉर्म भरना सच में FREE है?",
    a: "हाँ। CM KAMAL योजना का फ़ॉर्म भरने का हम कोई पैसा नहीं लेते। EPIC वेरिफ़िकेशन (₹5) और DBT खाता चेक (₹20) वैकल्पिक हैं — मना करने पर भी फ़ॉर्म भरा जाएगा।",
  },
  {
    q: "फ़ॉर्म के लिए क्या-क्या चाहिए?",
    a: "आधार नंबर, आधार से जुड़ा चालू मोबाइल, EPIC (वोटर ID) नंबर, पिन कोड, पता, वैवाहिक स्थिति और श्रेणी (category)।",
  },
  {
    q: "कौन कॉल करेगा?",
    a: "हमारी ट्रेंड टीम से Saloni (7458968947), Affan (9455062648) या Megha (7007890402) में से कोई एक। OTP सिर्फ़ इन्हीं नंबरों को बताइए।",
  },
  {
    q: "अगर मेरा EPIC (वोटर ID) चालू नहीं है तो?",
    a: "योजना के लिए नाम वोटर लिस्ट में होना ज़रूरी है। हम ₹5 में EPIC वेरिफ़िकेशन कर सकते हैं (वैकल्पिक)। नाम न हो तो पहले वोटर लिस्ट में नाम जुड़वाना होगा।",
  },
  {
    q: "अगर आधार बैंक खाते से जुड़ा नहीं है तो?",
    a: "पैसा DBT से आता है, इसलिए खाता महिला के अपने नाम पर और आधार से जुड़ा होना चाहिए। अपनी बैंक शाखा में आधार सीडिंग करवाइए। हम ₹20 में DBT खाता चेक कर सकते हैं (वैकल्पिक)।",
  },
  {
    q: "पैसा कब आएगा?",
    a: "सरकार तय करती है। योजना के अनुसार ₹20,000 दो किस्तों में DBT से आते हैं, पर अंतिम फ़ैसला सरकार का है। हम कोई तारीख या मंज़ूरी का वादा नहीं करते।",
  },
  {
    q: "क्या परिवार का कोई सदस्य मेरी जगह फ़ॉर्म भरवा सकता है?",
    a: "हाँ। बेटा, बेटी, पति या कोई भी सदस्य WhatsApp पर जानकारी दे सकता है। बस OTP वाला मोबाइल पास में रखें।",
  },
  {
    q: "क्या मेरी जानकारी सुरक्षित है?",
    a: "जानकारी सिर्फ़ फ़ॉर्म भरने के लिए ली जाती है। हम कभी बैंक PIN, ATM PIN या पासवर्ड नहीं माँगते। यह पेज खुद कोई जानकारी नहीं लेता — सब WhatsApp पर होता है।",
  },
];
